"use client";

import { createContext, useContext, useEffect } from "react";
import { useRouter } from "next/navigation";
import { fmtDate } from "@/lib/format";
import { TZ_COOKIE } from "@/lib/tz";

const TimeZoneContext = createContext("UTC");

// Server components read the `tz` cookie to compute "today" and format dates.
// If the browser's zone differs (first visit, travel, DST zone change), store it
// and re-render once so server and client agree.
export function TimeZoneProvider({ tz, children }: { tz: string; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (browserTz && browserTz !== tz) {
      document.cookie = `${TZ_COOKIE}=${encodeURIComponent(browserTz)}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    }
  }, [tz, router]);
  return <TimeZoneContext.Provider value={tz}>{children}</TimeZoneContext.Provider>;
}

export function useTimeZone(): string {
  return useContext(TimeZoneContext);
}

/** Date rendered in the reviewer's timezone — identical on server and client. */
export function LocalTime({ iso }: { iso?: string | null }) {
  const tz = useTimeZone();
  return <>{fmtDate(iso, tz)}</>;
}
