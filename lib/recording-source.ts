// Where a workspace's call videos live: an S3 bucket its agent writes to, with
// the session metadata field that holds each video's URL. Each workspace brings
// its own read-only credentials. Argus signs short playback links with them and
// never sends the secret to the browser.

export const RECORDING_SOURCE_KEY = "recording_source";
export const DEFAULT_RECORDING_FIELD = "recording_url";
export const DEFAULT_RECORDING_REGION = "us-east-1";

export type RecordingSource = {
  /** Session metadata field holding the video's S3 URL. */
  field: string;
  bucket: string;
  region: string;
  access_key_id: string;
  secret_access_key: string;
};

/** What the settings page may see: everything except the secret. */
export type RecordingSourceView = Omit<RecordingSource, "secret_access_key"> & { has_secret: boolean };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function parseRecordingSource(value: unknown): RecordingSource {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    field: str(v.field) || DEFAULT_RECORDING_FIELD,
    bucket: str(v.bucket),
    region: str(v.region) || DEFAULT_RECORDING_REGION,
    access_key_id: str(v.access_key_id),
    secret_access_key: str(v.secret_access_key),
  };
}

export const recordingSourceView = ({ secret_access_key, ...rest }: RecordingSource): RecordingSourceView => ({
  ...rest,
  has_secret: !!secret_access_key,
});

/** Ready to sign links: a bucket and both credentials. */
export const isRecordingSourceReady = (s: RecordingSource) => !!(s.bucket && s.access_key_id && s.secret_access_key);

const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const FIELD = /^[A-Za-z0-9_.-]{1,64}$/;

/** The value to store from the settings form; a blank secret keeps the saved one. Error message on bad input. */
export function prepareRecordingSource(input: unknown, saved: RecordingSource): { ok: true; value: RecordingSource } | { ok: false; error: string } {
  const next = parseRecordingSource(input);
  if (!next.secret_access_key) next.secret_access_key = saved.secret_access_key;
  // Cleared bucket: recordings off. Credentials go with it.
  if (!next.bucket) return { ok: true, value: { ...next, access_key_id: "", secret_access_key: "" } };
  if (!BUCKET.test(next.bucket)) return { ok: false, error: "That isn't a valid S3 bucket name." };
  if (!REGION.test(next.region)) return { ok: false, error: "Region looks like us-east-1." };
  if (!FIELD.test(next.field)) return { ok: false, error: "Metadata field may use letters, digits, _ . - (up to 64)." };
  if (!next.access_key_id || !next.secret_access_key) return { ok: false, error: "Add an access key ID and secret for the bucket." };
  return { ok: true, value: next };
}
