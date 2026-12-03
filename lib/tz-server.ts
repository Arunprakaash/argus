import { cookies, headers } from "next/headers";
import { TZ_COOKIE, isValidTimeZone } from "./tz";

/** Reviewer's timezone: browser cookie → Vercel geo header → UTC. */
export async function getRequestTimeZone(): Promise<string> {
  const fromCookie = (await cookies()).get(TZ_COOKIE)?.value;
  const decoded = fromCookie ? decodeURIComponent(fromCookie) : null;
  if (isValidTimeZone(decoded)) return decoded;
  const fromGeo = (await headers()).get("x-vercel-ip-timezone");
  if (isValidTimeZone(fromGeo)) return fromGeo;
  return "UTC";
}
