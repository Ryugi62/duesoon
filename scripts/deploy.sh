#!/bin/sh
# Deploy to production and point the public name at it.
set -e
cd "$(dirname "$0")/.."
OUT=$(vercel deploy --prod --yes) || { echo "$OUT"; exit 1; }
URL=$(printf '%s' "$OUT" | python3 -c "import sys,json;print(json.load(sys.stdin).get('deployment',{}).get('url',''))")
[ -n "$URL" ] || { echo "Vercel answered without a deployment:"; echo "$OUT"; exit 1; }
vercel alias set "$URL" duesoon-radar.vercel.app
