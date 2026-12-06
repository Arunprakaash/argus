"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fmtAgo } from "@/lib/format";
import type { Inbox as InboxData, InboxItem } from "@/lib/inbox";
import { supabaseBrowser } from "@/lib/supabase-browser";
import Avatar from "./Avatar";
import { InboxIcon } from "./icons";
import { besideSidebar, usePopover } from "./use-popover";

/** Sidebar inbox: notes that @mention you, live. */
export default function Inbox({ userId }: { userId: string }) {
  const router = useRouter();
  const { open, setOpen, ref } = usePopover();
  const [pos, setPos] = useState({ left: 0, bottom: 0 });
  const [inbox, setInbox] = useState<InboxData>({ items: [], unread: 0 });

  const load = useCallback(async (init?: RequestInit) => {
    const res = await fetch("/api/inbox", init);
    if (res.ok) setInbox(await res.json());
  }, []);

  useEffect(() => {
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVisible);
    // A new mention arrives over Realtime (RLS: only your own rows).
    const sb = supabaseBrowser();
    const channel = sb
      .channel(`inbox:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "note_mentions", filter: `user_id=eq.${userId}` }, () => load())
      .subscribe();
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(channel);
    };
  }, [userId, load]);

  const markRead = (body: object) =>
    load({ method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  function go(item: InboxItem) {
    setOpen(false);
    if (!item.read) markRead({ ids: [item.id] });
    router.push(item.href);
  }

  return (
    <div ref={ref}>
      <button
        type="button"
        className={`nav-btn${open ? " active" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => { setPos(besideSidebar(e.currentTarget)); setOpen((o) => !o); if (!open) load(); }}
      >
        <InboxIcon size={16} />
        Inbox
        {inbox.unread > 0 && <span className="nav-count" aria-label={`${inbox.unread} unread`}>{inbox.unread > 99 ? "99+" : inbox.unread}</span>}
      </button>
      {open && (
        <div className="pop pop-side inbox" role="dialog" aria-label="Inbox" style={pos}>
          <div className="pop-h">
            <span>Mentions</span>
            {inbox.unread > 0 && <button type="button" className="link-btn" onClick={() => markRead({ all: true })}>Mark all read</button>}
          </div>
          {inbox.items.length === 0 ? (
            <div className="inbox-empty">No mentions yet.</div>
          ) : (
            <div className="inbox-list">
              {inbox.items.map((it) => (
                <button key={it.id} type="button" className={`inbox-item${it.read ? "" : " unread"}`} onClick={() => go(it)}>
                  <Avatar name={it.actor.name} url={it.actor.avatarUrl} size="sm" />
                  <span className="inbox-t">
                    <span className="inbox-meta"><b>{it.actor.name}</b> · {it.session} · {fmtAgo(it.createdAt)}</span>
                    <span className="inbox-text">{it.text}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
