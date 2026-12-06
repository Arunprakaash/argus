"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { liveCutoffIso } from "@/lib/live";
import { useWorkspace } from "./workspace-context";

type SessionChange = { eventType: string; new?: { status?: string } };

// "N sessions in progress" — only sessions still reporting (see lib/live.ts).
export default function LiveIndicator({ initial }: { initial: number }) {
  const [count, setCount] = useState(initial);
  const router = useRouter();
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsId = useWorkspace().id;

  // Keep in sync with the server value after router.refresh().
  useEffect(() => setCount(initial), [initial]);

  useEffect(() => {
    const sb = supabaseBrowser();

    const recount = () =>
      sb.from("sessions")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", wsId)
        .eq("status", "active")
        .is("ended_at", null)
        .gte("updated_at", liveCutoffIso())
        .then(({ count, error }) => { if (!error) setCount(count ?? 0); });

    const channel = sb
      .channel(`sessions-live:${wsId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sessions", filter: `workspace_id=eq.${wsId}` }, (payload: SessionChange) => {
        // Ingest touches the active session row on every batch (~every 2s per
        // live interview). Those heartbeats change nothing on this page, and
        // re-rendering it for each one is what made the dashboard crawl.
        if (payload.eventType === "UPDATE" && payload.new?.status === "active") return;
        // Lifecycle change (new session, ended, analysed): one throttled refresh.
        if (pending.current) return;
        pending.current = setTimeout(() => {
          pending.current = null;
          recount();
          router.refresh();
        }, 1500);
      })
      .subscribe();

    // Drop sessions that silently stopped reporting without waiting for the sweeper.
    const tick = setInterval(recount, 60_000);

    return () => {
      clearInterval(tick);
      if (pending.current) clearTimeout(pending.current);
      sb.removeChannel(channel);
    };
  }, [router, wsId]);

  if (count === 0) return null;

  return (
    <div className="live-banner">
      <span className="live-dot" />
      {count} session{count !== 1 ? "s" : ""} in progress
    </div>
  );
}
