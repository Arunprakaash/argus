// Outbound URL checks. Run: deno test supabase/functions/_shared/
import { isPublicAddress, outboundUrlProblem, type Resolve } from "./outbound.ts";

const eq = (a: unknown, b: unknown, what: string) => {
  if (a !== b) throw new Error(`${what}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const to = (...ips: string[]): Resolve => () => Promise.resolve(ips);
const nxdomain: Resolve = () => Promise.reject(new Error("not found"));
const noDns: Resolve = () => Promise.resolve(null);

Deno.test("public and private addresses", () => {
  for (const ip of ["8.8.8.8", "34.120.1.2", "2606:4700::1111", "::ffff:8.8.8.8"]) eq(isPublicAddress(ip), true, ip);
  for (const ip of [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::", "fd00::1", "fe80::1",
    "::ffff:127.0.0.1", "::ffff:169.254.169.254", "not-an-ip",
  ]) eq(isPublicAddress(ip), false, ip);
  eq(isPublicAddress("172.32.0.1"), true, "172.32 is outside 172.16/12");
});

Deno.test("urls", async () => {
  eq(await outboundUrlProblem("https://hooks.slack.com/services/x", to("34.1.2.3")), null, "public https");
  eq(await outboundUrlProblem("http://hooks.slack.com/x", to("34.1.2.3")), "The URL must start with https://.", "http");
  eq(await outboundUrlProblem("nonsense", to("34.1.2.3")), "Enter a full URL, starting with https://.", "garbage");
  eq(await outboundUrlProblem("https://u:p@example.com", to("34.1.2.3")), "The URL must not contain a username or password.", "creds");
  eq(await outboundUrlProblem("https://localhost/x", to("127.0.0.1")), "The URL must point to a public address.", "localhost");
  eq(await outboundUrlProblem("https://169.254.169.254/latest", to()), "The URL must point to a public address.", "metadata literal");
  eq(await outboundUrlProblem("https://[::1]/x", to()), "The URL must point to a public address.", "v6 loopback literal");
  eq(await outboundUrlProblem("https://inside.example.com", to("34.1.2.3", "10.0.0.5")), "The URL must point to a public address.", "any private answer");
  eq(await outboundUrlProblem("https://nope.example.com", nxdomain), "Couldn't find nope.example.com.", "nxdomain");
  eq(await outboundUrlProblem("https://example.com", noDns), null, "no resolver: url checks only");
  eq(await outboundUrlProblem("https://10.0.0.1", noDns), "The URL must point to a public address.", "no resolver still checks literals");
});
