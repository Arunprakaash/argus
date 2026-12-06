import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { RESERVED_ORG_SLUGS, RESERVED_WORKSPACE_SLUGS } from "@/lib/slug";
import { LAST_WORKSPACE_COOKIE } from "@/lib/shell-cookies";

// Refreshes the auth session cookie on each request and sends signed-out
// visitors to /login (except on public pages). API routes are excluded (the
// matcher skips /api): they answer 401 themselves, and ingestion and webhooks
// authenticate with their own keys. Also remembers the last workspace opened.

/** Pages reachable without signing in. */
const PUBLIC_PREFIXES = ["/login", "/signup", "/auth", "/invite", "/oauth", "/.well-known"];
const isPublic = (path: string) => PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));

/** "/{org}/{workspace}/…" → "org/workspace", or null for any other path. */
function workspaceRef(path: string): string | null {
  const [org, ws] = path.split("/").filter(Boolean);
  if (!org || !ws || RESERVED_ORG_SLUGS.has(org) || RESERVED_WORKSPACE_SLUGS.has(ws)) return null;
  return `${org}/${ws}`;
}
export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          cookiesToSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims refreshes an expired session and verifies the JWT locally with the
  // project's asymmetric signing key — no network call to Supabase Auth per
  // request (getUser did one on every page load, RSC fetch and prefetch).
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  const path = req.nextUrl.pathname;
  if (!user && !isPublic(path)) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  // Only a hint for "/": the root page re-checks access before using it.
  const ref = user ? workspaceRef(path) : null;
  if (ref && req.cookies.get(LAST_WORKSPACE_COOKIE)?.value !== ref) {
    res.cookies.set(LAST_WORKSPACE_COOKIE, ref, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }

  return res;
}

export const config = {
  // Run on everything except static assets, the app icon (the login page
  // shows it before anyone signs in) and API routes.
  matcher: ["/((?!api|_next/static|_next/image|favicon\\.ico|icon\\.svg).*)"],
};
