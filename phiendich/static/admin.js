// Trang quản trị: phiên, nhà cung cấp, từ điển, cài đặt.
const MAU = [
  { ten: "OpenAI dịch", md: "dich", kieu: "openai", url: "https://api.openai.com/v1", auth: "bearer", model: "gpt-6-luna" },
  { ten: "OpenAI nhận dạng", md: "nhan_dang", kieu: "openai", url: "https://api.openai.com/v1", auth: "bearer", model: "gpt-live-transcribe" },
  { ten: "Gemini", md: "dich", kieu: "openai", url: "https://generativelanguage.googleapis.com/v1beta/openai", auth: "bearer", model: "gemini-3.8-flash" },
  { ten: "Claude", md: "dich", kieu: "anthropic", url: "https://api.anthropic.com", auth: "x-api-key", model: "claude-haiku-5-5" },
  { ten: "DeepSeek", md: "dich", kieu: "openai", url: "https://api.deepseek.com", auth: "bearer", model: "deepseek-flash" },
  { ten: "KingOfAPI kiểu OpenAI", md: "dich", kieu: "openai", url: "https://kingofapi.store/v1", auth: "bearer", model: "gemini-4-neon", tg: true },
  { ten: "KingOfAPI kiểu Anthropic", md: "dich", kieu: "anthropic", url: "https://kingofapi.store", auth: "bearer", model: "claude-sonnet-5-5", tg: true },
  { ten: "Ollama trên máy", md: "dich", kieu: "openai", url: "http://localhost:11434/v1", auth: "none", model: "" },
  { ten: "Whisper trên máy", md: "nhan_dang", kieu: "whisper_may", url: "", auth: "none", model: "small" },
];
let NAMES = {}, suaNcc = null;

(async () => {
  const me = await api("/api/me");
  NAMES = me.langs;
  if (me.admin) moApp(); else $("#dangnhap").classList.remove("an");
})();

$("#vao").onclick = async () => {
  try { await api("/api/login", { method: "POST", json: { password: $("#mk").value } }); $("#dangnhap").classList.add("an"); moApp(); }
  catch (e) { $("#loi-dn").textContent = e.message; }
};
$("#mk").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#vao").click(); });
$("#ra").onclick = async () => { await api("/api/logout", { method: "POST" }); location.reload(); };

document.querySelectorAll("nav [data-tab]").forEach((b) => b.onclick = () => {
  document.querySelectorAll("nav [data-tab]").forEach((x) => x.classList.toggle("chon", x === b));
  document.querySelectorAll("[data-p]").forEach((p) => p.classList.toggle("an", p.dataset.p !== b.dataset.tab));
  ({ phien: taiPhien, ncc: taiNcc, tudien: taiTd, caidat: taiCd })[b.dataset.tab]();
});

function moApp() {
  $("#app").classList.remove("an");
  const pl = $("#p-langs");
  Object.entries(NAMES).forEach(([k, v]) => {
    pl.insertAdjacentHTML("beforeend", `<label style="margin:0"><input type="checkbox" value="${k}" ${k === "vi" || k === "en" ? "checked" : ""}> ${esc(v)}</label>`);
    ["#t-lmd", "#t-src", "#t-tgt"].forEach((s) => $(s).add(new Option(v, k)));
  });
  $("#t-lmd").value = "en"; $("#t-src").value = "en"; $("#t-tgt").value = "vi";
  MAU.forEach((m, i) => $("#n-mau").add(new Option(m.ten, i)));
  $("#n-mau").insertBefore(new Option("Chọn mẫu để điền sẵn", ""), $("#n-mau").firstChild); $("#n-mau").value = "";
  taiPhien();
}

// phiên
async function taiPhien() {
  const ds = await api("/api/sessions");
  const tt = { cho: "Chưa bắt đầu", dang_chay: "Đang dịch", tam_dung: "Tạm dừng", ket_thuc: "Đã kết thúc" };
  $("#ds-phien").innerHTML = ds.map((s) => `
    <div class="khung"><div class="hang" style="justify-content:space-between;align-items:flex-start">
      <div>
        <h3 style="margin:0 0 6px">${esc(s.name)}</h3>
        <div class="mo">${s.langs.split(",").map((l) => esc(NAMES[l] || l)).join(", ")} . ${esc(tt[s.status] || s.status)} . mã ${esc(s.code)}${s.save_transcript ? ` . lưu biên bản ${s.retention_days} ngày` : ""}</div>
        <div class="hang" style="margin-top:10px">
          <a href="/console/${s.id}"><button>Mở bàn điều khiển</button></a>
          <a href="/screen/${s.code}" target="_blank" rel="noopener">Màn chiếu</a>
          <a href="/v/${s.code}" target="_blank" rel="noopener">Trang đại biểu</a>
          <a href="/api/sessions/${s.id}/export?fmt=txt">Biên bản song ngữ</a>
          ${s.langs.split(",").map((l) => `<a href="/api/sessions/${s.id}/export?fmt=srt&lang=${l}">SRT ${esc(l)}</a>`).join(" ")}
          <button class="nguy nho" data-xoa-phien="${s.id}">Xóa</button>
        </div>
      </div>
      <img class="qr" src="/api/sessions/${s.id}/qr.svg" alt="Mã QR trang đại biểu">
    </div></div>`).join("") || '<p class="mo">Chưa có phiên nào.</p>';
}
$("#ds-phien").addEventListener("click", async (e) => {
  const id = e.target.dataset.xoaPhien;
  if (id && confirm("Xóa phiên này cùng biên bản đã lưu?")) { await api(`/api/sessions/${id}`, { method: "DELETE" }); taiPhien(); }
});
$("#p-tao").onclick = async () => {
  const langs = [...document.querySelectorAll("#p-langs input:checked")].map((x) => x.value);
  try {
    await api("/api/sessions", { method: "POST", json: { name: $("#p-ten").value, langs, specialty: $("#p-ck").value,
      context: $("#p-bc").value, save_transcript: $("#p-luu").checked, retention_days: Number($("#p-ngay").value) } });
    $("#p-loi").textContent = ""; $("#p-ten").value = ""; taiPhien();
  } catch (e) { $("#p-loi").textContent = e.message; }
};

// nhà cung cấp
$("#n-mau").onchange = () => {
  const m = MAU[$("#n-mau").value]; if (!m) return;
  $("#n-ten").value = m.ten; $("#n-md").value = m.md; $("#n-kieu").value = m.kieu; $("#n-url").value = m.url;
  $("#n-auth").value = m.auth; $("#n-model").value = m.model; $("#n-tg").checked = !!m.tg;
};
function formNcc() {
  return { name: $("#n-ten").value, purpose: $("#n-md").value, kind: $("#n-kieu").value, base_url: $("#n-url").value,
    auth: $("#n-auth").value, model: $("#n-model").value, temperature: $("#n-temp").value, via_gateway: $("#n-tg").checked,
    key: $("#n-khoa").value };
}
function xoaFormNcc() {
  suaNcc = null; ["#n-ten", "#n-url", "#n-model", "#n-temp", "#n-khoa"].forEach((s) => $(s).value = "");
  $("#n-khoa").placeholder = ""; $("#n-tg").checked = false; $("#n-huy").classList.add("an"); $("#n-luu").textContent = "Lưu nhà cung cấp";
}
$("#n-huy").onclick = xoaFormNcc;
$("#n-luu").onclick = async () => {
  try {
    if (suaNcc) await api(`/api/providers/${suaNcc}`, { method: "PUT", json: formNcc() });
    else await api("/api/providers", { method: "POST", json: formNcc() });
    $("#n-loi").textContent = ""; xoaFormNcc(); taiNcc();
  } catch (e) { $("#n-loi").textContent = e.message; }
};
let DS_NCC = [];
async function taiNcc() {
  DS_NCC = await api("/api/providers");
  $("#ds-ncc").innerHTML = DS_NCC.map((p) => `<tr>
    <td>${esc(p.name)}${p.via_gateway ? ' <span class="canh">trung gian</span>' : ""}</td>
    <td>${p.purpose === "dich" ? "Dịch" : "Nhận dạng"}</td><td>${esc(p.kind)}</td><td>${esc(p.model)}</td>
    <td>${p.has_key ? "Đã lưu" : p.auth === "none" ? "Không cần" : '<span class="canh">Chưa có</span>'}</td>
    <td class="hang"><button class="nho phu" data-thu="${p.id}">Thử kết nối</button><button class="nho phu" data-sua="${p.id}">Sửa</button><button class="nho nguy" data-xoa="${p.id}">Xóa</button></td></tr>`).join("");
}
$("#ds-ncc").addEventListener("click", async (e) => {
  const d = e.target.dataset;
  if (d.thu) {
    $("#n-thu").textContent = "Đang thử...";
    const r = await api(`/api/providers/${d.thu}/test`, { method: "POST" });
    $("#n-thu").textContent = `${r.ok ? "Được" : "Lỗi"} (${r.ms} ms): ${r.out}`;
  } else if (d.sua) {
    const p = DS_NCC.find((x) => String(x.id) === d.sua); suaNcc = p.id;
    $("#n-ten").value = p.name; $("#n-md").value = p.purpose; $("#n-kieu").value = p.kind; $("#n-url").value = p.base_url;
    $("#n-auth").value = p.auth; $("#n-model").value = p.model; $("#n-temp").value = p.temperature ?? ""; $("#n-tg").checked = !!p.via_gateway;
    $("#n-khoa").value = ""; $("#n-khoa").placeholder = p.has_key ? "Để trống nếu giữ khóa cũ" : "";
    $("#n-huy").classList.remove("an"); $("#n-luu").textContent = "Lưu thay đổi"; window.scrollTo(0, 0);
  } else if (d.xoa && confirm("Xóa nhà cung cấp này và khóa đã lưu?")) {
    await api(`/api/providers/${d.xoa}`, { method: "DELETE" }); taiNcc();
  }
});

// từ điển
async function taiTd() {
  const rows = await api(`/api/glossary?q=${encodeURIComponent($("#t-tim").value)}`);
  $("#ds-td").innerHTML = rows.map((r) => `<tr data-id="${r.id}">
    <td>${esc(r.src_lang)}</td><td>${esc(r.term)}</td><td>${esc(r.aliases)}</td><td>${esc(r.vi)}</td>
    <td>${r.keep ? "có" : ""}</td><td>${esc(r.specialty)}</td>
    <td class="hang"><button class="nho phu" data-sua-td="${r.id}">Sửa</button><button class="nho nguy" data-xoa-td="${r.id}">Xóa</button></td></tr>`).join("")
    || '<tr><td colspan="7" class="mo">Chưa có thuật ngữ.</td></tr>';
  $("#ds-td").rows_ = rows;
}
$("#t-tim").addEventListener("input", () => { clearTimeout(taiTd.t); taiTd.t = setTimeout(taiTd, 300); });
function hoiThuatNgu(r = {}) {
  const lang = prompt("Ngôn ngữ gốc (en, fr, zh, ja)", r.src_lang || "en"); if (!lang) return null;
  const term = prompt("Thuật ngữ gốc", r.term || ""); if (!term) return null;
  return { src_lang: lang, term, aliases: prompt("Cách viết khác, cách nhau dấu chấm phẩy", r.aliases || "") || "",
    vi: prompt("Bản dịch tiếng Việt chuẩn", r.vi || "") || "", keep: confirm("Giữ nguyên, không dịch? (OK là có)"),
    specialty: prompt("Chuyên khoa (có thể để trống)", r.specialty || "") || "" };
}
$("#t-them").onclick = async () => { const d = hoiThuatNgu(); if (d) { await api("/api/glossary", { method: "POST", json: d }).catch((e) => alert(e.message)); taiTd(); } };
$("#ds-td").addEventListener("click", async (e) => {
  const d = e.target.dataset;
  if (d.xoaTd && confirm("Xóa thuật ngữ?")) { await api(`/api/glossary/${d.xoaTd}`, { method: "DELETE" }); taiTd(); }
  if (d.suaTd) {
    const r = $("#ds-td").rows_.find((x) => String(x.id) === d.suaTd);
    const m = hoiThuatNgu(r); if (m) { await api(`/api/glossary/${r.id}`, { method: "PUT", json: m }).catch((err) => alert(err.message)); taiTd(); }
  }
});
$("#t-nhap").onclick = async () => {
  const f = $("#t-file").files[0]; if (!f) return;
  const fd = new FormData(); fd.append("file", f);
  try {
    const r = await api(`/api/glossary/import?lang=${$("#t-lmd").value}&replace=${$("#t-thay").checked ? 1 : 0}`, { method: "POST", body: fd });
    $("#t-kq").textContent = `Đã nhập ${r.so_dong} thuật ngữ.`; taiTd();
  } catch (e) { $("#t-kq").textContent = e.message; }
};
$("#t-thu").onclick = async () => {
  $("#t-thukq").textContent = "Đang dịch...";
  try {
    const r = await api("/api/glossary/try", { method: "POST", json: { text: $("#t-cau").value, src: $("#t-src").value, tgt: $("#t-tgt").value } });
    const pairs = r.pairs.map((p) => `${esc(p[0])} thành ${esc(p[1])}`).join("; ") || "không có";
    $("#t-thukq").innerHTML = `<p>${esc(r.out || "")}</p><p class="mo">Thuật ngữ bắt buộc: ${pairs}</p>`
      + (r.miss && r.miss.length ? `<p class="canh">Bản dịch chưa dùng: ${esc(r.miss.join(", "))}</p>` : "")
      + (r.err ? `<p class="loi">${esc(r.err)}</p>` : "");
  } catch (e) { $("#t-thukq").textContent = e.message; }
};

// cài đặt
async function taiCd() {
  const [cfg, ncc] = await Promise.all([api("/api/settings"), api("/api/providers")]);
  const dien = (sel, md, val) => {
    const s = $(sel); s.innerHTML = ""; s.add(new Option("Chưa chọn", ""));
    ncc.filter((p) => p.purpose === md).forEach((p) => s.add(new Option(p.name, p.id)));
    s.value = val ?? "";
  };
  dien("#c-stt", "nhan_dang", cfg.stt_provider_id); dien("#c-dich1", "dich", cfg.translate_primary_id); dien("#c-dich2", "dich", cfg.translate_fallback_id);
  $("#c-dv").value = cfg.org_name; $("#c-gc").value = cfg.screen_note;
}
$("#c-luu").onclick = async () => {
  const n = (v) => (v ? Number(v) : null);
  await api("/api/settings", { method: "PUT", json: { stt_provider_id: n($("#c-stt").value), translate_primary_id: n($("#c-dich1").value),
    translate_fallback_id: n($("#c-dich2").value), org_name: $("#c-dv").value, screen_note: $("#c-gc").value } });
  $("#c-kq").textContent = "Đã lưu.";
};
