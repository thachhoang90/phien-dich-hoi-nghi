"""Gọi dịch vụ AI: nhận dạng giọng nói và dịch.

Hai kiểu API dịch: OpenAI Chat Completions và Anthropic Messages, cả hai cho
phép địa chỉ gốc tùy chỉnh, nên OpenAI, Gemini (cổng tương thích OpenAI),
Claude, DeepSeek, cổng trung gian hay Ollama chạy trên máy đều dùng chung.
"""
import asyncio
import io
import time

import httpx

from .crypto import che_khoa


class LoiNhaCungCap(Exception):
    pass


def _headers(p: dict, key: str | None) -> dict:
    h = {}
    if key and p["auth"] == "bearer":
        h["Authorization"] = f"Bearer {key}"
    elif key and p["auth"] == "x-api-key":
        h["x-api-key"] = key
    if p["kind"] == "anthropic":
        h["anthropic-version"] = "2023-06-01"
    return h


def _raise(p: dict, r: httpx.Response, key: str | None) -> None:
    if r.status_code >= 400:
        body = che_khoa(r.text[:300], key)
        raise LoiNhaCungCap(f"{p['name']}: HTTP {r.status_code} {body}")


async def dich(client: httpx.AsyncClient, p: dict, key: str | None,
               system: str, user: str, timeout: float) -> tuple[str, dict]:
    """Trả về (bản dịch, số token)."""
    base = p["base_url"].rstrip("/")
    try:
        if p["kind"] == "openai":
            body = {"model": p["model"],
                    "messages": [{"role": "system", "content": system},
                                 {"role": "user", "content": user}]}
            if p.get("temperature") is not None:
                body["temperature"] = p["temperature"]
            r = await client.post(f"{base}/chat/completions", json=body,
                                  headers=_headers(p, key), timeout=timeout)
            _raise(p, r, key)
            data = r.json()
            text = data["choices"][0]["message"]["content"] or ""
            u = data.get("usage") or {}
            return text.strip(), {"in": u.get("prompt_tokens", 0), "out": u.get("completion_tokens", 0)}
        if p["kind"] == "anthropic":
            body = {"model": p["model"], "max_tokens": 1024, "system": system,
                    "messages": [{"role": "user", "content": user}]}
            if p.get("temperature") is not None:
                body["temperature"] = p["temperature"]
            r = await client.post(f"{base}/v1/messages", json=body,
                                  headers=_headers(p, key), timeout=timeout)
            _raise(p, r, key)
            data = r.json()
            text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
            u = data.get("usage") or {}
            return text.strip(), {"in": u.get("input_tokens", 0), "out": u.get("output_tokens", 0)}
    except httpx.HTTPError as e:
        raise LoiNhaCungCap(f"{p['name']}: lỗi kết nối {che_khoa(str(e), key)}") from None
    except (KeyError, IndexError, ValueError):
        raise LoiNhaCungCap(f"{p['name']}: phản hồi không đúng định dạng") from None
    raise LoiNhaCungCap(f"{p['name']}: kiểu API '{p['kind']}' không dùng để dịch")


_whisper_models: dict = {}


def _whisper_local(model_name: str, wav: bytes, lang: str | None, prompt: str) -> str:
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        raise LoiNhaCungCap("Máy chủ chưa cài faster-whisper nên không nhận dạng trên máy được") from None
    m = _whisper_models.get(model_name)
    if m is None:
        m = WhisperModel(model_name or "small", device="cpu", compute_type="int8")
        _whisper_models[model_name] = m
    segs, _info = m.transcribe(io.BytesIO(wav), language=lang, initial_prompt=prompt or None,
                               vad_filter=False, beam_size=1)
    return " ".join(s.text.strip() for s in segs).strip()


async def nhan_dang(client: httpx.AsyncClient, p: dict, key: str | None, wav: bytes,
                    lang: str | None, prompt: str, timeout: float) -> str:
    if p["kind"] == "whisper_may":
        return await asyncio.to_thread(_whisper_local, p["model"], wav, lang, prompt)
    if p["kind"] != "openai":
        raise LoiNhaCungCap(f"{p['name']}: chỉ kiểu OpenAI hoặc Whisper trên máy nhận dạng được giọng nói")
    if p.get("via_gateway"):
        raise LoiNhaCungCap(f"{p['name']}: cổng trung gian không có model âm thanh, chỉ dùng cho bước dịch")
    data = {"model": p["model"], "response_format": "json"}
    if lang:
        data["language"] = lang
    if prompt:
        data["prompt"] = prompt
    try:
        r = await client.post(f"{p['base_url'].rstrip('/')}/audio/transcriptions",
                              data=data, files={"file": ("doan.wav", wav, "audio/wav")},
                              headers=_headers(p, key), timeout=timeout)
        _raise(p, r, key)
        return (r.json().get("text") or "").strip()
    except httpx.HTTPError as e:
        raise LoiNhaCungCap(f"{p['name']}: lỗi kết nối {che_khoa(str(e), key)}") from None
    except ValueError:
        raise LoiNhaCungCap(f"{p['name']}: phản hồi không đúng định dạng") from None


def wav_im_lang(seconds: float = 1.0, rate: int = 16000) -> bytes:
    """File WAV im lặng, dùng để thử kết nối nhận dạng."""
    import struct
    n = int(seconds * rate)
    header = b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt " + struct.pack(
        "<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", n * 2)
    return header + b"\x00\x00" * n


class DongHo:
    def __init__(self):
        self.t = time.perf_counter()

    def ms(self) -> int:
        return int((time.perf_counter() - self.t) * 1000)
