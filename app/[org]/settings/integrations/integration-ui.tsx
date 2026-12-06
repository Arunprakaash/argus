/** Persist one of the workspace's settings rows (key → JSON value). */
export async function saveSetting(workspaceId: string, key: string, value: unknown): Promise<boolean> {
  const res = await fetch(`/api/workspaces/${workspaceId}/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
  return res.ok;
}

export type Status = { type: "ok" | "err"; msg: string } | null;

/** POST JSON and return the server's error message, or null on success. */
export async function postJson(path: string, body: unknown, method = "POST"): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, data };
}
