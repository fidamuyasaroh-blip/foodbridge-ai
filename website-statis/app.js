/* FoodBridge AI - static demo (no backend). Data persisted in localStorage. */
(() => {
  'use strict';

  // ---------- STORAGE ----------
  const K = {
    users: 'fb_users',
    mbg: 'fb_mbg',
    panti: 'fb_panti',
    tps: 'fb_tps',
    surplus: 'fb_surplus',
    logs: 'fb_logs',
    session: 'fb_session',
    seeded: 'fb_seeded_v1',
  };
  const load = (k, fb) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fb; } catch { return fb; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = () => 'id_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- SEED ----------
  const SEED = {
    mbg: [
      { id: 'mbg1', name: 'Hotel Gran Melia (contoh donor)', lat: -6.2006, lon: 106.8456, area: 'Kuningan, Jakarta (contoh)' },
      { id: 'mbg2', name: 'Restoran Sederhana Matraman (contoh donor)', lat: -6.2006, lon: 106.8616, area: 'Matraman, Jakarta Timur' },
      { id: 'mbg3', name: 'Supermarket Retail Cakung (contoh donor)', lat: -6.1850, lon: 106.9420, area: 'Cakung, Jakarta Timur' },
    ],
    panti: [
      { id: 'p1', name: 'Panti Istana Yatim YDKJT (Cakung)', lat: -6.176129, lon: 106.962438, capacity: 120, need: 60, area: 'Jl. Tambun Rengas, Cakung Timur (Jakarta Timur)' },
      { id: 'p2', name: 'Panti Yatim & Dhuafa Mizan Amanah (Pondok Bambu)', lat: -6.23770, lon: 106.90516, capacity: 80, need: 50, area: 'Pondok Bambu, Duren Sawit (Jakarta Timur)' },
      { id: 'p3', name: 'PYI Yatim & Zakat Cab. Kebon Pala Halim', lat: -6.26690, lon: 106.88282, capacity: 100, need: 80, area: 'Kebon Pala, Makasar (Jakarta Timur)' },
      { id: 'p4', name: 'Panti Yatim Indonesia Cab. Rawamangun', lat: -6.19289, lon: 106.88584, capacity: 60, need: 40, area: 'Rawamangun, Pulo Gadung (Jakarta Timur)' },
      { id: 'p5', name: 'Panti Yatim Indonesia Cab. Duren Sawit', lat: -6.23430, lon: 106.91630, capacity: 150, need: 70, area: 'Duren Sawit (Jakarta Timur)' },
    ],
    tps: [
      { id: 't1', name: 'TPS Cakung (contoh)',      lat: -6.1835, lon: 106.9475, area: 'Cakung, Jakarta Timur' },
      { id: 't2', name: 'TPS Matraman (contoh)',    lat: -6.2035, lon: 106.8645, area: 'Matraman, Jakarta Timur' },
      { id: 't3', name: 'TPS Duren Sawit (contoh)', lat: -6.2360, lon: 106.9190, area: 'Duren Sawit, Jakarta Timur' },
    ],
  };

  function ensureSeed() {
    if (localStorage.getItem(K.seeded)) {
      // make sure admin exists
      const users = load(K.users, []);
      if (!users.find(u => u.username === 'admin')) { users.unshift(SEED.users[0]); save(K.users, users); }
      return;
    }
    save(K.mbg, SEED.mbg);
    save(K.panti, SEED.panti);
    save(K.tps, SEED.tps);
    save(K.users, SEED.users);
    save(K.surplus, []);
    save(K.logs, []);
    localStorage.setItem(K.seeded, '1');
  }

  // ---------- UTIL ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const fmtDt = (iso) => {
    if (!iso) return '-';
    const d = new Date(iso);
    if (isNaN(d)) return iso;
    return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  };
  const fmtKm = (km) => km < 1 ? (km * 1000).toFixed(0) + ' m' : km.toFixed(2) + ' km';
  const nowIso = () => new Date().toISOString();
  const toast = (msg, type='ok') => {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast ' + (type === 'err' ? 'err' : 'ok');
    clearTimeout(toast._tm);
    toast._tm = setTimeout(() => t.classList.add('hidden'), 3200);
  };
  const toLocalInput = (d) => {
    const pad = n => String(n).padStart(2,'0');
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // ---------- GEO ----------
  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = x => x * Math.PI / 180;
    const dLat = toRad(lat2-lat1);
    const dLon = toRad(lon2-lon1);
    const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  }
  function nearestTps(lat, lon) {
    const list = load(K.tps, []);
    if (!list.length) return null;
    let best = null;
    list.forEach(t => {
      const d = haversineKm(lat, lon, t.lat, t.lon);
      if (!best || d < best.dist) best = { ...t, dist: d };
    });
    return best;
  }

  // ---------- AUTH ----------
  function getSession() { return load(K.session, null); }
  function setSession(u) { save(K.session, { id: u.id, name: u.name, username: u.username, role: u.role }); }
  function clearSession() { localStorage.removeItem(K.session); }

  function showAuth() {
    $('authPage').classList.remove('hidden');
    $('appPage').classList.add('hidden');
  }
  function showApp() {
    $('authPage').classList.add('hidden');
    $('appPage').classList.remove('hidden');
    const s = getSession();
    $('userName').textContent = s.name;
    $('userRole').textContent = s.role;
    $('userAvatar').textContent = (s.name || 'U').trim().charAt(0).toUpperCase();
    renderAll();
    navigate('beranda');
  }

  function bindAuth() {
    // tabs
    $('tabLogin').addEventListener('click', () => switchAuthTab('login'));
    $('tabRegister').addEventListener('click', () => switchAuthTab('register'));

    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const username = $('loginUsername').value.trim();
      const password = $('loginPassword').value;
      const users = load(K.users, []);
      const u = users.find(x => x.username.toLowerCase() === username.toLowerCase() && x.password === password);
      const err = $('loginError');
      if (!u) { err.textContent = 'Username atau password salah.'; return; }
      err.textContent = '';
      setSession(u);
      showApp();
      toast('Selamat datang, ' + u.name + '!');
    });

    $('registerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('regName').value.trim();
      const username = $('regUsername').value.trim();
      const password = $('regPassword').value;
      const role = $('regRole').value;
      const err = $('registerError'); const ok = $('registerSuccess');
      err.textContent = ''; ok.textContent = '';
      if (/\s/.test(username)) { err.textContent = 'Username tidak boleh mengandung spasi.'; return; }
      if (password.length < 6) { err.textContent = 'Password minimal 6 karakter.'; return; }
      const users = load(K.users, []);
      if (users.find(x => x.username.toLowerCase() === username.toLowerCase())) { err.textContent = 'Username sudah dipakai.'; return; }
      users.push({ id: uid(), name, username, password, role });
      save(K.users, users);
      ok.textContent = 'Pendaftaran berhasil. Silakan masuk.';
      $('registerForm').reset();
      setTimeout(() => { switchAuthTab('login'); $('loginUsername').value = username; ok.textContent=''; }, 900);
    });

    $('btnLogout')?.addEventListener('click', () => { clearSession(); showAuth(); toast('Anda telah keluar.'); });
    $('btnLogoutIcon')?.addEventListener('click', () => { clearSession(); showAuth(); toast('Anda telah keluar.'); });
  }

  function switchAuthTab(which) {
    const isLogin = which === 'login';
    $('tabLogin').classList.toggle('active', isLogin);
    $('tabRegister').classList.toggle('active', !isLogin);
    $('loginForm').classList.toggle('hidden', !isLogin);
    $('registerForm').classList.toggle('hidden', isLogin);
    $('loginError').textContent = ''; $('registerError').textContent=''; $('registerSuccess').textContent='';
  }
  // ---------- NAV (disamakan dengan pola EcoMatch: sidebar + bottomnav + topbar) ----------
  const PAGES = ['beranda','gis','donor','matching','panti','tps','dashboard','notif','akun'];
  const TITLES = { beranda:'Beranda', gis:'Peta GIS', donor:'Catat Surplus Makanan', matching:'AI Matching', panti:'Data Panti Asuhan', tps:'TPS', dashboard:'Riwayat & Log Distribusi', notif:'Notifikasi', akun:'Ganti Kata Sandi' };

  function openSidebar(){ document.body.classList.add('sb-open'); }
  function closeSidebar(){ document.body.classList.remove('sb-open'); }

  function navigate(page) {
    PAGES.forEach(p => {
      const sec = $('page-' + p);
      if (sec) sec.classList.toggle('hidden', p !== page);
    });
    document.querySelectorAll('.nav-item[data-page]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === page);
    });
    document.querySelectorAll('.bottomnav-item[data-page]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.page === page);
    });
    $('pageTitle').textContent = TITLES[page] || page;
    closeSidebar();
    if (page === 'gis') renderMap();
    if (page === 'dashboard') { renderDashboard(); renderLogs(); }
    if (page === 'matching') refreshMatchSelect();
    if (page === 'notif') renderNotif();
  }

  function bindNav() {
    document.querySelectorAll('.nav-item[data-page]').forEach(btn => {
      btn.addEventListener('click', () => navigate(btn.dataset.page));
    });
    document.querySelectorAll('.bottomnav-item[data-page]').forEach(btn => {
      btn.addEventListener('click', () => navigate(btn.dataset.page));
    });
    $('goDonor').addEventListener('click', () => navigate('donor'));
    $('goDash').addEventListener('click', () => navigate('dashboard'));
    document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.goto)));
    $('menuToggle')?.addEventListener('click', () => document.body.classList.contains('sb-open') ? closeSidebar() : openSidebar());
    $('sidebarOverlay')?.addEventListener('click', closeSidebar);
  }

  // ---------- SURPLUS / KELAYAKAN ----------
  function addSurplus(data) {
    const mbg = load(K.mbg, []).find(m => m.id === data.mbgId);
    if (!mbg) { toast('Sumber donor tidak ditemukan.', 'err'); return; }

    const expiry = new Date(data.expiry);
    const prod = new Date(data.production);
    if (isNaN(expiry) || isNaN(prod)) { toast('Waktu produksi/expiry tidak valid.', 'err'); return; }
    const portions = Number(data.portions);
    if (!portions || portions <= 0) { toast('Jumlah porsi harus lebih dari 0.', 'err'); return; }

    const isExpired = expiry.getTime() <= Date.now();
    const notFit = data.condition === 'Tidak Layak';
    const layak = !isExpired && !notFit;

    const surplus = load(K.surplus, []);
    const item = {
      id: uid(),
      food: data.food.trim(),
      portions,
      mbgId: mbg.id,
      mbgName: mbg.name,
      lat: mbg.lat,
      lon: mbg.lon,
      production: prod.toISOString(),
      expiry: expiry.toISOString(),
      condition: data.condition,
      status: layak ? 'READY_TO_MATCH' : 'DISPOSED_TO_TPS',
      createdAt: nowIso(),
    };
    surplus.unshift(item);
    save(K.surplus, surplus);

    if (!layak) {
      const tps = nearestTps(mbg.lat, mbg.lon);
      const reason = notFit ? 'Kondisi tidak layak konsumsi' : 'Sudah melewati waktu kedaluwarsa';
      const log = {
        id: uid(),
        time: nowIso(),
        food: item.food,
        portions: item.portions,
        mbgName: mbg.name,
        destType: 'TPS',
        destName: tps ? tps.name : 'TPS tidak tersedia',
        distanceKm: tps ? haversineKm(mbg.lat, mbg.lon, tps.lat, tps.lon) : null,
        status: 'DISPOSED_TO_TPS',
        reason,
        surplusId: item.id,
      };
      const logs = load(K.logs, []);
      logs.unshift(log);
      save(K.logs, logs);
      toast(`Tidak layak (${reason}). Otomatis diarahkan ke ${log.destName}.`, 'err');
    } else {
      toast('Surplus layak disimpan (READY_TO_MATCH). Lanjutkan ke AI Matching.', 'ok');
    }
    renderAll();
  }

  // ---------- AI MATCHING ----------
  // Bobot: expiry 35, jarak 30, kebutuhan 20, kapasitas 15 (total 100)
  function scoreRecipients(surplus) {
    const panti = load(K.panti, []);
    const now = Date.now();
    const expMs = new Date(surplus.expiry).getTime();
    const hoursLeft = Math.max(0, (expMs - now) / 3600000);
    // expiry score: <=1h => 100, >=24h => 20, linear
    let expiryScore;
    if (hoursLeft <= 1) expiryScore = 100;
    else if (hoursLeft >= 24) expiryScore = 20;
    else expiryScore = 100 - ((hoursLeft - 1) / 23) * 80;

    // precompute distances for normalization
    const rows = panti.map(p => {
      const dist = haversineKm(surplus.lat, surplus.lon, p.lat, p.lon);
      return { p, dist };
    });
    const maxDist = Math.max(...rows.map(r => r.dist), 1);

    return rows.map(r => {
      const p = r.p;
      const dist = r.dist;
      // distance score: nearest => 100
      const distScore = 100 * (1 - (dist / (maxDist * 1.2)));
      // need score: how much of need this can cover (and prefer higher need)
      const needRatio = Math.min(1, surplus.portions / Math.max(1, p.need));
      const needScore = needRatio * 100;
      // capacity score: can hold? closer to full utilization of capacity is good
      const capRatio = Math.min(1, surplus.portions / Math.max(1, p.capacity));
      const capScore = p.capacity >= surplus.portions ? (60 + capRatio * 40) : (capRatio * 50);

      const total = (expiryScore * 0.35) + (distScore * 0.30) + (needScore * 0.20) + (capScore * 0.15);
      return {
        pantiId: p.id,
        name: p.name,
        area: p.area,
        lat: p.lat, lon: p.lon,
        distanceKm: dist,
        expiryHours: hoursLeft,
        expiryScore: +expiryScore.toFixed(1),
        distScore: +distScore.toFixed(1),
        need: p.need,
        needScore: +needScore.toFixed(1),
        capacity: p.capacity,
        capScore: +capScore.toFixed(1),
        total: +total.toFixed(2),
      };
    }).sort((a,b) => b.total - a.total);
  }

  function runMatching(surplusId) {
    const list = load(K.surplus, []);
    const item = list.find(s => s.id === surplusId);
    if (!item) { toast('Data surplus tidak ditemukan.', 'err'); return null; }
    if (item.status !== 'READY_TO_MATCH') { toast('Surplus ini sudah diproses / tidak layak.', 'err'); return null; }
    // re-check expiry
    if (new Date(item.expiry).getTime() <= Date.now()) {
      // flip to not-layak
      item.status = 'DISPOSED_TO_TPS';
      save(K.surplus, list);
      const tps = nearestTps(item.lat, item.lon);
      const logs = load(K.logs, []);
      logs.unshift({ id: uid(), time: nowIso(), food: item.food, portions: item.portions, mbgName: item.mbgName, destType:'TPS', destName: tps? tps.name:'TPS', distanceKm: tps? haversineKm(item.lat,item.lon,tps.lat,tps.lon):null, status:'DISPOSED_TO_TPS', reason:'Kedaluwarsa saat diproses', surplusId:item.id });
      save(K.logs, logs);
      renderAll();
      toast('Surplus sudah kedaluwarsa, dialihkan ke TPS.', 'err');
      return null;
    }
    const ranked = scoreRecipients(item);
    if (!ranked.length) { toast('Belum ada data panti.', 'err'); return null; }
    const top3 = ranked.slice(0, 3);
    const best = top3[0];

    // auto-assign to best
    item.status = 'MATCHED';
    item.matchedTo = best.name;
    item.matchedPantiId = best.pantiId;
    item.matchScore = best.total;
    save(K.surplus, list);

    const logs = load(K.logs, []);
    logs.unshift({
      id: uid(),
      time: nowIso(),
      food: item.food,
      portions: item.portions,
      mbgName: item.mbgName,
      destType: 'PANTI',
      destName: best.name,
      distanceKm: best.distanceKm,
      status: 'DELIVERED',
      reason: `AI match (skor ${best.total})`,
      surplusId: item.id,
    });
    save(K.logs, logs);

    renderAll();
    return { item, top3, best };
  }
  // ---------- NOTIFIKASI (fitur EcoMatch-like) ----------
  function pushNotif(text, tone) {
    const list = load(K.notif, []);
    list.unshift({ id: uid(), time: nowIso(), text, tone: tone || 'info', read: false });
    save(K.notif, list.slice(0, 50));
    renderNotifBadge();
  }
  function renderNotifBadge() {
    const n = load(K.notif, []).filter(x => !x.read).length;
    const b = $('notifBadge');
    if (b) { b.style.display = n ? '' : 'none'; b.textContent = String(n); }
  }
  function renderNotif() {
    const list = load(K.notif, []);
    const box = $('notifList');
    if (!box) return;
    if (!list.length) { box.innerHTML = '<div class="empty-row" style="padding:18px">Belum ada notifikasi.</div>'; return; }
    box.innerHTML = list.map(n => `
      <div class="notif-item ${n.read ? 'is-read' : ''}">
        <div class="notif-dot ${n.tone==='ok'?'dot-green':n.tone==='err'?'dot-red':'dot-blue'}"></div>
        <div class="notif-body"><div class="notif-text">${esc(n.text)}</div><div class="notif-time">${fmtTime(n.time)}</div></div>
      </div>`).join('');
  }

  function bindAkun() {
    $('btnClearNotif')?.addEventListener('click', () => {
      const list = load(K.notif, []).map(n => ({...n, read:true}));
      save(K.notif, list); renderNotif(); renderNotifBadge(); toast('Notifikasi ditandai dibaca.');
    });
    $('passForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = getSession();
      if (!s) return;
      const users = load(K.users, []);
      const u = users.find(x => x.id === s.id);
      const msg = $('passMsg'); msg.textContent=''; msg.className='form-error';
      if (!u) { msg.textContent='Sesi tidak valid.'; return; }
      if ($('oldPass').value !== u.password) { msg.textContent='Kata sandi lama salah.'; return; }
      const np = $('newPass').value, np2 = $('newPass2').value;
      if (np.length < 6) { msg.textContent='Kata sandi baru minimal 6 karakter.'; return; }
      if (np !== np2) { msg.textContent='Konfirmasi kata sandi tidak cocok.'; return; }
      u.password = np; save(K.users, users);
      $('passForm').reset();
      msg.className='form-success'; msg.textContent='Kata sandi berhasil diperbarui.';
      toast('Kata sandi diperbarui.', 'ok');
    });
  }

  // ---------- RENDER ----------
  function renderAll() {
    renderStats();
    renderMbgSelect();
    renderSurplusTable();
    renderPantiTable();
    renderTpsTable();
    renderLogs();
    refreshMatchSelect();
    updateAsideCounts();
  }

  function updateAsideCounts() {
    $('asideMbg').textContent = load(K.mbg,[]).length;
    $('asidePanti').textContent = load(K.panti,[]).length;
    $('asideTps').textContent = load(K.tps,[]).length;
  }

  function renderStats() {
    const logs = load(K.logs, []);
    const panti = load(K.panti, []);
    const tps = load(K.tps, []);
    const layak = logs.filter(l => l.status === 'DELIVERED' || l.status === 'MATCHED').reduce((a,b)=>a + (Number(b.portions)||0), 0);
    const tpsPorsi = logs.filter(l => l.status === 'DISPOSED_TO_TPS').reduce((a,b)=>a + (Number(b.portions)||0), 0);
    const set = (id, v) => { const el=$(id); if(el) el.textContent = v; };
    set('statLayak', layak);
    set('statTps', tpsPorsi);
    set('statPanti', panti.length);
    set('statTpsCount', tps.length);
    set('dLayak', layak);
    set('dTps', tpsPorsi);
    set('dPanti', panti.length);
    set('dTpsCount', tps.length);

    // recent logs on beranda
    const recent = logs.slice(0,5);
    const rb = $('recentLogsBody');
    if (!recent.length) {
      rb.innerHTML = '<tr><td colspan="5" class="empty-row">Belum ada aktivitas.</td></tr>';
    } else {
      rb.innerHTML = recent.map(l => `
        <tr>
          <td>${esc(fmtDt(l.time))}</td>
          <td>${esc(l.food)}</td>
          <td>${esc(l.portions)}</td>
          <td>${esc(l.destType)}: ${esc(l.destName)}</td>
          <td>${statusBadge(l.status)}</td>
        </tr>`).join('');
    }
  }

  function statusBadge(status) {
    const map = {
      'READY_TO_MATCH': ['badge-warn','READY_TO_MATCH'],
      'MATCHED': ['badge-ok','MATCHED'],
      'DELIVERED': ['badge-ok','DELIVERED'],
      'DISPOSED_TO_TPS': ['badge-bad','DISPOSED_TO_TPS'],
    };
    const [cls, label] = map[status] || ['badge-neutral', status];
    return `<span class="badge ${cls}">${esc(label)}</span>`;
  }

  function renderMbgSelect() {
    const mbg = load(K.mbg, []);
    const sel = $('fMbg');
    sel.innerHTML = mbg.map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.area)})</option>`).join('');
  }

  function renderSurplusTable() {
    const list = load(K.surplus, []);
    const body = $('surplusBody');
    if (!list.length) { body.innerHTML = '<tr><td colspan="6" class="empty-row">Belum ada data surplus.</td></tr>'; return; }
    body.innerHTML = list.map(s => {
      const action = s.status === 'READY_TO_MATCH'
        ? `<button class="btn btn-sm btn-primary" data-match="${esc(s.id)}">Proses AI Matching</button>`
        : (s.status === 'MATCHED'
            ? `<span class="muted small">Ke ${esc(s.matchedTo || '-')}</span>`
            : `<span class="muted small">Ke TPS</span>`);
      const expClass = new Date(s.expiry) <= new Date() ? 'text-bad' : '';
      return `<tr>
        <td><strong>${esc(s.food)}</strong></td>
        <td>${esc(s.mbgName)}</td>
        <td>${esc(s.portions)}</td>
        <td class="${expClass}">${esc(fmtDt(s.expiry))}</td>
        <td>${statusBadge(s.status)}</td>
        <td>${action}</td>
      </tr>`;
    }).join('');

    body.querySelectorAll('[data-match]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-match');
        $('matchSurplusSelect').value = id;
        navigate('matching');
        runAndRenderMatch(id);
      });
    });
  }

  function renderPantiTable() {
    const panti = load(K.panti, []);
    $('pantiBody').innerHTML = panti.map(p => `
      <tr>
        <td><strong>${esc(p.name)}</strong><div class="muted small">${esc(p.area||'')}</div></td>
        <td>${esc(p.capacity)} porsi</td>
        <td>${esc(p.need)} porsi</td>
        <td class="mono">${p.lat}, ${p.lon}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="empty-row">Belum ada panti.</td></tr>';
  }

  function renderTpsTable() {
    const tps = load(K.tps, []);
    $('tpsBody').innerHTML = tps.map(t => `
      <tr>
        <td><strong>${esc(t.name)}</strong></td>
        <td>${esc(t.area||'-')}</td>
        <td class="mono">${t.lat}, ${t.lon}</td>
      </tr>`).join('') || '<tr><td colspan="3" class="empty-row">Belum ada TPS.</td></tr>';
  }

  function renderLogs() {
    const logs = load(K.logs, []);
    const body = $('logsBody');
    if (!logs.length) { body.innerHTML = '<tr><td colspan="7" class="empty-row">Belum ada riwayat distribusi.</td></tr>'; return; }
    body.innerHTML = logs.map(l => `
      <tr>
        <td>${esc(fmtDt(l.time))}</td>
        <td>${esc(l.food)}</td>
        <td>${esc(l.portions)}</td>
        <td>${esc(l.mbgName)}</td>
        <td><span class="dest-chip ${l.destType==='TPS'?'dest-tps':'dest-panti'}">${esc(l.destType)}</span> ${esc(l.destName)}</td>
        <td>${l.distanceKm!=null ? esc(fmtKm(l.distanceKm)) : '-'}</td>
        <td>${statusBadge(l.status)}</td>
      </tr>`).join('');
  }

  function refreshMatchSelect() {
    const list = load(K.surplus, []).filter(s => s.status === 'READY_TO_MATCH');
    const sel = $('matchSurplusSelect');
    const cur = sel.value;
    sel.innerHTML = '<option value="">-- Pilih surplus layak --</option>' +
      list.map(s => `<option value="${esc(s.id)}">${esc(s.food)} — ${esc(s.mbgName)} (${s.portions} porsi, exp ${esc(fmtDt(s.expiry))})</option>`).join('');
    if (list.find(s => s.id === cur)) sel.value = cur;
  }
  // ---------- MATCHING UI ----------
  function runAndRenderMatch(surplusId) {
    if (!surplusId) { toast('Pilih surplus layak terlebih dahulu.', 'err'); return; }
    const res = runMatching(surplusId);
    if (!res) { renderAll(); return; }
    const { item, top3, best } = res;

    const ctx = $('matchContext');
    ctx.classList.remove('hidden');
    ctx.innerHTML = `
      <div class="ctx-grid">
        <div><span class="ctx-label">Makanan</span><strong>${esc(item.food)}</strong></div>
        <div><span class="ctx-label">Sumber</span><strong>${esc(item.mbgName)}</strong></div>
        <div><span class="ctx-label">Porsi</span><strong>${esc(item.portions)}</strong></div>
        <div><span class="ctx-label">Expiry</span><strong>${esc(fmtDt(item.expiry))}</strong></div>
      </div>`;

    const dec = $('matchDecision');
    dec.classList.remove('hidden');
    dec.innerHTML = `Keputusan otomatis: <strong>${esc(best.name)}</strong> (skor tertinggi ${best.total})`;

    const body = $('matchBody');
    body.innerHTML = top3.map((r, i) => {
      const rankCls = i === 0 ? 'rank-1' : '';
      const winner = i === 0 ? '<span class="winner-tag">Dipilih</span>' : '';
      const hrs = r.expiryHours < 1 ? '< 1 jam' : r.expiryHours.toFixed(1) + ' jam';
      return `<tr class="${rankCls}">
        <td><span class="rank-num">${i+1}</span></td>
        <td><strong>${esc(r.name)}</strong> ${winner}<div class="muted small">${esc(r.area||'')}</div></td>
        <td>${esc(fmtKm(r.distanceKm))}<div class="muted small">skor ${r.distScore}</div></td>
        <td>${hrs}<div class="muted small">skor ${r.expiryScore}</div></td>
        <td>${esc(r.need)} porsi<div class="muted small">skor ${r.needScore}</div></td>
        <td>${esc(r.capacity)} porsi<div class="muted small">skor ${r.capScore}</div></td>
        <td><span class="score-pill">${r.total}</span></td>
      </tr>`;
    }).join('');

    toast(`Matching selesai. Pemenang: ${best.name} (skor ${best.total}).`, 'ok');
  }

  function bindMatching() {
    $('btnRunMatch').addEventListener('click', () => {
      const id = $('matchSurplusSelect').value;
      runAndRenderMatch(id);
    });
  }

  // ---------- FORMS ----------
  function bindForms() {
    // surplus
    $('surplusForm').addEventListener('submit', (e) => {
      e.preventDefault();
      addSurplus({
        mbgId: $('fMbg').value,
        food: $('fFood').value,
        portions: $('fPortions').value,
        condition: $('fCondition').value,
        production: $('fProd').value,
        expiry: $('fExpiry').value,
      });
      $('fFood').value = '';
      $('fPortions').value = 20;
      $('fCondition').value = 'Layak';
      setDefaultTimes();
    });

    // add panti
    $('pantiForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const p = {
        id: uid(),
        name: $('pName').value.trim(),
        area: $('pAddr').value.trim(),
        lat: parseFloat($('pLat').value),
        lon: parseFloat($('pLon').value),
        capacity: parseInt($('pCap').value,10),
        need: parseInt($('pNeed').value,10),
      };
      if ([p.lat,p.lon].some(n=>isNaN(n)) || [p.capacity,p.need].some(n=>isNaN(n)||n<=0)) { toast('Data panti tidak valid.','err'); return; }
      const list = load(K.panti, []); list.push(p); save(K.panti, list);
      $('pantiForm').reset();
      toast('Panti berhasil ditambahkan.');
      renderAll();
      refreshMapMarkers();
    });

    // add TPS
    $('tpsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const t = {
        id: uid(),
        name: $('tName').value.trim(),
        area: $('tAddr').value.trim(),
        lat: parseFloat($('tLat').value),
        lon: parseFloat($('tLon').value),
      };
      if ([t.lat,t.lon].some(n=>isNaN(n))) { toast('Koordinat TPS tidak valid.','err'); return; }
      const list = load(K.tps, []); list.push(t); save(K.tps, list);
      $('tpsForm').reset();
      toast('TPS berhasil ditambahkan.');
      renderAll();
      refreshMapMarkers();
    });

    $('btnClearLogs').addEventListener('click', () => {
      if (!confirm('Hapus semua riwayat distribusi? (data surplus tetap)')) return;
      save(K.logs, []);
      renderAll();
      toast('Riwayat distribusi dibersihkan.');
    });
  }

  function setDefaultTimes() {
    const now = new Date();
    const prod = new Date(now.getTime() - 30*60000);
    const exp = new Date(now.getTime() + 5*3600000);
    $('fProd').value = toLocalInput(prod);
    $('fExpiry').value = toLocalInput(exp);
  }
  // ---------- MAP (Leaflet) - disamakan gaya EcoMatch ----------
  let map = null;
  let markersLayer = null;

  function initMap() {
    if (map) return;
    map = L.map('map', { zoomControl: true }).setView([-6.225, 106.85], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    markersLayer = L.layerGroup().addTo(map);
    refreshMapMarkers();
  }

  function pinIcon(kind, glyph) {
    return L.divIcon({
      className: '',
      html: `<div class="em-marker ${kind}"><span>${glyph}</span></div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 30],
      popupAnchor: [0, -28],
    });
  }

  function refreshMapMarkers() {
    if (!map || !markersLayer) return;
    markersLayer.clearLayers();
    const mbg = load(K.mbg, []);
    const panti = load(K.panti, []);
    const tps = load(K.tps, []);

    mbg.forEach(m => {
      L.marker([m.lat, m.lon], { icon: pinIcon('mbg', 'M') })
        .bindPopup(`<b>${esc(m.name)}</b><br>Donor (Hotel/Restoran/Retail)<br><span class="muted">${esc(m.area||'')}</span><br><span class="mono">${m.lat}, ${m.lon}</span>`)
        .addTo(markersLayer);
    });
    panti.forEach(p => {
      L.marker([p.lat, p.lon], { icon: pinIcon('panti', 'P') })
        .bindPopup(`<b>${esc(p.name)}</b><br>Panti Asuhan<br><span class="muted">${esc(p.area||'')}</span><br>Kapasitas: ${p.capacity} porsi · Kebutuhan: ${p.need} porsi`)
        .addTo(markersLayer);
    });
    tps.forEach(t => {
      L.marker([t.lat, t.lon], { icon: pinIcon('tps', 'T') })
        .bindPopup(`<b>${esc(t.name)}</b><br>TPS<br><span class="muted">${esc(t.area||'')}</span><br><span class="mono">${t.lat}, ${t.lon}</span>`)
        .addTo(markersLayer);
    });

    const pts = [...mbg, ...panti, ...tps].map(x => [x.lat, x.lon]);
    if (pts.length) map.fitBounds(pts, { padding: [30,30], maxZoom: 13 });
  }

  function renderMap() {
    initMap();
    setTimeout(() => { if (map) { map.invalidateSize(); refreshMapMarkers(); } }, 80);
  }

  // ---------- INIT ----------
  function init() {
    ensureSeed();
    bindAuth();
    bindNav();
    bindForms();
    bindMatching();
    bindAkun();
    setDefaultTimes();
    // hydrate aside counts on auth screen
    updateAsideCounts();

    const s = getSession();
    if (s) { showApp(); renderNotifBadge(); } else showAuth();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
