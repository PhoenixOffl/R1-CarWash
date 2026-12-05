import { NextResponse, type NextRequest } from "next/server";

// Optimistic check only: real checks happen in requireSession().
export function proxy(req: NextRequest) {
  if (!req.cookies.get("r1_session")) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!login|_next/static|_next/image|favicon.ico).*)"] };
