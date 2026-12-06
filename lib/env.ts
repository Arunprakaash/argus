// Centralized environment access. Throws early if a required server var is missing.

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

/** Public origin of this deployment: ARGUS_APP_URL, else Vercel's production host. */
function appUrl(): string {
  const explicit = process.env.ARGUS_APP_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel}`;
  throw new Error("Missing required env var: ARGUS_APP_URL");
}

export const env = {
  appUrl,
  supabaseUrl: () => required("SUPABASE_URL"),
  supabaseServiceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),

  /** Deployment-wide ingest key (optional; workspace API keys with ingest:write also work). */
  ingestApiKey: () => optional("INGEST_API_KEY"),

  livekitUrl: () => required("LIVEKIT_URL"),
  livekitApiKey: () => required("LIVEKIT_API_KEY"),
  livekitApiSecret: () => required("LIVEKIT_API_SECRET"),

  // Supabase Storage S3-compatible endpoint (egress target)
  s3Endpoint: () => required("SUPABASE_S3_ENDPOINT"),
  s3Region: () => optional("SUPABASE_S3_REGION", "us-east-1"),
  s3AccessKey: () => required("SUPABASE_S3_ACCESS_KEY"),
  s3SecretKey: () => required("SUPABASE_S3_SECRET_KEY"),
  recordingsBucket: () => optional("RECORDINGS_BUCKET", "recordings"),

  // Interview platform video (AWS S3) — presigned playback from sessions.metadata
  interviewS3Bucket: () => optional("INTERVIEW_S3_BUCKET", ""),
  interviewS3Region: () => optional("INTERVIEW_S3_REGION", "us-east-1"),
  awsAccessKeyId: () => optional("AWS_ACCESS_KEY_ID", ""),
  awsSecretAccessKey: () => optional("AWS_SECRET_ACCESS_KEY", ""),

  openaiApiKey: () => required("OPENAI_API_KEY"),

  /** Where LiveKit publishes its price list (their docs MCP server). */
  livekitPricingUrl: () => optional("LIVEKIT_PRICING_URL", "https://docs.livekit.io/mcp/"),
};

/** Positive integer env var with a default; invalid values fall back. */
export function intEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
