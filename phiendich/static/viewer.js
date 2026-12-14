// Trang đại biểu: chọn ngôn ngữ, xem phụ đề cuộn, chỉnh cỡ chữ.
(async () => {
  const code = location.pathname.split("/").pop();
  const bang = new BangDoan();
  let lang = localStorage.getItem("pd_lang") || "vi";
  let size = Number(localStorage.getItem("pd_size") || 20);
  const ds = $("#ds");
  let info;
  try { info = await api(`/api/view/${code}`); } catch (e) { $("#ten").textContent = "Mã phiên không đúng hoặc phiên đã bị xóa"; return; }
  if (!info.langs.includes(lang)) lang = info.langs.includes("vi") ? "vi" : info.langs[0];
  $("#ten").textContent = info.name;
  $("#ghichu").textContent = info.note || "";
  const nn = $("#ngonngu");
  info.langs.forEach((l) => {
    const b = document.createElement("button");
    b.className = "chip"; b.textContent = info.names[l] || l; b.dataset.l = l;
    b.onclick = () => { lang = l; localStorage.setItem("pd_lang", l); ve(true); };
    nn.appendChild(b);
  });
  $("#songngu").checked = localStorage.getItem("pd_bi") === "1";
  $("#songngu").onchange = (e) => { localStorage.setItem("pd_bi", e.target.checked ? "1" : "0"); ve(); };
  $("#nho").onclick = () => { size = Math.max(14, size - 2); ve(); };
  $("#to").onclick = () => { size = Math.min(44, size + 2); ve(); };
  document.addEventListener("click", giuManHinhSang, { once: true });

  function ve(cuon) {
    localStorage.setItem("pd_size", size);
    nn.querySelectorAll(".chip").forEach((b) => b.classList.toggle("chon", b.dataset.l === lang));
    const gan = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    ds.style.fontSize = size + "px";
    ds.innerHTML = bang.last(120).map((s) => {
      const c = chuCuaDoan(s, lang);
      const goc = $("#songngu").checked && lang !== s.src_lang ? `<div class="goc">${esc(s.src)}</div>` : "";
      return `<div class="doan">${c.cho ? '<span class="cho">đang dịch...</span>' : esc(c.text)}${goc}</div>`;
    }).join("");
    if (gan || cuon) window.scrollTo(0, document.body.scrollHeight);
  }

  ketNoi(`/ws/view/${code}`, (m) => {
    if (m.type === "hello") { (m.history || []).forEach((s) => bang.add(s)); ve(true); trangThai(m.status); }
    else if (m.type === "seg") { bang.add(m); ve(); }
    else if (m.type === "status") trangThai(m.status);
  }, (s) => { $("#tt").textContent = s === "on" ? "" : s === "gone" ? "Phiên không còn" : "Đang nối lại..."; });

  function trangThai(st) {
    const t = { cho: "Phiên chưa bắt đầu", tam_dung: "Tạm dừng", ket_thuc: "Phiên đã kết thúc" }[st];
    if (t) $("#tt").textContent = t; else $("#tt").textContent = "";
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
})();
