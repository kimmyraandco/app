# Kimmyra Modest Hub – halaman pembungkus

Halaman statis untuk `https://app.kimmyra.com` (GitHub Pages) yang memuat web app Apps Script dalam satu layar penuh,
dengan nama & ikon untuk "Tambah ke Layar Utama". Tidak berisi data apa pun.

- `APP_URL` di `index.html` = alamat deployment live Apps Script (berakhiran `/exec`), diisi saat go-live.
- `CNAME` = domain kustom. DNS: CNAME `app` → `kimmyraandco.github.io` (dikelola di HostBadak).
- Web app harus mengizinkan dimuat di iframe (`setXFrameOptionsMode(ALLOWALL)` di `doGet`).
- `scan.js` = pemindai barcode untuk aplikasi (kamera tidak diizinkan di iframe Apps Script). Aplikasi mengirim `{kimmyra:'scan'}`, halaman ini membalas `{kimmyra:'kode', text}`. Pembaca: `zxing/` (zxing-wasm 3.1.8, MIT). Uji di komputer: `?app=http://localhost:8787` (hanya di localhost). Halaman uji kamera: `/uji-scan/`.
