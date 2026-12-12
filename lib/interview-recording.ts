import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { isRecordingSourceReady } from "./recording-source";
import { getRecordingSource } from "./settings";
import type { WorkspaceId } from "./tenancy";

const PRESIGN_EXPIRES_SEC = 600;

export type ParsedS3Object = { bucket: string; key: string; region: string };

/** The video URL from session metadata, under the workspace's configured field. */
export function extractRecordingUrl(metadata: unknown, field: string): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const v = (metadata as Record<string, unknown>)[field];
  if (typeof v !== "string" || !v.trim()) return null;
  return v.trim();
}

/** Parse virtual-hosted-style S3 URL: bucket.s3.region.amazonaws.com/key */
export function parseS3HttpUrl(url: string, defaultRegion: string): ParsedS3Object | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  const hostMatch = parsed.hostname.match(/^([^.]+)\.s3(?:\.([a-z0-9-]+))?\.amazonaws\.com$/i);
  if (!hostMatch) return null;

  const bucket = hostMatch[1];
  const region = hostMatch[2] || defaultRegion;
  const key = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!key) return null;

  return { bucket, key, region };
}

/** How the browser should treat the file: play it, or save it as `downloadAs` (quotes and line breaks removed). */
export function contentDisposition(downloadAs?: string): string {
  return downloadAs ? `attachment; filename="${downloadAs.replace(/["\\\r\n]/g, "")}"` : "inline";
}

/**
 * A time-limited link to a session's recording, signed with the workspace's own
 * bucket credentials. With `downloadAs`, the link makes
 * the browser save the file under that name instead of playing it.
 */
export async function signInterviewRecording(
  ws: WorkspaceId,
  metadata: unknown,
  opts: { downloadAs?: string } = {},
): Promise<{ url: string; expiresInSec: number }> {
  const source = await getRecordingSource(ws);
  if (!isRecordingSourceReady(source)) throw new RecordingNotFoundError();
  const rawUrl = extractRecordingUrl(metadata, source.field);
  if (!rawUrl) throw new RecordingNotFoundError();

  const parsed = parseS3HttpUrl(rawUrl, source.region);
  if (!parsed) throw new Error("Invalid recording URL in session metadata");
  // Only the workspace's own bucket is signed with its credentials.
  if (parsed.bucket !== source.bucket) throw new RecordingBucketMismatchError();

  const client = new S3Client({
    region: parsed.region,
    credentials: { accessKeyId: source.access_key_id, secretAccessKey: source.secret_access_key },
  });

  const url = await getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: parsed.bucket,
      Key: parsed.key,
      ResponseContentType: "video/mp4",
      ResponseContentDisposition: contentDisposition(opts.downloadAs),
      ResponseCacheControl: `public, max-age=${PRESIGN_EXPIRES_SEC}, immutable`,
    }),
    { expiresIn: PRESIGN_EXPIRES_SEC },
  );

  return { url, expiresInSec: PRESIGN_EXPIRES_SEC };
}

export class RecordingBucketMismatchError extends Error {
  constructor() {
    super("recording is not in this workspace's recording bucket");
    this.name = "RecordingBucketMismatchError";
  }
}

export class RecordingNotFoundError extends Error {
  constructor() {
    super("no recording for this session");
    this.name = "RecordingNotFoundError";
  }
}
