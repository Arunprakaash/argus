import ArgusMark from "./ArgusMark";

// The sign-in pages' illustration: a live interview between a candidate and
// the agent, with Argus on the corner noting a reply time and a flag.
// Colours come from the .auth-ill rules in app/globals.css.

/** One speaker's turn as a row of rounded bars between x0 and x1. */
function turnBars(x0: number, x1: number, seed: number, max = 14) {
  const PITCH = 6;
  const n = Math.floor((x1 - x0) / PITCH);
  let s = seed;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  return Array.from({ length: n }, (_, i) => {
    const h = Math.max(3, max * Math.sin((Math.PI * (i + 0.5)) / n) * (0.4 + 0.6 * rnd()));
    return { x: x0 + i * PITCH, h };
  });
}

const WAVE_Y = 240;
/** Who speaks when, along the bottom of the call window. */
const TURNS = [
  { who: "candidate", x0: 48, x1: 110, seed: 3 },
  { who: "agent", x0: 122, x1: 206, seed: 7 },
  { who: "candidate", x0: 218, x1: 266, seed: 11 },
  { who: "agent", x0: 278, x1: 344, seed: 5 },
].map((t) => ({ ...t, bars: turnBars(t.x0, t.x1, t.seed) }));

export default function AuthIllustration() {
  return (
    <svg
      className="auth-ill"
      viewBox="0 0 440 340"
      role="img"
      aria-label="A live interview between a candidate and the AI agent. Argus notes a reply in 1.2 seconds and flags a skipped question."
    >
      <defs>
        <filter id="auth-ill-shadow" x="-20%" y="-20%" width="140%" height="160%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#000" floodOpacity=".28" />
        </filter>
        <clipPath id="auth-ill-left"><rect x="46" y="92" width="145" height="118" rx="10" /></clipPath>
        <clipPath id="auth-ill-right"><rect x="199" y="92" width="145" height="118" rx="10" /></clipPath>
      </defs>

      {/* Argus's dashed lines down to what it noticed */}
      <path className="link" d="M378 76C420 130 418 246 372 286" />
      <path className="link" d="M104 254V286" />

      {/* The call window */}
      <rect className="window" x="30" y="52" width="330" height="222" rx="16" filter="url(#auth-ill-shadow)" />
      {[50, 64, 78].map((cx) => <circle key={cx} className="chrome" cx={cx} cy="72" r="4.5" />)}
      <rect className="chrome-bar" x="96" y="68" width="74" height="7" rx="3.5" />

      {/* Candidate */}
      <rect className="tile-candidate" x="46" y="92" width="145" height="118" rx="10" />
      <g clipPath="url(#auth-ill-left)">
        <path className="person-body" d="M78 212C78 180 97 164 118.5 164C140 164 159 180 159 212Z" />
        <circle className="person-head" cx="118.5" cy="134" r="20" />
      </g>

      {/* Agent */}
      <rect className="tile-agent" x="199" y="92" width="145" height="118" rx="10" />
      <g clipPath="url(#auth-ill-right)">
        <rect className="bot-body" x="234" y="170" width="75" height="60" rx="18" />
        <line className="bot-antenna" x1="271.5" y1="106" x2="271.5" y2="118" />
        <circle className="bot-light" cx="271.5" cy="103" r="5" />
        <rect className="bot-head" x="243" y="117" width="57" height="45" rx="14" />
        <circle className="bot-eye" cx="260" cy="138" r="4.5" />
        <circle className="bot-eye" cx="283" cy="138" r="4.5" />
        <path className="bot-mouth" d="M264 150h15" />
      </g>

      {/* Who spoke when */}
      {TURNS.map((t) =>
        t.bars.map((b) => (
          <rect key={`${t.x0}-${b.x}`} className={`wave-${t.who}`} x={b.x} y={WAVE_Y - b.h / 2} width="3" height={b.h} rx="1.5" />
        )),
      )}

      {/* Argus on the corner */}
      <circle className="badge-halo" cx="360" cy="52" r="38" />
      <circle className="badge" cx="360" cy="52" r="28" filter="url(#auth-ill-shadow)" />
      <g className="badge-mark" transform="translate(344 42)"><ArgusMark width={32} /></g>

      {/* What it noticed */}
      <rect className="chip" x="44" y="286" width="122" height="34" rx="17" filter="url(#auth-ill-shadow)" />
      <circle className="chip-ok" cx="63" cy="303" r="11" />
      <g className="chip-ok-icon" transform="translate(63 303)"><circle r="6" /><path d="M0-3v3l2 1.5" /></g>
      <text className="chip-text" x="81" y="307.5">Reply in 1.2s</text>

      <rect className="chip" x="222" y="286" width="160" height="34" rx="17" filter="url(#auth-ill-shadow)" />
      <circle className="chip-flag" cx="241" cy="303" r="11" />
      <path className="chip-flag-icon" transform="translate(237 296.5)" d="M1 13V1M1 1h8l-1.6 3L9 7H1" />
      <text className="chip-text" x="259" y="307.5">Skipped a question</text>
    </svg>
  );
}
