/*
 * Pemindai barcode untuk aplikasi di dalam iframe. Iframe Apps Script tidak diizinkan memakai kamera,
 * jadi aplikasi meminta lewat postMessage ({kimmyra:'scan'}), halaman ini membuka kamera,
 * lalu mengirim kode pertama yang terbaca ({kimmyra:'kode', text}). Tidak ada data yang disimpan, kecuali pilihan kamera di HP ini.
 */
(function () {
  var dariApp = function (o) {
    return /^https:\/\/[a-z0-9-]+-script\.googleusercontent\.com$/.test(o) || (location.hostname === 'localhost' && /^http:\/\/localhost:\d+$/.test(o));
  };
  var ZX = 'zxing/zxing-reader-3.1.8', KEY = 'kimmyra-kamera';
  var ui, video, mark, track = null, caps = {}, kamera = [], ke = 0, zoomNow = 0, running = false, minta = null, lib = null, buka = 0;

  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!dariApp(e.origin) || !d || typeof d !== 'object') return;
    if (d.kimmyra === 'halo') e.source.postMessage({ kimmyra: 'siap' }, e.origin);
    if (d.kimmyra === 'scan' && !running) { minta = { win: e.source, origin: e.origin }; mulai(); }
  });

  function $(s) { return ui.querySelector(s); }
  function hint(t, err) { $('.sc-hint').textContent = t; $('.sc-hint').className = 'sc-hint' + (err ? ' err' : ''); }

  function siapkanUI() {
    if (ui) return;
    var css = document.createElement('style');
    css.textContent =
      '.sc [hidden]{display:none!important}.sc{position:fixed;inset:0;z-index:10;background:#1c1916;color:#fff;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}' +
      '.sc video,.sc svg{position:absolute;inset:0;width:100%;height:100%}.sc video{object-fit:cover}.sc svg{pointer-events:none}' +
      '.sc polygon{fill:rgba(242,181,68,.18);stroke:#f2b544;stroke-width:3;stroke-linejoin:round}' +
      '.sc-x{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:16px}' +
      '.sc-ui{position:absolute;left:0;right:0;bottom:calc(32px + env(safe-area-inset-bottom,0px));display:grid;justify-items:center;gap:16px;padding:0 16px}' +
      '.sc-hint{max-width:100%;padding:8px 16px;border-radius:12px;background:rgba(60,55,50,.72);text-align:center;overflow-wrap:anywhere}.sc-hint.err{background:rgba(155,44,18,.92)}' +
      '.sc-row{display:flex;gap:16px}.sc button{width:56px;height:56px;border-radius:50%;border:0;padding:0;background:rgba(60,55,50,.72);color:#fff;font:600 17px/1 system-ui,sans-serif;display:grid;place-items:center}' +
      '.sc button[aria-pressed="true"]{background:#f2b544;color:#171717}.sc button:focus-visible{outline:3px solid #f2b544;outline-offset:2px}' +
      '.sc button svg{position:static;width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}';
    document.head.appendChild(css);
    ui = document.createElement('div');
    ui.className = 'sc'; ui.hidden = true;
    ui.setAttribute('role', 'dialog'); ui.setAttribute('aria-label', 'Scan barcode');
    ui.innerHTML = '<video playsinline muted></video><svg><polygon points=""></polygon></svg>' +
      '<button class="sc-x" aria-label="Tutup"><svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg></button>' +
      '<div class="sc-ui"><div class="sc-hint" role="status"></div><div class="sc-row">' +
      '<button class="sc-torch" aria-label="Senter" aria-pressed="false" hidden><svg viewBox="0 0 24 24"><path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z"/><path d="M6 6h12M12 12v.01"/></svg></button>' +
      '<button class="sc-zoom" aria-label="Zoom" hidden></button>' +
      '<button class="sc-ganti" aria-label="Ganti kamera" hidden><svg viewBox="0 0 24 24"><path d="M11 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5M13 5h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5"/><circle cx="12" cy="12" r="3"/><path d="m18 22-3-3 3-3M6 2l3 3-3 3"/></svg></button>' +
      '</div></div>';
    document.body.appendChild(ui);
    video = $('video'); mark = $('polygon');
    $('.sc-x').onclick = function () { tutup(); };
    $('.sc-ganti').onclick = async function () {
      ke = (ke + 1) % kamera.length;
      try { await bukaKamera(kamera[ke].deviceId); simpanKamera(); hint('Kamera ' + (ke + 1) + ' dari ' + kamera.length); }
      catch (e) { hint(pesanGagal(e), true); }
    };
    $('.sc-zoom').onclick = function () {
      setZoom(zoomNow >= Math.min(3, caps.zoom.max) ? Math.max(1, caps.zoom.min) : Math.min(zoomNow + 1, 3, caps.zoom.max));
    };
    $('.sc-torch').onclick = async function () {
      var on = this.getAttribute('aria-pressed') !== 'true';
      try { await track.applyConstraints({ advanced: [{ torch: on }] }); this.setAttribute('aria-pressed', on); }
      catch (e) { hint('Senter tidak bisa dinyalakan di HP ini.', true); }
    };
    ui.addEventListener('keydown', function (e) { if (e.key === 'Escape') tutup(); });
    // Tombol Kembali HP menutup kamera, bukan aplikasinya.
    window.addEventListener('popstate', function () { if (!ui.hidden) tutup(true); });
    document.addEventListener('visibilitychange', function () { if (document.hidden && !ui.hidden) tutup(); });
  }

  function muatLib() {
    if (!lib) lib = new Promise(function (ok, gagal) {
      var s = document.createElement('script');
      s.src = ZX + '.js';
      s.onload = function () {
        ZXingWASM.prepareZXingModule({ overrides: { locateFile: function (p, prefix) { return /\.wasm$/.test(p) ? ZX + '.wasm' : prefix + p; } }, fireImmediately: true }).then(ok, gagal);
      };
      s.onerror = function () { lib = null; gagal(new Error('pembaca barcode gagal dimuat, periksa internet')); };
      document.head.appendChild(s);
    });
    return lib;
  }

  function pesanGagal(e) {
    if (e.name === 'NotAllowedError') return 'Izin kamera ditolak. Izinkan kamera untuk app.kimmyra.com di pengaturan browser, lalu coba lagi.';
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'Kamera tidak ditemukan di perangkat ini.';
    if (e.name === 'NotReadableError') return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.';
    return 'Kamera gagal dibuka: ' + e.message;
  }

  function bisaFokus(c) { return (c.focusMode || []).indexOf('continuous') >= 0; }
  function simpanKamera() { try { localStorage.setItem(KEY, track.getSettings().deviceId || ''); } catch (e) {} }

  async function bukaKamera(id) {
    if (track) { track.stop(); track = null; }
    var v = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    if (id) v.deviceId = { exact: id }; else v.facingMode = { ideal: 'environment' };
    var stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: v });
    track = stream.getVideoTracks()[0];
    video.srcObject = stream;
    await video.play();
    caps = track.getCapabilities ? track.getCapabilities() : {};
    if (bisaFokus(caps)) try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
    zoomNow = 0;
    if (caps.zoom && caps.zoom.max >= 1.5) await setZoom(Math.min(2, caps.zoom.max));
    $('.sc-zoom').hidden = !zoomNow;
    $('.sc-torch').hidden = !caps.torch;
    $('.sc-torch').setAttribute('aria-pressed', 'false');
  }

  async function setZoom(z) {
    try { await track.applyConstraints({ advanced: [{ zoom: z }] }); zoomNow = z; } catch (e) {}
    $('.sc-zoom').textContent = zoomNow + '×';
  }

  async function mulai() {
    siapkanUI();
    var sesi = ++buka;
    ui.hidden = false;
    $('.sc-x').focus();
    try { history.pushState({ kimmyraScan: 1 }, ''); } catch (e) {}
    $('.sc-ganti').hidden = $('.sc-zoom').hidden = $('.sc-torch').hidden = true;
    hint('Membuka kamera…');
    try {
      if (!navigator.mediaDevices) throw new Error('browser ini tidak mendukung kamera');
      var simpan = null;
      try { simpan = localStorage.getItem(KEY); } catch (e) {}
      try { await bukaKamera(simpan); } catch (e) { if (!simpan) throw e; await bukaKamera(); }
      kamera = (await navigator.mediaDevices.enumerateDevices()).filter(function (d) { return d.kind === 'videoinput' && !/front|user|depan/i.test(d.label); });
      ke = Math.max(0, kamera.findIndex(function (d) { return d.deviceId === track.getSettings().deviceId; }));
      // Sebagian HP Android memilih lensa lebar tanpa fokus otomatis: cari lensa belakang yang bisa fokus.
      if (caps.focusMode && !bisaFokus(caps)) {
        for (var i = 0; i < kamera.length && !bisaFokus(caps); i++) if (i !== ke) { await bukaKamera(kamera[i].deviceId); if (bisaFokus(caps)) ke = i; }
        if (!bisaFokus(caps) && kamera[ke]) await bukaKamera(kamera[ke].deviceId);
      }
      simpanKamera();
      $('.sc-ganti').hidden = kamera.length < 2;
      hint('Menyiapkan…');
      await muatLib();
    } catch (e) { if (sesi === buka && !ui.hidden) { berhentiKamera(); hint(pesanGagal(e), true); } return; }
    if (sesi !== buka || ui.hidden) return berhentiKamera();
    hint('Arahkan kamera ke barcode');
    running = true;
    baca();
  }

  function berhentiKamera() {
    running = false;
    if (track) { track.stop(); track = null; }
    video.srcObject = null;
  }

  function tutup(dariKembali) {
    buka++;
    berhentiKamera();
    ui.hidden = true;
    mark.setAttribute('points', '');
    if (!dariKembali && history.state && history.state.kimmyraScan) history.back();
  }

  var area = {}, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  function ambil() {
    var W = video.clientWidth, H = video.clientHeight, vw = video.videoWidth, vh = video.videoHeight;
    var s = Math.max(W / vw, H / vh), dx = (W - vw * s) / 2, dy = (H - vh * s) / 2;
    var x = Math.max(0, -dx / s), y = Math.max(0, -dy / s), w = Math.round(Math.min(vw - x, W / s)), h = Math.round(Math.min(vh - y, H / s));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.drawImage(video, x, y, w, h, 0, 0, w, h);
    area = { x: x, y: y, s: s, dx: dx, dy: dy };
    return ctx.getImageData(0, 0, w, h);
  }

  async function baca() {
    if (!running) return;
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        var r = (await ZXingWASM.readBarcodes(ambil(), { maxNumberOfSymbols: 1 }))[0];
        if (running && r && r.isValid && r.text) return selesai(r);
      }
    } catch (e) { berhentiKamera(); hint('Pembaca barcode gagal: ' + e.message, true); return; }
    setTimeout(baca, 40);
  }

  function selesai(r) {
    running = false;
    // Kotak kuning di sekeliling barcode; barcode garis hanya memberi garis tipis, jadi diberi tinggi minimal.
    var p = r.position, q = [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(function (c) { return [(c.x + area.x) * area.s + area.dx, (c.y + area.y) * area.s + area.dy]; });
    var xs = q.map(function (c) { return c[0]; }), ys = q.map(function (c) { return c[1]; });
    var x1 = Math.min.apply(0, xs) - 8, x2 = Math.max.apply(0, xs) + 8, m = (Math.min.apply(0, ys) + Math.max.apply(0, ys)) / 2;
    var h = Math.max(Math.max.apply(0, ys) - Math.min.apply(0, ys) + 16, 32) / 2;
    mark.setAttribute('points', [[x1, m - h], [x2, m - h], [x2, m + h], [x1, m + h]].map(function (c) { return Math.round(c[0]) + ',' + Math.round(c[1]); }).join(' '));
    if (navigator.vibrate) navigator.vibrate(40);
    hint(r.text);
    if (minta) minta.win.postMessage({ kimmyra: 'kode', text: r.text }, minta.origin);
    minta = null;
    setTimeout(function () { tutup(); }, 350);
  }
})();
