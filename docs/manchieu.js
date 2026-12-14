// Màn chiếu: nhận phụ đề từ tab Phiên dịch trên cùng trình duyệt, hiện chữ lớn.
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const segs = new Map();
  let langs = ["vi", "en"];
  const q = new URLSearchParams(location.search);
  const cfg = { lang: q.get("lang") || "vi", size: Number(q.get("size") || 56), bi: q.get("bi") === "1", xanh: q.get("xanh") === "1", lines: Number(q.get("lines") || 2) };
  const sel = $("#lang");
  function dsLang() {
    sel.innerHTML = "";
    langs.forEach((l) => sel.add(new Option(Loi.LANGS[l] || l, l)));
    if (!langs.includes(cfg.lang)) cfg.lang = langs.includes("vi") ? "vi" : langs[0];
    sel.value = cfg.lang;
  }
  $("#size").value = cfg.size; $("#bi").checked = cfg.bi; $("#xanh").checked = cfg.xanh; $("#lines").value = cfg.lines;
  const doc = () => {
    cfg.lang = sel.value; cfg.size = Number($("#size").value) || 56; cfg.bi = $("#bi").checked;
    cfg.xanh = $("#xanh").checked; cfg.lines = Math.max(1, Math.min(4, Number($("#lines").value) || 2));
    history.replaceState(null, "", "?" + new URLSearchParams({ lang: cfg.lang, size: cfg.size, bi: cfg.bi ? 1 : 0, xanh: cfg.xanh ? 1 : 0, lines: cfg.lines }));
    ve();
  };
  ["#lang", "#size", "#bi", "#xanh", "#lines"].forEach((s) => $(s).addEventListener("change", doc));
  document.addEventListener("keydown", (e) => {
    if (e.key === "c" || e.key === "C") $("#cai").classList.toggle("an");
    if (e.key === "f" || e.key === "F") document.documentElement.requestFullscreen?.();
  });
  function ve() {
    document.body.classList.toggle("xanh", cfg.xanh);
    const dong = $("#dong");
    dong.style.fontSize = cfg.size + "px";
    const ds = [...segs.values()].sort((a, b) => a.seq - b.seq).filter((s) => Loi.chuCua(s, cfg.lang)).slice(-cfg.lines);
    dong.innerHTML = ds.map((s, i) => {
      const goc = cfg.bi && s.src_lang !== cfg.lang ? `<div class="goc">${esc(s.src)}</div>` : "";
      return `<p class="d ${i < ds.length - 1 ? "cu" : ""}">${esc(Loi.chuCua(s, cfg.lang))}${goc}</p>`;
    }).join("");
  }
  const kenh = new BroadcastChannel("phiendich-phude");
  kenh.onmessage = (e) => {
    const m = e.data || {};
    if (m.type === "hello") { langs = m.langs; dsLang(); segs.clear(); (m.segs || []).forEach((s) => segs.set(s.seq, s)); $("#ghichu").textContent = m.note || ""; }
    else if (m.type === "seg") segs.set(m.seg.seq, m.seg);
    else if (m.type === "clear") segs.clear();
    ve();
  };
  kenh.postMessage({ type: "can" });
  dsLang(); doc();
  $("#dong").textContent = "Đang chờ phụ đề từ tab Phiên dịch...";
})();
