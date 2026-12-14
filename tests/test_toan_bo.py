"""Chạy thử toàn bộ luồng với máy chủ AI giả lập: python -m pytest tests -q"""
import json
import os
import sqlite3
import struct
import sys
import tempfile
import time

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["NO_PROXY"] = "127.0.0.1,localhost"
os.environ["no_proxy"] = "127.0.0.1,localhost"

from tests import mock_ai  # noqa: E402

KHOA_GIA = "sk-thu-nghiem-khong-that-123456"


def wav(seconds=2.0, rate=16000):
    n = int(seconds * rate)
    hdr = b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) \
        + b"data" + struct.pack("<I", n * 2)
    return hdr + b"\x10\x00" * n


@pytest.fixture()
def env():
    srv = mock_ai.start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    d = tempfile.mkdtemp()
    os.environ["PD_DATA_DIR"] = d
    os.environ["PD_ADMIN_PASSWORD"] = "matkhau-thu-nghiem"
    import importlib
    from phiendich import config, main
    importlib.reload(config)
    importlib.reload(main)
    from fastapi.testclient import TestClient
    app = main.create_app()
    with TestClient(app) as c:
        yield c, base, d
    srv.shutdown()


def login(c):
    r = c.post("/api/login", json={"password": "matkhau-thu-nghiem"})
    assert r.status_code == 200


def test_thieu_mat_khau(monkeypatch):
    from phiendich import config
    monkeypatch.setattr(config, "ADMIN_PASSWORD", "ngan")
    with pytest.raises(SystemExit):
        config.check_admin_password()


def test_dang_nhap_va_chan(env):
    c, _, _ = env
    assert c.get("/api/providers").status_code == 401
    assert c.post("/api/login", json={"password": "sai"}).status_code == 401
    login(c)
    assert c.get("/api/providers").status_code == 200


def test_toan_bo_luong(env):
    c, base, datadir = env
    login(c)
    stt = c.post("/api/providers", json={"name": "stt", "purpose": "nhan_dang", "kind": "openai",
                                         "base_url": base + "/v1", "auth": "bearer", "model": "m", "key": KHOA_GIA}).json()["id"]
    hong = c.post("/api/providers", json={"name": "hong", "purpose": "dich", "kind": "openai",
                                          "base_url": base + "/hong/v1", "auth": "bearer", "model": "m", "key": KHOA_GIA}).json()["id"]
    claude = c.post("/api/providers", json={"name": "claude-qua-cong", "purpose": "dich", "kind": "anthropic",
                                            "base_url": base, "auth": "bearer", "model": "m", "key": KHOA_GIA,
                                            "via_gateway": True}).json()["id"]
    # khóa không bao giờ trả về trình duyệt
    listed = c.get("/api/providers").text
    assert KHOA_GIA not in listed and '"has_key":true' in listed.replace(" ", "")
    # khóa trong cơ sở dữ liệu đã mã hóa
    raw = sqlite3.connect(os.path.join(datadir, "phiendich.db")).execute("SELECT key_enc FROM providers").fetchall()
    assert all(KHOA_GIA not in (r[0] or "") for r in raw)
    # cổng trung gian không được dùng để nhận dạng
    gw = c.post("/api/providers", json={"name": "gw-stt", "purpose": "nhan_dang", "kind": "openai", "base_url": base + "/v1",
                                        "auth": "bearer", "model": "m", "via_gateway": True}).json()["id"]
    r = c.post(f"/api/providers/{gw}/test").json()
    assert not r["ok"] and "trung gian" in r["out"]
    # nhà cung cấp hỏng: lỗi không lộ khóa
    r = c.post(f"/api/providers/{hong}/test").json()
    assert not r["ok"] and KHOA_GIA not in r["out"]

    c.put("/api/settings", json={"stt_provider_id": stt, "translate_primary_id": hong, "translate_fallback_id": claude})
    csv_data = ("ngon_ngu_goc,thuat_ngu_goc,cach_viet_khac,ban_dich_vi,giu_nguyen,chuyen_khoa\n"
                "en,bronchiolitis,,viêm tiểu phế quản,,hô hấp\n"
                "en,high flow nasal cannula,HFNC,oxy dòng cao qua mũi,,hô hấp\n"
                "fr,bronchiolite,,viêm tiểu phế quản,,hô hấp\n").encode()
    r = c.post("/api/glossary/import", files={"file": ("td.csv", csv_data, "text/csv")})
    assert r.json()["so_dong"] == 3

    s = c.post("/api/sessions", json={"name": "Thử", "langs": ["en", "vi", "fr"], "save_transcript": True,
                                      "context": "hội thảo hô hấp nhi"}).json()
    assert c.get(f"/api/sessions/{s['id']}/qr.svg").headers["content-type"].startswith("image/svg")
    info = c.get(f"/api/view/{s['code']}").json()
    assert info["langs"] == ["en", "vi", "fr"]

    with c.websocket_connect(f"/ws/view/{s['code']}") as viewer, c.websocket_connect(f"/ws/console/{s['id']}") as con:
        assert json.loads(viewer.receive_text())["type"] == "hello"
        assert json.loads(con.receive_text())["type"] == "hello"
        con.send_text(json.dumps({"type": "status", "status": "dang_chay"}))
        assert json.loads(viewer.receive_text())["status"] == "dang_chay"
        con.send_bytes(wav())
        got = []
        deadline = time.time() + 10
        while time.time() < deadline:
            m = json.loads(viewer.receive_text())
            got.append(m)
            if m["type"] == "seg" and m["stage"] == "done":
                break
        done = got[-1]
        assert done["src_lang"] == "en"
        assert "viêm tiểu phế quản" in done["tr"]["vi"]
        assert done["tr"]["fr"].startswith("Les patients")
        assert done["provider"]["vi"] == "claude-qua-cong"   # bên chính hỏng, chuyển sang dự phòng
        # từ điển đã vào yêu cầu dịch, kể cả nối qua tiếng Việt sang tiếng Pháp
        sys_vi = [x for x in mock_ai.SEEN if x.get("system") and "into Vietnamese" in x["system"]][-1]["system"]
        assert "bronchiolitis => viêm tiểu phế quản" in sys_vi
        sys_fr = [x for x in mock_ai.SEEN if x.get("system") and "into French" in x["system"]][-1]["system"]
        assert "bronchiolitis => bronchiolite" in sys_fr
        # bản dịch tiếng Việt giả lập viết tắt HFNC thay vì từ chuẩn nên phải bị đánh dấu
        assert done["miss"].get("vi") == ["oxy dòng cao qua mũi"]
        assert "fr" not in done["miss"]
        # thuật ngữ được gửi làm gợi ý nhận dạng
        assert any(x.get("prompt_in_body") for x in mock_ai.SEEN)
        # sửa nhanh
        con.send_text(json.dumps({"type": "fix", "seq": done["seq"], "lang": "fr", "text": "Bronchiolite: oxygène."}))
        m = json.loads(viewer.receive_text())
        assert m["tr"]["fr"] == "Bronchiolite: oxygène." and m.get("edited")

    # biên bản đã lưu, mã hóa, xuất được
    raw = sqlite3.connect(os.path.join(datadir, "phiendich.db")).execute("SELECT data_enc FROM segments").fetchall()
    assert raw and all("bronchiolitis" not in r[0] for r in raw)
    txt = c.get(f"/api/sessions/{s['id']}/export?fmt=txt").text
    assert "Bronchiolite: oxygène." in txt
    srt = c.get(f"/api/sessions/{s['id']}/export?fmt=srt&lang=vi").text
    assert "00:00:00,000 -->" in srt


def test_tu_dien_xlsx(env):
    c, _, _ = env
    login(c)
    import io
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.append(["Ngôn ngữ gốc", "Thuật ngữ gốc", "Cách viết khác", "Bản dịch tiếng Việt chuẩn", "Giữ nguyên", "Chuyên khoa"])
    ws.append(["ja", "気管支炎", "", "viêm phế quản", "", ""])
    ws.append(["en", "Remdesivir", "", "", "có", ""])
    buf = io.BytesIO()
    wb.save(buf)
    r = c.post("/api/glossary/import", files={"file": ("td.xlsx", buf.getvalue())})
    assert r.json()["so_dong"] == 2
    rows = c.get("/api/glossary").json()
    assert {r["term"] for r in rows} == {"気管支炎", "Remdesivir"}


def test_nhan_biet_ngon_ngu():
    from phiendich.langs import nhan_biet
    allowed = ["vi", "en", "fr", "zh", "ja"]
    assert nhan_biet("Trẻ bị viêm tiểu phế quản cần thở oxy", allowed) == "vi"
    assert nhan_biet("The patient was admitted to the intensive care unit", allowed) == "en"
    assert nhan_biet("Le patient est arrivé avec une fièvre", allowed) == "fr"
    assert nhan_biet("患者需要吸氧", allowed) == "zh"
    assert nhan_biet("患者は酸素が必要です", allowed) == "ja"
