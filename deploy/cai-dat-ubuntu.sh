#!/usr/bin/env bash
# Cài app phiên dịch lên VPS Ubuntu 22.04 hoặc 24.04 có quyền root.
# Cách dùng: sudo bash deploy/cai-dat-ubuntu.sh  (chạy trong thư mục app_phiendich)
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo "Hãy chạy bằng sudo."; exit 1; fi
cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "Đang cài Docker từ kho của Ubuntu..."
  apt-get update
  apt-get install -y docker.io docker-compose-v2
  systemctl enable --now docker
fi

if [ ! -f .env ]; then
  cp .env.example .env
  read -rp "Tên miền (ví dụ phiendich.benhvien.vn): " DOMAIN_IN
  while true; do
    read -rsp "Mật khẩu quản trị (ít nhất 10 ký tự): " PW; echo
    [ ${#PW} -ge 10 ] && break
    echo "Mật khẩu quá ngắn."
  done
  sed -i "s|^DOMAIN=.*|DOMAIN=${DOMAIN_IN}|" .env
  sed -i "s|^PD_PUBLIC_URL=.*|PD_PUBLIC_URL=https://${DOMAIN_IN}|" .env
  printf '%s\n' "PD_ADMIN_PASSWORD=${PW}" >> .env
  sed -i '0,/^PD_ADMIN_PASSWORD=$/{/^PD_ADMIN_PASSWORD=$/d}' .env
  chmod 600 .env
fi

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q active; then
  ufw allow 80/tcp; ufw allow 443/tcp
fi

docker compose up -d --build
echo "Xong. Mở https://$(grep ^DOMAIN= .env | cut -d= -f2)/admin để đăng nhập."
