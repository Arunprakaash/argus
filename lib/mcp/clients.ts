import { mcpConfig } from "./config";

// How to connect each MCP client to Argus. Everything is derived from the
// server's name and URL, so a new deployment URL needs no edits here.

export type ClientGuide = {
  id: "claude" | "claude-code" | "cursor" | "vscode" | "other";
  label: string;
  /** Where it runs, shown under the name. */
  kind: string;
  /** Ordered steps; text in `backticks` renders as code. */
  steps: string[];
  /** One-click install, when the client has a URL handler for it. */
  install?: { label: string; href: string };
  snippet?: { caption: string; code: string };
};

const json = (v: unknown) => JSON.stringify(v, null, 2);
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

export function clientGuides(): ClientGuide[] {
  const name = mcpConfig.name;
  const title = mcpConfig.title;
  const url = mcpConfig.serverUrl().toString();

  return [
    {
      id: "claude",
      label: "Claude",
      kind: "Web & desktop",
      steps: [
        "`Settings → Connectors → Add custom connector`",
        `Name \`${title}\`, paste the server URL`,
        `\`Connect\`, then sign in to ${title}`,
      ],
    },
    {
      id: "claude-code",
      label: "Claude Code",
      kind: "Terminal",
      steps: ["Run the command below", `In Claude Code: \`/mcp\` → \`${name}\` → \`Authenticate\``],
      snippet: { caption: "Terminal", code: `claude mcp add --transport http ${name} ${url}` },
    },
    {
      id: "cursor",
      label: "Cursor",
      kind: "Editor",
      install: {
        label: "Add to Cursor",
        href: `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(b64(JSON.stringify({ url })))}`,
      },
      steps: ["Click Add to Cursor, or paste the config", `\`Settings → MCP\` → \`Needs login\` next to \`${name}\``],
      snippet: { caption: "~/.cursor/mcp.json", code: json({ mcpServers: { [name]: { url } } }) },
    },
    {
      id: "vscode",
      label: "VS Code",
      kind: "Editor",
      install: {
        label: "Install in VS Code",
        href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url }))}`,
      },
      steps: ["Click Install, or paste the config", `Start \`${name}\` in the MCP view and sign in`],
      snippet: { caption: ".vscode/mcp.json", code: json({ servers: { [name]: { type: "http", url } } }) },
    },
    {
      id: "other",
      label: "Other",
      kind: "Any MCP client",
      steps: ["Add a remote (Streamable HTTP) server with the URL", "It finds the sign-in page by itself"],
      snippet: { caption: "Config", code: json({ mcpServers: { [name]: { type: "http", url } } }) },
    },
  ];
}
