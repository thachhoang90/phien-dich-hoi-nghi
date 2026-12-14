#!/usr/bin/env bash
# Chạy trên laptop macOS hoặc Linux trong mạng nội bộ hội trường (không cần Docker).
set -euo pipefail
cd "$(dirname "$0")"
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
if [ ! -f .env ]; then
  read -rsp "Đặt mật khẩu quản trị (ít nhất 10 ký tự): " PW; echo
  printf 'PD_ADMIN_PASSWORD=%s\n' "$PW" > .env; chmod 600 .env
fi
echo "Mở http://localhost:8080/admin trên chính máy này. Điện thoại dùng địa chỉ IP của máy trong cùng Wi-Fi."
exec .venv/bin/python -m phiendich
