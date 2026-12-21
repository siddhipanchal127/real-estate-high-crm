import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest } from "@/lib/same-origin";

const SESSION_COOKIE = "customer_session";
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
const MAX_JSON_BODY_BYTES = 1024 * 1024;
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const TOO_LARGE = "too-large" as const;
const FORBIDDEN_IDENTITY_FIELDS = new Set(["customerid", "token", "authorization"]);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const CUSTOMER_API_PREFIX = "/api/customer/";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

type Endpoint = {
  segments: string[];
  methods: string[];
  requiresSession: boolean;
  isSessionCreation: boolean;
  acceptsBookingDateQuery?: boolean;
  invoiceId?: string;
};

type JsonBodyResult =
  | { body: string }
  | { tooLarge: true }
  | { invalid: true };

type LimitedStreamResult =
  | { chunks: Uint8Array[]; byteLength: number }
  | typeof TOO_LARGE
  | undefined;

function privateResponse(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
}

function jsonError(
  status: number,
  message: string,
  allow?: string[],
): NextResponse {
  const response = NextResponse.json({ error: message }, { status });
  if (allow) response.headers.set("Allow", allow.join(", "));
  return privateResponse(response);
}

function endpointFor(segments: string[]): Endpoint | undefined {
  if (segments.length === 1 && ["login", "register"].includes(segments[0])) {
    return {
      segments,
      methods: ["POST"],
      requiresSession: false,
      isSessionCreation: true,
    };
  }
  if (segments.length === 1 && segments[0] === "me") {
    return {
      segments,
      methods: ["GET", "PATCH"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  if (segments.length === 1 && segments[0] === "bookings") {
    return {
      segments,
      methods: ["GET", "POST"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  if (segments.length === 1 && segments[0] === "properties") {
    return {
      segments,
      methods: ["GET"],
      requiresSession: false,
      isSessionCreation: false,
      acceptsBookingDateQuery: true,
    };
  }
  if (
    segments.length === 2 &&
    segments[0] === "properties" &&
    UUID_PATTERN.test(segments[1])
  ) {
    return {
      segments,
      methods: ["GET"],
      requiresSession: false,
      isSessionCreation: false,
      acceptsBookingDateQuery: true,
    };
  }
  if (segments.length === 1 && segments[0] === "invoices") {
    return {
      segments,
      methods: ["GET"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  if (
    segments.length === 3 &&
    segments[0] === "invoices" &&
    UUID_PATTERN.test(segments[1]) &&
    segments[2] === "download"
  ) {
    return {
      segments,
      methods: ["GET"],
      requiresSession: true,
      isSessionCreation: false,
      invoiceId: segments[1],
    };
  }
  if (segments.length === 1 && segments[0] === "support") {
    return {
      segments,
      methods: ["GET", "POST"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  if (
    segments.length === 2 &&
    segments[0] === "support" &&
    UUID_PATTERN.test(segments[1])
  ) {
    return {
      segments,
      methods: ["GET"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  if (
    segments.length === 3 &&
    segments[0] === "support" &&
    UUID_PATTERN.test(segments[1]) &&
    segments[2] === "messages"
  ) {
    return {
      segments,
      methods: ["POST"],
      requiresSession: true,
      isSessionCreation: false,
    };
  }
  return undefined;
}

function configuredApiOrigin(): string | undefined {
  const configuredUrl = process.env.CUSTOMER_API_BASE_URL?.trim();
  if (!configuredUrl) return undefined;

  try {
    const url = new URL(configuredUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      (process.env.NODE_ENV === "production" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

async function readLimitedStream(
  stream: ReadableStream<Uint8Array> | null,
  limit: number,
  contentLengthHeader: string | null,
): Promise<LimitedStreamResult> {
  if (!stream) return undefined;

  const reader = stream.getReader();
  try {
    let declaredLength: number | undefined;
    if (contentLengthHeader !== null) {
      if (!/^\d+$/.test(contentLengthHeader)) {
        await reader.cancel();
        return undefined;
      }
      declaredLength = Number(contentLengthHeader);
      if (!Number.isSafeInteger(declaredLength)) {
        await reader.cancel();
        return undefined;
      }
      if (declaredLength > limit) {
        await reader.cancel();
        return TOO_LARGE;
      }
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > limit) {
        await reader.cancel();
        return TOO_LARGE;
      }
      chunks.push(value);
    }

    if (declaredLength !== undefined && declaredLength !== totalBytes) {
      return undefined;
    }

    return { chunks, byteLength: totalBytes };
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}

function combineChunks(chunks: Uint8Array[], byteLength: number): ArrayBuffer {
  const buffer = new ArrayBuffer(byteLength);
  const bytes = new Uint8Array(buffer);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

function hasPdfHeader(chunks: Uint8Array[]): boolean {
  const header = new Uint8Array(5);
  let offset = 0;
  for (const chunk of chunks) {
    const length = Math.min(header.byteLength - offset, chunk.byteLength);
    header.set(chunk.subarray(0, length), offset);
    offset += length;
    if (offset === header.byteLength) break;
  }
  return offset === header.byteLength && new TextDecoder().decode(header) === "%PDF-";
}

function streamChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index >= chunks.length) {
        chunks.length = 0;
        controller.close();
        return;
      }
      controller.enqueue(chunks[index]);
      index += 1;
    },
    cancel() {
      chunks.length = 0;
    },
  });
}

async function cancelResponseBody(response: Response): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;

  try {
    await reader.cancel();
  } catch {
    return;
  } finally {
    reader.releaseLock();
  }
}

function containsForbiddenIdentityField(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsForbiddenIdentityField);
  }
  if (!isRecord(value)) return false;

  return Object.entries(value).some(([key, nestedValue]) => {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    return FORBIDDEN_IDENTITY_FIELDS.has(normalizedKey)
      || containsForbiddenIdentityField(nestedValue);
  });
}

async function readJsonBody(request: NextRequest): Promise<JsonBodyResult> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") return { invalid: true };

  const bodyBuffer = await readLimitedStream(
    request.body,
    MAX_JSON_BODY_BYTES,
    request.headers.get("content-length"),
  );
  if (bodyBuffer === TOO_LARGE) return { tooLarge: true };
  if (!bodyBuffer) return { invalid: true };

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        combineChunks(bodyBuffer.chunks, bodyBuffer.byteLength),
      ),
    );
  } catch {
    return { invalid: true };
  }
  if (typeof parsedBody !== "object" || parsedBody === null || Array.isArray(parsedBody)) {
    return { invalid: true };
  }

  if (containsForbiddenIdentityField(parsedBody)) return { invalid: true };

  return { body: JSON.stringify(parsedBody) };
}

function safeUpstreamError(status: number): NextResponse {
  const messages: Record<number, string> = {
    400: "The request could not be processed. Check the submitted information.",
    401: "Your customer session is invalid or expired. Please sign in again.",
    403: "This request is not allowed.",
    404: "The requested customer resource was not found.",
    409: "The request conflicts with existing customer data.",
    413: "The submitted request is too large.",
    429: "Too many requests. Please try again later.",
  };
  const safeStatus = status >= 400 && status < 500 ? status : 502;
  return jsonError(safeStatus, messages[safeStatus] ?? "The customer service request failed.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidBookingDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function customerForResponse(value: unknown): Record<string, string | null> | undefined {
  if (!isRecord(value)) return undefined;
  const { id, email, fullName, phone } = value;
  if (
    typeof id !== "string" ||
    typeof email !== "string" ||
    typeof fullName !== "string" ||
    (phone !== null && typeof phone !== "string")
  ) {
    return undefined;
  }
  return { id, email, fullName, phone };
}

function setSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

async function handleRequest(
  request: NextRequest,
  context: RouteContext,
  method: string,
): Promise<NextResponse> {
  const { path } = await context.params;
  const pathname = request.nextUrl.pathname;
  if (
    !Array.isArray(path) ||
    path.length === 0 ||
    pathname.endsWith("/") ||
    pathname.includes("%") ||
    pathname.includes("\\")
  ) {
    return jsonError(404, "Customer endpoint not found.");
  }

  const endpoint = endpointFor(path);
  if (!endpoint) return jsonError(404, "Customer endpoint not found.");
  const queryEntries = Array.from(request.nextUrl.searchParams.entries());
  if (
    queryEntries.length > 0 &&
    (
      !endpoint.acceptsBookingDateQuery ||
      queryEntries.length !== 1 ||
      queryEntries[0]?.[0] !== "bookingDate" ||
      !isValidBookingDate(queryEntries[0][1])
    )
  ) {
    return jsonError(404, "Customer endpoint not found.");
  }
  if (!endpoint.methods.includes(method)) {
    return jsonError(405, "Method not allowed.", endpoint.methods);
  }
  if (method !== "GET" && !isSameOriginRequest(request)) {
    return jsonError(403, "The request origin could not be verified.");
  }

  let body: string | undefined;
  if (method !== "GET") {
    let jsonBody: JsonBodyResult;
    try {
      jsonBody = await readJsonBody(request);
    } catch {
      return jsonError(400, "A valid JSON request body is required.");
    }
    if ("tooLarge" in jsonBody) {
      return jsonError(413, "The submitted request is too large.");
    }
    if ("invalid" in jsonBody) {
      return jsonError(400, "A valid JSON request body is required.");
    }
    body = jsonBody.body;
  }

  const apiOrigin = configuredApiOrigin();
  if (!apiOrigin) return jsonError(503, "Customer service is temporarily unavailable.");

  let token: string | undefined;
  if (endpoint.requiresSession) {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE)?.value;
    if (!token || token.length > 16_384 || !JWT_PATTERN.test(token)) {
      const response = jsonError(401, "Please sign in to continue.");
      if (token) clearSessionCookie(response);
      return response;
    }
  }

  const upstreamUrl = new URL(
    `${CUSTOMER_API_PREFIX}${endpoint.segments.join("/")}`,
    apiOrigin,
  );
  if (queryEntries.length === 1) {
    upstreamUrl.searchParams.set("bookingDate", queryEntries[0]![1]);
  }
  const headers = new Headers({
    Accept: endpoint.invoiceId ? "application/pdf, application/json" : "application/json",
  });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    return jsonError(502, "Customer service is temporarily unavailable.");
  }

  if (upstream.status === 401) {
    await cancelResponseBody(upstream);
    const response = jsonError(
      401,
      endpoint.isSessionCreation
        ? "Email or password is incorrect."
        : "Your customer session is invalid or expired. Please sign in again.",
    );
    if (endpoint.requiresSession) clearSessionCookie(response);
    return response;
  }
  if (!upstream.ok) {
    await cancelResponseBody(upstream);
    return safeUpstreamError(upstream.status);
  }

  if (endpoint.isSessionCreation) {
    let session: unknown;
    try {
      session = await upstream.json();
    } catch {
      return jsonError(502, "Customer service returned an invalid response.");
    }

    if (!isRecord(session) || typeof session.token !== "string" || session.token.length > 16_384) {
      return jsonError(502, "Customer service returned an invalid response.");
    }
    const customer = customerForResponse(session.customer);
    if (!customer || !JWT_PATTERN.test(session.token)) {
      return jsonError(502, "Customer service returned an invalid response.");
    }

    const response = privateResponse(
      NextResponse.json({ customer }, { status: upstream.status }),
    );
    setSessionCookie(response, session.token);
    return response;
  }

  if (endpoint.invoiceId) {
    const contentType = upstream.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase();
    if (contentType !== "application/pdf") {
      await cancelResponseBody(upstream);
      return jsonError(502, "The invoice document could not be retrieved.");
    }

    let pdf: LimitedStreamResult;
    try {
      pdf = await readLimitedStream(
        upstream.body,
        MAX_PDF_BYTES,
        upstream.headers.get("content-length"),
      );
    } catch {
      return jsonError(502, "The invoice document could not be retrieved.");
    }
    if (pdf === TOO_LARGE || !pdf) {
      return jsonError(502, "The invoice document could not be retrieved.");
    }

    if (!hasPdfHeader(pdf.chunks)) {
      return jsonError(502, "The invoice document could not be retrieved.");
    }

    const response = new NextResponse(streamChunks(pdf.chunks), {
      status: upstream.status,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="invoice-${endpoint.invoiceId}.pdf"`,
        "Content-Length": String(pdf.byteLength),
        "Content-Security-Policy": "sandbox",
      },
    });
    return privateResponse(response);
  }

  if (upstream.status === 204) {
    return privateResponse(new NextResponse(null, { status: 204 }));
  }

  const contentType = upstream.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    await cancelResponseBody(upstream);
    return jsonError(502, "Customer service returned an invalid response.");
  }

  let data: unknown;
  try {
    data = await upstream.json();
  } catch {
    return jsonError(502, "Customer service returned an invalid response.");
  }
  return privateResponse(NextResponse.json(data, { status: upstream.status }));
}

export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  return handleRequest(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  return handleRequest(request, context, "POST");
}

export async function PATCH(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  return handleRequest(request, context, "PATCH");
}

export async function HEAD(): Promise<NextResponse> {
  return jsonError(405, "Method not allowed.", ["GET", "POST", "PATCH"]);
}
