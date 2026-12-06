#!/usr/bin/env bash
# Deploy the `analyze` and `purge` Edge Functions + set secrets via the Supabase Management API.
# Works with sbp_v0_ tokens that the CLI's local format check rejects.
# Usage: SUPABASE_ACCESS_TOKEN=sbp_... [SKIP_SECRETS=1] bash scripts/deploy-via-api.sh [analyze] [purge]
set -euo pipefail

REF="nvtthdxgguceecoojjhh"
API="https://api.supabase.com/v1/projects/${REF}"
cd "$(dirname "$0")/.."

TOK="${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN}"

# SKIP_SECRETS=1 deploys code only and leaves the remote secrets untouched.
if [ -z "${SKIP_SECRETS:-}" ]; then
# Push every analysis secret that is set in .env.local (blank ones are skipped,
# so a missing local value never overwrites a working remote one).
PAYLOAD=$(node -e '
const fs = require("fs");
const env = Object.fromEntries(fs.readFileSync(".env.local", "utf8").split("\n")
  .filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["\x27]|["\x27]$/g, "")]; }));
const names = ["LLM_API_KEY", "LLM_BASE_URL", "ANALYSIS_MODEL", "ANALYSIS_MODEL_HARD", "ANALYSIS_BATCH", "OPENAI_API_KEY", "RETENTION_DAYS"];
const out = names.filter((n) => env[n]).map((n) => ({ name: n, value: env[n] }));
// purge: the pg_cron job authenticates with the project secret key
if (env.SUPABASE_SERVICE_ROLE_KEY) out.push({ name: "CRON_SECRET", value: env.SUPABASE_SERVICE_ROLE_KEY });
console.log(JSON.stringify(out));
')
echo "==> Setting function secrets"
SECRET_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API}/secrets" \
  -H "Authorization: Bearer ${TOK}" -H "Content-Type: application/json" -d "$PAYLOAD")
[ "$SECRET_CODE" = "200" ] || [ "$SECRET_CODE" = "201" ] || { echo "secrets POST failed: HTTP $SECRET_CODE"; exit 1; }
echo " ...secrets set (HTTP $SECRET_CODE)"
fi

deploy() {
  local slug="$1"
  echo "==> Deploying ${slug} function (server-side bundle)"
  # Upload the function's files plus supabase/functions/_shared (code shared with
  # the app, e.g. agent-profile.ts), each under its path relative to supabase/functions.
  local parts=()
  while IFS= read -r f; do
    parts+=(-F "file=@supabase/functions/${f};type=application/typescript;filename=${f}")
  done < <(cd supabase/functions && find "$slug" _shared -name '*.ts' ! -name '*.test.ts' 2>/dev/null | sort)
  curl -sf -X POST "${API}/functions/deploy?slug=${slug}" \
    -H "Authorization: Bearer ${TOK}" \
    -F "metadata={\"entrypoint_path\":\"${slug}/index.ts\",\"name\":\"${slug}\",\"verify_jwt\":false};type=application/json" \
    "${parts[@]}" \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(" ...deployed:",j.slug||j.id||JSON.stringify(j).slice(0,200),"v"+(j.version??"?"))}catch{console.log(s.slice(0,300))}})'
}

# Both run verify_jwt=false: pg_cron calls them with the sb_secret_… key, which
# is not a JWT. `purge` checks the bearer against CRON_SECRET itself.
for slug in "${@:-analyze purge}"; do
  for s in $slug; do deploy "$s"; done
done
