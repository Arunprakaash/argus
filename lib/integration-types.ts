import type { AgentProfile } from "../supabase/functions/_shared/agent-profile";
import type { NotifyOn } from "../supabase/functions/_shared/alert";
import { NOTIFY_EVENTS, notifyOn } from "../supabase/functions/_shared/alert";

// Shared with the analyze function, which sends the alerts.
export { DEFAULT_NOTIFY_ON, NOTIFY_EVENTS, type NotifyKey, type NotifyOn } from "../supabase/functions/_shared/alert";

export type NotifyEvent = (typeof NOTIFY_EVENTS)[number];

/** The alert events a workspace's agent can raise. */
export function notifyEventsFor(p: Pick<AgentProfile, "coverage" | "completion">): NotifyEvent[] {
  return NOTIFY_EVENTS.filter((ev) => !ev.needs || !!p[ev.needs]);
}

export type SlackSettings = {
  webhook_url: string;
  enabled: boolean;
  notify_on: NotifyOn;
};

export type EmailSettings = {
  enabled: boolean;
  to: string;
  notify_on: NotifyOn;
};

export type GenericWebhookSettings = {
  enabled: boolean;
  url: string;
  notify_on: NotifyOn;
};

export type LiveKitSettings = {
  dashboard_url: string;
  /** LiveKit Cloud plan id (e.g. "ship"); picks the column of LiveKit's price list. */
  plan: string;
};

export type ObservabilitySettings = {
  datadog: { enabled: boolean; api_key: string; site: string };
  sentry: { enabled: boolean; dsn: string };
};

export type SemanticSearchSettings = { enabled: boolean };

export type ApiKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  scopes: string[];
};

export function parseSlackSettings(value: unknown): SlackSettings {
  const v = (value ?? {}) as Partial<SlackSettings>;
  return {
    webhook_url: v.webhook_url ?? "",
    enabled: v.enabled ?? false,
    notify_on: notifyOn(v.notify_on),
  };
}

export function parseEmailSettings(value: unknown): EmailSettings {
  const v = (value ?? {}) as Partial<EmailSettings>;
  return {
    enabled: v.enabled ?? false,
    to: v.to ?? "",
    notify_on: notifyOn(v.notify_on),
  };
}

export function parseGenericWebhookSettings(value: unknown): GenericWebhookSettings {
  const v = (value ?? {}) as Partial<GenericWebhookSettings>;
  return {
    enabled: v.enabled ?? false,
    url: v.url ?? "",
    notify_on: notifyOn(v.notify_on),
  };
}

export function parseLiveKitSettings(value: unknown): LiveKitSettings {
  const v = (value ?? {}) as Partial<LiveKitSettings>;
  return { dashboard_url: v.dashboard_url ?? "", plan: v.plan ?? "" };
}

export function parseObservabilitySettings(value: unknown): ObservabilitySettings {
  const v = (value ?? {}) as Partial<ObservabilitySettings>;
  return {
    datadog: {
      enabled: v.datadog?.enabled ?? false,
      api_key: v.datadog?.api_key ?? "",
      site: v.datadog?.site ?? "datadoghq.com",
    },
    sentry: {
      enabled: v.sentry?.enabled ?? false,
      dsn: v.sentry?.dsn ?? "",
    },
  };
}
