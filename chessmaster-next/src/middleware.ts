import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import { contentSecurityPolicy } from "@/lib/csp";

// Refreshes the Supabase session cookie and guards protected routes at the edge.
// NOTE: this is defense-in-depth for UX; every API/DB op ALSO checks auth server-side.
const PROTECTED = ["/admin", "/play", "/profile", "/certificates"];

export async function middleware(request: NextRequest) {
  const csp = contentSecurityPolicy(btoa(crypto.randomUUID()), publicEnv.supabaseUrl);
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", csp); // Next.js reads the nonce from here and puts it on its own scripts
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);

  const supabase = createServerClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll(cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[]) {
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;

  if (!user && PROTECTED.some((p) => path.startsWith(p))) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|js)$).*)"],
};
