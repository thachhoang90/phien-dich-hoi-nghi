"""Ngôn ngữ hỗ trợ và nhận biết ngôn ngữ đơn giản theo chữ viết."""
import re

LANGS = {"vi": "Tiếng Việt", "en": "Tiếng Anh", "fr": "Tiếng Pháp", "zh": "Tiếng Trung", "ja": "Tiếng Nhật"}
NAME_EN = {"vi": "Vietnamese", "en": "English", "fr": "French", "zh": "Simplified Chinese", "ja": "Japanese"}

_KANA = re.compile(r"[぀-ヿ]")
_HAN = re.compile(r"[一-鿿]")
_VI = re.compile(r"[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]", re.I)
_FR_CHARS = re.compile(r"[éèêëàâçùûîïœ]", re.I)
_FR_WORDS = {"le", "la", "les", "des", "est", "et", "une", "du", "pour", "dans", "que", "qui", "avec", "sur", "pas", "nous", "vous"}
_EN_WORDS = {"the", "and", "of", "is", "to", "in", "with", "for", "that", "this", "are", "we", "was", "on", "it"}


def nhan_biet(text: str, allowed: list[str]) -> str:
    """Đoán ngôn ngữ của câu, chỉ chọn trong danh sách ngôn ngữ của phiên."""
    def pick(code: str) -> str | None:
        return code if code in allowed else None

    if _KANA.search(text):
        r = pick("ja")
        if r:
            return r
    if _HAN.search(text):
        r = pick("zh") or pick("ja")
        if r:
            return r
    if len(_VI.findall(text)) >= 2:
        r = pick("vi")
        if r:
            return r
    words = re.findall(r"[a-zA-Zàâçéèêëîïôûùüÿœ']+", text.lower())
    fr = sum(w in _FR_WORDS for w in words) + len(_FR_CHARS.findall(text))
    en = sum(w in _EN_WORDS for w in words)
    if fr > en and pick("fr"):
        return "fr"
    if pick("en"):
        return "en"
    return allowed[0]
