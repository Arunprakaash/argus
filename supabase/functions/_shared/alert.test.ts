// Alert format checks. Run: deno test supabase/functions/_shared/
import { alertSlack, alertSubject, alertText, clock, length, type Alert } from "./alert.ts";

const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};

const base: Alert = {
  name: "Nelly Ghaah",
  terms: { person: "candidate", conversation: "interview" },
  roomName: "room_1",
  status: "completed",
  durationSec: 1310,
  issues: null,
  coverage: null,
  notCompleted: null,
  proctoring: [345.92, 436.62, 440.69].map((atSec) => ({ type: "vision_multiple_faces", atSec })),
  dashboardUrl: "https://argus.test/s/1",
  livekitUrl: null,
};

Deno.test("times read as call offsets and lengths", () => {
  eq([clock(345.92), clock(3725), length(45), length(1310), length(3900)], ["5:46", "1:02:05", "45s", "21m 50s", "1h 05m"]);
});

Deno.test("proctoring flags group by type", () => {
  const text = alertText(base);
  if (!text.includes("Multiple faces, 3 times at 5:46, 7:17, 7:21 into the call")) throw new Error(text);
  eq(alertSubject(base), "Nelly Ghaah: 3 proctoring flags");
});

Deno.test("slack: no emoji, escapes mrkdwn, links the session", () => {
  const msg = alertSlack({ ...base, issues: [{ severity: "high", category: "x", evidence: "a <b> & c" }] });
  const json = JSON.stringify(msg);
  if (/\p{Extended_Pictographic}/u.test(json)) throw new Error("emoji in alert");
  if (!json.includes("a &lt;b&gt; &amp; c")) throw new Error("evidence not escaped");
  if (!json.includes("<https://argus.test/s/1|Open in Argus>")) throw new Error("no session link");
});

Deno.test("unknown name uses the profile's word", () => {
  eq(alertSubject({ ...base, name: null, proctoring: null, notCompleted: { reason: "left" } }), "Unknown candidate: not completed cleanly");
});
