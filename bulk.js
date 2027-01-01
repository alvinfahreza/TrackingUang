/* ==================================================================
 *  FILE: bulk.js  —  Tambah banyak transaksi sekaligus & impor file
 *  (mutasi rekening bank Excel/CSV). Tidak perlu diubah.
 * ================================================================== */
(() => {
  'use strict';
  const K = window.KK;
  if (!K) return;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const OWN_CAT = 'Transfer Antar Rekening';

  let mode = 'text';
  let rows = [];             // [{include, type, tanggal, kategori, detail, nominal, rekening, person, err}]
  let persons = {};          // nama lawan transfer -> {in, out, total}
  let fileRows = null;       // hasil baca file mentah (sebelum dikategorikan)

  // ---------------------------------------------------------------
  //  Buka / tutup
  // ---------------------------------------------------------------
  function open(m) {
    setMode(m || 'text');
    reset();
    K.openSheet($('#sheet-bulk'));
  }
  function reset() {
    rows = []; fileRows = null; persons = {};
    $('#bulk-preview').classList.add('hidden');
    $('#own-names').classList.add('hidden');
    $('#file-name').textContent = 'Pilih file';
    $('#file-drop').classList.remove('has-file');
    $('#bulk-file').value = '';
    updateSave();
  }
  function setMode(m) {
    mode = m;
    $('.seg-bulk').classList.toggle('file', m === 'file');
    $$('.seg-bulk .seg').forEach((s) => s.classList.toggle('active', s.dataset.mode === m));
    $('#bulk-text-pane').classList.toggle('hidden', m !== 'text');
    $('#bulk-file-pane').classList.toggle('hidden', m !== 'file');
    $('#bulk-title').textContent = m === 'file' ? 'Impor File' : 'Tambah Banyak';
    const sc = K.schemaOf('pengeluaran');
    const reks = [...new Set(['Mandiri', ...(sc.options.rekening || [])])];
    const last = K.prefs().importRekening || 'Mandiri';
    $('#bulk-rekening').innerHTML = reks.map((r) => `<option ${r === last ? 'selected' : ''}>${K.esc(r)}</option>`).join('');
  }
  $$('.seg-bulk .seg').forEach((s) => s.addEventListener('click', () => { setMode(s.dataset.mode); reset(); }));
  $('#btn-open-bulk').addEventListener('click', () => open('text'));
  $$('[data-bulk]').forEach((b) => b.addEventListener('click', () => open(b.dataset.bulk)));

  // ---------------------------------------------------------------
  //  Kategori
  // ---------------------------------------------------------------
  const cats = (type) => K.schemaOf(type).options.kategori || [];
  const has = (type, c) => cats(type).includes(c);
  const pick = (type, c) => has(type, c) ? c : (K.schemaOf(type).fallback || (type === 'pemasukan' ? 'Pemasukan Lainnya' : 'Pengeluaran Lainnya'));

  function guessFromKeywords(text, type) {
    const low = ' ' + text.toLowerCase() + ' ';
    let best = '';
    cats(type).forEach((o) => { if (low.includes(' ' + o.toLowerCase() + ' ') && o.length > best.length) best = o; });
    if (best) return best;
    const kw = K.schemaOf(type).keywords || {};
    for (const cat in kw) {
      if (!has(type, cat)) continue;
      for (const w of kw[cat]) if (low.includes(' ' + w + ' ') || (w.length >= 5 && low.includes(' ' + w))) return cat;
    }
    return pick(type, '');
  }

  // Aturan untuk keterangan mutasi bank (Mandiri, BCA, BRI, dll.)
  const RULES_OUT = [
    [/^biaya|biaya administrasi|biaya transfer|biaya transaksi/, 'Biaya Admin Bank'],
    [/gopay|ovo|dana |shopeepay|linkaja|top-?up|e-money|flazz|brizzi/, 'Top Up Saldo'],
    [/telkomsel|indosat|xl axiata|smartfren|pulsa|kuota|by\.u/, 'Kuota'],
    [/traveloka|tiket\.com|pegipegi|agoda|booking\.com|airasia|garuda|lion air|citilink|kai |hotel|gran melia/, 'Perjalanan'],
    [/penarikan tunai|tarik tunai|atm/, 'Tarik Tunai'],
    [/ziswaf|zakat|infaq|infak|sedekah|donasi|masjid|baznas|kitabisa/, 'Donasi'],
    [/spbu|pertamina|shell|bp akr|vivo energy|pom mi|\bpom\b/, 'Bensin'],
    [/parkir|damri|krl|kereta|mrt|lrt|transjakarta|gojek|goride|grab(?!food)|bluebird|tol /, 'Transport'],
    [/xxi|cgv|cinepolis|tix id|netflix|spotify|playpro|sport|lapangan|aftermatch|\bayo\b|kuyy|bioskop/, 'Hiburan'],
    [/apotek|apotik|kimia farma|klinik|dokter|rumah sakit|\brs |guardian|century|halodoc/, 'Kesehatan'],
    [/cafe|caf[eé]|coffee|kopi|resto|restaurant|soto|bakso|bakmi|\bmie\b|sate|gudeg|padang|warteg|warung|seblak|rujak|cilor|sushi|steak|teh |tomoro|chagee|fore |point coffee|es podeng|susu|gado|nasgor|nasi|makciak|dapur|kedai|roti|halal guys|fat duck|zenbu|karubi|okinawa|shihlin|pipiltin|cocoa|butter & brew|brew|sunmori|sedjuk|leko|esb |pondok|kayu putih|justus|sumoda|makane|kfc|mcd|burger|pizza|hokben|gofood|grabfood|shopeefood|bakery|boba|chatime|mixue|makan|food|kuliner/, 'Makan'],
    [/familymart|family mart|fmi |indomaret|idm |alfamart|alfamidi|tokopedia|shopee|lazada|blibli|uniqlo|watsons|myfeet|saturdays|simetri|wss |toko|sembako|pet loft|bath box|dekoruma|ikea|ace |informa|xendit|korner|lotte mart|superindo|hypermart|transmart|mall|store|shop/, 'Belanja'],
    [/pln|listrik|pdam|bpjs|indihome|first media|biznet|cicilan|angsuran/, 'Tagihan']
  ];

  // Nama lawan transaksi dari baris seperti "ALVIN FAHREZA NURWAF 100993421311"
  function personOf(lines) {
    for (const l of lines.slice(1)) {
      const m = l.trim().match(/^(?:(?:BANK\s+\w+|BRI|BCA|BNI|BSI|CIMB|PERMATA|SEABANK INDONESIA|BANK JAGO)\s+)?([A-Z][A-Z .,'&-]{2,}?)\s+\d{6,}$/);
      if (m) return m[1].trim();
    }
    return '';
  }

  function cleanDetail(lines) {
    const out = lines.map((l) => l.replace(/\b\d{8,}\b/g, '').replace(/No\. Ref\.?\s*/i, '').replace(/Transfer Fee/i, '').trim())
      .filter((l) => l && !/^\d+$/.test(l));
    let d = out.join(' · ').replace(/\s{2,}/g, ' ');
    d = d.replace(/^Pembayaran QR · ke /i, 'QR ').replace(/^Pembayaran QR · /i, 'QR ');
    return d.slice(0, 200);
  }

  function categorize(r, own) {
    const text = ' ' + r.raw.toLowerCase() + ' ';
    const isTransfer = /transfer/.test(text) && r.person;
    if (r.person && own.has(r.person)) return OWN_CAT;
    if (r.type === 'pemasukan') {
      if (/gaji|salary|payroll|jasa|honor|lemigas/.test(text)) return pick('pemasukan', 'Gaji');
      if (/bonus|thr|insentif/.test(text)) return pick('pemasukan', 'Bonus');
      if (/dividen|saham|reksadana|sekuritas/.test(text)) return pick('pemasukan', 'Saham');
      if (/bunga|cashback|refund/.test(text)) return pick('pemasukan', 'Pemasukan Lainnya');
      if (isTransfer || /transfer/.test(text)) return pick('pemasukan', 'Transfer Masuk');
      return guessFromKeywords(r.raw, 'pemasukan');
    }
    for (const [re, cat] of RULES_OUT) if (re.test(text) && has('pengeluaran', cat)) return cat;
    if (isTransfer || /transfer/.test(text)) return pick('pengeluaran', 'Transfer Keluar');
    return guessFromKeywords(r.raw, 'pengeluaran');
  }

  // ---------------------------------------------------------------
  //  Mode 1: ketik banyak baris
  // ---------------------------------------------------------------
  function parseAmount(s) {
    const m = s.match(/(?:^|\s)(?:rp\.?\s?)?(\d[\d.,]*)\s?(rb|ribu|k|jt|juta)?(?=\s|$)/i);
    if (!m) return null;
    const num = m[1], suf = (m[2] || '').toLowerCase();
    let n;
    if (suf) { n = parseFloat(num.replace(/\./g, num.includes(',') ? '' : '.').replace(',', '.')) * (suf === 'jt' || suf === 'juta' ? 1e6 : 1e3); }
    else n = parseFloat(num.replace(/[.,]/g, ''));
    return { n: Math.round(n), match: m[0] };
  }

  function lineDate(l) {
    const low = l.toLowerCase().replace(/[:\s]+$/, '');
    if (low === 'hari ini' || low === 'hariini') return K.today();
    if (low === 'kemarin') return K.addDays(K.today(), -1);
    const m = low.match(/^(?:tgl\.?\s*|tanggal\s*)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
    if (m) return dateFrom(m);
    return null;
  }
  function dateFrom(m) {
    const y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : K.today().slice(0, 4);
    let d = `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    // Tanpa tahun dan jatuh di masa depan (mis. "05/12" ditulis bulan Januari) -> tahun lalu
    if (!m[3] && d > K.addDays(K.today(), 1)) d = (Number(y) - 1) + d.slice(4);
    return d;
  }

  function parseText(text) {
    const out = [];
    let defType = 'pengeluaran', defDate = null;
    const lastRek = (t) => K.prefs().rekening?.[t] || K.schemaOf(t).defaults?.rekening || '';
    text.split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim();
      if (!line) return;
      if (/^(pengeluaran|keluar)\s*:?$/i.test(line)) { defType = 'pengeluaran'; return; }
      if (/^(pemasukan|pemasukkan|masuk|pendapatan)\s*:?$/i.test(line)) { defType = 'pemasukan'; return; }
      const d = lineDate(line);
      if (d) { defDate = d; return; }
      let s = ' ' + line + ' ', type = defType, m;
      if ((m = s.match(/^\s*(\+|masuk\b|pemasukan\b|terima\b)/i))) { type = 'pemasukan'; s = ' ' + s.trim().slice(m[1].length) + ' '; }
      else if ((m = s.match(/^\s*(-|keluar\b|pengeluaran\b|bayar\b)/i))) { type = 'pengeluaran'; s = ' ' + s.trim().slice(m[1].length) + ' '; }
      const amt = parseAmount(s);
      if (!amt || !amt.n) { out.push({ err: `Baris ${i + 1}: nominal tidak ditemukan`, raw: line }); return; }
      s = s.replace(amt.match, ' ');
      let rekening = lastRek(type);
      if ((m = s.match(/\s#(\S+)/))) {
        const want = m[1].toLowerCase().replace(/[^a-z0-9]/g, '');
        rekening = (K.schemaOf(type).options.rekening || []).find((r) => r.toLowerCase().replace(/[^a-z0-9]/g, '') === want) || m[1];
        s = s.replace(m[0], ' ');
      }
      let tanggal = defDate || K.today();
      if (/\skemarin\s/i.test(s)) { tanggal = K.addDays(K.today(), -1); s = s.replace(/\skemarin(?=\s)/i, ' '); }
      else if ((m = s.match(/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/))) { tanggal = dateFrom(m); s = s.replace(m[0], ' '); }
      let detail = s.replace(/\s+/g, ' ').trim();
      const kategori = guessFromKeywords(detail, type);
      if (detail) detail = detail[0].toUpperCase() + detail.slice(1);
      out.push({ include: true, type, tanggal, kategori, detail, nominal: amt.n, rekening });
    });
    return out;
  }

  $('#bulk-parse').addEventListener('click', () => {
    const text = $('#bulk-text').value;
    if (!text.trim()) { K.toast('Ketik minimal satu baris dulu', 'err'); return; }
    rows = parseText(text);
    renderPreview();
  });

  // ---------------------------------------------------------------
  //  Mode 2: impor file (Excel / CSV)
  // ---------------------------------------------------------------
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'vendor/xlsx.full.min.js'; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat pembaca Excel. Periksa koneksi.'));
      document.head.appendChild(s);
    });
  }

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, agt: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12 };
  function toIso(v) {
    if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
    const s = String(v ?? '').trim();
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/))) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if ((m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{4})/)) && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return '';
  }
  function toNum(v) {
    if (typeof v === 'number') return Math.abs(v);
    let s = String(v ?? '').replace(/[^\d,.-]/g, '');
    if (!s) return 0;
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');   // 14.000.000,00
    else if (/\.\d{1,2}$/.test(s) && (s.match(/\./g) || []).length === 1 && s.includes(',')) s = s.replace(/,/g, ''); // 14,000,000.00
    else s = s.replace(/[.,]/g, '');
    return Math.abs(parseFloat(s) || 0);
  }
  const normH = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');

  /** Membaca semua sheet: mencari baris header lalu mengambil transaksi di bawahnya. */
  function readWorkbook(wb) {
    const out = [];
    wb.SheetNames.forEach((name) => {
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
      let h = -1, col = {};
      for (let r = 0; r < Math.min(grid.length, 40) && h < 0; r++) {
        const c = {};
        grid[r].forEach((v, i) => {
          const n = normH(v);
          if (!n) return;
          if (c.tanggal === undefined && /^(tanggal|tgl|date|tanggaltransaksi|transactiondate)$/.test(n)) c.tanggal = i;
          if (c.ket === undefined && /^(keterangan|deskripsi|description|remarks|detail|catatan|uraian)$/.test(n)) c.ket = i;
          if (c.masuk === undefined && /(danamasuk|masuk|kredit|credit|incoming|pemasukan)/.test(n)) c.masuk = i;
          if (c.keluar === undefined && /(danakeluar|keluar|debet|debit|outgoing|pengeluaran)/.test(n)) c.keluar = i;
          if (c.nominal === undefined && /^(nominal|jumlah|amount|mutasi)$/.test(n)) c.nominal = i;
          if (c.jenis === undefined && /^(jenis|tipe|type|db\/cr|dbcr)$/.test(n)) c.jenis = i;
          if (c.kategori === undefined && /^(kategori|category)$/.test(n)) c.kategori = i;
        });
        if (c.tanggal !== undefined && (c.masuk !== undefined || c.keluar !== undefined || c.nominal !== undefined)) { h = r; col = c; }
      }
      if (h < 0) return;
      for (let r = h + 1; r < grid.length; r++) {
        const row = grid[r];
        const tanggal = toIso(row[col.tanggal]);
        if (!tanggal) continue;             // baris jam / kosong / total
        const ketCol = col.ket !== undefined ? col.ket : (col.tanggal + 1);
        const raw = String(row[ketCol] ?? '').trim();
        let masuk = col.masuk !== undefined ? toNum(row[col.masuk]) : 0;
        let keluar = col.keluar !== undefined ? toNum(row[col.keluar]) : 0;
        if (col.nominal !== undefined && !masuk && !keluar) {
          const v = row[col.nominal], jenis = normH(row[col.jenis]);
          const neg = (typeof v === 'number' && v < 0) || /^-/.test(String(v).trim()) || /^(db|debit|d|keluar|pengeluaran)$/.test(jenis);
          (neg ? (keluar = toNum(v)) : (masuk = toNum(v)));
        }
        if (!masuk && !keluar) continue;
        out.push({ tanggal, raw, type: masuk ? 'pemasukan' : 'pengeluaran', nominal: Math.round(masuk || keluar),
          kategori: col.kategori !== undefined ? String(row[col.kategori] || '').trim() : '' });
      }
    });
    return out;
  }

  $('#bulk-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    $('#file-name').textContent = f.name;
    $('#file-drop').classList.add('has-file');
    try {
      await loadXLSX();
      const buf = await f.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', cellDates: true });
      const list = readWorkbook(wb);
      if (!list.length) throw new Error('Tidak menemukan tabel transaksi. Pastikan ada kolom Tanggal dan Nominal / Dana Masuk / Dana Keluar.');
      fileRows = list.map((r) => {
        const lines = r.raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        return { ...r, lines, person: personOf(lines), detail: cleanDetail(lines) || r.raw.slice(0, 200) };
      });
      // Lawan transfer: yang punya transfer masuk DAN keluar bernilai besar dianggap rekening sendiri/keluarga
      persons = {};
      fileRows.forEach((r) => {
        if (!r.person || !/transfer/i.test(r.raw)) return;
        const p = persons[r.person] = persons[r.person] || { in: 0, out: 0 };
        r.type === 'pemasukan' ? p.in += r.nominal : p.out += r.nominal;
      });
      const saved = K.prefs().ownNames;
      Object.entries(persons).forEach(([n, p]) => {
        p.own = saved ? saved.includes(n) : (p.in > 0 && p.out > 0 && p.in + p.out >= 1e6);
      });
      renderOwn();
      buildFileRows();
    } catch (err) {
      K.toast(err.message, 'err');
      reset();
    }
  });

  function renderOwn() {
    const names = Object.entries(persons).sort((a, b) => (b[1].in + b[1].out) - (a[1].in + a[1].out)).slice(0, 8);
    $('#own-names').classList.toggle('hidden', !names.length);
    $('#own-chips').innerHTML = names.map(([n, p]) =>
      `<button type="button" class="chip small own ${p.own ? 'active' : ''}" data-own="${K.esc(n)}">${p.own ? '✓ ' : ''}${K.esc(n)} · ${K.rp(p.in + p.out).replace('Rp ', 'Rp\u00a0')}</button>`).join('');
  }
  $('#own-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-own]'); if (!b) return;
    persons[b.dataset.own].own = !persons[b.dataset.own].own;
    K.prefs().ownNames = Object.keys(persons).filter((n) => persons[n].own); K.savePrefs();
    renderOwn(); buildFileRows();
  });
  $('#bulk-rekening').addEventListener('change', () => {
    K.prefs().importRekening = $('#bulk-rekening').value; K.savePrefs();
    rows.forEach((r) => { if (!r.err) r.rekening = $('#bulk-rekening').value; });
  });

  function buildFileRows() {
    if (!fileRows) return;
    const own = new Set(Object.keys(persons).filter((n) => persons[n].own));
    const rek = $('#bulk-rekening').value;
    rows = fileRows.map((r) => ({
      include: true, type: r.type, tanggal: r.tanggal, nominal: r.nominal, rekening: rek, person: r.person,
      detail: r.detail, kategori: r.kategori && has(r.type, r.kategori) ? r.kategori : categorize(r, own)
    }));
    renderPreview();
  }

  // ---------------------------------------------------------------
  //  Pratinjau
  // ---------------------------------------------------------------
  const EXC = () => new Set(K.schemaOf('pengeluaran').excluded || [OWN_CAT]);
  let catFilter = '';

  function renderPreview() {
    const ok = rows.filter((r) => !r.err);
    $('#bulk-preview').classList.toggle('hidden', !rows.length);
    const on = ok.filter((r) => r.include), exc = EXC();
    let inc = 0, exp = 0, skip = 0;
    on.forEach((r) => exc.has(r.kategori) ? skip += r.nominal : r.type === 'pemasukan' ? inc += r.nominal : exp += r.nominal);
    const errs = rows.filter((r) => r.err);
    const dates = on.map((r) => r.tanggal).sort();
    $('#bulk-summary').innerHTML = `<b>${on.length} transaksi</b>${dates.length ? ` · ${K.fmtDate(dates[0])} – ${K.fmtDate(dates.at(-1))}` : ''}<br>
      Pemasukan <b>${K.rp(inc)}</b> · Pengeluaran <b>${K.rp(exp)}</b>${skip ? `<br><span class="muted small">${K.rp(skip)} transfer antar rekening tidak dihitung di total</span>` : ''}
      ${errs.length ? `<br><span class="small" style="color:var(--exp-ink)">${errs.length} baris tidak terbaca: ${errs.map((e) => K.esc(e.err)).join('; ')}</span>` : ''}`;

    const byCat = {};
    ok.forEach((r) => { byCat[r.kategori] = (byCat[r.kategori] || 0) + 1; });
    $('#bulk-cats').innerHTML = `<button type="button" class="chip small ${catFilter ? '' : 'active'}" data-bcat="">Semua ${ok.length}</button>` +
      Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, n]) =>
        `<button type="button" class="chip small ${catFilter === c ? 'active' : ''}" data-bcat="${K.esc(c)}">${K.emojiFor(c)} ${K.esc(c)} ${n}</button>`).join('');

    $('#bulk-list').innerHTML = rows.map((r, i) => {
      if (r.err) return '';
      if (catFilter && r.kategori !== catFilter) return '';
      const opts = [...new Set([r.kategori, ...cats(r.type)])].map((c) => `<option ${c === r.kategori ? 'selected' : ''}>${K.esc(c)}</option>`).join('');
      return `<li class="bulk-row ${r.include ? '' : 'off'}" data-i="${i}">
        <input type="checkbox" ${r.include ? 'checked' : ''} aria-label="Sertakan">
        <div class="d"><p>${K.esc(r.detail || r.kategori)}</p><p class="s">${K.fmtDate(r.tanggal)}${r.rekening ? ' · ' + K.esc(r.rekening) : ''}</p></div>
        <span class="amt ${r.type === 'pemasukan' ? 'inc' : ''}">${r.type === 'pemasukan' ? '+' : '−'}${K.rp(r.nominal)}</span>
        <select aria-label="Kategori">${opts}</select>
      </li>`;
    }).join('');
    updateSave();
  }

  $('#bulk-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-bcat]'); if (!b) return;
    catFilter = b.dataset.bcat; renderPreview();
  });
  $('#bulk-list').addEventListener('change', (e) => {
    const li = e.target.closest('[data-i]'); if (!li) return;
    const r = rows[Number(li.dataset.i)];
    if (e.target.type === 'checkbox') r.include = e.target.checked;
    else if (e.target.tagName === 'SELECT') {
      const newCat = e.target.value;
      // Ubah juga semua baris lain dengan lawan transaksi / keterangan toko yang sama
      const same = rows.filter((x) => !x.err && x !== r && x.type === r.type && x.kategori === r.kategori &&
        ((r.person && x.person === r.person) || (!r.person && x.detail === r.detail)));
      r.kategori = newCat;
      if (same.length) { same.forEach((x) => (x.kategori = newCat)); K.toast(`${same.length + 1} transaksi serupa ikut diubah`, 'ok'); }
    }
    renderPreview();
  });

  function updateSave() {
    const n = rows.filter((r) => !r.err && r.include).length;
    const b = $('#bulk-save');
    b.disabled = !n;
    b.textContent = n ? `Simpan ${n} transaksi` : 'Simpan';
  }

  // ---------------------------------------------------------------
  //  Simpan (dikirim per 150 transaksi)
  // ---------------------------------------------------------------
  $('#bulk-save').addEventListener('click', async () => {
    const items = rows.filter((r) => !r.err && r.include).map((r) => ({
      type: r.type, data: { tanggal: r.tanggal, kategori: r.kategori, detail: r.detail, nominal: r.nominal, rekening: r.rekening || '', bulan: '' }
    }));
    if (!items.length) return;
    const skipDuplicates = $('#bulk-skipdup').checked;
    const btn = $('#bulk-save');
    btn.disabled = true;
    let saved = [], skipped = 0;
    try {
      for (let i = 0; i < items.length; i += 150) {
        btn.innerHTML = `<span class="spinner"></span> Menyimpan ${Math.min(i + 150, items.length)} / ${items.length}…`;
        const res = await K.api('addMany', { items: items.slice(i, i + 150), skipDuplicates });
        saved = saved.concat(res.saved); skipped += res.skipped;
      }
      K.addSaved(saved);
      if (mode === 'text') { $('#bulk-text').value = ''; const p = K.prefs(); items.forEach((it) => { p.rekening = p.rekening || {}; p.rekening[it.type] = it.data.rekening; }); K.savePrefs(); }
      K.closeSheet(); reset();
      K.toast(`${saved.length} transaksi tersimpan${skipped ? `, ${skipped} dilewati karena sudah ada` : ''}`, 'ok');
    } catch (err) {
      if (saved.length) K.addSaved(saved);
      K.toast(`Gagal setelah ${saved.length} tersimpan: ${err.message}. Tekan Simpan lagi; yang sudah masuk akan dilewati.`, 'err');
      $('#bulk-skipdup').checked = true;
      updateSave();
    }
  });
})();
