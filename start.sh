#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -q -r backend/requirements.txt
fi

if [ ! -d frontend/node_modules ]; then
  (cd frontend && npm install)
fi

if [ ! -d frontend/dist ] || [ "${1:-}" = "--build" ]; then
  (cd frontend && npm run build)
fi

LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
echo "============================================================"
echo " Kişisel BIST Charting Terminal"
echo " MacBook : http://localhost:8000"
echo " iPhone  : http://${LAN_IP}:8000   (aynı Wi-Fi veya Tailscale IP)"
echo "============================================================"

cd backend
exec ../.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
