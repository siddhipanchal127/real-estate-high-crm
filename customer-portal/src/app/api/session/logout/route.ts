import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "customer_session";

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function isSameOriginRequest(request: NextRequest): boolean {
  const originHeader = request.headers.get("origin");
  const hostHeader = request.headers.get("host");
  if (
    !originHeader ||
    !hostHeader ||
    hostHeader.toLowerCase() !== request.nextUrl.host.toLowerCase()
  ) {
    return false;
  }

  try {
    return new URL(originHeader).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) {
    return noStore(
      NextResponse.json(
        { error: "The request origin could not be verified." },
        { status: 403 },
      ),
    );
  }

  const response = noStore(new NextResponse(null, { status: 204 }));
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
