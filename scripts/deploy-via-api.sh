#!/usr/bin/env bash
# Deploy the `analyze` Edge Function + set secrets via the Supabase Management API.
# Works with sbp_v0_ tokens that the CLI's local format check rejects.
# Usage: SUPABASE_ACCESS_TOKEN=sbp_... bash scripts/deploy-via-api.sh
set -euo pipefail

REF="nvtthdxgguceecoojjhh"
API="https://api.supabase.com/v1/projects/${REF}"
cd "$(dirname "$0")/.."

TOK="${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN}"

# Push every analysis secret that is set in .env.local (blank ones are skipped,
# so a missing local value never overwrites a working remote one).
PAYLOAD=$(node -e '
const fs = require("fs");
const env = Object.fromEntries(fs.readFileSync(".env.local", "utf8").split("\n")
  .filter((l) => /^[A-Z_]+=/.test(l))
  .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).replace(/^["\x27]|["\x27]$/g, "")]; }));
const names = ["LLM_API_KEY", "LLM_BASE_URL", "ANALYSIS_MODEL", "ANALYSIS_MODEL_HARD", "ANALYSIS_BATCH", "OPENAI_API_KEY"];
console.log(JSON.stringify(names.filter((n) => env[n]).map((n) => ({ name: n, value: env[n] }))));
')
echo "==> Setting function secrets"
SECRET_CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST "${API}/secrets" \
  -H "Authorization: Bearer ${TOK}" -H "Content-Type: application/json" -d "$PAYLOAD")
[ "$SECRET_CODE" = "200" ] || [ "$SECRET_CODE" = "201" ] || { echo "secrets POST failed: HTTP $SECRET_CODE"; exit 1; }
echo " ...secrets set (HTTP $SECRET_CODE)"

echo "==> Deploying analyze function (server-side bundle)"
curl -sf -X POST "${API}/functions/deploy?slug=analyze" \
  -H "Authorization: Bearer ${TOK}" \
  -F 'metadata={"entrypoint_path":"index.ts","name":"analyze","verify_jwt":false};type=application/json' \
  -F 'file=@supabase/functions/analyze/index.ts;type=application/typescript;filename=index.ts' \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(" ...deployed:",j.slug||j.id||JSON.stringify(j).slice(0,200))}catch{console.log(s.slice(0,300))}})'

echo "==> Function URL: https://${REF}.functions.supabase.co/analyze"
