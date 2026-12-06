import { db } from "./db";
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

/** Keys a workspace admin may write through the settings API. */
export const WORKSPACE_SETTING_KEYS = [
  "slack_integration",
  "email_integration",
  "generic_webhook_integration",
  "livekit_integration",
  "semantic_search",
] as const;
export type WorkspaceSettingKey = (typeof WORKSPACE_SETTING_KEYS)[number];
export const isWorkspaceSettingKey = (k: unknown): k is WorkspaceSettingKey =>
  (WORKSPACE_SETTING_KEYS as readonly unknown[]).includes(k);

async function getSetting<T>(ws: WorkspaceId, key: WorkspaceSettingKey, parse: (v: unknown) => T): Promise<T> {
  const { data, error } = await db()
    .from("workspace_settings")
    .select("value")
    .eq("workspace_id", ws)
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`getSetting(${key}): ${error.message}`);
  return parse(data?.value);
}

export async function setWorkspaceSetting(ws: WorkspaceId, key: WorkspaceSettingKey, value: unknown): Promise<void> {
  const { error } = await db().rpc("upsert_workspace_setting", { p_workspace: ws, p_key: key, p_value: value });
  if (error) throw new Error(`setWorkspaceSetting(${key}): ${error.message}`);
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
