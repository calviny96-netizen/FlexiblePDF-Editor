# FlexiblePDF-Editor

FlexiblePDF-Editor adalah aplikasi web ringan untuk membantu membuat dan mengelola dokumen PDF secara fleksibel.

## Persyaratan

- Node.js 18 atau lebih baru
- Browser modern (Chrome, Edge, Firefox, atau Safari)

## Instalasi

1. Clone repository:

   ```bash
   git clone https://github.com/calviny96-netizen/FlexiblePDF-Editor.git
   cd FlexiblePDF-Editor
   ```

2. Jalankan aplikasi:

   ```bash
   node server.js
   ```

   Alternatif di macOS/Linux:

   ```bash
   ./start.command
   ```

3. Buka alamat yang ditampilkan server di browser. Jika tidak ada pesan khusus, coba:

   ```text
   http://localhost:4310
   ```

## Struktur proyek

- `server.js` — server aplikasi lokal
- `public/` — antarmuka web, stylesheet, script, dan aset vendor
- `start.command` — shortcut untuk menjalankan aplikasi di macOS/Linux
- `CHANGELOG.md` — riwayat perubahan

## Versi

Versi saat ini: **FlexiblePDF-Editor V2.2**

## Tabel dan estimasi token

- Tabel panjang berlanjut otomatis per baris, dengan header dan proporsi kolom yang sama di halaman berikutnya. Pengukuran mengikuti ukuran dan margin halaman tujuan.
- Lebar kolom mengikuti `colgroup` sumber bila tersedia; tabel tanpa pengaturan lebar mendapat proporsi otomatis berdasarkan isi.
- Geser batas kolom pada header tabel di preview untuk mengubah lebar dua kolom bersebelahan. Klik dua kali untuk mengembalikan pengaturan awal. Lebar manual berlaku selama sesi dan direset ketika Markdown diedit.
- HTML lengkap (termasuk `<!DOCTYPE html>`, style, dan pembungkus halaman) dipisahkan menjadi konten per halaman; style laporan dibatasi ke area laporan.
- Blok yang lebih tinggi dari satu halaman dilanjutkan secara vertikal dengan lebar tetap, bukan mengecilkan seluruh laporan.
- Tabel dengan lebih dari 7 kolom otomatis membuat semua halaman landscape, termasuk ukuran custom. Matikan **Landscape otomatis** untuk memakai orientasi/ukuran manual.
- Estimasi token model China dinaikkan +200% (3×), model Amerika +800% (9×), setelah penyesuaian kelas model. Provider yang belum dipetakan memakai estimasi sebelumnya. Angka ini adalah estimasi aplikasi, bukan penggunaan token aktual dari API.

Pengujian token: `node tests/models.test.mjs`. Pengujian layout browser: jalankan isi `tests/pagination.browser.js` di konteks halaman aplikasi yang sudah terbuka; suite memeriksa batas halaman dan keutuhan urutan baris tanpa menyimpan isi laporan.


## Logo dan footer

Upload logo lewat **Logo dokumen**; gambar persegi maupun memanjang mengikuti proporsi aslinya dan otomatis muat di header. Tombol **Logo bawaan** mengembalikan logo awal. Upload diproses di browser.

Footer aplikasi default **off**. Aktifkan **Tampilkan footer** untuk menambahkan atribusi pada halaman terakhir. Teks footer yang ditulis sendiri di Markdown tetap menjadi bagian konten.

Field **Tokens** terisi otomatis; edit untuk memakai angka manual atau klik **Gunakan otomatis** untuk kembali ke estimasi model. Pengaturan dokumen berlaku selama sesi halaman.

Uji tambahan HTML lengkap, lebar grafik, dan landscape otomatis: jalankan `tests/sizing.browser.js` di konteks browser aplikasi.

## Export dan pengaturan (V2.2)

- **Export PDF (teks & link)** — default. Membuka dialog print browser; pilih *Save as PDF*. Teks bisa diseleksi/di-copy dan link bisa diklik. Ukuran tiap halaman (termasuk override per halaman) ikut otomatis.
- **Export PDF sebagai gambar** — opsi sekunder (html2canvas), hasil berupa gambar per halaman.
- **Simpan pengaturan** — mengunduh file `*.flexiblepdf.html` berisi semua pengaturan, termasuk lebar kolom hasil geser. Membuka file itu langsung melanjutkan di `https://flexible-pdf.autoaudit.id/` dengan pengaturan lengkap. **Buka pengaturan** memuat file yang sama langsung di aplikasi (berguna untuk server lokal/offline).
- Type dokumen: Private, Group, atau Semua.

## Pengujian

```bash
node tests/models.test.mjs
node tests/config.test.mjs
PORT=4310 node server.js &         # server harus berjalan
node tests/run-browser.mjs http://localhost:4310/   # butuh Chrome/Chromium
```

Port server bisa diganti dengan variabel `PORT` (default 4310).
