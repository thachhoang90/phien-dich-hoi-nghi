"""Từ điển chuyên môn: nhập file, tìm thuật ngữ trong câu, dựng yêu cầu dịch, kiểm tra lại.

Mỗi dòng: ngôn ngữ gốc, thuật ngữ gốc, cách viết khác, bản dịch tiếng Việt chuẩn,
giữ nguyên (không dịch), chuyên khoa. Một bảng dùng cho cả hai chiều; dịch giữa
hai ngoại ngữ thì nối qua bản tiếng Việt chung.
"""
import csv
import io
import re
import unicodedata

from .langs import NAME_EN

COLS = {
    "src_lang": ["ngon_ngu_goc", "ngôn ngữ gốc", "ngon ngu goc", "lang", "src_lang"],
    "term": ["thuat_ngu_goc", "thuật ngữ gốc", "thuat ngu goc", "term", "nguồn"],
    "aliases": ["cach_viet_khac", "cách viết khác", "cách viết khác, viết tắt", "aliases"],
    "vi": ["ban_dich_vi", "bản dịch tiếng việt chuẩn", "bản dịch tiếng việt", "vi", "đích"],
    "keep": ["giu_nguyen", "giữ nguyên", "giữ nguyên, không dịch", "keep"],
    "specialty": ["chuyen_khoa", "chuyên khoa", "specialty"],
}
YES = {"co", "có", "x", "1", "yes", "true", "y"}
MAX_FILE = 5 * 1024 * 1024


def _norm_header(h: str) -> str:
    return (h or "").strip().lower()


def _map_headers(headers: list[str]) -> dict[str, int]:
    found = {}
    for i, h in enumerate(headers):
        nh = _norm_header(h)
        for key, names in COLS.items():
            if nh in names and key not in found:
                found[key] = i
    if "term" not in found or ("vi" not in found and "keep" not in found):
        raise ValueError("File cần ít nhất cột thuat_ngu_goc và ban_dich_vi (xem file tudien_mau.csv)")
    return found


def doc_file(name: str, data: bytes, default_lang: str = "en") -> list[dict]:
    if len(data) > MAX_FILE:
        raise ValueError("File từ điển lớn hơn 5 MB")
    if name.lower().endswith(".xlsx"):
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.worksheets[0]
        rows = [[("" if c is None else str(c)) for c in r] for r in ws.iter_rows(values_only=True)]
        wb.close()
    else:
        text = data.decode("utf-8-sig")
        dialect = csv.Sniffer().sniff(text[:2048], delimiters=",;\t") if text.strip() else csv.excel
        rows = list(csv.reader(io.StringIO(text), dialect))
    rows = [r for r in rows if any((c or "").strip() for c in r)]
    if not rows:
        return []
    m = _map_headers(rows[0])
    out = []
    for r in rows[1:]:
        def g(k):
            i = m.get(k)
            return (r[i] if i is not None and i < len(r) else "").strip()
        term = g("term")
        if not term:
            continue
        out.append({
            "src_lang": (g("src_lang") or default_lang).lower()[:5],
            "term": term,
            "aliases": g("aliases").replace(",", ";"),
            "vi": g("vi"),
            "keep": 1 if g("keep").lower() in YES else 0,
            "specialty": g("specialty"),
        })
    return out


def xuat_csv(rows: list[dict]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["ngon_ngu_goc", "thuat_ngu_goc", "cach_viet_khac", "ban_dich_vi", "giu_nguyen", "chuyen_khoa"])
    for r in rows:
        w.writerow([r["src_lang"], r["term"], r["aliases"], r["vi"], "có" if r["keep"] else "", r["specialty"]])
    return "﻿" + buf.getvalue()


def _fold(s: str) -> str:
    return unicodedata.normalize("NFC", s).casefold()


def _has(text_f: str, form: str) -> bool:
    f = _fold(form.strip())
    if not f:
        return False
    if re.search(r"[぀-ヿ一-鿿]", f):
        return f in text_f
    return re.search(r"(?<!\w)" + re.escape(f) + r"(?!\w)", text_f) is not None


class TuDien:
    def __init__(self, rows: list[dict], specialty: str = ""):
        sp = _fold(specialty)
        self.rows = [r for r in rows if not sp or not r["specialty"] or _fold(r["specialty"]) == sp]
        self._by_vi: dict[tuple[str, str], dict] = {}
        for r in self.rows:
            if r["vi"]:
                self._by_vi[(r["src_lang"], _fold(r["vi"]))] = r

    def _target_of(self, r: dict, tgt: str) -> str | None:
        if r["keep"]:
            return r["term"]
        if tgt == "vi":
            return r["vi"] or None
        if tgt == r["src_lang"]:
            return r["term"]
        other = self._by_vi.get((tgt, _fold(r["vi"]))) if r["vi"] else None
        return other["term"] if other else None

    def tim(self, text: str, src: str, tgt: str) -> list[tuple[str, str]]:
        """Các cặp (thuật ngữ trong câu gốc, cách dịch bắt buộc)."""
        tf = _fold(text)
        seen, out = set(), []
        for r in self.rows:
            if src == r["src_lang"]:
                forms = [r["term"]] + [a for a in r["aliases"].split(";") if a.strip()]
            elif src == "vi" and r["vi"]:
                forms = [r["vi"]]
            else:
                continue
            hit = next((f for f in forms if _has(tf, f)), None)
            if not hit:
                continue
            target = self._target_of(r, tgt)
            if target and (hit.lower(), target) not in seen:
                seen.add((hit.lower(), target))
                out.append((hit.strip(), target))
        return out

    def goi_y_nhan_dang(self, lang: str | None, limit: int = 600) -> str:
        terms = []
        for r in self.rows:
            if lang in (None, r["src_lang"]):
                terms.append(r["term"])
            elif lang == "vi" and r["vi"]:
                terms.append(r["vi"])
        out, n = [], 0
        for t in dict.fromkeys(terms):
            if n + len(t) + 2 > limit:
                break
            out.append(t)
            n += len(t) + 2
        return ", ".join(out)


def kiem_tra(translation: str, pairs: list[tuple[str, str]]) -> list[str]:
    """Thuật ngữ chuẩn không xuất hiện trong bản dịch."""
    tf = _fold(translation)
    return [t for _s, t in pairs if _fold(t) not in tf]


def yeu_cau_dich(src: str, tgt: str, text: str, prev: str, pairs: list[tuple[str, str]],
                 context: str) -> tuple[str, str]:
    sys = (
        f"You are a professional simultaneous interpreter at a medical conference. "
        f"Translate the speaker's words from {NAME_EN[src]} into {NAME_EN[tgt]} for on-screen subtitles. "
        "Output only the translation, no notes, no quotes. Keep numbers, units, drug and gene names exact. "
        "Keep the speaker's meaning; do not add or summarize."
    )
    if context:
        sys += f" Event context: {context[:300]}."
    if pairs:
        sys += " You MUST use these term translations: " + "; ".join(f"{s} => {t}" for s, t in pairs) + "."
    user = text if not prev else f"[Previous sentence, for context only, do not translate]: {prev}\n[Translate this]: {text}"
    return sys, user
