"""Cấu hình đọc từ biến môi trường (tiền tố PD_)."""
import hashlib
import os
import pathlib
import secrets


def _load_dotenv(path: str = ".env") -> None:
    """Đọc file .env (KHOA=giatri) nếu có, không ghi đè biến đã đặt sẵn."""
    f = pathlib.Path(path)
    if not f.is_file():
        return
    for line in f.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

DATA_DIR = pathlib.Path(os.environ.get("PD_DATA_DIR", "./data")).resolve()
ADMIN_PASSWORD = os.environ.get("PD_ADMIN_PASSWORD", "")
PUBLIC_URL = os.environ.get("PD_PUBLIC_URL", "").rstrip("/")
# auto: đặt cờ Secure cho cookie khi trang chạy HTTPS
COOKIE_SECURE = os.environ.get("PD_COOKIE_SECURE", "auto")
MAX_CONCURRENT_SEGMENTS = int(os.environ.get("PD_MAX_CONCURRENT", "3"))
HTTP_TIMEOUT = float(os.environ.get("PD_HTTP_TIMEOUT", "30"))


def check_admin_password() -> None:
    if len(ADMIN_PASSWORD) < 10:
        raise SystemExit(
            "Chưa đặt mật khẩu quản trị. Hãy đặt biến PD_ADMIN_PASSWORD "
            "(ít nhất 10 ký tự) trong file .env rồi chạy lại."
        )


def load_secret() -> bytes:
    """Khóa 32 byte dùng để mã hóa khóa API và biên bản."""
    env = os.environ.get("PD_SECRET", "")
    if env:
        return hashlib.sha256(env.encode()).digest()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    path = DATA_DIR / "secret.key"
    if not path.exists():
        path.write_bytes(secrets.token_bytes(32))
        os.chmod(path, 0o600)
    data = path.read_bytes()
    if len(data) != 32:
        raise SystemExit(f"File {path} hỏng: cần đúng 32 byte.")
    return data
