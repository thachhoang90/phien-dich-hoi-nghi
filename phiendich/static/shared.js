// Hàm dùng chung cho các trang: gọi API, kết nối WebSocket tự nối lại, gom đoạn phụ đề.
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, opts = {}) {
  const o = { headers: {}, ...opts };
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers["Content-Type"] = "application/json"; delete o.json; }
  const r = await fetch(path, o);
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new Error((data && data.detail) || r.statusText);
  return data;
}

function ketNoi(path, onMsg, onState) {
  let ws, tries = 0, closed = false;
  const open = () => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}${path}`);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => { tries = 0; onState && onState("on"); };
    ws.onmessage = (e) => onMsg(JSON.parse(e.data));
    ws.onclose = (e) => {
      onState && onState("off");
      if (closed || e.code === 4404 || e.code === 4401) { onState && onState(e.code === 4401 ? "auth" : "gone"); return; }
      setTimeout(open, Math.min(10000, 500 * 2 ** tries++));
    };
  };
  open();
  return { send: (d) => ws && ws.readyState === 1 && ws.send(d), close: () => { closed = true; ws && ws.close(); }, get ws() { return ws; } };
}

class BangDoan {
  constructor() { this.map = new Map(); }
  add(seg) { this.map.set(seg.seq, seg); }
  list() { return [...this.map.values()].sort((a, b) => a.seq - b.seq); }
  last(n) { return this.list().slice(-n); }
}

function chuCuaDoan(seg, lang) {
  if (lang === seg.src_lang) return { text: seg.src, cho: false };
  const t = seg.tr && seg.tr[lang];
  return { text: t || "", cho: !t && seg.stage !== "done" };
}

async function giuManHinhSang() {
  try { if ("wakeLock" in navigator) await navigator.wakeLock.request("screen"); } catch (_) {}
}
