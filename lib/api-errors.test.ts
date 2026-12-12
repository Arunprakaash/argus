import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonBody, SERVER_ERROR_MESSAGE, serverError } from "./api-errors";

afterEach(() => vi.restoreAllMocks());

describe("serverError", () => {
  it("answers 500 with a safe message and logs the real error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = serverError("GET things", { message: 'relation "secret_table" does not exist', code: "42P01" });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: SERVER_ERROR_MESSAGE });
    expect(log).toHaveBeenCalledWith("GET things:", 'relation "secret_table" does not exist');
  });

  it("uses the message it's given", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = serverError("POST note", new Error("duplicate key"), "Couldn't save the note.");
    expect(await res.json()).toEqual({ error: "Couldn't save the note." });
  });
});

describe("jsonBody", () => {
  const request = (body?: string) => new Request("https://argus.test/api", { method: "POST", body });

  it("returns the JSON object", async () => {
    expect(await jsonBody(request('{"key":"value"}'))).toEqual({ key: "value" });
  });

  it.each([
    ["no body", undefined],
    ["broken JSON", "{not json"],
    ["an array", "[1,2]"],
    ["a string", '"text"'],
    ["null", "null"],
  ])("returns {} for %s", async (_label, body) => {
    expect(await jsonBody(request(body))).toEqual({});
  });
});
