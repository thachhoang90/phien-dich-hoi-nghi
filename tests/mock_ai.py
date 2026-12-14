"""Máy chủ AI giả lập để chạy thử mà không tốn tiền, không cần khóa thật."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SEEN = []


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(n)
        SEEN.append({"path": self.path, "auth": self.headers.get("Authorization"), "xkey": self.headers.get("x-api-key")})
        if self.path.startswith("/hong/"):
            return self._json(500, {"error": "may chu hong"})
        if self.path.endswith("/audio/transcriptions"):
            SEEN[-1]["prompt_in_body"] = b"bronchiolitis" in raw
            return self._json(200, {"text": "Patients with bronchiolitis often need high flow nasal cannula."})
        data = json.loads(raw)
        sys = data.get("system") or data["messages"][0]["content"]
        if "into Vietnamese" in sys:
            out = "Trẻ viêm tiểu phế quản thường cần thở HFNC."
        elif "into French" in sys:
            out = "Les patients atteints de bronchiolite ont souvent besoin d'oxygène."
        else:
            out = "translated"
        SEEN[-1]["system"] = sys
        if self.path.endswith("/chat/completions"):
            return self._json(200, {"choices": [{"message": {"content": out}}], "usage": {"prompt_tokens": 50, "completion_tokens": 12}})
        if self.path.endswith("/v1/messages"):
            return self._json(200, {"content": [{"type": "text", "text": out}], "usage": {"input_tokens": 40, "output_tokens": 10}})
        return self._json(404, {})


def start(port=0):
    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
