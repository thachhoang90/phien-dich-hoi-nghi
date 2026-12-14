"""Máy chủ web: trang quản trị, bàn điều khiển, màn chiếu phụ đề, trang đại biểu."""
import asyncio
import base64
import contextlib
import hashlib
import hmac
import io
import json
import pathlib
import secrets
import struct
import time

import httpx
import qrcode
import qrcode.image.svg
from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import config
from . import providers as pv
from .crypto import Hop
from .db import DB
from .glossary import TuDien, doc_file, kiem_tra, xuat_csv, yeu_cau_dich
from .langs import LANGS
from .pipeline import Hub

STATIC = pathlib.Path(__file__).parent / "static"
COOKIE = "pd_admin"
CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
MAX_WAV = 2 * 1024 * 1024


class State:
    pass


def create_app() -> FastAPI:
    config.check_admin_password()
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    st = State()
    secret = config.load_secret()
    st.hop = Hop(secret)
    st.sign_key = hashlib.sha256(secret + b"cookie").digest()
    st.db = DB(str(config.DATA_DIR / "phiendich.db"))
    st.max_concurrent = config.MAX_CONCURRENT_SEGMENTS
    st.http_timeout = config.HTTP_TIMEOUT
    st.hub = Hub(st)
    st.fails: dict[str, list[float]] = {}

    @contextlib.asynccontextmanager
    async def lifespan(app):
        st.http = httpx.AsyncClient()

        async def purge_loop():
            while True:
                st.db.purge_old_segments()
                await asyncio.sleep(3600)

        task = asyncio.create_task(purge_loop())
        yield
        task.cancel()
        await st.http.aclose()

    app = FastAPI(title="Phiên dịch hội nghị", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.st = st
    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.middleware("http")
    async def headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
            "connect-src 'self' ws: wss:; media-src 'self' blob:; frame-ancestors 'none'")
        return resp

    # đăng nhập quản trị
    def make_token() -> str:
        body = base64.urlsafe_b64encode(json.dumps({"exp": time.time() + 12 * 3600}).encode()).decode()
        sig = hmac.new(st.sign_key, body.encode(), "sha256").hexdigest()
        return f"{body}.{sig}"

    def valid_token(tok: str | None) -> bool:
        if not tok or "." not in tok:
            return False
        body, sig = tok.rsplit(".", 1)
        good = hmac.new(st.sign_key, body.encode(), "sha256").hexdigest()
        if not hmac.compare_digest(sig, good):
            return False
        try:
            return json.loads(base64.urlsafe_b64decode(body))["exp"] > time.time()
        except Exception:
            return False

    def need_admin(request: Request):
        if not valid_token(request.cookies.get(COOKIE)):
            raise HTTPException(401, "Cần đăng nhập")

    def client_ip(request) -> str:
        # uvicorn chạy với proxy_headers nên request.client là địa chỉ thật sau Caddy
        return request.client.host if request.client else "?"

    @app.post("/api/login")
    async def login(request: Request):
        ip = client_ip(request)
        now = time.time()
        recent = [t for t in st.fails.get(ip, []) if now - t < 300]
        if len(recent) >= 5:
            raise HTTPException(429, "Sai mật khẩu quá nhiều lần, thử lại sau 5 phút")
        data = await request.json()
        given = str(data.get("password", ""))
        if not hmac.compare_digest(hashlib.sha256(given.encode()).digest(),
                                   hashlib.sha256(config.ADMIN_PASSWORD.encode()).digest()):
            st.fails[ip] = recent + [now]
            raise HTTPException(401, "Sai mật khẩu")
        st.fails.pop(ip, None)
        resp = JSONResponse({"ok": True})
        is_https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
        secure = config.COOKIE_SECURE == "1" or (config.COOKIE_SECURE == "auto" and is_https)
        resp.set_cookie(COOKIE, make_token(), httponly=True, samesite="strict", secure=secure, max_age=12 * 3600)
        return resp

    @app.post("/api/logout")
    async def logout():
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE)
        return resp

    @app.get("/api/me")
    async def me(request: Request):
        return {"admin": valid_token(request.cookies.get(COOKIE)), "langs": LANGS}

    # nhà cung cấp
    def pub_provider(p: dict) -> dict:
        out = {k: v for k, v in p.items() if k != "key_enc"}
        out["has_key"] = bool(p.get("key_enc"))
        return out

    def provider_fields(data: dict, partial: bool) -> dict:
        f = {}
        for k in ("name", "purpose", "kind", "base_url", "auth", "model"):
            if k in data:
                f[k] = str(data[k]).strip()
            elif not partial:
                f[k] = ""
        if "temperature" in data:
            t = data["temperature"]
            f["temperature"] = None if t in (None, "") else float(t)
        if "via_gateway" in data:
            f["via_gateway"] = 1 if data["via_gateway"] else 0
        if f.get("purpose", "dich") not in ("dich", "nhan_dang"):
            raise HTTPException(400, "Mục đích không hợp lệ")
        if f.get("kind", "openai") not in ("openai", "anthropic", "whisper_may"):
            raise HTTPException(400, "Kiểu API không hợp lệ")
        if f.get("auth", "bearer") not in ("bearer", "x-api-key", "none"):
            raise HTTPException(400, "Kiểu xác thực không hợp lệ")
        if not partial and not f["name"]:
            raise HTTPException(400, "Cần đặt tên")
        if data.get("key"):
            f["key_enc"] = st.hop.ma_hoa(str(data["key"]).strip())
        elif data.get("clear_key"):
            f["key_enc"] = None
        return f

    @app.get("/api/providers")
    async def list_providers(request: Request):
        need_admin(request)
        return [pub_provider(p) for p in st.db.q("SELECT * FROM providers ORDER BY purpose, name")]

    @app.post("/api/providers")
    async def add_provider(request: Request):
        need_admin(request)
        f = provider_fields(await request.json(), partial=False)
        cols = ",".join(f)
        try:
            pid = st.db.run(f"INSERT INTO providers({cols}) VALUES({','.join('?' * len(f))})", tuple(f.values()))
        except Exception:
            raise HTTPException(400, "Tên nhà cung cấp đã tồn tại")
        return {"id": pid}

    @app.put("/api/providers/{pid}")
    async def edit_provider(pid: int, request: Request):
        need_admin(request)
        f = provider_fields(await request.json(), partial=True)
        if f:
            st.db.run(f"UPDATE providers SET {','.join(k + '=?' for k in f)} WHERE id = ?", (*f.values(), pid))
        return {"ok": True}

    @app.delete("/api/providers/{pid}")
    async def del_provider(pid: int, request: Request):
        need_admin(request)
        st.db.run("DELETE FROM providers WHERE id = ?", (pid,))
        return {"ok": True}

    @app.post("/api/providers/{pid}/test")
    async def test_provider(pid: int, request: Request):
        need_admin(request)
        p = st.db.one("SELECT * FROM providers WHERE id = ?", (pid,))
        if not p:
            raise HTTPException(404, "Không thấy nhà cung cấp")
        key = st.hop.giai_ma(p["key_enc"]) if p["key_enc"] else None
        clock = pv.DongHo()
        try:
            if p["purpose"] == "nhan_dang":
                await pv.nhan_dang(st.http, p, key, pv.wav_im_lang(), "en", "", st.http_timeout)
                return {"ok": True, "ms": clock.ms(), "out": "Kết nối nhận dạng được"}
            out, _ = await pv.dich(st.http, p, key, "Translate Vietnamese to English. Output only the translation.",
                                   "Xin chào quý vị đại biểu.", st.http_timeout)
            return {"ok": True, "ms": clock.ms(), "out": out}
        except pv.LoiNhaCungCap as e:
            return {"ok": False, "ms": clock.ms(), "out": str(e)}

    # cài đặt
    @app.get("/api/settings")
    async def get_settings(request: Request):
        need_admin(request)
        return st.db.get_settings()

    @app.put("/api/settings")
    async def put_settings(request: Request):
        need_admin(request)
        st.db.set_settings(await request.json())
        return st.db.get_settings()

    # từ điển
    @app.get("/api/glossary")
    async def list_glossary(request: Request, q: str = "", lang: str = ""):
        need_admin(request)
        sql, args = "SELECT * FROM glossary WHERE 1=1", []
        if q:
            sql += " AND (term LIKE ? OR vi LIKE ? OR aliases LIKE ?)"
            args += [f"%{q}%"] * 3
        if lang:
            sql += " AND src_lang = ?"
            args.append(lang)
        return st.db.q(sql + " ORDER BY src_lang, term LIMIT 2000", args)

    def gl_row(d: dict) -> tuple:
        term = str(d.get("term", "")).strip()
        if not term:
            raise HTTPException(400, "Thiếu thuật ngữ gốc")
        lang = str(d.get("src_lang", "en")).strip().lower()
        if lang not in LANGS:
            raise HTTPException(400, "Ngôn ngữ gốc không hợp lệ")
        return (lang, term, str(d.get("aliases", "")).strip(), str(d.get("vi", "")).strip(),
                1 if d.get("keep") else 0, str(d.get("specialty", "")).strip())

    @app.post("/api/glossary")
    async def add_term(request: Request):
        need_admin(request)
        row = gl_row(await request.json())
        st.db.run("INSERT INTO glossary(src_lang, term, aliases, vi, keep, specialty) VALUES(?,?,?,?,?,?) "
                  "ON CONFLICT(src_lang, term) DO UPDATE SET aliases=excluded.aliases, vi=excluded.vi, "
                  "keep=excluded.keep, specialty=excluded.specialty", row)
        st.hub.reload_glossaries()
        return {"ok": True}

    @app.put("/api/glossary/{gid}")
    async def edit_term(gid: int, request: Request):
        need_admin(request)
        row = gl_row(await request.json())
        st.db.run("UPDATE glossary SET src_lang=?, term=?, aliases=?, vi=?, keep=?, specialty=? WHERE id=?", (*row, gid))
        st.hub.reload_glossaries()
        return {"ok": True}

    @app.delete("/api/glossary/{gid}")
    async def del_term(gid: int, request: Request):
        need_admin(request)
        st.db.run("DELETE FROM glossary WHERE id = ?", (gid,))
        st.hub.reload_glossaries()
        return {"ok": True}

    @app.post("/api/glossary/import")
    async def import_glossary(request: Request, file: UploadFile = File(...), lang: str = "en", replace: int = 0):
        need_admin(request)
        data = await file.read(5 * 1024 * 1024 + 1)
        try:
            rows = doc_file(file.filename or "", data, lang)
        except (ValueError, UnicodeDecodeError) as e:
            raise HTTPException(400, f"Không đọc được file: {e}")
        except Exception:
            raise HTTPException(400, "Không đọc được file. Hãy lưu lại dạng .xlsx hoặc .csv UTF-8")
        rows = [r for r in rows if r["src_lang"] in LANGS]
        if replace:
            st.db.run("DELETE FROM glossary")
        st.db.many("INSERT INTO glossary(src_lang, term, aliases, vi, keep, specialty) "
                   "VALUES(:src_lang,:term,:aliases,:vi,:keep,:specialty) "
                   "ON CONFLICT(src_lang, term) DO UPDATE SET aliases=excluded.aliases, vi=excluded.vi, "
                   "keep=excluded.keep, specialty=excluded.specialty", rows)
        st.hub.reload_glossaries()
        return {"ok": True, "so_dong": len(rows)}

    @app.get("/api/glossary/export.csv")
    async def export_glossary(request: Request):
        need_admin(request)
        rows = st.db.q("SELECT * FROM glossary ORDER BY src_lang, term")
        return Response(xuat_csv(rows), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": "attachment; filename=tu_dien.csv"})

    @app.post("/api/glossary/try")
    async def try_translate(request: Request):
        need_admin(request)
        d = await request.json()
        src, tgt, text = d.get("src"), d.get("tgt"), str(d.get("text", ""))[:1000]
        if src not in LANGS or tgt not in LANGS or src == tgt:
            raise HTTPException(400, "Chọn hai ngôn ngữ khác nhau")
        td = TuDien(st.db.q("SELECT * FROM glossary"), d.get("specialty", ""))
        pairs = td.tim(text, src, tgt)
        cfg = st.db.get_settings()
        p = st.db.one("SELECT * FROM providers WHERE id = ?", (cfg["translate_primary_id"],))
        if not p:
            return {"pairs": pairs, "out": "", "err": "Chưa chọn nhà cung cấp dịch chính trong Cài đặt"}
        key = st.hop.giai_ma(p["key_enc"]) if p["key_enc"] else None
        sys, user = yeu_cau_dich(src, tgt, text, "", pairs, "")
        try:
            out, _ = await pv.dich(st.http, p, key, sys, user, st.http_timeout)
        except pv.LoiNhaCungCap as e:
            return {"pairs": pairs, "out": "", "err": str(e)}
        return {"pairs": pairs, "out": out, "miss": kiem_tra(out, pairs)}

    # phiên
    def sess_fields(d: dict) -> dict:
        langs = [x for x in d.get("langs", []) if x in LANGS]
        if len(langs) < 2:
            raise HTTPException(400, "Chọn ít nhất hai ngôn ngữ")
        name = str(d.get("name", "")).strip()
        if not name:
            raise HTTPException(400, "Cần đặt tên phiên")
        return {"name": name, "langs": ",".join(dict.fromkeys(langs)),
                "specialty": str(d.get("specialty", "")).strip(), "context": str(d.get("context", "")).strip()[:500],
                "save_transcript": 1 if d.get("save_transcript") else 0,
                "retention_days": max(1, min(365, int(d.get("retention_days") or 7)))}

    @app.get("/api/sessions")
    async def list_sessions(request: Request):
        need_admin(request)
        return st.db.q("SELECT * FROM sessions ORDER BY created_at DESC")

    @app.post("/api/sessions")
    async def add_session(request: Request):
        need_admin(request)
        f = sess_fields(await request.json())
        f["code"] = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        f["created_at"] = time.time()
        sid = st.db.run(f"INSERT INTO sessions({','.join(f)}) VALUES({','.join('?' * len(f))})", tuple(f.values()))
        return {"id": sid, "code": f["code"]}

    @app.put("/api/sessions/{sid}")
    async def edit_session(sid: int, request: Request):
        need_admin(request)
        f = sess_fields(await request.json())
        st.db.run(f"UPDATE sessions SET {','.join(k + '=?' for k in f)} WHERE id = ?", (*f.values(), sid))
        st.hub.refresh(sid)
        return {"ok": True}

    @app.delete("/api/sessions/{sid}")
    async def del_session(sid: int, request: Request):
        need_admin(request)
        st.db.run("DELETE FROM sessions WHERE id = ?", (sid,))
        st.hub.drop(sid)
        return {"ok": True}

    @app.get("/api/sessions/{sid}")
    async def get_session(sid: int, request: Request):
        need_admin(request)
        s = st.db.one("SELECT * FROM sessions WHERE id = ?", (sid,))
        if not s:
            raise HTTPException(404, "Không thấy phiên")
        return s

    def base_url(request: Request) -> str:
        if config.PUBLIC_URL:
            return config.PUBLIC_URL
        proto = request.headers.get("x-forwarded-proto", request.url.scheme)
        host = request.headers.get("x-forwarded-host", request.headers.get("host", ""))
        return f"{proto}://{host}"

    @app.get("/api/sessions/{sid}/qr.svg")
    async def qr(sid: int, request: Request):
        need_admin(request)
        s = st.db.one("SELECT code FROM sessions WHERE id = ?", (sid,))
        if not s:
            raise HTTPException(404, "Không thấy phiên")
        img = qrcode.make(f"{base_url(request)}/v/{s['code']}", image_factory=qrcode.image.svg.SvgPathImage, box_size=12)
        buf = io.BytesIO()
        img.save(buf)
        return Response(buf.getvalue(), media_type="image/svg+xml")

    def seg_list(sid: int) -> list[dict]:
        s = st.db.one("SELECT save_transcript FROM sessions WHERE id = ?", (sid,))
        if not s:
            raise HTTPException(404, "Không thấy phiên")
        if s["save_transcript"]:
            rows = st.db.q("SELECT data_enc FROM segments WHERE session_id = ? ORDER BY seq", (sid,))
            return [json.loads(st.hop.giai_ma(r["data_enc"])) for r in rows]
        live = st.hub.live.get(sid)
        return [h for h in live.history if h.get("stage") == "done"] if live else []

    @app.get("/api/sessions/{sid}/export")
    async def export(sid: int, request: Request, fmt: str = "txt", lang: str = ""):
        need_admin(request)
        segs = seg_list(sid)

        def text_of(seg, lg):
            return seg["src"] if lg in ("", seg["src_lang"]) else seg["tr"].get(lg, "")

        if fmt == "srt":
            t0 = segs[0]["t"] if segs else 0
            out = []
            for i, seg in enumerate(segs):
                a = seg["t"] - t0
                b = (segs[i + 1]["t"] - t0) if i + 1 < len(segs) else a + 5
                out.append(f"{i + 1}\n{_srt(a)} --> {_srt(max(b, a + 1))}\n{text_of(seg, lang)}\n")
            body, name = "\n".join(out), f"phien_{sid}_{lang or 'goc'}.srt"
        else:
            lines = []
            for seg in segs:
                ts = time.strftime("%H:%M:%S", time.localtime(seg["t"]))
                lines.append(f"[{ts}] ({seg['src_lang']}) {seg['src']}")
                for lg, tx in seg["tr"].items():
                    flag = "  [kiểm tra thuật ngữ]" if seg.get("miss", {}).get(lg) else ""
                    lines.append(f"    ({lg}) {tx}{flag}")
            body, name = "\n".join(lines), f"phien_{sid}_song_ngu.txt"
        return PlainTextResponse("﻿" + body, headers={"Content-Disposition": f"attachment; filename={name}"})

    # trang công khai cho đại biểu và màn chiếu
    @app.get("/api/view/{code}")
    async def view_info(code: str):
        s = st.db.one("SELECT name, langs, status FROM sessions WHERE code = ?", (code,))
        if not s:
            raise HTTPException(404, "Mã phiên không đúng")
        cfg = st.db.get_settings()
        return {**s, "langs": s["langs"].split(","), "org_name": cfg["org_name"], "note": cfg["screen_note"],
                "names": LANGS}

    @app.websocket("/ws/view/{code}")
    async def ws_view(ws: WebSocket, code: str):
        p = st.hub.by_code(code)
        if not p:
            await ws.close(code=4404)
            return
        await ws.accept()
        p.viewers.add(ws)
        try:
            await ws.send_text(json.dumps({"type": "hello", "status": p.s["status"], "history": p.history[-30:]},
                                          ensure_ascii=False))
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            p.viewers.discard(ws)

    @app.websocket("/ws/console/{sid}")
    async def ws_console(ws: WebSocket, sid: int):
        if not valid_token(ws.cookies.get(COOKIE)):
            await ws.close(code=4401)
            return
        p = st.hub.get(sid)
        if not p:
            await ws.close(code=4404)
            return
        await ws.accept()
        p.consoles.add(ws)
        try:
            await ws.send_text(json.dumps({"type": "hello", "status": p.s["status"], "history": p.history[-50:],
                                           "src_mode": p.src_mode, "stats": p.stats}, ensure_ascii=False))
            while True:
                msg = await ws.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                if msg.get("bytes") is not None:
                    wav = msg["bytes"]
                    if p.s["status"] != "dang_chay" or len(wav) > MAX_WAV or not wav.startswith(b"RIFF"):
                        continue
                    rate = struct.unpack("<I", wav[24:28])[0] or 16000
                    p.nhan_doan(wav, (len(wav) - 44) / (2 * rate))
                elif msg.get("text"):
                    try:
                        d = json.loads(msg["text"])
                    except ValueError:
                        continue
                    if d.get("type") == "src" and (d.get("lang") == "auto" or d.get("lang") in p.langs):
                        p.src_mode = d["lang"]
                    elif d.get("type") == "status" and d.get("status") in ("dang_chay", "tam_dung", "ket_thuc"):
                        await p.dat_trang_thai(d["status"])
                    elif d.get("type") == "fix":
                        await p.sua(int(d["seq"]), str(d["lang"]), str(d["text"])[:2000])
        except WebSocketDisconnect:
            pass
        finally:
            p.consoles.discard(ws)

    # trang
    def page(name: str):
        return FileResponse(STATIC / name, headers={"Cache-Control": "no-cache"})

    @app.get("/")
    async def root():
        return RedirectResponse("/admin")

    @app.get("/admin")
    async def admin_page():
        return page("admin.html")

    @app.get("/console/{sid}")
    async def console_page(sid: int):
        return page("console.html")

    @app.get("/screen/{code}")
    async def screen_page(code: str):
        return page("screen.html")

    @app.get("/v/{code}")
    async def viewer_page(code: str):
        return page("viewer.html")

    @app.get("/manifest.webmanifest")
    async def manifest():
        return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")

    @app.get("/sw.js")
    async def sw():
        return FileResponse(STATIC / "sw.js", media_type="text/javascript", headers={"Cache-Control": "no-cache"})

    @app.get("/healthz")
    async def health():
        return {"ok": True}

    return app


def _srt(sec: float) -> str:
    ms = int(sec * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"
