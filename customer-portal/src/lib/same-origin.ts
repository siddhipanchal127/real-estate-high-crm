type RequestHeaders = Pick<Request, "headers">;

function singleHeader(headers: Headers, name: string): string | undefined | null {
  const value = headers.get(name);
  if (value === null) return undefined;

  const normalized = value.trim();
  return normalized && !normalized.includes(",") ? normalized : null;
}

function parseOrigin(value: string): URL | undefined {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
}

function addAllowedOrigin(
  origins: Set<string>,
  value: string,
  settingName: string,
): void {
  const origin = parseOrigin(value);
  if (
    !origin ||
    (process.env.NODE_ENV === "production" && origin.protocol !== "https:")
  ) {
    throw new Error(
      `${settingName} must contain valid HTTPS origins in production.`,
    );
  }
  origins.add(origin.origin);
}

function configuredOrigins(): Set<string> {
  const origins = new Set<string>();

  if (process.env.RENDER === "true") {
    const renderHostname = process.env.RENDER_EXTERNAL_HOSTNAME?.trim();
    if (renderHostname) {
      addAllowedOrigin(
        origins,
        `https://${renderHostname}`,
        "RENDER_EXTERNAL_HOSTNAME",
      );
    }
  }

  const configuredOrigins = process.env.CUSTOMER_PORTAL_ALLOWED_ORIGINS;
  if (configuredOrigins !== undefined) {
    const entries = configuredOrigins.split(",");
    if (entries.some((entry) => !entry.trim())) {
      throw new Error(
        "CUSTOMER_PORTAL_ALLOWED_ORIGINS must be a comma-separated list of origins.",
      );
    }
    for (const entry of entries) {
      addAllowedOrigin(
        origins,
        entry.trim(),
        "CUSTOMER_PORTAL_ALLOWED_ORIGINS",
      );
    }
  }

  if (origins.size === 0 && process.env.NODE_ENV === "production") {
    throw new Error(
      "Configure RENDER_EXTERNAL_HOSTNAME or CUSTOMER_PORTAL_ALLOWED_ORIGINS.",
    );
  }
  if (origins.size === 0) {
    origins.add("http://localhost:3000");
    origins.add("http://localhost:3001");
  }

  return origins;
}

export function isSameOriginRequest(request: RequestHeaders): boolean {
  const originHeader = singleHeader(request.headers, "origin");
  if (!originHeader) return false;

  const origin = parseOrigin(originHeader);
  if (!origin) return false;

  return configuredOrigins().has(origin.origin);
}
