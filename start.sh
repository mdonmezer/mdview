#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"

# Pick newest available python3 (works with Homebrew Python or macOS system Python 3.9+)
PY=""
for cand in python3.13 python3.12 python3.11 python3.10 python3; do
  if command -v "$cand" >/dev/null 2>&1; then
    PY="$(command -v "$cand")"
    break
  fi
done
if [ -z "$PY" ]; then
  echo "HATA: python3 bulunamadı. Terminal'de 'xcode-select --install' çalıştırın."
  exit 1
fi

# Recreate .venv if incomplete or broken from an earlier attempt
if [ ! -x .venv/bin/uvicorn ] || ! .venv/bin/python -c "import fastapi, uvicorn, pandas, httpx, websocket" >/dev/null 2>&1; then
  echo "→ Python ortamı hazırlanıyor ($("$PY" --version))..."
  rm -rf .venv
  "$PY" -m venv .venv
  .venv/bin/pip install --upgrade pip >/dev/null 2>&1 || true
  .venv/bin/pip install -r backend/requirements.txt
fi

# Frontend is pre-built in frontend/dist; only rebuild if dist is missing or --build passed
if [ ! -f frontend/dist/index.html ] || [ "${1:-}" = "--build" ]; then
  if command -v npm >/dev/null 2>&1; then
    (cd frontend && npm install && npm run build)
  else
    echo "UYARI: npm kurulu değil, hazır frontend/dist kullanılacak."
  fi
fi

PORT="${PORT:-8000}"
LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo "localhost")
echo "============================================================"
echo " Kişisel BIST Charting Terminal hazır!"
echo " MacBook : http://localhost:${PORT}"
echo " iPhone  : http://${LAN_IP}:${PORT}   (aynı Wi-Fi veya Tailscale IP)"
echo "============================================================"

# On macOS, automatically open the browser once the server is listening
if [ "$(uname -s)" = "Darwin" ]; then
  (sleep 1.5 && open "http://localhost:${PORT}") >/dev/null 2>&1 &
fi

cd backend
exec ../.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port "$PORT"
