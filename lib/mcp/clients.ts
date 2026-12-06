import { mcpConfig } from "./config";

// How to connect each MCP client to Argus. Everything is derived from the
// server's name and URL, so a new deployment URL needs no edits here.

export type ClientGuide = {
  id: string;
  label: string;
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
      steps: [
        "In Claude (web or desktop), open `Settings → Connectors` and choose `Add custom connector`.",
        `Name it \`${title}\` and paste the server URL.`,
        `Click \`Connect\`, sign in to ${title} and approve access.`,
        "On Team and Enterprise plans an owner adds the connector once under `Admin settings → Connectors`; everyone then connects with their own account.",
      ],
    },
    {
      id: "claude-code",
      label: "Claude Code",
      steps: [
        "Add the server from your terminal.",
        `In Claude Code, run \`/mcp\`, pick \`${name}\` and choose \`Authenticate\`. Your browser opens to sign in.`,
      ],
      snippet: { caption: "Terminal", code: `claude mcp add --transport http ${name} ${url}` },
    },
    {
      id: "cursor",
      label: "Cursor",
      install: {
        label: "Add to Cursor",
        href: `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(name)}&config=${encodeURIComponent(b64(JSON.stringify({ url })))}`,
      },
      steps: [
        "Use the button, or add the server to `~/.cursor/mcp.json` yourself.",
        `In \`Cursor Settings → MCP\`, click \`Needs login\` next to \`${name}\` and sign in.`,
      ],
      snippet: { caption: "~/.cursor/mcp.json", code: json({ mcpServers: { [name]: { url } } }) },
    },
    {
      id: "vscode",
      label: "VS Code",
      install: {
        label: "Install in VS Code",
        href: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, type: "http", url }))}`,
      },
      steps: [
        "Use the button, or add the server to `.vscode/mcp.json` in your workspace.",
        `Start the server from the MCP view and sign in to ${title} when prompted.`,
      ],
      snippet: { caption: ".vscode/mcp.json", code: json({ servers: { [name]: { type: "http", url } } }) },
    },
    {
      id: "other",
      label: "Other",
      steps: [
        "Any client that supports remote MCP servers over Streamable HTTP with OAuth works. Give it the server URL; it finds the sign-in page by itself.",
        "For scripts and CI without a browser, create an API key under `Integrations` and send it as `Authorization: Bearer argus_…`.",
      ],
      snippet: { caption: "Generic config", code: json({ mcpServers: { [name]: { type: "http", url } } }) },
    },
  ];
}
