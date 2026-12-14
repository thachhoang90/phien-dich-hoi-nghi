// Bàn điều khiển: thu âm trong trình duyệt, cắt đoạn theo khoảng lặng, gửi lên máy chủ, xem và sửa bản dịch.
(async () => {
  const sid = location.pathname.split("/").pop();
  let s, names;
  try { s = await api(`/api/sessions/${sid}`); names = (await api("/api/me")).langs; }
  catch (e) { location.href = "/admin"; return; }
  const langs = s.langs.split(",");
  $("#ten").textContent = s.name;
  const src = $("#src");
  src.add(new Option("Tự nhận biết", "auto"));
  langs.forEach((l) => src.add(new Option(names[l] || l, l)));
  const bang = new BangDoan();
  const loi = (t) => { $("#loi").textContent = t || ""; };

  const conn = ketNoi(`/ws/console/${sid}`, (m) => {
    if (m.type === "hello") { (m.history || []).forEach((x) => bang.add(x)); src.value = m.src_mode; hienTrangThai(m.status); thongKe(m.stats); ve(); }
    else if (m.type === "seg") { bang.add(m); ve(); }
    else if (m.type === "status") hienTrangThai(m.status);
    else if (m.type === "err") loi(m.msg);
    else if (m.type === "stats") thongKe(m);
  }, (st) => { $("#kn").textContent = st === "on" ? "Đã kết nối" : st === "auth" ? "Hết phiên đăng nhập" : "Mất kết nối, đang nối lại..."; });

  src.onchange = () => conn.send(JSON.stringify({ type: "src", lang: src.value }));

  function hienTrangThai(st) {
    $("#trangthai").textContent = { cho: "Chưa bắt đầu", dang_chay: "Đang dịch", tam_dung: "Tạm dừng", ket_thuc: "Đã kết thúc" }[st] || st;
  }
  function thongKe(x) {
    if (!x) return;
    $("#sochi").textContent = `Đã nhận ${Math.round(x.giay_am_thanh || 0)} giây âm thanh, ${x.doan} đoạn, token vào ${x.token_vao}, token ra ${x.token_ra}, lỗi ${x.loi}.`;
  }

  // danh sách nguyên văn và bản dịch
  function ve() {
    const box = $("#dong-ds");
    const gan = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
    const cols = langs.length;
    box.innerHTML = bang.last(80).map((seg) => {
      const cells = langs.map((l) => {
        const c = chuCuaDoan(seg, l);
        const thieu = seg.miss && seg.miss[l];
        const ms = l === seg.src_lang ? `nhận dạng ${seg.ms.stt} ms` : seg.ms.tr[l] ? `dịch ${seg.ms.tr[l]} ms, ${seg.provider[l] || ""}` : "";
        const ghi = thieu ? ` <span class="canh">thiếu thuật ngữ: ${esc(thieu.join(", "))}</span>` : "";
        return `<div><div class="tieude">${esc(names[l] || l)}${l === seg.src_lang ? " (gốc)" : ""} ${esc(ms)}${ghi}</div>
          <div class="o ${thieu ? "thieu" : ""}" contenteditable="true" data-seq="${seg.seq}" data-l="${l}">${c.cho ? "" : esc(c.text)}</div></div>`;
      }).join("");
      return `<div class="hangdoan" style="grid-template-columns:repeat(${cols},1fr)">${cells}</div>`;
    }).join("");
    if (gan) box.scrollTop = box.scrollHeight;
  }
  $("#dong-ds").addEventListener("focusout", (e) => {
    const el = e.target.closest(".o");
    if (!el) return;
    const seg = bang.map.get(Number(el.dataset.seq));
    const cur = seg && chuCuaDoan(seg, el.dataset.l).text;
    const moi = el.innerText.trim();
    if (seg && moi && moi !== cur) conn.send(JSON.stringify({ type: "fix", seq: seg.seq, lang: el.dataset.l, text: moi }));
  });

  // thu âm
  const RATE = 16000, FRAME = 320; // 20 ms
  let ctx, node, stream, srcNode, fileSrc;
  let buf = new Float32Array(0), pre = [], seg = [], speechFrames = 0, silent = 0, noise = 0.004, inSpeech = false;

  async function dsMic() {
    try {
      const t = await navigator.mediaDevices.getUserMedia({ audio: true });
      t.getTracks().forEach((x) => x.stop());
    } catch (e) { loi("Trình duyệt chưa cho dùng micro. Trang cần chạy qua HTTPS hoặc localhost."); return; }
    const ds = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
    const sel = $("#mic"); sel.innerHTML = "";
    ds.forEach((d, i) => sel.add(new Option(d.label || `Nguồn ${i + 1}`, d.deviceId)));
  }

  async function moAudio() {
    if (ctx) return;
    ctx = new AudioContext();
    await ctx.audioWorklet.addModule("/static/worklet.js");
    node = new AudioWorkletNode(ctx, "thu-am");
    node.port.onmessage = (e) => nhan(e.data, ctx.sampleRate);
  }

  let du = new Float32Array(0), pha = 0; // mẫu và phần lẻ còn dư giữa hai lần nhận, để không lệch thời gian
  function hamGiam(chunk, rate) {
    if (rate === RATE) return chunk;
    const input = new Float32Array(du.length + chunk.length); input.set(du); input.set(chunk, du.length);
    // lấy trung bình trong mỗi cửa sổ để lọc bớt tần số cao trước khi giảm tần số mẫu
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
    while (buf.length >= FRAME) { khung(buf.subarray(0, FRAME)); buf = buf.slice(FRAME); }
  }

  function khung(f) {
    let sum = 0; for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    const nhay = Number($("#nhay").value);
    const nguong = Math.max(0.006, noise * (5.5 - nhay * 0.4));
    const noi = rms > nguong;
    if (!noi) noise = noise * 0.995 + rms * 0.005;
    const m = $("#muc"); m.firstElementChild.style.width = Math.min(100, rms * 600) + "%"; m.classList.toggle("noi", noi);
    const fr = new Float32Array(f);
    if (!inSpeech) {
      pre.push(fr); if (pre.length > 10) pre.shift();
      if (noi) { inSpeech = true; seg = pre.slice(); pre = []; speechFrames = 1; silent = 0; }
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
    if (speechFrames < 20) return; // dưới 0,4 giây tiếng nói thì bỏ
    const n = frames.length * FRAME, pcm = new Int16Array(n);
    let k = 0; for (const fr of frames) for (let i = 0; i < fr.length; i++) pcm[k++] = Math.max(-1, Math.min(1, fr[i])) * 0x7fff;
    conn.send(wav(pcm));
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

  async function batDau() {
    loi("");
    await moAudio();
    await ctx.resume();
    if (!fileSrc) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: $("#mic").value || undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      srcNode = ctx.createMediaStreamSource(stream);
      srcNode.connect(node);
    }
    conn.send(JSON.stringify({ type: "status", status: "dang_chay" }));
    $("#batdau").disabled = true; $("#dung").disabled = false;
  }
  function tamDung() {
    if (inSpeech) catDoan();
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    if (srcNode) { srcNode.disconnect(); srcNode = null; }
    $("#nghe").pause();
    conn.send(JSON.stringify({ type: "status", status: "tam_dung" }));
    $("#batdau").disabled = false; $("#dung").disabled = true;
  }
  $("#batdau").onclick = () => batDau().catch((e) => loi("Không mở được nguồn âm thanh: " + e.message));
  $("#dung").onclick = tamDung;
  $("#ketthuc").onclick = () => { if (confirm("Kết thúc phiên? Đại biểu sẽ thấy phiên đã kết thúc.")) { tamDung(); conn.send(JSON.stringify({ type: "status", status: "ket_thuc" })); } };

  $("#file").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    await moAudio();
    const a = $("#nghe"); a.classList.remove("an"); a.src = URL.createObjectURL(f);
    if (!fileSrc) { fileSrc = ctx.createMediaElementSource(a); fileSrc.connect(node); fileSrc.connect(ctx.destination); }
    a.onplay = () => { ctx.resume(); if ($("#batdau").disabled === false) batDau(); };
  };

  await dsMic();
})();
