#!/usr/bin/env bash
# Header/MIME/health smoke test for a running PDS image or deployment.
# Usage: deploy/scripts/smoke-test.sh <base-url>   e.g. http://127.0.0.1:8080 or https://pds.sotnykov.com
# Optional: EXPECT_VERSION=0.2.0-rc.4 also checks <meta name="pds-version"> in index.html.
# Read-only: GET/HEAD requests for static files only; never sends documents.
set -euo pipefail
BASE="${1:?base url}"
fail=0
pass() { printf 'PASS  %s\n' "$1"; }
bad()  { printf 'FAIL  %s\n' "$1"; fail=1; }
hdr()  { curl -fsS -o /dev/null -D - "$BASE$1" | tr -d '\r'; }
check_header() { # path header regex
  if hdr "$1" | grep -qiE "^$2: $3"; then pass "$1 $2"; else bad "$1 $2 (want /$3/)"; fi
}

code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/"); [ "$code" = 200 ] && pass "/ 200" || bad "/ status $code"
check_header / content-type 'text/html'
check_header / content-security-policy ".*frame-ancestors 'none'"
check_header / content-security-policy ".*connect-src 'self'"
check_header / x-content-type-options nosniff
check_header / x-frame-options DENY
check_header / referrer-policy no-referrer
check_header / permissions-policy '.*camera=\(\)'
check_header / cross-origin-opener-policy same-origin
if hdr / | grep -qi '^server: nginx/'; then bad "server version disclosed"; else pass "no server version"; fi

js=$(curl -fsS "$BASE/" | grep -oE '/assets/[^"]+\.js' | head -1)
check_header "$js" content-type 'application/javascript'
wasm=$(curl -fsS "$BASE/vendor/tesseract-core/" -o /dev/null -w '%{http_code}' || true)
[ "$wasm" = 404 ] || [ "$wasm" = 403 ] && pass "no directory listing (/vendor/tesseract-core/ -> $wasm)" || bad "directory listing status $wasm"
WASM=${PDS_WASM_PATH:-/vendor/zxing/zxing_reader.wasm}
TD=${PDS_TRAINEDDATA_PATH:-/vendor/tessdata/eng.traineddata.gz}
check_header "$WASM" content-type 'application/wasm'
check_header "$TD" content-type 'application/gzip'
if curl -fsS -o /dev/null -D - -H 'Accept-Encoding: gzip' "$BASE$TD" | tr -d '\r' | grep -qi '^content-encoding:'; then bad "traineddata must not carry Content-Encoding"; else pass "traineddata without Content-Encoding"; fi
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST --data 'x' "$BASE/"); [ "$code" = 403 ] || [ "$code" = 405 ] && pass "POST refused ($code)" || bad "POST status $code"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/.env"); [ "$code" = 403 ] || [ "$code" = 404 ] && pass "dotfile refused ($code)" || bad "dotfile status $code"
if [ -n "${EXPECT_VERSION:-}" ]; then
  v=$(curl -fsS "$BASE/" | grep -oE '<meta name="pds-version" content="[^"]+"' | cut -d'"' -f4 || true)
  [ "$v" = "$EXPECT_VERSION" ] && pass "app version $v" || bad "app version '$v' (expected $EXPECT_VERSION)"
fi
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/assets/does-not-exist.js"); [ "$code" = 404 ] && pass "missing asset 404 (no SPA fallback)" || bad "missing asset status $code"
exit $fail
