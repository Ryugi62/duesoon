#!/bin/sh
# Deploy to production and point the public name at it.
set -e
cd "$(dirname "$0")/.."
URL=$(vercel deploy --prod --yes 2>/dev/null | python3 -c "import sys,json;print(json.load(sys.stdin)['deployment']['url'])")
vercel alias set "$URL" duesoon-radar.vercel.app
