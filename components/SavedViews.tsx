"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { viewQuery, type SavedViewLink } from "@/lib/saved-views-shape";
import { BookmarkIcon, UsersIcon, XIcon } from "./icons";

/** Saved Sessions filters in the sidebar, under the workspace's pages. */
export default function SavedViews({ views, sessionsPath, workspaceId }: {
  views: SavedViewLink[];
  /** The Sessions list a view opens. */
  sessionsPath: string;
  workspaceId: string;
}) {
  const pathname = usePathname();
  const search = useSearchParams();
  const current = pathname === sessionsPath ? viewQuery(search) : null;
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  if (views.length === 0) return null;

  async function remove(v: SavedViewLink) {
    if (!window.confirm(`Delete the view “${v.name}”${v.shared && !v.mine ? " for everyone" : ""}?`)) return;
    setError(null);
    const res = await fetch(`/api/workspaces/${workspaceId}/views`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: v.id }),
    }).catch(() => null);
    if (!res?.ok) return setError((await res?.json().catch(() => null))?.error ?? "Couldn't delete the view.");
    router.refresh();
  }

  return (
    <div className="side-views">
      <div className="side-label">Views</div>
      <nav className="nav">
        {views.map((v) => (
          <div key={v.id} className="side-view">
            <Link href={`${sessionsPath}?${v.query}`} className={current === v.query ? "active" : ""} title={v.shared ? "Shared with the workspace" : "Only you see this view"}>
              {v.shared ? <UsersIcon size={16} /> : <BookmarkIcon size={16} />}
              <span className="side-view-name">{v.name}</span>
            </Link>
            {v.canDelete && (
              <button type="button" className="side-view-x" aria-label={`Delete view ${v.name}`} title="Delete view" onClick={() => remove(v)}>
                <XIcon size={13} />
              </button>
            )}
          </div>
        ))}
      </nav>
      {error && <p className="side-err" role="alert">{error}</p>}
    </div>
  );
}
