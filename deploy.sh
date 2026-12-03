#!/usr/bin/env bash
set -Eeuo pipefail

APP="${FLEX_DEPLOY_APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
REMOTE="${FLEX_DEPLOY_REMOTE:-origin}"
BRANCH="${FLEX_DEPLOY_BRANCH:-main}"
APP_PM2="${FLEX_DEPLOY_PM2_NAME:-flex-pdf}"
HEALTH_URL="${FLEX_DEPLOY_HEALTH_URL:-http://127.0.0.1:4310/api/health}"

cd "$APP"

info()  { printf '\n\033[1;34m→ %s\033[0m\n' "$*"; }
ok()    { printf '\033[1;32m✓ %s\033[0m\n' "$*"; }
warn()  { printf '\033[1;33m! %s\033[0m\n' "$*"; }
fail()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

echo
echo "================================="
echo "   FlexiblePDF Auto Deploy"
echo "================================="

# --------------------------------------------------
# Basic checks
# --------------------------------------------------

[[ "$(git branch --show-current)" == "$BRANCH" ]] \
    || fail "Branch aktif bukan '$BRANCH'."

command -v git  >/dev/null || fail "git tidak ditemukan"
command -v pm2  >/dev/null || fail "pm2 tidak ditemukan"
command -v curl >/dev/null || fail "curl tidak ditemukan"

# Jangan deploy di atas perubahan tracked lokal.
if ! git diff --quiet || ! git diff --cached --quiet; then
    git status --short
    fail "Ada perubahan lokal tracked. Commit/stash dulu."
fi

# --------------------------------------------------
# Find incoming changes BEFORE touching runtime
# --------------------------------------------------

info "Checking $REMOTE/$BRANCH..."

git fetch "$REMOTE" "$BRANCH"

OLD_SHA="$(git rev-parse HEAD)"
NEW_SHA="$(git rev-parse "$REMOTE/$BRANCH")"

echo "Current : ${OLD_SHA:0:8}"
echo "Remote  : ${NEW_SHA:0:8}"

if [[ "$OLD_SHA" == "$NEW_SHA" ]]; then
    ok "Sudah versi terbaru. Tidak ada yang perlu dikerjakan."
    echo
    pm2 status "$APP_PM2"
    exit 0
fi

git merge-base --is-ancestor "$OLD_SHA" "$NEW_SHA" \
    || fail "Local branch bukan fast-forward dari $REMOTE/$BRANCH."

CHANGED="$(git diff --name-only "$OLD_SHA" "$NEW_SHA")"

echo
echo "Files changed:"
echo "$CHANGED" | sed 's/^/  - /'

NEED_NODE=0
NEED_RESTART=0

while IFS= read -r file; do
    case "$file" in
        package.json|package-lock.json)
            NEED_NODE=1
            NEED_RESTART=1
            ;;
        server.js|deploy.js|deploy.sh)
            NEED_RESTART=1
            ;;
    esac
done <<< "$CHANGED"

echo
echo "Plan:"
(( NEED_NODE    )) && echo "  ✓ Node dependencies"
(( NEED_RESTART )) && echo "  ✓ Restart $APP_PM2"

if (( ! NEED_NODE && ! NEED_RESTART )); then
    echo "  ✓ Git update only (static files active immediately)"
fi

# --------------------------------------------------
# Update source
# --------------------------------------------------

info "Updating source..."

git merge --ff-only "$REMOTE/$BRANCH"

ok "Source updated to $(git rev-parse --short HEAD)"

# --------------------------------------------------
# Node dependencies (if package.json exists)
# --------------------------------------------------

if (( NEED_NODE )) && [[ -f package.json ]]; then
    info "Installing Node dependencies..."

    if [[ -f package-lock.json ]]; then
        npm ci --omit=dev
    else
        npm install --omit=dev
    fi

    ok "Node dependencies installed"
else
    ok "Node dependencies unchanged"
fi

# --------------------------------------------------
# Restart PM2 & Health check
# --------------------------------------------------

if (( NEED_RESTART )); then
    info "Restarting $APP_PM2..."

    pm2 restart "$APP_PM2"

    info "Waiting for health check..."

    HEALTHY=0

    for _ in $(seq 1 30); do
        RESPONSE="$(curl -fsS "$HEALTH_URL" 2>/dev/null || true)"

        if echo "$RESPONSE" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'; then
            HEALTHY=1
            break
        fi

        sleep 2
    done

    if (( ! HEALTHY )); then
        echo
        fail "App tidak healthy setelah 60 detik.

Cek:
pm2 logs $APP_PM2 --lines 100"
    fi

    ok "App healthy"
else
    ok "Backend unchanged (no restart needed)"
fi

# --------------------------------------------------
# Final
# --------------------------------------------------

echo
echo "================================="
echo "       DEPLOY COMPLETED"
echo "================================="
echo "From : ${OLD_SHA:0:8}"
echo "To   : $(git rev-parse --short HEAD)"
echo

pm2 status "$APP_PM2"
