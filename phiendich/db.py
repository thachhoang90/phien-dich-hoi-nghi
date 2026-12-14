"""Cơ sở dữ liệu SQLite. Một kết nối, có khóa để dùng an toàn giữa các luồng."""
import json
import sqlite3
import threading
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL,            -- dich | nhan_dang
  kind TEXT NOT NULL,               -- openai | anthropic | whisper_may
  base_url TEXT NOT NULL DEFAULT '',
  auth TEXT NOT NULL DEFAULT 'bearer',  -- bearer | x-api-key | none
  model TEXT NOT NULL DEFAULT '',
  temperature REAL,
  via_gateway INTEGER NOT NULL DEFAULT 0,
  key_enc TEXT
);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS glossary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  src_lang TEXT NOT NULL,
  term TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '',
  vi TEXT NOT NULL DEFAULT '',
  keep INTEGER NOT NULL DEFAULT 0,
  specialty TEXT NOT NULL DEFAULT '',
  UNIQUE(src_lang, term)
);
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  langs TEXT NOT NULL,              -- danh sách mã ngôn ngữ, cách nhau dấu phẩy
  specialty TEXT NOT NULL DEFAULT '',
  context TEXT NOT NULL DEFAULT '',
  save_transcript INTEGER NOT NULL DEFAULT 0,
  retention_days INTEGER NOT NULL DEFAULT 7,
  status TEXT NOT NULL DEFAULT 'cho',   -- cho | dang_chay | ket_thuc
  created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS segments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  data_enc TEXT NOT NULL,
  created_at REAL NOT NULL,
  UNIQUE(session_id, seq)
);
"""

DEFAULT_SETTINGS = {
    "stt_provider_id": None,
    "translate_primary_id": None,
    "translate_fallback_id": None,
    "org_name": "",
    "screen_note": "Bản dịch máy, chỉ để tham khảo",
}


class DB:
    def __init__(self, path: str):
        self._con = sqlite3.connect(path, check_same_thread=False)
        self._con.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._con.execute("PRAGMA foreign_keys = ON")
            self._con.executescript(SCHEMA)
            self._con.commit()

    def q(self, sql: str, args=()) -> list[dict]:
        with self._lock:
            cur = self._con.execute(sql, args)
            return [dict(r) for r in cur.fetchall()]

    def one(self, sql: str, args=()) -> dict | None:
        rows = self.q(sql, args)
        return rows[0] if rows else None

    def run(self, sql: str, args=()) -> int:
        with self._lock:
            cur = self._con.execute(sql, args)
            self._con.commit()
            return cur.lastrowid or cur.rowcount

    def many(self, sql: str, rows) -> None:
        with self._lock:
            self._con.executemany(sql, rows)
            self._con.commit()

    # cài đặt chung
    def get_settings(self) -> dict:
        out = dict(DEFAULT_SETTINGS)
        for r in self.q("SELECT k, v FROM settings"):
            out[r["k"]] = json.loads(r["v"])
        return out

    def set_settings(self, values: dict) -> None:
        for k, v in values.items():
            if k in DEFAULT_SETTINGS:
                self.run("INSERT INTO settings(k, v) VALUES(?, ?) "
                         "ON CONFLICT(k) DO UPDATE SET v = excluded.v", (k, json.dumps(v)))

    def purge_old_segments(self) -> int:
        now = time.time()
        return self.run(
            "DELETE FROM segments WHERE id IN (SELECT s.id FROM segments s JOIN sessions p "
            "ON p.id = s.session_id WHERE s.created_at < ? - p.retention_days * 86400)", (now,))
