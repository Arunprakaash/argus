// Migration runner that remembers what it applied.
//
// Applied versions are recorded in supabase_migrations.schema_migrations, the
// table the Supabase CLI uses, so `supabase migration list` agrees with it.
// Each pending file runs in its own transaction together with its record, so a
// failed migration leaves nothing half-applied and isn't recorded.
//
//   node scripts/apply-migrations.mjs                 list applied and pending (read-only)
//   node scripts/apply-migrations.mjs --apply         apply the pending files in order
//   node scripts/apply-migrations.mjs --mark 0034     record every file up to 0034 as applied
//                                                     without running it (for ones run by hand)
//
// Connection: DATABASE_URL (Postgres), or SUPABASE_ACCESS_TOKEN for the
// Management API with the project taken from SUPABASE_PROJECT_REF or the
// SUPABASE_URL in the environment / .env.local.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = join(root, "supabase", "migrations");
const FILE_RE = /^(\d+)_(.+)\.sql$/;
// Files that still need a value filled in by hand can't be run as they are.
const PLACEHOLDER_RE = /<(PROJECT_REF|SERVICE_ROLE_KEY)>/;

const HISTORY_DDL = `
  create schema if not exists supabase_migrations;
  create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`;

function envValue(name) {
  if (process.env[name]) return process.env[name];
  const file = join(root, ".env.local");
  if (!existsSync(file)) return undefined;
  const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${name}=`));
  return line?.slice(name.length + 1).replace(/^["']|["']$/g, "");
}

/** Run SQL (one or more statements) and return the last statement's rows. */
async function connect() {
  const url = process.env.DATABASE_URL;
  if (url) {
    const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    await client.connect();
    return {
      query: async (sql) => {
        const res = await client.query(sql);
        return (Array.isArray(res) ? res.at(-1) : res).rows;
      },
      close: () => client.end(),
    };
  }

  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = envValue("SUPABASE_PROJECT_REF") ?? envValue("SUPABASE_URL")?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
  if (!token || !ref) throw new Error("Set DATABASE_URL, or SUPABASE_ACCESS_TOKEN with SUPABASE_PROJECT_REF / SUPABASE_URL.");
  return {
    query: async (sql) => {
      const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: sql }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.message ?? `HTTP ${res.status}`);
      return body;
    },
    close: async () => {},
  };
}

const literal = (s) => `'${s.replaceAll("'", "''")}'`;
const record = (m) => `insert into supabase_migrations.schema_migrations (version, name) values (${literal(m.version)}, ${literal(m.name)});`;

function migrationFiles() {
  return readdirSync(migrationsDir)
    .map((file) => ({ file, match: FILE_RE.exec(file) }))
    .filter((f) => f.match)
    .map(({ file, match }) => ({ file, version: match[1], name: match[2] }))
    .sort((a, b) => a.version.localeCompare(b.version));
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const markAt = args.includes("--mark") ? args[args.indexOf("--mark") + 1] : null;
  if (args.includes("--mark") && !markAt) throw new Error("--mark needs a version, e.g. --mark 0034");

  const db = await connect();
  try {
    await db.query(HISTORY_DDL);
    const applied = new Set((await db.query("select version from supabase_migrations.schema_migrations")).map((r) => r.version));
    const files = migrationFiles();
    const pending = files.filter((m) => !applied.has(m.version));

    if (markAt) {
      if (!files.some((m) => m.version === markAt)) throw new Error(`No migration ${markAt}.`);
      const marked = pending.filter((m) => m.version <= markAt);
      if (marked.length) await db.query(`begin; ${marked.map(record).join("\n")} commit;`);
      console.log(`Recorded ${marked.length} migration(s) as applied, up to ${markAt}.`);
      return;
    }

    console.log(`${files.length - pending.length} applied, ${pending.length} pending.`);
    for (const m of pending) {
      if (!apply) { console.log(`  pending  ${m.file}`); continue; }
      const sql = readFileSync(join(migrationsDir, m.file), "utf8");
      if (PLACEHOLDER_RE.test(sql)) {
        throw new Error(`${m.file} has placeholders: fill them in and run it by hand, then --mark ${m.version}.`);
      }
      process.stdout.write(`  apply    ${m.file} ... `);
      await db.query(`begin;\n${sql}\n;\n${record(m)}\ncommit;`);
      console.log("ok");
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(`\nMigration failed: ${err.message}`);
  process.exitCode = 1;
});
