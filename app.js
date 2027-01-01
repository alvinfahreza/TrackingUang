/* ==================================================================
 *  FILE: app.js  —  Logika aplikasi (input, dashboard, grafik,
 *  riwayat, edit/hapus, mode offline)
 *  Tidak perlu diubah. URL backend & kode akses dimasukkan lewat
 *  layar "Hubungkan" saat aplikasi pertama kali dibuka.
 * ================================================================== */
(() => {
  'use strict';

  // ---------------------------------------------------------------
  //  Penyimpanan lokal (hanya di HP ini)
  // ---------------------------------------------------------------
  const LS = { cfg: 'kk_cfg', data: 'kk_data', queue: 'kk_queue', prefs: 'kk_prefs' };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let cfg = load(LS.cfg, null);                       // { url, code }
  let store = load(LS.data, { schema: null, transactions: [], syncedAt: null });
  let queue = load(LS.queue, []);                     // transaksi yang belum terkirim (offline)
  let prefs = load(LS.prefs, { type: 'pengeluaran', rekening: {} });
  let period = { key: 'month', from: '', to: '' };
  let loading = false;

  // ---------------------------------------------------------------
  //  Utilitas
  // ---------------------------------------------------------------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rp = (n) => (n < 0 ? '-' : '') + 'Rp ' + Math.round(Math.abs(n || 0)).toLocaleString('id-ID');
  const rpShort = (n) => {
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M';
    if (a >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
    if (a >= 1e3) return (n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
    return String(Math.round(n));
  };
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); };
  const daysBetween = (a, b) => Math.round((parseIso(b) - parseIso(a)) / 864e5) + 1;
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const BLN = BULAN.map((b) => b.slice(0, 3).replace('Agu', 'Agu'));
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const fmtDate = (s, long) => { if (!s) return '-'; const d = parseIso(s); return `${d.getDate()} ${long ? BULAN[d.getMonth()] : BLN[d.getMonth()]} ${d.getFullYear()}`; };
  const fmtDay = (s) => {
    const t = today();
    if (s === t) return 'Hari ini';
    if (s === addDays(t, -1)) return 'Kemarin';
    const d = parseIso(s); return `${HARI[d.getDay()]}, ${fmtDate(s)}`;
  };

  const EMOJI = {
    'antar rekening': '🔁', 'transfer': '↗️', 'top up': '💳', 'biaya admin': '🏦', 'tarik tunai': '🏧',
    perjalanan: '✈️', donasi: '🤲',
    makan: '🍜', jajan: '🍡', transport: '🛵', bensin: '⛽', kuota: '📶', pulsa: '📶', 'tak terduga': '⚠️',
    belanja: '🛍️', tagihan: '🧾', kesehatan: '💊', hiburan: '🎬', pribadi: '🧴', pendidikan: '📚',
    gaji: '💼', bonus: '🎁', saham: '📈', freelance: '💻', hadiah: '🎀', investasi: '📊', lainnya: '📦'
  };
  const emojiFor = (cat, type) => {
    const c = String(cat || '').toLowerCase();
    for (const k in EMOJI) if (c.includes(k)) return EMOJI[k];
    return type === 'pemasukan' ? '💰' : '💸';
  };

  // Palet grafik (urutan tetap, aman untuk buta warna)
  const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];
  const OTHER = '#b8c0cc';
  const COLOR_INC = '#00b894', COLOR_EXP = '#ec4647';

  // ---------------------------------------------------------------
  //  Komunikasi dengan backend (Google Apps Script)
  // ---------------------------------------------------------------
  async function api(action, payload = {}, conf = cfg) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try {
      res = await fetch(conf.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // tanpa preflight CORS
        body: JSON.stringify({ token: conf.code, action, ...payload }),
        redirect: 'follow',
        signal: ctrl.signal
      });
    } catch (e) {
      const err = new Error(navigator.onLine ? 'Tidak bisa terhubung ke server.' : 'Tidak ada koneksi internet.');
      err.network = true; throw err;
    } finally { clearTimeout(timer); }
    let json;
    try { json = await res.json(); } catch { throw new Error('Balasan server tidak valid. Pastikan URL Web App benar dan akses diset "Siapa saja".'); }
    if (!json.ok) {
      const err = new Error(String(json.error || 'Terjadi kesalahan.').replace(/^AUTH: /, ''));
      err.auth = /^AUTH/.test(json.error || ''); throw err;
    }
    return json.data;
  }

  // ---------------------------------------------------------------
  //  Data
  // ---------------------------------------------------------------
  const excluded = () => new Set(((store.schema && store.schema.pengeluaran && store.schema.pengeluaran.excluded) || ['Transfer Antar Rekening']));
  const counted = (t) => !excluded().has(t.kategori);
  const allTx = () => store.transactions.concat(queue.map((q) => ({ ...q.data, id: q.qid, type: q.type, pending: true })));

  function sortTx(list) {
    return list.map((t, i) => ({ t, i })).sort((a, b) =>
      a.t.tanggal < b.t.tanggal ? 1 : a.t.tanggal > b.t.tanggal ? -1 : b.i - a.i).map((x) => x.t);
  }

  async function refresh(silent) {
    if (loading || !cfg) return;
    loading = true;
    $('#btn-refresh').classList.add('spin');
    if (!store.syncedAt) renderSkeleton();
    try {
      await flushQueue(true);
      const data = await api('getAll');
      store = { schema: data.schema, transactions: data.transactions, budget: data.budget || null, syncedAt: new Date().toISOString() };
      save(LS.data, store);
      hideBanner();
      if (!silent) toast('Data diperbarui', 'ok');
    } catch (e) {
      if (e.auth) { toast(e.message, 'err'); showSetup(e.message); }
      else showBanner((store.syncedAt ? 'Menampilkan data tersimpan. ' : '') + e.message, true);
    } finally {
      loading = false;
      $('#btn-refresh').classList.remove('spin');
      renderAll();
    }
  }

  async function flushQueue(quiet) {
    if (!queue.length) return;
    let sent = 0;
    for (const item of [...queue]) {
      try {
        const tx = await api('add', { type: item.type, data: item.data });
        store.transactions.push(tx);
        queue = queue.filter((q) => q.qid !== item.qid);
        sent++;
      } catch (e) {
        if (e.network) break;                        // masih offline: coba lagi nanti
        queue = queue.filter((q) => q.qid !== item.qid);
        toast('Transaksi offline ditolak: ' + e.message, 'err');
      }
      save(LS.queue, queue); save(LS.data, store);
    }
    if (sent && !quiet) toast(`${sent} transaksi offline terkirim`, 'ok');
    if (sent) renderAll();
  }

  // ---------------------------------------------------------------
  //  Periode
  // ---------------------------------------------------------------
  function mondayOf(s) { const d = parseIso(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return iso(d); }
  function endOfMonth(s) { const d = parseIso(s); return iso(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }

  function currentRange() {
    const t = today();
    switch (period.key) {
      case 'today': return [t, t];
      case 'week': { const m = mondayOf(t); return [m, addDays(m, 6)]; }
      case 'month': return [t.slice(0, 8) + '01', endOfMonth(t)];
      case 'custom': return [period.from || t, period.to || t];
    }
  }

  function previousRange() {
    const t = today();
    const [f, to] = currentRange();
    if (period.key === 'today') return [addDays(t, -1), addDays(t, -1)];
    if (period.key === 'week') { const elapsed = daysBetween(f, t); return [addDays(f, -7), addDays(f, -7 + elapsed - 1)]; }
    if (period.key === 'month') {
      const d = parseIso(f); const pf = iso(new Date(d.getFullYear(), d.getMonth() - 1, 1));
      const lastPrev = Number(endOfMonth(pf).slice(8));
      const day = Math.min(Number(t.slice(8)), lastPrev);
      return [pf, pf.slice(0, 8) + pad(day)];
    }
    const len = daysBetween(f, to);
    return [addDays(f, -len), addDays(f, -1)];
  }

  const PERIOD_LABEL = { today: 'Hari ini', week: 'Minggu ini', month: 'Bulan ini', custom: 'Custom' };
  const PREV_LABEL = { today: 'kemarin', week: 'minggu lalu (hari yang sama)', month: 'bulan lalu (tanggal yang sama)', custom: 'periode sebelumnya' };

  function renderPeriodControls() {
    $$('[data-period]').forEach((el) => {
      el.innerHTML = `<div class="chips">${Object.entries(PERIOD_LABEL).map(([k, v]) =>
        `<button class="chip ${period.key === k ? 'active' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
        ${period.key === 'custom' ? `<div class="custom-range"><input type="date" data-cf value="${period.from}" aria-label="Dari"><input type="date" data-ct value="${period.to}" aria-label="Sampai"></div>` : ''}`;
    });
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    period.key = b.dataset.p;
    if (period.key === 'custom' && !period.from) { period.to = today(); period.from = addDays(period.to, -29); }
    renderPeriodControls(); renderDashboard(); renderStats();
  });
  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-cf]')) period.from = e.target.value;
    else if (e.target.matches('[data-ct]')) period.to = e.target.value;
    else return;
    if (period.from && period.to && period.from > period.to) [period.from, period.to] = [period.to, period.from];
    renderPeriodControls(); renderDashboard(); renderStats();
  });

  // ---------------------------------------------------------------
  //  Perhitungan ringkasan & insight
  // ---------------------------------------------------------------
  function summarize(from, to) {
    const list = allTx().filter((t) => t.tanggal >= from && t.tanggal <= to && counted(t));
    let inc = 0, exp = 0; const byCat = {}, byDay = {};
    for (const t of list) {
      if (t.type === 'pemasukan') inc += t.nominal;
      else {
        exp += t.nominal;
        byCat[t.kategori || 'Tanpa kategori'] = (byCat[t.kategori || 'Tanpa kategori'] || 0) + t.nominal;
        byDay[t.tanggal] = (byDay[t.tanggal] || 0) + t.nominal;
      }
    }
    return { list, inc, exp, net: inc - exp, byCat, byDay };
  }

  function pctChange(now, before) {
    if (!before) return now ? null : 0;
    return ((now - before) / before) * 100;
  }

  function insightCards(cur, extra) {
    const [f, to] = currentRange();
    const t = today();
    const effTo = to > t ? t : to;
    const days = effTo >= f ? daysBetween(f, effTo) : 1;
    const [pf, pt] = previousRange();
    const prev = summarize(pf, pt);
    const curForCompare = period.key === 'custom' ? cur : summarize(f, effTo);
    const top = Object.entries(cur.byCat).sort((a, b) => b[1] - a[1])[0];
    const ch = pctChange(curForCompare.exp, prev.exp);
    const chInc = pctChange(curForCompare.inc, prev.inc);
    const trend = (v, goodWhenDown) => v === null ? '<span class="muted">baru ada data</span>' :
      Math.abs(v) < 0.5 ? '<span class="muted">sama</span>' :
      `<span class="${(v > 0) === goodWhenDown ? 'trend-up' : 'trend-down'}">${v > 0 ? '▲' : '▼'} ${Math.abs(v).toLocaleString('id-ID', { maximumFractionDigits: 0 })}%</span>`;

    let html = `
      <div class="insight glass"><p class="k">Kategori terbesar</p>
        <p class="v">${top ? emojiFor(top[0]) + ' ' + esc(top[0]) : '–'}</p>
        <p class="d">${top ? rp(top[1]) + ' · ' + Math.round((top[1] / cur.exp) * 100) + '% pengeluaran' : 'Belum ada pengeluaran'}</p></div>
      <div class="insight glass"><p class="k">Rata-rata harian</p>
        <p class="v">${rp(curForCompare.exp / days)}</p>
        <p class="d">pengeluaran · ${days} hari</p></div>
      <div class="insight glass wide"><p class="k">Dibanding ${PREV_LABEL[period.key]}</p>
        <p class="v" style="font-size:14px;font-weight:600">Pengeluaran ${trend(ch, true)} &nbsp;·&nbsp; Pemasukan ${trend(chInc, false)}</p>
        <p class="d">Sebelumnya: keluar ${rp(prev.exp)} · masuk ${rp(prev.inc)}</p></div>`;
    if (extra) {
      const maxDay = Object.entries(cur.byDay).sort((a, b) => b[1] - a[1])[0];
      const rate = cur.inc > 0 ? Math.round((cur.net / cur.inc) * 100) : null;
      html += `
      <div class="insight glass"><p class="k">Hari paling boros</p>
        <p class="v">${maxDay ? fmtDate(maxDay[0]) : '–'}</p><p class="d">${maxDay ? rp(maxDay[1]) : 'Belum ada data'}</p></div>
      <div class="insight glass"><p class="k">Porsi yang tersisa</p>
        <p class="v">${rate === null ? '–' : rate + '%'}</p><p class="d">dari pemasukan periode ini</p></div>`;
    }
    return html;
  }

  // ---------------------------------------------------------------
  //  Render: Beranda
  // ---------------------------------------------------------------
  function txItem(t) {
    const inc = t.type === 'pemasukan';
    return `<li><button class="tx ${t.pending ? 'pending' : ''}" data-tx="${esc(t.id)}">
      <span class="tx-ico ${inc ? 'inc' : 'exp'}">${emojiFor(t.kategori, t.type)}</span>
      <span class="tx-main"><p class="tx-title">${esc(t.detail || t.kategori || '-')}${t.pending ? '<span class="badge">menunggu</span>' : ''}</p>
      <p class="tx-sub">${esc(t.kategori)}${counted(t) ? '' : ' (tidak dihitung)'}${t.rekening ? ' · ' + esc(t.rekening) : ''} · ${fmtDate(t.tanggal)}</p></span>
      <span class="tx-amt ${inc ? 'inc' : 'exp'}">${inc ? '+' : '−'}${rp(t.nominal).replace('Rp ', 'Rp ')}</span>
    </button></li>`;
  }

  const emptyState = (title, text, icon = '🗒️') => `<div class="empty"><span class="e">${icon}</span><b>${title}</b>${text}</div>`;

  function renderSkeleton() {
    $('#recent-list').innerHTML = '<div class="skeleton"></div>'.repeat(4);
    $('#history-list').innerHTML = '<div class="skeleton"></div>'.repeat(6);
  }

  function renderDashboard() {
    const [f, to] = currentRange();
    const s = summarize(f, to);
    $('#sum-net').textContent = rp(s.net);
    $('#sum-inc').textContent = rp(s.inc);
    $('#sum-exp').textContent = rp(s.exp);
    $('#sum-range').textContent = f === to ? fmtDate(f, true) : `${fmtDate(f)} – ${fmtDate(to)}`;
    $('#insights').innerHTML = insightCards(s, false);
    const recent = sortTx(allTx()).slice(0, 6);
    if (window.KB) window.KB.render();
    $('#recent-list').innerHTML = recent.length ? recent.map(txItem).join('') :
      emptyState('Belum ada transaksi', 'Tekan tombol <b style="display:inline">+</b> di bawah untuk mulai mencatat.', '✨');
  }

  // ---------------------------------------------------------------
  //  Render: Riwayat
  // ---------------------------------------------------------------
  const hist = { type: 'all', q: '', cat: '', from: '', to: '', limit: 60 };

  function renderHistory() {
    // isi pilihan kategori
    const cats = [...new Set(allTx().map((t) => t.kategori).filter(Boolean))].sort();
    const sel = $('#cat-filter');
    const cur = sel.value;
    sel.innerHTML = '<option value="">Semua kategori</option>' + cats.map((c) => `<option ${c === cur ? 'selected' : ''}>${esc(c)}</option>`).join('');

    const q = hist.q.trim().toLowerCase();
    const qNum = q.replace(/[^\d]/g, '');
    const list = sortTx(allTx()).filter((t) =>
      (hist.type === 'all' || t.type === hist.type) &&
      (!hist.cat || t.kategori === hist.cat) &&
      (!hist.from || t.tanggal >= hist.from) && (!hist.to || t.tanggal <= hist.to) &&
      (!q || `${t.detail} ${t.kategori} ${t.rekening} ${t.bulan}`.toLowerCase().includes(q) ||
        (qNum && String(Math.round(t.nominal)).includes(qNum))));

    let inc = 0, exp = 0; list.filter(counted).forEach((t) => t.type === 'pemasukan' ? inc += t.nominal : exp += t.nominal);
    $('#history-count').textContent = list.length ? `${list.length} transaksi · masuk ${rp(inc)} · keluar ${rp(exp)}` : '';

    if (!list.length) {
      $('#history-list').innerHTML = allTx().length ? emptyState('Tidak ditemukan', 'Coba ubah kata kunci atau filter.', '🔍')
        : emptyState('Belum ada transaksi', 'Transaksi yang kamu catat akan muncul di sini.', '🗂️');
      return;
    }
    const shown = list.slice(0, hist.limit);
    const groups = {};
    shown.forEach((t) => (groups[t.tanggal] = groups[t.tanggal] || []).push(t));
    $('#history-list').innerHTML = Object.entries(groups).map(([d, items]) => {
      const net = items.filter(counted).reduce((a, t) => a + (t.type === 'pemasukan' ? t.nominal : -t.nominal), 0);
      return `<div class="day-head"><span>${fmtDay(d)}</span><span>${net >= 0 ? '+' : '−'}${rp(net).replace('-', '')}</span></div>
        <ul class="tx-list">${items.map(txItem).join('')}</ul>`;
    }).join('') + (list.length > hist.limit ? `<button class="btn btn-ghost btn-block" id="btn-more">Tampilkan lebih banyak (${list.length - hist.limit} lagi)</button>` : '');
  }

  // ---------------------------------------------------------------
  //  Render: Statistik (Chart.js)
  // ---------------------------------------------------------------
  const charts = {};
  function chartDefaults() {
    if (!window.Chart || chartDefaults.done) return;
    Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, sans-serif";
    Chart.defaults.font.size = 11;
    Chart.defaults.color = '#64748b';
    Chart.defaults.plugins.legend.display = false;
    Chart.defaults.plugins.tooltip.backgroundColor = '#0f172a';
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.cornerRadius = 10;
    Chart.defaults.plugins.tooltip.displayColors = true;
    Chart.defaults.animation.duration = 500;
    chartDefaults.done = true;
  }
  function drawChart(id, config) {
    if (!window.Chart) return;
    chartDefaults();
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), config);
  }

  // Warna mengikuti kategori (bukan peringkat periode): 7 kategori terbesar sepanjang waktu.
  function categoryColors() {
    const totals = {};
    allTx().filter((t) => t.type === 'pengeluaran' && counted(t)).forEach((t) => totals[t.kategori] = (totals[t.kategori] || 0) + t.nominal);
    const map = {};
    Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, PALETTE.length).forEach(([k], i) => map[k] = PALETTE[i]);
    return map;
  }

  function renderStats() {
    if (!$('#view-stats').classList.contains('active')) return;   // gambar hanya saat tab dibuka
    const [f, to] = currentRange();
    const s = summarize(f, to);
    $('#insights-stats').innerHTML = insightCards(s, true);

    // 1) Donut kategori
    const colors = categoryColors();
    const entries = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]);
    const main = entries.filter(([k]) => colors[k]);
    const rest = entries.filter(([k]) => !colors[k]).reduce((a, [, v]) => a + v, 0);
    const rows = main.map(([k, v]) => ({ k, v, c: colors[k] }));
    if (rest > 0) rows.push({ k: 'Lainnya', v: rest, c: OTHER });
    $('#donut-center').innerHTML = s.exp ? `<div><span>Total keluar</span><b>${rp(s.exp)}</b></div>` : '';
    $('#cat-legend').innerHTML = rows.length ? rows.map((r) => `<li><i style="background:${r.c}"></i><span class="name">${emojiFor(r.k)} ${esc(r.k)}</span><span class="pct">${Math.round((r.v / s.exp) * 100)}%</span><span class="amt">${rp(r.v)}</span></li>`).join('')
      : `<li>${emptyState('Belum ada pengeluaran', 'di periode ini.', '🍩')}</li>`;
    drawChart('chart-cat', {
      type: 'doughnut',
      data: { labels: rows.map((r) => r.k), datasets: [{ data: rows.length ? rows.map((r) => r.v) : [1], backgroundColor: rows.length ? rows.map((r) => r.c) : ['#eef1f6'], borderColor: '#fff', borderWidth: 2, borderRadius: 4, hoverOffset: 6 }] },
      options: { cutout: '72%', maintainAspectRatio: false, plugins: { tooltip: { enabled: rows.length > 0, callbacks: { label: (c) => ` ${c.label}: ${rp(c.raw)}` } } } }
    });

    // 2) Tren pengeluaran (harian bila ≤ 62 hari, selain itu bulanan)
    const t = today();
    const end = to > t && f <= t ? t : to;
    const len = daysBetween(f, end);
    let labels = [], values = [];
    if (len <= 62) {
      $('#trend-title').textContent = 'Tren pengeluaran harian';
      for (let d = f; d <= end; d = addDays(d, 1)) { labels.push(Number(d.slice(8)) + ' ' + BLN[Number(d.slice(5, 7)) - 1]); values.push(s.byDay[d] || 0); }
    } else {
      $('#trend-title').textContent = 'Tren pengeluaran bulanan';
      const byM = {};
      Object.entries(s.byDay).forEach(([d, v]) => byM[d.slice(0, 7)] = (byM[d.slice(0, 7)] || 0) + v);
      for (let m = f.slice(0, 7); m <= end.slice(0, 7);) {
        labels.push(BLN[Number(m.slice(5)) - 1] + ' ' + m.slice(2, 4)); values.push(byM[m] || 0);
        const d = parseIso(m + '-01'); d.setMonth(d.getMonth() + 1); m = iso(d).slice(0, 7);
      }
    }
    drawChart('chart-trend', {
      type: 'bar',
      data: { labels, datasets: [{ label: 'Pengeluaran', data: values, backgroundColor: '#257de0', borderRadius: 4, maxBarThickness: 18 }] },
      options: {
        maintainAspectRatio: false,
        scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 7 } },
                  y: { beginAtZero: true, border: { display: false }, grid: { color: '#eef1f6' }, ticks: { callback: (v) => rpShort(v), maxTicksLimit: 5 } } },
        plugins: { tooltip: { callbacks: { label: (c) => ' ' + rp(c.raw) } } }
      }
    });

    // 3) Pemasukan vs pengeluaran 6 bulan terakhir
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(iso(d).slice(0, 7)); }
    const incM = months.map(() => 0), expM = months.map(() => 0);
    allTx().filter(counted).forEach((tx) => { const i = months.indexOf(tx.tanggal.slice(0, 7)); if (i >= 0) (tx.type === 'pemasukan' ? incM : expM)[i] += tx.nominal; });
    drawChart('chart-compare', {
      type: 'bar',
      data: { labels: months.map((m) => BLN[Number(m.slice(5)) - 1]), datasets: [
        { label: 'Pemasukan', data: incM, backgroundColor: COLOR_INC, borderRadius: 4, maxBarThickness: 16, borderColor: '#fff', borderWidth: { left: 1, right: 1 } },
        { label: 'Pengeluaran', data: expM, backgroundColor: COLOR_EXP, borderRadius: 4, maxBarThickness: 16, borderColor: '#fff', borderWidth: { left: 1, right: 1 } }] },
      options: {
        maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { x: { grid: { display: false } }, y: { beginAtZero: true, border: { display: false }, grid: { color: '#eef1f6' }, ticks: { callback: (v) => rpShort(v), maxTicksLimit: 5 } } },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${rp(c.raw)}` } } }
      }
    });
  }

  // ---------------------------------------------------------------
  //  Render: Pengaturan
  // ---------------------------------------------------------------
  function renderSettings() {
    if (!cfg) return;
    const u = cfg.url.replace(/^(https:\/\/script\.google\.com\/macros\/s\/.{6}).+(.{6}\/exec)$/, '$1…$2');
    $('#conn-info').innerHTML = `Server: ${esc(u)}<br>Sinkron terakhir: ${store.syncedAt ? new Date(store.syncedAt).toLocaleString('id-ID') : 'belum pernah'}`;
    $('#queue-info').textContent = queue.length ? `${queue.length} transaksi menunggu dikirim (tersimpan di HP).` : 'Tidak ada transaksi tertunda.';
    $('#btn-sync').disabled = !queue.length;
  }

  function renderAll() {
    renderPeriodControls();
    renderDashboard();
    renderHistory();
    renderStats();
    renderSettings();
  }

  // ---------------------------------------------------------------
  //  Navigasi
  // ---------------------------------------------------------------
  function go(view) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
    $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.goto === view));
    $('#view-title').textContent = $('#view-' + view).dataset.title;
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    if (view === 'stats') requestAnimationFrame(renderStats);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-goto]');
    if (b) go(b.dataset.goto);
  });

  // ---------------------------------------------------------------
  //  Bottom sheet, modal, toast, banner
  // ---------------------------------------------------------------
  let openSheetEl = null;
  function openSheet(el) {
    if (openSheetEl && openSheetEl !== el) openSheetEl.classList.remove('show');
    openSheetEl = el;
    el.classList.add('show'); $('#overlay').classList.add('show');
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    if (openSheetEl) openSheetEl.classList.remove('show');
    openSheetEl = null;
    $('#overlay').classList.remove('show');
    document.body.style.overflow = '';
  }
  $('#overlay').addEventListener('click', closeSheet);
  $$('[data-close]').forEach((b) => b.addEventListener('click', closeSheet));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeSheet(); closeModal(false); } });

  // geser ke bawah untuk menutup
  $$('.sheet').forEach((sh) => {
    let y0 = null, dy = 0;
    sh.addEventListener('touchstart', (e) => { if (sh.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; } }, { passive: true });
    sh.addEventListener('touchmove', (e) => {
      if (y0 === null) return; dy = e.touches[0].clientY - y0;
      if (dy > 0) { sh.style.transition = 'none'; sh.style.transform = `translate(-50%, ${dy}px)`; }
    }, { passive: true });
    sh.addEventListener('touchend', () => {
      if (y0 === null) return; sh.style.transition = ''; sh.style.transform = '';
      if (dy > 110) closeSheet(); y0 = null;
    });
  });

  let modalResolve = null;
  function confirmBox(title, text, okLabel = 'Ya, hapus') {
    $('#modal-title').textContent = title; $('#modal-text').innerHTML = text; $('#modal-ok').textContent = okLabel;
    $('#modal').classList.add('show');
    return new Promise((r) => (modalResolve = r));
  }
  function closeModal(v) { $('#modal').classList.remove('show'); if (modalResolve) { modalResolve(v); modalResolve = null; } }
  $('#modal-cancel').addEventListener('click', () => closeModal(false));
  $('#modal-ok').addEventListener('click', () => closeModal(true));

  let toastTimer;
  function toast(msg, kind = '') {
    const t = $('#toast');
    t.className = 'toast ' + kind;
    t.textContent = (kind === 'ok' ? '✓ ' : kind === 'err' ? '⚠ ' : '') + msg;
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), kind === 'err' ? 4500 : 2600);
  }
  function showBanner(msg, err) { const b = $('#sync-banner'); b.textContent = msg; b.classList.toggle('err', !!err); b.classList.remove('hidden'); }
  function hideBanner() { $('#sync-banner').classList.add('hidden'); }

  // ---------------------------------------------------------------
  //  Form tambah / edit
  // ---------------------------------------------------------------
  const form = { type: 'pengeluaran', kategori: '', editing: null };

  function schemaOf(type) {
    return (store.schema && store.schema[type]) || {
      fields: ['tanggal', 'kategori', 'detail', 'nominal', 'rekening', 'bulan'],
      options: { kategori: type === 'pemasukan' ? ['Gaji', 'Bonus', 'Saham', 'Pemasukan Lainnya'] : ['Makan', 'Transport', 'Bensin', 'Kuota', 'Pengeluaran Tak Terduga', 'Pengeluaran Lainnya'], rekening: [], bulan: [] },
      defaults: { rekening: '', bulan: '' }
    };
  }

  function latestValue(type, field) {
    const list = sortTx(allTx().filter((t) => t.type === type && t[field]));
    return list.length ? list[0][field] : '';
  }

  function fillSelect(sel, options, value, emptyLabel = '—') {
    const opts = [...options];
    if (value && !opts.includes(value)) opts.unshift(value);
    sel.innerHTML = `<option value="">${emptyLabel}</option>` + opts.map((o) => `<option ${o === value ? 'selected' : ''}>${esc(o)}</option>`).join('');
  }

  function setType(type, keepCat) {
    form.type = type;
    const seg = $('.segmented');
    seg.classList.toggle('inc', type === 'pemasukan'); seg.classList.toggle('exp', type !== 'pemasukan');
    $$('.seg').forEach((s) => { const on = s.dataset.type === type; s.classList.toggle('active', on); s.setAttribute('aria-checked', on); });
    const sc = schemaOf(type);
    if (!keepCat || !sc.options.kategori.includes(form.kategori)) form.kategori = keepCat ? form.kategori : '';
    const cats = [...sc.options.kategori];
    if (form.kategori && !cats.includes(form.kategori)) cats.unshift(form.kategori);
    $('#f-cats').innerHTML = cats.map((c) => `<button type="button" class="cat ${c === form.kategori ? 'active' : ''}" data-cat="${esc(c)}"><span class="e">${emojiFor(c, type)}</span>${esc(c)}</button>`).join('');

    const has = (f) => sc.fields.includes(f);
    $('#wrap-rekening').classList.toggle('hidden', !has('rekening'));
    $('#wrap-bulan').classList.toggle('hidden', !has('bulan'));
    if (!form.editing) {
      fillSelect($('#f-rekening'), sc.options.rekening, prefs.rekening[type] || latestValue(type, 'rekening') || sc.defaults.rekening);
      fillSelect($('#f-bulan'), sc.options.bulan, sc.bulanAuto ? '' : (latestValue(type, 'bulan') || sc.defaults.bulan), sc.bulanAuto ? 'Otomatis (dari tanggal)' : '—');
    }
  }

  $$('.seg').forEach((s) => s.addEventListener('click', () => setType(s.dataset.type)));
  $('#f-cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    form.kategori = b.dataset.cat;
    $$('.cat').forEach((c) => c.classList.toggle('active', c === b));
    $('#amount-error').textContent = '';
  });
  $$('[data-day]').forEach((b) => b.addEventListener('click', () => { $('#f-date').value = addDays(today(), Number(b.dataset.day)); }));

  // format nominal saat mengetik: 1250000 -> 1.250.000
  const amountInput = $('#f-amount');
  amountInput.addEventListener('input', () => {
    const digits = amountInput.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 13);
    amountInput.value = digits ? Number(digits).toLocaleString('id-ID') : '';
    $('.amount-field').classList.remove('invalid'); $('#amount-error').textContent = '';
  });
  const amountValue = () => Number(amountInput.value.replace(/\D/g, '')) || 0;

  function openForm(tx) {
    form.editing = tx || null;
    $('#form-title').textContent = tx ? 'Edit Transaksi' : 'Tambah Transaksi';
    $('#btn-save').textContent = tx ? 'Simpan Perubahan' : 'Simpan';
    $('#amount-error').textContent = ''; $('.amount-field').classList.remove('invalid');
    if (tx) {
      form.kategori = tx.kategori;
      setType(tx.type, true);
      amountInput.value = Math.round(tx.nominal).toLocaleString('id-ID');
      $('#f-date').value = tx.tanggal || today();
      $('#f-note').value = tx.detail || '';
      const sc = schemaOf(tx.type);
      fillSelect($('#f-rekening'), sc.options.rekening, tx.rekening);
      fillSelect($('#f-bulan'), sc.options.bulan, tx.bulan, sc.bulanAuto ? 'Otomatis (dari tanggal)' : '—');
    } else {
      setType(prefs.type || 'pengeluaran');
      amountInput.value = ''; $('#f-note').value = ''; $('#f-date').value = today();
    }
    openSheet($('#sheet-form'));
    if (!tx) amountInput.focus({ preventScroll: true });
  }
  $('#fab').addEventListener('click', () => openForm());

  $('#tx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nominal = amountValue();
    if (!nominal || nominal <= 0) {
      $('.amount-field').classList.add('invalid');
      $('#amount-error').textContent = 'Nominal wajib diisi dan harus lebih dari 0.';
      amountInput.focus(); return;
    }
    if (!form.kategori) { $('#amount-error').textContent = 'Pilih kategori dulu.'; return; }
    const tanggal = $('#f-date').value;
    if (!tanggal) { $('#amount-error').textContent = 'Tanggal wajib diisi.'; return; }
    const data = {
      type: form.type, tanggal, kategori: form.kategori, nominal,
      detail: $('#f-note').value.trim(), rekening: $('#f-rekening').value, bulan: $('#f-bulan').value
    };
    const btn = $('#btn-save'); const label = btn.textContent;
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menyimpan…';
    try {
      if (form.editing) {
        const old = form.editing;
        const tx = await api('update', { type: old.type, id: old.id, data });
        store.transactions = store.transactions.filter((t) => t.id !== old.id).concat(tx);
        toast('Perubahan tersimpan', 'ok');
      } else {
        const tx = await api('add', { type: form.type, data });
        store.transactions.push(tx);
        toast(`${form.type === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran'} ${rp(nominal)} tersimpan`, 'ok');
      }
      prefs.type = form.type; prefs.rekening[form.type] = data.rekening; save(LS.prefs, prefs);
      save(LS.data, store);
      closeSheet(); renderAll();
      if (window.KB) window.KB.afterSave([data]);
      if (navigator.vibrate) navigator.vibrate(15);
    } catch (err) {
      if (err.network && !form.editing) {
        queue.push({ qid: 'q' + Date.now(), type: form.type, data });
        save(LS.queue, queue);
        prefs.type = form.type; save(LS.prefs, prefs);
        closeSheet(); renderAll();
        toast('Offline: disimpan di HP, akan dikirim otomatis saat online', 'warn');
      } else {
        toast('Gagal menyimpan: ' + err.message, 'err');
        if (err.auth) showSetup(err.message);
      }
    } finally { btn.disabled = false; btn.textContent = label; }
  });

  // ---------------------------------------------------------------
  //  Detail, edit, hapus
  // ---------------------------------------------------------------
  let detailTx = null;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tx]'); if (!b) return;
    const tx = allTx().find((t) => String(t.id) === b.dataset.tx); if (!tx) return;
    detailTx = tx;
    const inc = tx.type === 'pemasukan';
    $('#detail-title').textContent = inc ? 'Pemasukan' : 'Pengeluaran';
    $('#detail-body').innerHTML = `
      <p class="detail-amt" style="color:${inc ? 'var(--inc-ink)' : 'var(--text)'}">${inc ? '+' : '−'}${rp(tx.nominal)}</p>
      <p class="muted">${emojiFor(tx.kategori, tx.type)} ${esc(tx.kategori)}${tx.pending ? ' <span class="badge">menunggu dikirim</span>' : ''}</p>
      <ul class="detail-list">
        <li><span>Tanggal</span><span>${fmtDate(tx.tanggal, true)}</span></li>
        <li><span>Catatan</span><span>${esc(tx.detail) || '–'}</span></li>
        ${tx.rekening ? `<li><span>Rekening</span><span>${esc(tx.rekening)}</span></li>` : ''}
        ${tx.bulan ? `<li><span>Bulan</span><span>${esc(tx.bulan)}</span></li>` : ''}
        <li><span>Sheet</span><span>${inc ? 'Pemasukan' : 'Pengeluaran'}</span></li>
      </ul>`;
    $('#btn-edit').classList.toggle('hidden', !!tx.pending);
    openSheet($('#sheet-detail'));
  });

  $('#btn-edit').addEventListener('click', () => { if (detailTx) openForm(detailTx); });

  $('#btn-delete').addEventListener('click', async () => {
    const tx = detailTx; if (!tx) return;
    const ok = await confirmBox('Hapus transaksi?',
      `<b>${esc(tx.detail || tx.kategori)}</b> · ${rp(tx.nominal)} · ${fmtDate(tx.tanggal)}<br>Baris ini akan dihapus dari sheet "${tx.type === 'pemasukan' ? 'Pemasukan' : 'Pengeluaran'}" dan tidak bisa dibatalkan.`);
    if (!ok) return;
    if (tx.pending) {
      queue = queue.filter((q) => q.qid !== tx.id); save(LS.queue, queue);
      closeSheet(); renderAll(); toast('Transaksi offline dihapus', 'ok'); return;
    }
    const btn = $('#btn-delete'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try {
      await api('delete', { type: tx.type, id: tx.id });
      store.transactions = store.transactions.filter((t) => t.id !== tx.id);
      save(LS.data, store);
      closeSheet(); renderAll(); toast('Transaksi dihapus', 'ok');
    } catch (err) {
      toast('Gagal menghapus: ' + err.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Hapus'; }
  });

  // ---------------------------------------------------------------
  //  Riwayat: pencarian & filter
  // ---------------------------------------------------------------
  let searchTimer;
  $('#search').addEventListener('input', (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { hist.q = e.target.value; hist.limit = 60; renderHistory(); }, 180); });
  $('#type-filter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]'); if (!b) return;
    hist.type = b.dataset.type; $$('#type-filter .chip').forEach((c) => c.classList.toggle('active', c === b)); renderHistory();
  });
  $('#cat-filter').addEventListener('change', (e) => { hist.cat = e.target.value; renderHistory(); });
  $('#from-filter').addEventListener('change', (e) => { hist.from = e.target.value; renderHistory(); });
  $('#to-filter').addEventListener('change', (e) => { hist.to = e.target.value; renderHistory(); });
  document.addEventListener('click', (e) => { if (e.target.id === 'btn-more') { hist.limit += 100; renderHistory(); } });

  // ---------------------------------------------------------------
  //  Pengaturan
  // ---------------------------------------------------------------
  $('#btn-refresh').addEventListener('click', () => refresh(false));
  $('#btn-test').addEventListener('click', async () => {
    try { await api('ping'); toast('Koneksi OK', 'ok'); } catch (e) { toast(e.message, 'err'); }
  });
  $('#btn-reconnect').addEventListener('click', () => showSetup());
  $('#btn-sync').addEventListener('click', () => flushQueue(false).then(renderSettings));
  $('#btn-logout').addEventListener('click', async () => {
    const msg = queue.length ? `Ada ${queue.length} transaksi offline yang belum terkirim dan akan hilang.` : 'Data tetap aman di Google Sheets. Kamu perlu memasukkan URL & kode akses lagi.';
    if (!(await confirmBox('Keluar dari HP ini?', msg, 'Ya, keluar'))) return;
    Object.values(LS).forEach((k) => localStorage.removeItem(k));
    location.reload();
  });

  // ---------------------------------------------------------------
  //  Setup (layar hubungkan)
  // ---------------------------------------------------------------
  function showSetup(msg) {
    $('#app').classList.add('hidden'); $('#setup').classList.remove('hidden');
    $('#setup-url').value = cfg?.url || '';
    $('#setup-code').value = '';
    $('#setup-error').textContent = msg || '';
  }
  $('#setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('#setup-url').value.trim();
    const code = $('#setup-code').value.trim().toUpperCase();
    const errEl = $('#setup-error');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) { errEl.textContent = 'URL harus berbentuk https://script.google.com/macros/s/…/exec'; return; }
    if (code.length < 8) { errEl.textContent = 'Kode akses belum benar.'; return; }
    const btn = $('#setup-submit'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menghubungkan…';
    try {
      const conf = { url, code };
      const data = await api('getAll', {}, conf);
      cfg = conf; save(LS.cfg, cfg);
      store = { schema: data.schema, transactions: data.transactions, budget: data.budget || null, syncedAt: new Date().toISOString() };
      save(LS.data, store);
      startApp();
      toast(`Terhubung! ${data.transactions.length} transaksi lama terbaca`, 'ok');
    } catch (err) {
      errEl.textContent = err.message;
    } finally { btn.disabled = false; btn.textContent = 'Hubungkan'; }
  });

  // ---------------------------------------------------------------
  //  Mulai
  // ---------------------------------------------------------------
  function greet() {
    const h = new Date().getHours();
    $('#greeting').textContent = (h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 19 ? 'Selamat sore' : 'Selamat malam') + ' 👋';
  }

  let started = false;
  function startApp() {
    $('#setup').classList.add('hidden'); $('#app').classList.remove('hidden');
    greet(); renderAll();
    if (!started) {
      started = true;
      refresh(true);
      if (new URLSearchParams(location.search).has('tambah')) setTimeout(() => openForm(), 300);
    }
  }

  window.addEventListener('online', () => { hideBanner(); flushQueue(false); });
  window.addEventListener('offline', () => showBanner('Kamu sedang offline. Transaksi baru tetap bisa dicatat dan dikirim otomatis nanti.'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && cfg && store.syncedAt && Date.now() - new Date(store.syncedAt) > 60000) { greet(); refresh(true); }
  });
  window.addEventListener('load', () => { if (window.Chart) renderStats(); });

  // Dipakai oleh bulk.js (Tambah banyak & Impor file)
  window.KK = {
    api, toast, esc, rp, emojiFor, today, addDays, fmtDate, schemaOf, openSheet, closeSheet, confirmBox,
    getStore: () => store,
    addSaved(list) { store.transactions = store.transactions.concat(list); save(LS.data, store); renderAll(); if (window.KB) window.KB.afterSave(list); },
    setBudget(b) { store.budget = b; save(LS.data, store); renderAll(); },
    prefs: () => prefs, savePrefs: () => save(LS.prefs, prefs),
    refresh: () => refresh(true)
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  if (cfg) startApp(); else showSetup();
})();
