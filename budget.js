/* ==================================================================
 *  FILE: budget.js  —  Anggaran (batas pengeluaran per kategori),
 *  kartu di Beranda, layar atur batas, dan peringatan saat menyimpan.
 *  Batas disimpan di sheet "Anggaran" pada spreadsheet-mu.
 * ================================================================== */
(() => {
  'use strict';
  const K = window.KK;
  if (!K) return;
  const $ = (s) => document.querySelector(s);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const NOTIF_KEY = 'kk_budget_notif';
  let editing = false;

  // ---------------------------------------------------------------
  //  Perhitungan
  // ---------------------------------------------------------------
  function status() {
    const st = K.getStore();
    const b = st.budget;
    if (!b || (!b.total && !Object.keys(b.categories || {}).length)) return null;
    const month = K.today().slice(0, 7);
    const exc = new Set((st.schema && st.schema.pengeluaran && st.schema.pengeluaran.excluded) || ['Transfer Antar Rekening']);
    let spent = 0, income = 0; const byCat = {};
    st.transactions.forEach((t) => {
      if (String(t.tanggal).slice(0, 7) !== month || exc.has(t.kategori)) return;
      if (t.type === 'pemasukan') { income += t.nominal; return; }
      spent += t.nominal;
      byCat[t.kategori] = (byCat[t.kategori] || 0) + t.nominal;
    });
    const items = Object.entries(b.categories || {}).map(([name, limit]) => {
      let used = 0;
      Object.keys(byCat).forEach((c) => { if (norm(c) === norm(name)) used += byCat[c]; });
      return { name, limit, spent: used, pct: limit ? (used / limit) * 100 : 0 };
    });
    const now = new Date();
    const day = now.getDate(), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return { b, warnAt: b.warnAt || 80, total: { name: 'Total pengeluaran', limit: b.total, spent, pct: b.total ? (spent / b.total) * 100 : 0 },
      items, byCat, income, day, dim };
  }

  const level = (pct, warnAt) => (pct >= 100 ? 'over' : pct >= warnAt ? 'warn' : '');
  const bar = (pct, warnAt, pace) => `<div class="b-bar ${level(pct, warnAt)}"><i style="width:${Math.min(100, pct).toFixed(1)}%"></i>${pace != null ? `<span class="pace" style="left:${pace.toFixed(1)}%" title="Rencana sampai hari ini"></span>` : ''}</div>`;
  const badge = (pct, warnAt) => pct >= 100 ? '<span class="b-status over">Lewat batas</span>' : pct >= warnAt ? '<span class="b-status warn">Hampir habis</span>' : '';
  const money = (n) => K.rp(n).replace('Rp ', 'Rp\u00a0');

  // ---------------------------------------------------------------
  //  Kartu di Beranda
  // ---------------------------------------------------------------
  function render() {
    const el = $('#budget-card');
    const s = status();
    if (!s) {
      const has = K.getStore().syncedAt;
      el.innerHTML = has ? `<div class="b-head"><h2>Anggaran bulan ini</h2></div><p class="b-sub">Belum ada batas. <b>Ketuk untuk mengatur</b> batas pengeluaran per kategori.</p>` : '';
      return;
    }
    const t = s.total, pace = (s.day / s.dim) * 100;
    const left = t.limit - t.spent, perDay = Math.max(0, left / (s.dim - s.day + 1));
    const top = s.items.filter((x) => x.spent > 0).sort((a, b) => b.pct - a.pct).slice(0, 3);
    const saving = s.income - t.spent;
    el.innerHTML = `
      <div class="b-head"><h2>Anggaran bulan ini</h2><span class="b-pct">${t.limit ? Math.round(t.pct) + '%' : ''}</span></div>
      ${t.limit ? bar(t.pct, s.warnAt, pace) : ''}
      ${t.limit ? `<p class="b-sub">${money(t.spent)} dari <b>${money(t.limit)}</b> · ${left >= 0 ? `sisa <b>${money(left)}</b> · aman <b>${money(perDay)}/hari</b>` : `<b style="color:var(--exp-ink)">lebih ${money(-left)}</b>`}</p>` : ''}
      ${s.b.target ? `<p class="b-sub">${s.income ? `Tabungan bulan ini (sementara): <b>${money(saving)}</b> dari target ${money(s.b.target)}` : `Target tabungan <b>${money(s.b.target)}</b> · pemasukan bulan ini belum dicatat`}</p>` : ''}
      ${top.length ? `<ul class="b-list">${top.map((x) => `<li class="b-item"><div class="b-row"><span class="n">${K.emojiFor(x.name)} ${K.esc(x.name)}${badge(x.pct, s.warnAt)}</span><span class="v">${money(x.spent)} / ${money(x.limit)}</span></div>${bar(x.pct, s.warnAt)}</li>`).join('')}</ul>` : ''}
      <p class="b-sub" style="margin-top:8px;color:var(--blue);font-weight:600">Lihat semua batas ›</p>`;
  }
  $('#budget-card').addEventListener('click', () => open());
  $('#btn-budget').addEventListener('click', () => open());

  // ---------------------------------------------------------------
  //  Layar anggaran (lihat & ubah)
  // ---------------------------------------------------------------
  function open(edit) {
    editing = !!edit;
    renderSheet();
    K.openSheet($('#sheet-budget'));
  }
  $('#budget-edit').addEventListener('click', () => { editing = !editing; renderSheet(); });

  function renderSheet() {
    const s = status();
    const b = K.getStore().budget || { total: 0, target: 0, warnAt: 80, categories: {} };
    $('#budget-edit').textContent = editing ? 'Batal' : 'Ubah batas';
    $('#budget-save-wrap').classList.toggle('hidden', !editing);
    if (editing) return renderEdit(b);
    if (!s) { editing = true; return renderSheet(); }
    const t = s.total, pace = (s.day / s.dim) * 100;
    const items = s.items.slice().sort((a, b) => b.pct - a.pct);
    const noLimit = Object.entries(s.byCat).filter(([c]) => !s.items.some((x) => norm(x.name) === norm(c)));
    $('#budget-body').innerHTML = `
      <div class="b-sum glass">
        <div class="b-head"><b>Total pengeluaran</b><span class="b-pct">${Math.round(t.pct)}%</span></div>
        ${bar(t.pct, s.warnAt, pace)}
        <p class="b-sub">${money(t.spent)} dari <b>${money(t.limit)}</b> · hari ke-${s.day} dari ${s.dim}. Garis tipis = rencana sampai hari ini.</p>
        ${s.b.target ? `<p class="b-sub">Target tabungan ${money(s.b.target)} · pemasukan bulan ini ${money(s.income)}</p>` : ''}
      </div>
      <ul class="b-list">${items.map((x) => `
        <li class="b-item"><div class="b-row"><span class="n">${K.emojiFor(x.name)} ${K.esc(x.name)}${badge(x.pct, s.warnAt)}</span><span class="v">${Math.round(x.pct)}%</span></div>
        ${bar(x.pct, s.warnAt)}
        <p class="b-sub">${money(x.spent)} dari ${money(x.limit)} · ${x.limit >= x.spent ? 'sisa ' + money(x.limit - x.spent) : 'lebih ' + money(x.spent - x.limit)}</p></li>`).join('')}
      </ul>
      ${noLimit.length ? `<p class="b-sub" style="margin-top:10px">Tanpa batas (tetap dihitung di total): ${noLimit.map(([c, v]) => `${K.esc(c)} ${money(v)}`).join(', ')}</p>` : ''}
      <p class="b-sub" style="margin-top:12px">Peringatan muncul saat pemakaian mencapai ${s.warnAt}% dan 100%, lewat bot Telegram dan di aplikasi ini.</p>`;
  }

  const fmt = (n) => (n ? Math.round(n).toLocaleString('id-ID') : '');
  const val = (el) => Number(String(el.value).replace(/\D/g, '')) || 0;

  function renderEdit(b) {
    const sc = K.schemaOf('pengeluaran');
    const exc = new Set(sc.excluded || ['Transfer Antar Rekening']);
    const cats = [...new Set([...Object.keys(b.categories || {}), ...(sc.options.kategori || [])])].filter((c) => !exc.has(c));
    // rata-rata 3 bulan terakhir per kategori, sebagai petunjuk
    const st = K.getStore(), now = new Date(), from = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const fromIso = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}-01`, toIso = K.today().slice(0, 7) + '-01';
    const avg = {}, months = new Set();
    st.transactions.forEach((t) => { if (t.type === 'pengeluaran' && t.tanggal >= fromIso && t.tanggal < toIso) { months.add(t.tanggal.slice(0, 7)); avg[t.kategori] = (avg[t.kategori] || 0) + t.nominal; } });
    Object.keys(avg).forEach((k) => { avg[k] /= Math.max(1, months.size); });
    $('#budget-body').innerHTML = `
      <div class="b-edit"><b>Total pengeluaran / bulan</b><input inputmode="numeric" data-k="total" value="${fmt(b.total)}" placeholder="0"></div>
      <div class="b-edit"><b>Target tabungan / bulan</b><input inputmode="numeric" data-k="target" value="${fmt(b.target)}" placeholder="0"></div>
      <div class="b-edit"><b>Peringatan saat mencapai (%)</b><input inputmode="numeric" data-k="warnAt" value="${b.warnAt || 80}" maxlength="2"></div>
      <p class="b-sub" id="b-check" style="margin:8px 0"></p>
      ${cats.map((c) => `<div class="b-edit"><span>${K.emojiFor(c)} ${K.esc(c)}</span><input inputmode="numeric" data-c="${K.esc(c)}" value="${fmt((b.categories || {})[c])}" placeholder="tanpa batas">
        ${avg[c] ? `<span class="hint">Rata-rata ${months.size} bulan terakhir yang tercatat: ${money(avg[c])}/bulan</span>` : ''}</div>`).join('')}`;
    check();
  }

  function check() {
    const el = $('#b-check'); if (!el) return;
    const total = val($('[data-k="total"]'));
    const sum = [...document.querySelectorAll('#budget-body [data-c]')].reduce((a, i) => a + val(i), 0);
    el.innerHTML = `Jumlah batas kategori: <b>${money(sum)}</b>${total ? (sum > total ? ` · <span style="color:var(--exp-ink)">melebihi total ${money(sum - total)}</span>` : ` · cadangan ${money(total - sum)}`) : ''}`;
  }
  $('#budget-body').addEventListener('input', (e) => {
    const i = e.target; if (i.tagName !== 'INPUT') return;
    if (i.dataset.k !== 'warnAt') { const d = i.value.replace(/\D/g, '').slice(0, 12); i.value = d ? Number(d).toLocaleString('id-ID') : ''; }
    check();
  });

  $('#budget-save').addEventListener('click', async () => {
    const budget = { total: val($('[data-k="total"]')), target: val($('[data-k="target"]')),
      warnAt: Math.min(99, Math.max(1, val($('[data-k="warnAt"]')) || 80)), categories: {} };
    document.querySelectorAll('#budget-body [data-c]').forEach((i) => { const v = val(i); if (v > 0) budget.categories[i.dataset.c] = v; });
    const btn = $('#budget-save'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Menyimpan…';
    try {
      const saved = await K.api('saveBudget', { budget });
      localStorage.removeItem(NOTIF_KEY);
      K.setBudget(saved);
      editing = false; renderSheet();
      K.toast('Batas anggaran tersimpan di sheet "Anggaran"', 'ok');
    } catch (err) { K.toast('Gagal menyimpan: ' + err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'Simpan batas'; }
  });

  // ---------------------------------------------------------------
  //  Peringatan setelah menyimpan transaksi
  // ---------------------------------------------------------------
  function afterSave(list) {
    const month = K.today().slice(0, 7);
    const touched = (list || []).filter((t) => t && (t.type || 'pengeluaran') === 'pengeluaran' && String(t.tanggal).slice(0, 7) === month);
    if (!touched.length) return;
    const s = status(); if (!s) return;
    const cats = new Set(touched.map((t) => norm(t.kategori)));
    const hits = [s.total, ...s.items.filter((x) => cats.has(norm(x.name)))].filter((x) => x.limit && x.pct >= s.warnAt);
    if (!hits.length) return;
    const msg = hits.map((x) => `${x.name} ${Math.round(x.pct)}%${x.pct >= 100 ? ' (lewat batas)' : ''}`).join(' · ');
    setTimeout(() => K.toast('Anggaran: ' + msg, hits.some((x) => x.pct >= 100) ? 'err' : 'warn'), 2700);

    // Notifikasi sistem (sekali per kategori per tingkat per bulan)
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const memo = JSON.parse(localStorage.getItem(NOTIF_KEY) || '{}');
    if (memo.month !== month) { memo.month = month; memo.sent = {}; }
    const fresh = hits.filter((x) => { const lv = x.pct >= 100 ? 100 : s.warnAt; if ((memo.sent[x.name] || 0) >= lv) return false; memo.sent[x.name] = lv; return true; });
    localStorage.setItem(NOTIF_KEY, JSON.stringify(memo));
    if (!fresh.length) return;
    const body = fresh.map((x) => `${x.name}: ${K.rp(x.spent)} dari ${K.rp(x.limit)} (${Math.round(x.pct)}%)`).join('\n');
    navigator.serviceWorker?.ready.then((r) => r.showNotification('Peringatan anggaran', { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'anggaran' }))
      .catch(() => { try { new Notification('Peringatan anggaran', { body }); } catch { /* abaikan */ } });
  }

  // Tombol izinkan notifikasi
  function notifLabel() {
    const b = $('#btn-notif');
    if (!('Notification' in window)) { b.disabled = true; b.textContent = 'Tidak didukung'; return; }
    b.textContent = Notification.permission === 'granted' ? 'Notifikasi aktif ✓' : Notification.permission === 'denied' ? 'Diblokir di browser' : 'Izinkan notifikasi';
    b.disabled = Notification.permission !== 'default';
  }
  $('#btn-notif').addEventListener('click', async () => {
    try { await Notification.requestPermission(); } catch { /* abaikan */ }
    notifLabel();
    if (Notification.permission === 'granted') K.toast('Notifikasi anggaran aktif di HP ini', 'ok');
  });
  notifLabel();

  window.KB = { render, afterSave, status };
  render();
})();
