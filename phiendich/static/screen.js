// Màn chiếu: hai dòng chữ lớn của ngôn ngữ đã chọn.
(async () => {
  const code = location.pathname.split("/").pop();
  const q = new URLSearchParams(location.search);
  const bang = new BangDoan();
  const info = await api(`/api/view/${code}`).catch(() => null);
  if (!info) { $("#dong").textContent = "Mã phiên không đúng"; return; }
  const cfg = {
    lang: q.get("lang") || (info.langs.includes("vi") ? "vi" : info.langs[0]),
    size: Number(q.get("size") || 56), bi: q.get("bi") === "1", xanh: q.get("xanh") === "1", lines: Number(q.get("lines") || 2),
  };
  $("#don_vi").textContent = info.org_name || "";
  $("#ghichu").textContent = info.note || "";
  const sel = $("#lang");
  info.langs.forEach((l) => sel.add(new Option(info.names[l] || l, l)));
  sel.value = cfg.lang; $("#size").value = cfg.size; $("#bi").checked = cfg.bi; $("#xanh").checked = cfg.xanh; $("#lines").value = cfg.lines;
  const doc = () => {
    cfg.lang = sel.value; cfg.size = Number($("#size").value) || 56; cfg.bi = $("#bi").checked;
    cfg.xanh = $("#xanh").checked; cfg.lines = Math.max(1, Math.min(4, Number($("#lines").value) || 2));
    const p = new URLSearchParams({ lang: cfg.lang, size: cfg.size, bi: cfg.bi ? 1 : 0, xanh: cfg.xanh ? 1 : 0, lines: cfg.lines });
    history.replaceState(null, "", `?${p}`);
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
    const segs = bang.list().filter((s) => chuCuaDoan(s, cfg.lang).text).slice(-cfg.lines);
    dong.innerHTML = segs.map((s, i) => {
      const goc = cfg.bi && s.src_lang !== cfg.lang ? `<div class="goc">${esc(s.src)}</div>` : "";
      return `<p class="d ${i < segs.length - 1 ? "cu" : ""}">${esc(chuCuaDoan(s, cfg.lang).text)}${goc}</p>`;
    }).join("");
  }
  ketNoi(`/ws/view/${code}`, (m) => {
    if (m.type === "hello") (m.history || []).forEach((s) => bang.add(s));
    if (m.type === "seg") bang.add(m);
    ve();
  });
  doc();
})();
