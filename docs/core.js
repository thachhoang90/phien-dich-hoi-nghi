// Phần lõi không phụ thuộc giao diện: ngôn ngữ, từ điển, yêu cầu dịch, gọi AI, xuất biên bản.
// Chạy được cả trong trình duyệt (gắn vào window.Loi) lẫn trong Node để thử.
(function (g) {
  const LANGS = { vi: "Tiếng Việt", en: "Tiếng Anh", fr: "Tiếng Pháp", zh: "Tiếng Trung", ja: "Tiếng Nhật" };
  const NAME_EN = { vi: "Vietnamese", en: "English", fr: "French", zh: "Simplified Chinese", ja: "Japanese" };

  const KANA = /[぀-ヿ]/, HAN = /[一-鿿]/;
  const VI = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/gi;
  const FR_CHARS = /[éèêëàâçùûîïœ]/gi;
  const FR_WORDS = new Set("le la les des est et une du pour dans que qui avec sur pas nous vous".split(" "));
  const EN_WORDS = new Set("the and of is to in with for that this are we was on it".split(" "));

  function nhanBiet(text, allowed) {
    const pick = (c) => (allowed.includes(c) ? c : null);
    if (KANA.test(text) && pick("ja")) return "ja";
    if (HAN.test(text)) { const r = pick("zh") || pick("ja"); if (r) return r; }
    if ((text.match(VI) || []).length >= 2 && pick("vi")) return "vi";
    const words = text.toLowerCase().match(/[a-zàâçéèêëîïôûùüÿœ']+/g) || [];
    const fr = words.filter((w) => FR_WORDS.has(w)).length + (text.match(FR_CHARS) || []).length;
    const en = words.filter((w) => EN_WORDS.has(w)).length;
    if (fr > en && pick("fr")) return "fr";
    if (pick("en")) return "en";
    return allowed[0];
  }

  // ---------- từ điển ----------
  const COLS = {
    src_lang: ["ngon_ngu_goc", "ngôn ngữ gốc", "ngon ngu goc", "lang", "src_lang"],
    term: ["thuat_ngu_goc", "thuật ngữ gốc", "thuat ngu goc", "term"],
    aliases: ["cach_viet_khac", "cách viết khác", "aliases"],
    vi: ["ban_dich_vi", "bản dịch tiếng việt chuẩn", "bản dịch tiếng việt", "vi"],
    keep: ["giu_nguyen", "giữ nguyên", "keep"],
    specialty: ["chuyen_khoa", "chuyên khoa", "specialty"],
  };
  const YES = new Set(["co", "có", "x", "1", "yes", "true", "y"]);

  function tachCsv(text) {
    text = text.replace(/^﻿/, "");
    const first = text.split(/\r?\n/)[0] || "";
    const delim = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim()));
  }

  function docTuDien(text, defLang = "en") {
    const rows = tachCsv(text);
    if (!rows.length) return [];
    const m = {};
    rows[0].forEach((h, i) => {
      const nh = (h || "").trim().toLowerCase();
      for (const [k, names] of Object.entries(COLS)) if (names.includes(nh) && !(k in m)) m[k] = i;
    });
    if (!("term" in m) || (!("vi" in m) && !("keep" in m)))
      throw new Error("File cần ít nhất cột thuat_ngu_goc và ban_dich_vi (xem file tudien_mau.csv)");
    const out = [];
    for (const r of rows.slice(1)) {
      const gv = (k) => (m[k] !== undefined && m[k] < r.length ? r[m[k]] : "").trim();
      const term = gv("term");
      if (!term) continue;
      out.push({
        src_lang: (gv("src_lang") || defLang).toLowerCase().slice(0, 5), term,
        aliases: gv("aliases").replace(/,/g, ";"), vi: gv("vi"),
        keep: YES.has(gv("keep").toLowerCase()) ? 1 : 0, specialty: gv("specialty"),
      });
    }
    return out;
  }

  function xuatCsv(rows) {
    const q = (s) => (/[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
    const lines = ["ngon_ngu_goc,thuat_ngu_goc,cach_viet_khac,ban_dich_vi,giu_nguyen,chuyen_khoa"];
    for (const r of rows) lines.push([r.src_lang, r.term, r.aliases, r.vi, r.keep ? "có" : "", r.specialty].map((x) => q(String(x || ""))).join(","));
    return "﻿" + lines.join("\r\n") + "\r\n";
  }

  const fold = (s) => (s || "").normalize("NFC").toLowerCase();
  function coTrong(textF, form) {
    const f = fold(form.trim());
    if (!f) return false;
    if (/[぀-ヿ一-鿿]/.test(f)) return textF.includes(f);
    const esc = f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp("(?<![\\p{L}\\p{N}_])" + esc + "(?![\\p{L}\\p{N}_])", "u").test(textF);
  }

  class TuDien {
    constructor(rows, specialty = "") {
      const sp = fold(specialty);
      this.rows = rows.filter((r) => !sp || !r.specialty || fold(r.specialty) === sp);
      this.byVi = new Map();
      for (const r of this.rows) if (r.vi) this.byVi.set(r.src_lang + "|" + fold(r.vi), r);
    }
    dichCua(r, tgt) {
      if (r.keep) return r.term;
      if (tgt === "vi") return r.vi || null;
      if (tgt === r.src_lang) return r.term;
      const o = r.vi ? this.byVi.get(tgt + "|" + fold(r.vi)) : null;
      return o ? o.term : null;
    }
    tim(text, src, tgt) {
      const tf = fold(text), seen = new Set(), out = [];
      for (const r of this.rows) {
        let forms;
        if (src === r.src_lang) forms = [r.term, ...r.aliases.split(";").filter((a) => a.trim())];
        else if (src === "vi" && r.vi) forms = [r.vi];
        else continue;
        const hit = forms.find((f) => coTrong(tf, f));
        if (!hit) continue;
        const t = this.dichCua(r, tgt);
        const k = hit.toLowerCase() + "|" + t;
        if (t && !seen.has(k)) { seen.add(k); out.push([hit.trim(), t]); }
      }
      return out;
    }
    goiY(lang, limit = 600) {
      const terms = [];
      for (const r of this.rows) {
        if (!lang || lang === r.src_lang) terms.push(r.term);
        else if (lang === "vi" && r.vi) terms.push(r.vi);
      }
      const out = []; let n = 0;
      for (const t of new Set(terms)) { if (n + t.length + 2 > limit) break; out.push(t); n += t.length + 2; }
      return out.join(", ");
    }
  }

  const kiemTra = (tr, pairs) => { const tf = fold(tr); return pairs.filter(([, t]) => !tf.includes(fold(t))).map(([, t]) => t); };

  function yeuCauDich(src, tgt, text, prev, pairs, context) {
    let sys = `You are a professional simultaneous interpreter at a medical conference. Translate the speaker's words from ${NAME_EN[src]} into ${NAME_EN[tgt]} for on-screen subtitles. Output only the translation, no notes, no quotes. Keep numbers, units, drug and gene names exact. Keep the speaker's meaning; do not add or summarize.`;
    if (context) sys += ` Event context: ${context.slice(0, 300)}.`;
    if (pairs.length) sys += " You MUST use these term translations: " + pairs.map(([s, t]) => `${s} => ${t}`).join("; ") + ".";
    const user = prev ? `[Previous sentence, for context only, do not translate]: ${prev}\n[Translate this]: ${text}` : text;
    return [sys, user];
  }

  // Câu nhận dạng sai thường gặp khi chỉ có tiếng ồn.
  const RAC = [/^(thank you|thanks for watching|subtitles by|字幕|ご視聴|merci)[.!。]*$/i, /^[\s.。,!?…-]*$/];
  const laRac = (t) => RAC.some((re) => re.test((t || "").trim()));

  // ---------- gọi AI ----------
  class LoiAI extends Error {}

  function tieuDe(p) {
    const h = { "Content-Type": "application/json" };
    if (p.key && p.auth === "bearer") h.Authorization = "Bearer " + p.key;
    if (p.key && p.auth === "x-api-key") h["x-api-key"] = p.key;
    if (p.kind === "anthropic") { h["anthropic-version"] = "2023-06-01"; h["anthropic-dangerous-direct-browser-access"] = "true"; }
    return h;
  }
  const che = (s, key) => (key && key.length > 6 ? String(s).split(key).join("***") : String(s));

  async function goi(fetchFn, p, url, init, ms) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    let r;
    try { r = await fetchFn(url, { ...init, signal: ac.signal }); }
    catch (e) {
      const m = e && e.name === "AbortError" ? `quá ${ms / 1000} giây không trả lời`
        : "trình duyệt không gọi được địa chỉ này. Thường do nhà cung cấp chặn gọi trực tiếp từ trình duyệt (CORS) hoặc mất mạng";
      throw new LoiAI(`${p.name}: ${m}`);
    } finally { clearTimeout(t); }
    if (!r.ok) {
      const body = che((await r.text().catch(() => "")).slice(0, 300), p.key);
      const goiy = r.status === 401 ? " (khóa sai hoặc hết hạn)" : r.status === 429 ? " (vượt hạn mức hoặc hết tiền)" : r.status === 404 ? " (sai địa chỉ hoặc tên model)" : "";
      throw new LoiAI(`${p.name}: HTTP ${r.status}${goiy} ${body}`);
    }
    try { return await r.json(); } catch { throw new LoiAI(`${p.name}: phản hồi không đúng định dạng`); }
  }

  async function dich(fetchFn, p, system, user, ms = 20000) {
    const base = (p.base_url || "").replace(/\/+$/, "");
    if (p.kind === "anthropic") {
      const d = await goi(fetchFn, p, base + "/v1/messages", { method: "POST", headers: tieuDe(p),
        body: JSON.stringify({ model: p.model, max_tokens: 1024, system, messages: [{ role: "user", content: user }] }) }, ms);
      const text = (d.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
      return { text, tok: { in: d.usage?.input_tokens || 0, out: d.usage?.output_tokens || 0 } };
    }
    const d = await goi(fetchFn, p, base + "/chat/completions", { method: "POST", headers: tieuDe(p),
      body: JSON.stringify({ model: p.model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }) }, ms);
    const text = (d.choices?.[0]?.message?.content || "").trim();
    if (!d.choices) throw new LoiAI(`${p.name}: phản hồi không đúng định dạng`);
    return { text, tok: { in: d.usage?.prompt_tokens || 0, out: d.usage?.completion_tokens || 0 } };
  }

  async function nhanDang(fetchFn, p, wavBlob, lang, prompt, ms = 30000) {
    const fd = new FormData();
    fd.append("file", wavBlob, "doan.wav");
    fd.append("model", p.model);
    fd.append("response_format", "json");
    if (lang) fd.append("language", lang);
    if (prompt) fd.append("prompt", prompt);
    const h = tieuDe(p); delete h["Content-Type"];
    const d = await goi(fetchFn, p, (p.base_url || "").replace(/\/+$/, "") + "/audio/transcriptions", { method: "POST", headers: h, body: fd }, ms);
    return (d.text || "").trim();
  }

  // ---------- biên bản ----------
  const gio = (ms, srt) => {
    const t = Math.max(0, Math.round(ms)), h = Math.floor(t / 3600000), m = Math.floor(t / 60000) % 60, s = Math.floor(t / 1000) % 60, x = t % 1000;
    const p = (n, k = 2) => String(n).padStart(k, "0");
    return srt ? `${p(h)}:${p(m)}:${p(s)},${p(x, 3)}` : `${p(h)}:${p(m)}:${p(s)}`;
  };
  const chuCua = (seg, l) => (seg.src_lang === l ? seg.src : (seg.tr && seg.tr[l]) || "");
  function xuatTxt(segs, langs) {
    return "﻿" + segs.map((s) => `[${gio(s.t0)}] (${LANGS[s.src_lang] || s.src_lang})\n` +
      langs.map((l) => `${LANGS[l]}: ${chuCua(s, l)}`).join("\n")).join("\n\n") + "\n";
  }
  function xuatSrt(segs, lang) {
    return segs.filter((s) => chuCua(s, lang)).map((s, i) => `${i + 1}\n${gio(s.t0, 1)} --> ${gio(s.t1, 1)}\n${chuCua(s, lang)}\n`).join("\n");
  }

  g.Loi = { LANGS, NAME_EN, nhanBiet, tachCsv, docTuDien, xuatCsv, TuDien, kiemTra, yeuCauDich, laRac, LoiAI, dich, nhanDang, xuatTxt, xuatSrt, chuCua, che };
})(typeof window !== "undefined" ? window : globalThis);
