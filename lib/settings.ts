import { db } from "./db";
import { AGENT_PROFILE_KEY, resolveAgentProfile, storedPreset, validateStoredProfile, type AgentProfile, type PresetId } from "./agent-profile";
import { parseRecordingSource, prepareRecordingSource, RECORDING_SOURCE_KEY, type RecordingSource } from "./recording-source";
import type { WorkspaceId } from "./tenancy";
import {
  parseEmailSettings,
  parseGenericWebhookSettings,
  parseLiveKitSettings,
  parseSlackSettings,
  type EmailSettings,
  type GenericWebhookSettings,
  type LiveKitSettings,
  type SemanticSearchSettings,
  type SlackSettings,
} from "./integration-types";

// Integration and feature settings live per workspace (public.workspace_settings).
// Their secret fields (keys, webhook URLs) are kept in Vault by the database:
// upsert_workspace_setting stores them there and read_workspace_setting puts them
// back, so callers see one plain value.

/** Keys a workspace admin may write through the settings API. */
export const WORKSPACE_SETTING_KEYS = [
  "slack_integration",
  "email_integration",
  "generic_webhook_integration",
  "livekit_integration",
  "semantic_search",
  "agent_profile",
  "recording_source",
] as const;
export type WorkspaceSettingKey = (typeof WORKSPACE_SETTING_KEYS)[number];
export const isWorkspaceSettingKey = (k: unknown): k is WorkspaceSettingKey =>
  (WORKSPACE_SETTING_KEYS as readonly unknown[]).includes(k);

async function getSetting<T>(ws: WorkspaceId, key: WorkspaceSettingKey, parse: (v: unknown) => T): Promise<T> {
  const { data, error } = await db().rpc("read_workspace_setting", { p_workspace: ws, p_key: key });
  if (error) throw new Error(`getSetting(${key}): ${error.message}`);
  return parse(data ?? undefined);
}

export async function setWorkspaceSetting(ws: WorkspaceId, key: WorkspaceSettingKey, value: unknown): Promise<void> {
  const { error } = await db().rpc("upsert_workspace_setting", { p_workspace: ws, p_key: key, p_value: value });
  if (error) throw new Error(`setWorkspaceSetting(${key}): ${error.message}`);
  if (key === AGENT_PROFILE_KEY) forgetAgentProfile(ws);
}

export async function getSemanticSearchSettings(ws: WorkspaceId): Promise<SemanticSearchSettings> {
  return getSetting(ws, "semantic_search", (v) => ({
    enabled: (v as SemanticSearchSettings | undefined)?.enabled ?? false,
  }));
}

export async function getSlackSettings(ws: WorkspaceId): Promise<SlackSettings> {
  return getSetting(ws, "slack_integration", parseSlackSettings);
}

export async function getEmailSettings(ws: WorkspaceId): Promise<EmailSettings> {
  return getSetting(ws, "email_integration", parseEmailSettings);
}

export async function getGenericWebhookSettings(ws: WorkspaceId): Promise<GenericWebhookSettings> {
  return getSetting(ws, "generic_webhook_integration", parseGenericWebhookSettings);
}

export async function getLiveKitSettings(ws: WorkspaceId): Promise<LiveKitSettings> {
  return getSetting(ws, "livekit_integration", parseLiveKitSettings);
}

/** How long a loaded agent profile is reused; ingest reads it on every tool-call batch. */
const PROFILE_TTL_MS = 60_000;
const profileCache = new Map<WorkspaceId, { at: number; profile: AgentProfile }>();

/** The workspace's agent profile (its preset plus overrides); Generic when none is saved. */
export async function getAgentProfile(ws: WorkspaceId): Promise<AgentProfile> {
  const hit = profileCache.get(ws);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profile;
  const profile = await getSetting(ws, AGENT_PROFILE_KEY, resolveAgentProfile);
  profileCache.set(ws, { at: Date.now(), profile });
  return profile;
}

/** The saved profile with the preset it builds on, for the settings page (uncached). */
export async function getAgentProfileSetting(ws: WorkspaceId): Promise<{ preset: PresetId; profile: AgentProfile }> {
  return getSetting(ws, AGENT_PROFILE_KEY, (raw) => ({ preset: storedPreset(raw), profile: resolveAgentProfile(raw) }));
}

/** Drop a cached profile after it is saved, so this instance sees the change at once. */
export const forgetAgentProfile = (ws: WorkspaceId) => profileCache.delete(ws);

/** Where the workspace's call videos live, with its credentials. Server only. */
export async function getRecordingSource(ws: WorkspaceId): Promise<RecordingSource> {
  return getSetting(ws, RECORDING_SOURCE_KEY, parseRecordingSource);
}

/** Check (and for secrets, complete) a value before it is saved. Keys without rules pass through. */
export async function prepareWorkspaceSetting(
  ws: WorkspaceId,
  key: WorkspaceSettingKey,
  value: unknown,
): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> {
  switch (key) {
    case AGENT_PROFILE_KEY: {
      const r = validateStoredProfile(value);
      return r.ok ? { ok: true, value: r.stored } : r;
    }
    case RECORDING_SOURCE_KEY:
      return prepareRecordingSource(value, await getRecordingSource(ws));
    default:
      return { ok: true, value };
  }
}
