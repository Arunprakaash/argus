// Sign-in pages and their rules, shared by client and server code.

export const AUTH_PATHS = {
  signIn: "/login",
  forgot: "/login/forgot",
  reset: "/login/reset",
  signUp: "/signup",
  callback: "/auth/callback",
} as const;

/** Shortest password Argus accepts (sign-up from an invitation, password reset). */
export const MIN_PASSWORD = 8;

/** Where an emailed or OAuth link lands: the callback, which then sends the browser to `next`. */
export const callbackUrl = (origin: string, next: string) => `${origin}${AUTH_PATHS.callback}?next=${encodeURIComponent(next)}`;
