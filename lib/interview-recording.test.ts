import { describe, expect, it } from "vitest";
import { contentDisposition, extractRecordingUrl, parseS3HttpUrl } from "./interview-recording";

describe("contentDisposition", () => {
  it("plays inline by default", () => {
    expect(contentDisposition()).toBe("inline");
  });

  it("saves the file under the given name", () => {
    expect(contentDisposition("recording-123.mp4")).toBe('attachment; filename="recording-123.mp4"');
  });

  it("strips characters that would break the header", () => {
    expect(contentDisposition('a"b\\c\r\nd.mp4')).toBe('attachment; filename="abcd.mp4"');
  });
});

describe("extractRecordingUrl", () => {
  it("reads the configured metadata field", () => {
    expect(extractRecordingUrl({ video: "  https://x/y.mp4 " }, "video")).toBe("https://x/y.mp4");
  });

  it.each([null, "text", {}, { video: "" }, { video: 5 }])("returns null for %j", (metadata) => {
    expect(extractRecordingUrl(metadata, "video")).toBeNull();
  });
});

describe("parseS3HttpUrl", () => {
  it("reads bucket, region and key", () => {
    expect(parseS3HttpUrl("https://calls.s3.eu-west-1.amazonaws.com/2026/a%20b.mp4", "us-east-1")).toEqual({
      bucket: "calls", region: "eu-west-1", key: "2026/a b.mp4",
    });
  });

  it("falls back to the default region", () => {
    expect(parseS3HttpUrl("https://calls.s3.amazonaws.com/a.mp4", "us-east-1")).toMatchObject({ region: "us-east-1" });
  });

  it.each([
    "not a url",
    "ftp://calls.s3.amazonaws.com/a.mp4",
    "https://example.com/a.mp4",
    "https://calls.s3.amazonaws.com/",
  ])("rejects %s", (url) => {
    expect(parseS3HttpUrl(url, "us-east-1")).toBeNull();
  });
});
