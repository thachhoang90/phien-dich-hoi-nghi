"""Mã hóa AES-256-GCM cho khóa API và biên bản lưu trong cơ sở dữ liệu."""
import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


class Hop:
    def __init__(self, key: bytes):
        self._aes = AESGCM(key)

    def ma_hoa(self, text: str) -> str:
        nonce = os.urandom(12)
        ct = self._aes.encrypt(nonce, text.encode("utf-8"), b"phiendich")
        return base64.b64encode(nonce + ct).decode()

    def giai_ma(self, blob: str) -> str:
        raw = base64.b64decode(blob)
        return self._aes.decrypt(raw[:12], raw[12:], b"phiendich").decode("utf-8")


def che_khoa(text: str, key: str | None) -> str:
    """Xóa khóa khỏi thông báo lỗi trước khi hiển thị hay ghi log."""
    if key and len(key) >= 6 and key in text:
        text = text.replace(key, "***")
    return text
