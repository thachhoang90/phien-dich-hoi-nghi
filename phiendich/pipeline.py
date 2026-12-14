"""Luồng xử lý trực tiếp của một phiên: nhận đoạn âm thanh, nhận dạng, dịch, phát tới người xem."""
import asyncio
import json
import time

import httpx
from fastapi import WebSocket

from . import providers as pv
from .glossary import TuDien, kiem_tra, yeu_cau_dich
from .langs import nhan_biet

HISTORY = 200


class Phien:
    def __init__(self, app_state, session: dict):
        self.st = app_state
        self.s = session
        self.langs = [x for x in session["langs"].split(",") if x]
        self.src_mode = "auto"
        self.viewers: set[WebSocket] = set()
        self.consoles: set[WebSocket] = set()
        self.history: list[dict] = []
        self.seq = 0
        self.prev_src: dict[str, str] = {}
        self.sem = asyncio.Semaphore(self.st.max_concurrent)
        self.stats = {"giay_am_thanh": 0.0, "token_vao": 0, "token_ra": 0, "doan": 0, "loi": 0}
        self.tasks: set[asyncio.Task] = set()
        self.reload_glossary()

    def reload_glossary(self):
        rows = self.st.db.q("SELECT * FROM glossary")
        self.tudien = TuDien(rows, self.s["specialty"])

    # gửi tin
    async def _send(self, targets: set[WebSocket], msg: dict):
        data = json.dumps(msg, ensure_ascii=False)
        dead = []
        for ws in list(targets):
            try:
                await ws.send_text(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            targets.discard(ws)

    async def broadcast(self, msg: dict):
        await self._send(self.viewers | self.consoles, msg)

    async def to_consoles(self, msg: dict):
        await self._send(self.consoles, msg)

    def _remember(self, seg: dict):
        for i, h in enumerate(self.history):
            if h["seq"] == seg["seq"]:
                self.history[i] = seg
                break
        else:
            self.history.append(seg)
            self.history.sort(key=lambda x: x["seq"])
            del self.history[:-HISTORY]

    def _persist(self, seg: dict):
        if not self.s["save_transcript"] or seg.get("stage") != "done":
            return
        blob = self.st.hop.ma_hoa(json.dumps(seg, ensure_ascii=False))
        self.st.db.run("INSERT INTO segments(session_id, seq, data_enc, created_at) VALUES(?,?,?,?) "
                       "ON CONFLICT(session_id, seq) DO UPDATE SET data_enc = excluded.data_enc",
                       (self.s["id"], seg["seq"], blob, time.time()))

    async def publish(self, seg: dict):
        self._remember(seg)
        self._persist(seg)
        await self.broadcast({"type": "seg", **seg})

    # nhận đoạn âm thanh
    def nhan_doan(self, wav: bytes, seconds: float):
        self.seq += 1
        t = asyncio.create_task(self._xu_ly(self.seq, wav, seconds))
        self.tasks.add(t)
        t.add_done_callback(self.tasks.discard)

    def _provider(self, pid) -> tuple[dict, str | None] | None:
        if not pid:
            return None
        p = self.st.db.one("SELECT * FROM providers WHERE id = ?", (pid,))
        if not p:
            return None
        key = self.st.hop.giai_ma(p["key_enc"]) if p.get("key_enc") else None
        return p, key

    async def _xu_ly(self, seq: int, wav: bytes, seconds: float):
        async with self.sem:
            cfg = self.st.db.get_settings()
            client: httpx.AsyncClient = self.st.http
            timeout = self.st.http_timeout
            stt = self._provider(cfg["stt_provider_id"])
            if not stt:
                await self.to_consoles({"type": "err", "msg": "Chưa chọn nhà cung cấp nhận dạng giọng nói trong Cài đặt"})
                return
            lang_hint = None if self.src_mode == "auto" else self.src_mode
            prompt = ", ".join(x for x in [self.s["context"][:200], self.tudien.goi_y_nhan_dang(lang_hint)] if x)
            clock = pv.DongHo()
            try:
                text = await pv.nhan_dang(client, stt[0], stt[1], wav, lang_hint, prompt, timeout)
            except pv.LoiNhaCungCap as e:
                self.stats["loi"] += 1
                await self.to_consoles({"type": "err", "msg": f"Nhận dạng lỗi: {e}"})
                return
            stt_ms = clock.ms()
            self.stats["giay_am_thanh"] += seconds
            if not text or _la_rac(text, prompt):
                return
            src = lang_hint or nhan_biet(text, self.langs)
            seg = {"seq": seq, "t": time.time(), "src_lang": src, "src": text, "tr": {}, "miss": {},
                   "ms": {"stt": stt_ms, "tr": {}}, "stage": "src", "provider": {}}
            await self.publish(dict(seg))
            targets = [lang for lang in self.langs if lang != src]
            results = await asyncio.gather(*(self._dich(cfg, src, tgt, text) for tgt in targets))
            for tgt, (out, ms, missing, used) in zip(targets, results):
                seg["tr"][tgt] = out
                seg["ms"]["tr"][tgt] = ms
                seg["provider"][tgt] = used
                if missing:
                    seg["miss"][tgt] = missing
            seg["stage"] = "done"
            self.prev_src[src] = text
            self.stats["doan"] += 1
            await self.publish(seg)
            await self.to_consoles({"type": "stats", **self.stats})

    async def _dich(self, cfg: dict, src: str, tgt: str, text: str):
        pairs = self.tudien.tim(text, src, tgt)
        sys, user = yeu_cau_dich(src, tgt, text, self.prev_src.get(src, ""), pairs, self.s["context"])
        clock = pv.DongHo()
        last_err = "Chưa chọn nhà cung cấp dịch trong Cài đặt"
        for pid in (cfg["translate_primary_id"], cfg["translate_fallback_id"]):
            prov = self._provider(pid)
            if not prov:
                continue
            try:
                out, usage = await pv.dich(self.st.http, prov[0], prov[1], sys, user, self.st.http_timeout)
                self.stats["token_vao"] += usage.get("in", 0)
                self.stats["token_ra"] += usage.get("out", 0)
                return out, clock.ms(), kiem_tra(out, pairs), prov[0]["name"]
            except pv.LoiNhaCungCap as e:
                self.stats["loi"] += 1
                last_err = str(e)
                await self.to_consoles({"type": "err", "msg": f"Dịch sang {tgt} lỗi: {e}"})
        return "", clock.ms(), [], f"lỗi: {last_err[:80]}"

    async def sua(self, seq: int, lang: str, text: str):
        for h in self.history:
            if h["seq"] == seq:
                seg = dict(h)
                if lang == seg["src_lang"]:
                    seg["src"] = text
                else:
                    seg["tr"] = {**seg["tr"], lang: text}
                    seg["miss"] = {k: v for k, v in seg["miss"].items() if k != lang}
                seg["edited"] = True
                await self.publish(seg)
                return True
        return False

    async def dat_trang_thai(self, status: str):
        self.s["status"] = status
        self.st.db.run("UPDATE sessions SET status = ? WHERE id = ?", (status, self.s["id"]))
        await self.broadcast({"type": "status", "status": status})


# Model nhận dạng đôi khi trả lại chính câu gợi ý khi đoạn chỉ có tiếng ồn.
_RAC = {"thank you.", "thanks for watching!", "cảm ơn các bạn đã theo dõi", "ご視聴ありがとうございました"}


def _la_rac(text: str, prompt: str) -> bool:
    t = text.strip().lower()
    if t in _RAC:
        return True
    return bool(prompt) and len(t) > 20 and t in prompt.lower()


class Hub:
    def __init__(self, app_state):
        self.st = app_state
        self.live: dict[int, Phien] = {}

    def get(self, session_id: int) -> Phien | None:
        if session_id in self.live:
            return self.live[session_id]
        s = self.st.db.one("SELECT * FROM sessions WHERE id = ?", (session_id,))
        if not s:
            return None
        p = Phien(self.st, s)
        self.live[session_id] = p
        return p

    def by_code(self, code: str) -> Phien | None:
        s = self.st.db.one("SELECT id FROM sessions WHERE code = ?", (code,))
        return self.get(s["id"]) if s else None

    def refresh(self, session_id: int):
        """Nạp lại cấu hình phiên đang mở mà không ngắt người đang xem."""
        p = self.live.get(session_id)
        s = self.st.db.one("SELECT * FROM sessions WHERE id = ?", (session_id,))
        if p and s:
            p.s = s
            p.langs = [x for x in s["langs"].split(",") if x]
            if p.src_mode != "auto" and p.src_mode not in p.langs:
                p.src_mode = "auto"
            p.reload_glossary()

    def drop(self, session_id: int):
        self.live.pop(session_id, None)

    def reload_glossaries(self):
        for p in self.live.values():
            p.reload_glossary()
