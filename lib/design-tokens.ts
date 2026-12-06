// Catalogue of the colour tokens in app/globals.css, for the /design reference
// page. Names and roles only: the values live in the CSS (single source).

export type Token = { name: string; use: string; kind?: "fill" | "text" | "line" };
export type TokenGroup = { title: string; note: string; tokens: Token[] };

export const TOKEN_GROUPS: TokenGroup[] = [
  {
    title: "Surfaces",
    note: "Back to front. Chrome is the deepest shade in dark mode, cards lift off the canvas.",
    tokens: [
      { name: "sidebar", use: "App chrome: sidebar, notes rail" },
      { name: "bg", use: "Page canvas, topbar" },
      { name: "surface", use: "Cards, tables, inputs" },
      { name: "raised", use: "Popovers, menus, dialogs, sheets" },
      { name: "panel", use: "Quiet fill: table header, row hover, footers" },
      { name: "panel-2", use: "Hover and selected fill" },
    ],
  },
  {
    title: "Lines and text",
    note: "Body text is at least 10:1 on every surface; muted at least 4.5:1.",
    tokens: [
      { name: "border", use: "Dividers, card edges", kind: "line" },
      { name: "border-strong", use: "Controls, emphasised edges", kind: "line" },
      { name: "text", use: "Body and headings", kind: "text" },
      { name: "muted", use: "Secondary text, labels", kind: "text" },
      { name: "muted-2", use: "Icons, placeholders, separators", kind: "text" },
    ],
  },
  {
    title: "Primary",
    note: "The brand teal. Main actions, selection, links, progress.",
    tokens: [
      { name: "primary", use: "Primary button, switch on, progress" },
      { name: "primary-hover", use: "Primary button hover" },
      { name: "on-primary", use: "Text on a primary fill", kind: "text" },
      { name: "brand", use: "Brand panel on sign-in pages" },
      { name: "on-brand", use: "Text on the brand panel", kind: "text" },
      { name: "on-brand-muted", use: "Secondary text on the brand panel", kind: "text" },
    ],
  },
  {
    title: "Secondary",
    note: "Neutral controls: default buttons, selects.",
    tokens: [
      { name: "secondary", use: "Default button, select" },
      { name: "secondary-hover", use: "Default button hover" },
      { name: "on-secondary", use: "Text on a secondary fill", kind: "text" },
    ],
  },
  {
    title: "Accent",
    note: "Mint. Only for things that ask for attention: unread, live, mentions, focus.",
    tokens: [
      { name: "accent", use: "Unread dot, live pulse, counts" },
      { name: "accent-ink", use: "Accent text: @mentions, live label", kind: "text" },
      { name: "accent-tint", use: "Highlight behind your own mention, focused note" },
      { name: "on-accent", use: "Text on an accent fill", kind: "text" },
      { name: "focus", use: "Keyboard focus ring, focused input edge", kind: "line" },
    ],
  },
  {
    title: "Status",
    note: "Reserved for state. Always paired with a label or icon, never colour alone.",
    tokens: ["success", "warning", "danger", "info"].flatMap((s) => [
      { name: s, use: `${s[0].toUpperCase()}${s.slice(1)}: marks, strips` },
      { name: `${s}-ink`, use: "Text", kind: "text" as const },
      { name: `${s}-tint`, use: "Background" },
    ]),
  },
];

/** Raw ramps (layer 1). Components never use these directly. */
export const RAMPS: { name: string; use: string; steps: number[] }[] = [
  { name: "ink", use: "Neutral: sage in the light steps, teal in the dark. ink-925 is the canvas.", steps: [0, 25, 50, 100, 150, 200, 300, 400, 500, 600, 700, 750, 800, 850, 875, 900, 925, 950, 975] },
  { name: "teal", use: "Brand. teal-800 is the brand ink #1a3940.", steps: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] },
  { name: "mint", use: "Accent.", steps: [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] },
];
