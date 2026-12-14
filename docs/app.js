// Bản thử chạy hoàn toàn trên trình duyệt: thu âm, cắt đoạn theo khoảng lặng, gọi AI nhận dạng và dịch,
// đẩy phụ đề sang cửa sổ màn chiếu qua BroadcastChannel. Không có máy chủ.
(() => {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const { LANGS } = Loi;
  const loi = (t) => { $("#loi").textContent = t || ""; };
  const luu = (k, v) => localStorage.setItem("pd_" + k, JSON.stringify(v));
  const doc = (k, d) => { try { const v = JSON.parse(localStorage.getItem("pd_" + k)); return v ?? d; } catch { return d; } };

  // ---------- tab ----------
  document.querySelectorAll("nav [data-tab]").forEach((b) => b.onclick = () => {
    document.querySelectorAll("nav [data-tab]").forEach((x) => x.classList.toggle("chon", x === b));
    document.querySelectorAll("[data-p]").forEach((p) => p.classList.toggle("an", p.dataset.p !== b.dataset.tab));
  });

  // ---------- nhà cung cấp ----------
  const MAU = [
    { ten: "OpenAI", kind: "openai", base_url: "https://api.openai.com/v1", auth: "bearer", model_dich: "gpt-6-luna", model_nd: "gpt-live-transcribe" },
    { ten: "Gemini", kind: "openai", base_url: "https://generativelanguage.googleapis.com/v1beta/openai", auth: "bearer", model_dich: "gemini-3.8-flash" },
    { ten: "Claude", kind: "anthropic", base_url: "https://api.anthropic.com", auth: "x-api-key", model_dich: "claude-haiku-5-5" },
    { ten: "DeepSeek", kind: "openai", base_url: "https://api.deepseek.com", auth: "bearer", model_dich: "deepseek-flash" },
    { ten: "KingOfAPI kiểu OpenAI", kind: "openai", base_url: "https://kingofapi.store/v1", auth: "bearer", model_dich: "gemini-4-neon" },
    { ten: "KingOfAPI kiểu Anthropic", kind: "anthropic", base_url: "https://kingofapi.store", auth: "bearer", model_dich: "claude-sonnet-5-5" },
    { ten: "Tự nhập", kind: "openai", base_url: "", auth: "bearer", model_dich: "" },
  ];
  const VAI = [
    { id: "stt", ten: "Nhận dạng giọng nói", mo: "Chuyển lời nói thành chữ. Cần dịch vụ có API kiểu OpenAI /audio/transcriptions, thường là OpenAI.", mauMacDinh: 0 },
    { id: "chinh", ten: "Dịch chính", mo: "Dịch câu sang các ngôn ngữ còn lại, có kèm từ điển.", mauMacDinh: 0 },
    { id: "phu", ten: "Dịch dự phòng (không bắt buộc)", mo: "Dùng khi dịch chính lỗi. Để trống khóa nếu không dùng.", mauMacDinh: 2 },
  ];
  let nho = doc("nho", false);
  const khoKhoa = () => (nho ? localStorage : sessionStorage);
  const layKhoa = (id) => khoKhoa().getItem("pd_khoa_" + id) || "";
  const datKhoa = (id, v) => { localStorage.removeItem("pd_khoa_" + id); sessionStorage.removeItem("pd_khoa_" + id); if (v) khoKhoa().setItem("pd_khoa_" + id, v); };
  const ncc = doc("ncc", {});
  VAI.forEach((v) => {
    if (!ncc[v.id]) { const m = MAU[v.mauMacDinh]; ncc[v.id] = { name: m.ten, kind: m.kind, base_url: m.base_url, auth: m.auth, model: v.id === "stt" ? m.model_nd : m.model_dich }; }
  });
  const cauHinh = (id) => ({ ...ncc[id], key: layKhoa(id) });

  $("#nho").checked = nho;
  $("#nho").onchange = () => {
    const ks = VAI.map((v) => [v.id, layKhoa(v.id)]);
    nho = $("#nho").checked; luu("nho", nho);
    ks.forEach(([id, k]) => datKhoa(id, k));
  };
  $("#xoa-khoa").onclick = () => { VAI.forEach((v) => datKhoa(v.id, "")); veNcc(); };

  function veNcc() {
    $("#ds-ncc").innerHTML = VAI.map((v) => {
      const p = ncc[v.id];
      return `<div class="khung" data-vai="${v.id}"><h2>${esc(v.ten)}</h2><p class="mo">${esc(v.mo)}</p>
        <div class="luoi">
          <div><label>Mẫu có sẵn</label><select data-f="mau"><option value="">Chọn để điền sẵn</option>${MAU.map((m, i) => `<option value="${i}">${esc(m.ten)}</option>`).join("")}</select></div>
          <div><label>Tên hiển thị</label><input data-f="name" value="${esc(p.name)}"></div>
          <div><label>Kiểu API</label><select data-f="kind"><option value="openai">OpenAI và tương thích</option><option value="anthropic">Anthropic</option></select></div>
          <div><label>Địa chỉ gốc</label><input data-f="base_url" value="${esc(p.base_url)}"></div>
          <div><label>Cách gửi khóa</label><select data-f="auth"><option value="bearer">Authorization Bearer</option><option value="x-api-key">x-api-key</option><option value="none">Không cần khóa</option></select></div>
          <div><label>Model</label><input data-f="model" value="${esc(p.model)}"></div>
          <div><label>Khóa API</label><input data-f="key" type="password" autocomplete="off" placeholder="${layKhoa(v.id) ? "Đã có khóa, nhập để thay" : "Dán khóa vào đây"}"></div>
        </div>
        <div class="hang"><button data-f="thu" class="phu">Thử kết nối</button><span data-f="kq" class="mo"></span></div></div>`;
    }).join("");
    document.querySelectorAll("[data-vai]").forEach((box) => {
      const id = box.dataset.vai, f = (n) => box.querySelector(`[data-f="${n}"]`);
      f("kind").value = ncc[id].kind; f("auth").value = ncc[id].auth;
      ["name", "kind", "base_url", "auth", "model"].forEach((n) => f(n).addEventListener("change", () => { ncc[id][n] = f(n).value.trim(); luu("ncc", ncc); }));
      f("key").addEventListener("change", () => { datKhoa(id, f("key").value.trim()); f("key").value = ""; f("key").placeholder = layKhoa(id) ? "Đã có khóa, nhập để thay" : "Dán khóa vào đây"; });
      f("mau").onchange = () => {
        const m = MAU[f("mau").value]; if (!m) return;
        Object.assign(ncc[id], { name: m.ten, kind: m.kind, base_url: m.base_url, auth: m.auth, model: (id === "stt" ? m.model_nd : m.model_dich) || "" });
        luu("ncc", ncc); veNcc();
      };
      f("thu").onclick = async () => {
        const kq = f("kq"); kq.className = "mo"; kq.textContent = "Đang thử...";
        const p = cauHinh(id);
        try {
          if (id === "stt") { await Loi.nhanDang(fetch.bind(window), p, new Blob([wav(new Int16Array(16000))], { type: "audio/wav" }), "en", ""); kq.textContent = "Kết nối được."; }
          else { const r = await Loi.dich(fetch.bind(window), p, "Translate English to Vietnamese. Output only the translation.", "Good morning, doctors."); kq.textContent = "Kết nối được: " + r.text; }
          kq.className = "tot";
        } catch (e) { kq.className = "loi"; kq.textContent = e.message; }
      };
    });
  }
  veNcc();

  // ---------- từ điển ----------
  let tuDien = doc("tudien", []);
  const luuTd = () => { luu("tudien", tuDien); veTd(); };
  Object.entries(LANGS).forEach(([k, v]) => $("#td-l").add(new Option(v, k)));
  $("#td-l").value = "en";
  function themDong(r) {
    const i = tuDien.findIndex((x) => x.src_lang === r.src_lang && x.term.toLowerCase() === r.term.toLowerCase());
    if (i >= 0) tuDien[i] = r; else tuDien.push(r);
  }
  function veTd() {
    $("#td-tt").textContent = `${tuDien.length} thuật ngữ.`;
    $("#td-ds").innerHTML = tuDien.map((r, i) => `<tr><td>${esc(LANGS[r.src_lang] || r.src_lang)}</td><td>${esc(r.term)}</td><td>${esc(r.aliases)}</td><td>${r.keep ? "(giữ nguyên)" : esc(r.vi)}</td><td>${esc(r.specialty)}</td><td><button class="phu" data-xoa="${i}">Xóa</button></td></tr>`).join("");
  }
  $("#td-ds").onclick = (e) => { const i = e.target.dataset.xoa; if (i !== undefined) { tuDien.splice(Number(i), 1); luuTd(); } };
  $("#td-them").onclick = () => {
    const term = $("#td-term").value.trim(); if (!term) return;
    themDong({ src_lang: $("#td-l").value, term, aliases: $("#td-alias").value.trim().replace(/,/g, ";"), vi: $("#td-vi").value.trim(), keep: $("#td-keep").checked ? 1 : 0, specialty: $("#td-sp").value.trim() });
    ["#td-term", "#td-alias", "#td-vi"].forEach((s) => $(s).value = ""); $("#td-keep").checked = false; luuTd();
  };
  const nhapTd = (text) => { const rows = Loi.docTuDien(text); rows.forEach(themDong); luuTd(); $("#td-tt").textContent = `Đã nhập ${rows.length} dòng, tổng ${tuDien.length} thuật ngữ.`; };
  $("#td-file").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { $("#td-tt").textContent = "File lớn hơn 5 MB."; return; }
    try { nhapTd(await f.text()); } catch (er) { $("#td-tt").textContent = er.message; }
    e.target.value = "";
  };
  $("#td-mau").onclick = async () => { try { nhapTd(await (await fetch("tudien_mau.csv")).text()); } catch (er) { $("#td-tt").textContent = er.message; } };
  $("#td-xuat").onclick = () => taiVe("tudien.csv", Loi.xuatCsv(tuDien), "text/csv");
  $("#td-xoa").onclick = () => { if (confirm("Xóa toàn bộ từ điển trong trình duyệt này?")) { tuDien = []; luuTd(); } };
  veTd();

  // ---------- phiên ----------
  const caiDat = doc("phien", { langs: ["vi", "en"], src: "auto", ngucanh: "", chuyenkhoa: "" });
  Object.entries(LANGS).forEach(([k, v]) => {
    $("#langs").insertAdjacentHTML("beforeend", `<label class="nhe"><input type="checkbox" value="${k}" ${caiDat.langs.includes(k) ? "checked" : ""}> ${esc(v)}</label>`);
  });
  $("#ngucanh").value = caiDat.ngucanh; $("#chuyenkhoa").value = caiDat.chuyenkhoa;
  const langs = () => caiDat.langs;
  function dsNguon() {
    const src = $("#src"), cu = caiDat.src; src.innerHTML = "";
    src.add(new Option("Tự nhận biết", "auto"));
    langs().forEach((l) => src.add(new Option(LANGS[l], l)));
    src.value = langs().includes(cu) ? cu : "auto";
    const s2 = $("#srt-lang"), c2 = s2.value; s2.innerHTML = "";
    langs().forEach((l) => s2.add(new Option(LANGS[l], l)));
    if (langs().includes(c2)) s2.value = c2;
  }
  $("#langs").onchange = () => {
    const ds = [...document.querySelectorAll("#langs input:checked")].map((x) => x.value);
    if (ds.length < 2) { loi("Cần chọn ít nhất hai ngôn ngữ."); document.querySelector(`#langs input[value="${caiDat.langs[0]}"]`).checked = true; return; }
    caiDat.langs = ds; luu("phien", caiDat); dsNguon(); veDoan(); chao(); loi("");
  };
  $("#src").onchange = () => { caiDat.src = $("#src").value; luu("phien", caiDat); };
  ["ngucanh", "chuyenkhoa"].forEach((k) => $("#" + k).onchange = () => { caiDat[k] = $("#" + k).value.trim(); luu("phien", caiDat); });
  dsNguon();

  // ---------- màn chiếu ----------
  const kenh = new BroadcastChannel("phiendich-phude");
  const segs = new Map();
  const dsSeg = () => [...segs.values()].sort((a, b) => a.seq - b.seq);
  const chao = () => kenh.postMessage({ type: "hello", langs: langs(), segs: dsSeg().slice(-20).filter((s) => !s.cho), note: caiDat.ngucanh });
  kenh.onmessage = (e) => { if (e.data && e.data.type === "can") chao(); };
  const phat = (s) => kenh.postMessage({ type: "seg", seg: s });
  $("#manchieu").onclick = () => window.open("manchieu.html", "manchieu", "popup,width=1280,height=720");

  // ---------- danh sách đoạn ----------
  const tk = { giay: 0, doan: 0, vao: 0, ra: 0, loi: 0 };
  const veTk = () => { $("#sochi").textContent = `Đã xử lý ${Math.round(tk.giay)} giây âm thanh, ${tk.doan} đoạn, token vào ${tk.vao}, token ra ${tk.ra}, lỗi ${tk.loi}.`; };
  function veDoan() {
    const box = $("#ds-doan");
    const gan = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
    const ls = langs();
    box.innerHTML = dsSeg().slice(-80).map((s) => `<div class="hangdoan c${Math.min(5, ls.length)}">${ls.map((l) => {
      const goc = l === s.src_lang, thieu = s.miss && s.miss[l] && s.miss[l].length;
      const ms = goc ? (s.ms.stt ? `nhận dạng ${s.ms.stt} ms` : "") : s.ms[l] ? `dịch ${s.ms[l]} ms, ${s.prov[l] || ""}` : "";
      const ghi = thieu ? ` <span class="canh">thiếu thuật ngữ: ${esc(s.miss[l].join(", "))}</span>` : "";
      const chu = s.cho ? (goc || !s.src_lang ? "..." : "") : Loi.chuCua(s, l);
      return `<div><div class="tieude">${esc(LANGS[l])}${goc ? " (gốc)" : ""} ${esc(ms)}${ghi}</div><div class="o ${thieu ? "thieu" : ""}" contenteditable="${s.cho ? "false" : "true"}" data-seq="${s.seq}" data-l="${l}">${esc(chu)}</div></div>`;
    }).join("")}</div>`).join("");
    if (gan) box.scrollTop = box.scrollHeight;
  }
  $("#ds-doan").addEventListener("focusout", (e) => {
    const el = e.target.closest(".o"); if (!el) return;
    const s = segs.get(Number(el.dataset.seq)), l = el.dataset.l; if (!s) return;
    const moi = el.innerText.trim(); if (!moi || moi === Loi.chuCua(s, l)) return;
    if (l === s.src_lang) s.src = moi; else s.tr[l] = moi;
    if (s.miss) delete s.miss[l];
    phat(s); veDoan();
  });

  // ---------- xử lý một đoạn ----------
  const MAX_SONG_SONG = 3;
  let dangChay = 0, seqMoi = 0; const hang = []; const cauTruoc = {};
  function xepHang(blob, t0, t1) { hang.push({ blob, t0, t1, seq: ++seqMoi }); tiep(); }
  function tiep() { while (dangChay < MAX_SONG_SONG && hang.length) { const v = hang.shift(); dangChay++; xuLy(v).finally(() => { dangChay--; tiep(); }); } }

  async function dichMot(src, tgt, text, prev, td) {
    const pairs = td.tim(text, src, tgt);
    const [sys, user] = Loi.yeuCauDich(src, tgt, text, prev, pairs, caiDat.ngucanh);
    const f = fetch.bind(window), t = performance.now();
    let r, ten;
    try { const p = cauHinh("chinh"); r = await Loi.dich(f, p, sys, user); ten = p.name; }
    catch (e1) {
      const p2 = cauHinh("phu");
      if (!p2.base_url || (p2.auth !== "none" && !p2.key)) throw e1;
      try { r = await Loi.dich(f, p2, sys, user); ten = p2.name + " (dự phòng)"; }
      catch (e2) { throw new Error(e1.message + "\n" + e2.message); }
    }
    tk.vao += r.tok.in; tk.ra += r.tok.out;
    return { text: r.text, ten, ms: Math.round(performance.now() - t), miss: Loi.kiemTra(r.text, pairs) };
  }

  async function xuLy({ blob, t0, t1, seq }) {
    const s = { seq, t0, t1, src: "", src_lang: "", tr: {}, miss: {}, ms: {}, prov: {}, cho: true };
    segs.set(seq, s); veDoan();
    const td = new Loi.TuDien(tuDien, caiDat.chuyenkhoa);
    const ls = langs().slice(), hint = caiDat.src === "auto" ? null : caiDat.src;
    try {
      const t = performance.now();
      const text = await Loi.nhanDang(fetch.bind(window), cauHinh("stt"), blob, hint, td.goiY(hint));
      s.ms.stt = Math.round(performance.now() - t);
      tk.giay += (t1 - t0) / 1000;
      if (!text || Loi.laRac(text)) { segs.delete(seq); veDoan(); veTk(); return; }
      s.src = text; s.src_lang = hint || Loi.nhanBiet(text, ls);
      veDoan();
      const prev = cauTruoc[s.src_lang] || ""; cauTruoc[s.src_lang] = text;
      const dich = ls.filter((l) => l !== s.src_lang);
      const kq = await Promise.allSettled(dich.map((l) => dichMot(s.src_lang, l, text, prev, td)));
      const loiDich = [];
      kq.forEach((r, i) => {
        const l = dich[i];
        if (r.status === "fulfilled") { s.tr[l] = r.value.text; s.ms[l] = r.value.ms; s.prov[l] = r.value.ten; if (r.value.miss.length) s.miss[l] = r.value.miss; }
        else { s.tr[l] = ""; loiDich.push(`${LANGS[l]}: ${r.reason.message}`); }
      });
      if (loiDich.length) { tk.loi++; loi(loiDich.join("\n")); } else loi("");
      s.cho = false; tk.doan++;
      phat(s);
    } catch (e) {
      tk.loi++; loi(e.message); segs.delete(seq);
    }
    veDoan(); veTk();
  }

  // ---------- thu âm ----------
  const RATE = 16000, FRAME = 320;
  let ctx, node, stream, srcNode, fileSrc, dangThu = false, mocBatDau = 0, soMau = 0;
  let buf = new Float32Array(0), pre = [], seg = [], speechFrames = 0, silent = 0, noise = 0.004, inSpeech = false, segBatDau = 0;
  let du = new Float32Array(0), pha = 0;

  async function dsMic() {
    const sel = $("#mic"); sel.innerHTML = "";
    try {
      const ds = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
      ds.forEach((d, i) => sel.add(new Option(d.label || `Micro ${i + 1}`, d.deviceId)));
    } catch { /* trình duyệt cũ */ }
    if (!sel.options.length) sel.add(new Option("Micro mặc định", ""));
  }
  async function moAudio() {
    if (ctx) return;
    ctx = new AudioContext();
    await ctx.audioWorklet.addModule("worklet.js");
    node = new AudioWorkletNode(ctx, "thu-am");
    node.port.onmessage = (e) => { if (dangThu) nhan(e.data, ctx.sampleRate); };
  }
  function hamGiam(chunk, rate) {
    if (rate === RATE) return chunk;
    const input = new Float32Array(du.length + chunk.length); input.set(du); input.set(chunk, du.length);
    const ratio = rate / RATE, out = [];
    let i = 0;
    while (pha + (i + 1) * ratio <= input.length) {
      const a = Math.floor(pha + i * ratio), b = Math.max(a + 1, Math.floor(pha + (i + 1) * ratio));
      let s = 0; for (let k = a; k < b; k++) s += input[k];
      out.push(s / (b - a)); i++;
    }
    const het = pha + i * ratio, cat = Math.floor(het);
    pha = het - cat; du = input.slice(cat);
    return Float32Array.from(out);
  }
  function nhan(chunk, rate) {
    const d = hamGiam(chunk, rate);
    const nb = new Float32Array(buf.length + d.length); nb.set(buf); nb.set(d, buf.length); buf = nb;
    while (buf.length >= FRAME) { khung(buf.subarray(0, FRAME)); buf = buf.slice(FRAME); soMau += FRAME; }
  }
  function khung(f) {
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    const nguong = Math.max(0.006, noise * (5.5 - Number($("#nhay").value) * 0.4));
    const noi = rms > nguong;
    if (!noi) noise = noise * 0.995 + rms * 0.005;
    const m = $("#muc"); m.firstElementChild.style.width = Math.min(100, rms * 600) + "%"; m.classList.toggle("noi", noi);
    const fr = new Float32Array(f);
    if (!inSpeech) {
      pre.push(fr); if (pre.length > 10) pre.shift();
      if (noi) { inSpeech = true; segBatDau = soMau - (pre.length - 1) * FRAME; seg = pre.slice(); pre = []; speechFrames = 1; silent = 0; }
      return;
    }
    seg.push(fr);
    if (noi) { speechFrames++; silent = 0; } else silent++;
    const imMs = Number($("#im").value) || 700, maxF = (Number($("#dai").value) || 12) * 50;
    if ((silent * 20 >= imMs && seg.length >= 60) || seg.length >= maxF) catDoan();
    else if (silent * 20 >= imMs * 2) { inSpeech = false; seg = []; }
  }
  function catDoan() {
    const frames = seg; seg = []; inSpeech = false;
    if (speechFrames < 20) return;
    const pcm = new Int16Array(frames.length * FRAME);
    let k = 0; for (const fr of frames) for (let i = 0; i < fr.length; i++) pcm[k++] = Math.max(-1, Math.min(1, fr[i])) * 0x7fff;
    const t0 = (segBatDau / RATE) * 1000, t1 = t0 + (pcm.length / RATE) * 1000;
    xepHang(new Blob([wav(pcm)], { type: "audio/wav" }), mocBatDau + t0, mocBatDau + t1);
  }
  function wav(pcm) {
    const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
    const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 36 + pcm.length * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true);
    v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, pcm.length * 2, true);
    new Int16Array(b, 44).set(pcm);
    return b;
  }
  function kiemTraTruoc() {
    const p = cauHinh("stt"), q = cauHinh("chinh");
    if (!p.base_url || !p.model || (p.auth !== "none" && !p.key)) return "Chưa có khóa hoặc model cho phần Nhận dạng giọng nói (tab Kết nối AI).";
    if (!q.base_url || !q.model || (q.auth !== "none" && !q.key)) return "Chưa có khóa hoặc model cho phần Dịch chính (tab Kết nối AI).";
    return "";
  }
  async function batDau(tuFile) {
    const thieu = kiemTraTruoc(); if (thieu) { loi(thieu); return false; }
    loi("");
    await moAudio(); await ctx.resume();
    if (!tuFile) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $("#mic").value ? { exact: $("#mic").value } : undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      srcNode = ctx.createMediaStreamSource(stream); srcNode.connect(node);
      dsMic();
    }
    dangThu = true;
    $("#trangthai").textContent = "Đang dịch"; $("#batdau").disabled = true; $("#dung").disabled = false;
    return true;
  }
  function tamDung() {
    if (inSpeech) catDoan();
    dangThu = false;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (srcNode) { srcNode.disconnect(); srcNode = null; }
    $("#nghe").pause();
    $("#trangthai").textContent = "Tạm dừng"; $("#batdau").disabled = false; $("#dung").disabled = true;
  }
  $("#batdau").onclick = () => batDau(false).catch((e) => loi("Không mở được micro: " + e.message + ". Trang cần chạy qua HTTPS và được phép dùng micro."));
  $("#dung").onclick = tamDung;
  $("#file").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (stream) tamDung();
    await moAudio();
    const a = $("#nghe"); a.classList.remove("an"); a.src = URL.createObjectURL(f);
    if (!fileSrc) { fileSrc = ctx.createMediaElementSource(a); fileSrc.connect(node); fileSrc.connect(ctx.destination); }
    a.onplay = async () => { if (!dangThu && !(await batDau(true))) a.pause(); };
    a.onended = () => { if (dangThu) tamDung(); };
  };

  // ---------- biên bản ----------
  function taiVe(ten, noiDung, kieu) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([noiDung], { type: kieu + ";charset=utf-8" }));
    a.download = ten; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const ngay = () => new Date().toISOString().slice(0, 10);
  $("#tai-txt").onclick = () => taiVe(`bienban_${ngay()}.txt`, Loi.xuatTxt(dsSeg().filter((s) => !s.cho), langs()), "text/plain");
  $("#tai-srt").onclick = () => taiVe(`phude_${$("#srt-lang").value}_${ngay()}.srt`, Loi.xuatSrt(dsSeg().filter((s) => !s.cho), $("#srt-lang").value), "application/x-subrip");
  $("#xoa-bb").onclick = () => { if (confirm("Xóa toàn bộ nguyên văn và bản dịch đang hiện?")) { segs.clear(); soMau = 0; Object.keys(cauTruoc).forEach((k) => delete cauTruoc[k]); kenh.postMessage({ type: "clear" }); veDoan(); } };
  window.addEventListener("beforeunload", (e) => { if (segs.size) { e.preventDefault(); e.returnValue = ""; } });

  if (!window.isSecureContext) loi("Trang đang mở không qua HTTPS nên trình duyệt sẽ không cho dùng micro.");
  dsMic(); veTk();
  // dùng cho việc thử tự động
  window.__pd = { xepHang, segs, wav };
})();
