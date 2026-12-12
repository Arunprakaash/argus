import { describe, expect, it } from "vitest";
import { parseRecordingSource, prepareRecordingSource, recordingSourceView, type RecordingSource } from "./recording-source";

const saved: RecordingSource = {
  field: "recording_url", bucket: "calls", region: "us-east-1", access_key_id: "AKIA_SAVED", secret_access_key: "saved-secret",
};

describe("prepareRecordingSource", () => {
  it("keeps the saved secret when the form leaves it blank", () => {
    const r = prepareRecordingSource({ ...saved, secret_access_key: "" }, saved);
    expect(r).toEqual({ ok: true, value: saved });
  });

  it("takes a new secret", () => {
    const r = prepareRecordingSource({ ...saved, secret_access_key: "new" }, saved);
    expect(r.ok && r.value.secret_access_key).toBe("new");
  });

  it("turns recordings off with the credentials when the bucket is cleared", () => {
    const r = prepareRecordingSource({ ...saved, bucket: "" }, saved);
    expect(r.ok && r.value).toMatchObject({ bucket: "", access_key_id: "", secret_access_key: "" });
  });

  it.each([
    [{ bucket: "Bad_Bucket" }, /bucket/],
    [{ region: "moon" }, /Region/],
    [{ field: "has space" }, /Metadata field/],
    [{ access_key_id: "" }, /access key/],
  ])("rejects %j", (change, message) => {
    const r = prepareRecordingSource({ ...saved, ...change }, saved);
    expect(r.ok ? null : r.error).toMatch(message);
  });

  it("needs a secret when none is saved", () => {
    const r = prepareRecordingSource({ ...saved, secret_access_key: "" }, { ...saved, secret_access_key: "" });
    expect(r.ok).toBe(false);
  });
});

describe("recordingSourceView", () => {
  it("never includes the secret", () => {
    const view = recordingSourceView(saved);
    expect(view).not.toHaveProperty("secret_access_key");
    expect(view.has_secret).toBe(true);
  });
});

describe("parseRecordingSource", () => {
  it("fills defaults for a missing value", () => {
    expect(parseRecordingSource(undefined)).toMatchObject({ field: "recording_url", region: "us-east-1", bucket: "" });
  });
});
