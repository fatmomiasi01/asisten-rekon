# Asisten Rekon Bank (Accurate Online)

Bookmark untuk halaman **Kas & Bank › Rekonsiliasi Bank** di Accurate Online. Asisten mencocokkan
file mutasi bank dengan kartu jurnal di layar, mewarnai kartu, dan mencentang "Ada di Rekening Koran"
untuk pasangan yang pasti setelah disetujui pengguna. Baris mutasi yang sudah direkon ditandai di salinan Excel (`… - REKON.xlsx`).

Halaman pemasangan untuk tim: https://fatmomiasi01.github.io/asisten-rekon/

Sejak 16 Desember 2026 repository ini menggantikan `asisten-rekon` di akun lama. Bookmark yang dipasang sebelumnya masih memuat versi 1.2.3 dari alamat lama dan perlu diganti.

## Isi repository

| File | Fungsi |
|---|---|
| `asisten-rekon.js` | Versi **resmi** yang dimuat bookmark tim. |
| `asisten-rekon-beta.js` | Versi **uji** (fitur baru dicoba di sini dulu). Dimuat bookmark beta milik penanggung jawab. |
| `index.html` | Halaman pemasangan + SOP singkat untuk tim. |
| `arsip/` | Versi lama, untuk dikembalikan bila ada masalah. |

## Cara kerja singkat

- Bookmark tim berisi pemuat pendek yang mengambil `asisten-rekon.js` dari alamat GitHub Pages ini setiap kali diklik.
- Asisten membaca kartu jurnal yang tampil di layar Accurate dan file mutasi yang dipilih pengguna. Semua diproses di browser; tidak ada data yang dikirim ke server mana pun.
- Satu-satunya tombol Accurate yang ditekan asisten adalah **"Ada di Rekening Koran"** pada kartu hijau, setelah pengguna mengonfirmasi. Sebelum setiap klik, asisten memeriksa ulang no. bukti dan nominal kartu; sesudahnya menunggu Accurate menandai kartu itu, dan berhenti total bila tidak terjadi.
- File Excel dibaca dengan SheetJS 0.18.5 dari cdnjs, dikunci dengan hash integritas.

## Tanda rekon di file mutasi

- Setiap centang (lewat asisten, atau diklik sendiri di Accurate selama panel terbuka) dicatat ke baris mutasinya: status, no. bukti, tanggal, catatan. Batal di dialog Accurate = tidak dicatat.
- Catatan tersimpan di browser (per rekening, ±5 bulan) dan di file `… - REKON.xlsx`. File asli dari bank tidak diubah. Kolom tersembunyi `REKON: Data` dipakai untuk membaca ulang tanda di laptop lain.
- Baris dikenali dari tanggal + nominal + keterangan. Bila keterangannya tidak persis sama, tanda dipindahkan ke baris dengan nominal dan tanggal sama yang keterangannya mirip; bila ada dua calon yang sama kuat, tidak ditebak dan panel memberi tahu. Jadi tanda file mingguan bisa dipindahkan ke mutasi sebulan penuh lewat **Ambil tanda dari file lama**. Mengambil file yang sama dua kali tidak menggandakan tanda.
- Baris yang sudah direkon penuh tidak dicocokkan lagi. Transfer gabungan yang baru sebagian dicentang dicocokkan dengan sisa nominalnya, dan hasilnya selalu kuning.
- Kartu yang bertanda tapi muncul lagi di daftar belum cocok = centangnya dibatalkan; tandanya dicabut otomatis.
- Penyimpanan otomatis memakai fitur simpan-file Chrome/Edge. Di browser lain, file diunduh setiap kali tombol Simpan diklik.

## Membaca Histori Bank

- Dibaca dari memori tabel Histori Bank (SlickGrid, kolom `reconciled`) di tab Accurate yang sama. Tidak ada yang diklik atau diubah di sana.
- Ditolak bila rekeningnya berbeda, tabelnya belum lengkap (saldo awal + mutasi ≠ saldo akhir), atau kurang dari separuh jurnal ✓ ketemu di file mutasi.
- Accurate tidak mencatat baris mutasi mana pasangan sebuah jurnal. Langsung **SUDAH DIREKON** hanya bila pasangannya tunggal, namanya cocok, atau seluruh kelompok nominal kembar sudah ✓ dan jumlahnya sama dengan mutasinya. Selain itu **PERLU DICEK**, diputuskan orang.
- Kartu yang masih tampil di Rekonsiliasi Bank selalu dianggap belum direkon, walau Histori Bank yang terbuka belum di-refresh.

## Aturan pencocokan

- **Hijau (pasti)**: nominal sama persis, tanggal ±3 hari, tidak ada kandidat lain, **dan** berita transfer menyebut nama/kata khas yang sama dengan keterangan jurnal (atau mutasi tanpa berita, mis. pembayaran VA). Nominal kembar boleh hijau bila hanya satu pasangan yang namanya cocok. Transfer BI-FAST + biaya 2.500 ke penerima yang sama dihitung sebagai satu.
- **Kuning (cek)**: nominal kembar, berita berbeda, transfer gabungan, setoran EDC/QRIS gabungan (berita "MID …"), bagian dari transfer massal (payroll/BPJS), atau beda tanggal hingga 14 hari. Diputuskan manusia.
- Sisa nominal transfer massal yang tidak terlihat jurnalnya **tidak** dianggap beres: dihitung sebagai pos rekonsiliasi tersendiri sampai jurnalnya ditemukan.
- Mutasi s.d. tanggal "Rekon mingguan terakhir" yang tidak punya pasangan di layar dianggap sudah direkon sebelumnya.

## Versi

| Versi | Isi |
|---|---|
| 1.5.1 (resmi) | Saldo buku untuk laporan rekonsiliasi diambil dari Histori Bank per tanggal akhir periode, karena saldo di layar Accurate ikut memuat jurnal sesudahnya. |
| 1.5.0 (arsip) | **Baca yang sudah direkon dari Histori Bank**: status ✓ semua jurnal sebulan dibaca langsung dari Accurate, jadi rekon bulanan tidak perlu mengolah file mingguan. Pasangan yang tidak pasti diberi status PERLU DICEK. |
| 1.4.1 (arsip) | Mutasi bulanan KlikBCA (Excel, kolom Mutasi/Jenis Transaksi) terbaca penuh termasuk saldonya; tanda mingguan tetap terbawa walau bank menulis keterangan sedikit berbeda (mis. "BIF TRANSFER KE" vs "TRANSFER KE"). |
| 1.4.0 (arsip) | Tanda rekon per baris di file Excel (simpan otomatis di Chrome/Edge), ambil tanda dari file lama, centang manual di Accurate ikut tercatat, tanda "Sudah direkon" / "Sudah diperiksa". Catatan versi 1.2.x dibawa otomatis. |
| 1.5.1-beta | Sama dengan 1.5.1 + "Centang semua hijau". |
| 1.2.3 (arsip) | Centang satu per satu, Muat semua kartu, cek rentang tanggal, kertas kerja CSV, berita transfer sebagai syarat hijau, deteksi pembatalan, setoran EDC/QRIS, sisa transfer massal dihitung. |

- Kata yang muncul di banyak transaksi bulan itu (mis. *Korset, Roro, Maternity, KOL*) tidak dihitung sebagai bukti kecocokan.

## Cara memperbarui

1. Uji dulu: upload versi baru sebagai `asisten-rekon-beta.js`, coba dengan bookmark beta di satu rekening.
2. Setelah yakin: simpan versi lama ke `arsip/`, upload versi baru sebagai `asisten-rekon.js`.
3. Tim cukup refresh tab Accurate; nomor versi tampil di judul panel.
4. Bila ada masalah: upload kembali file dari `arsip/` sebagai `asisten-rekon.js`.

## Keamanan akun GitHub

Kode di repository ini berjalan di sesi Accurate setiap anggota tim. Siapa pun yang bisa mengubah
`asisten-rekon.js` bisa mengubah perilaku asisten di Accurate tim. Karena itu:

- Aktifkan **verifikasi dua langkah (2FA)** di akun GitHub ini.
- Batasi siapa yang memegang akses akun.
- Jangan menerima perubahan kode dari pihak luar tanpa diperiksa.

## Bila Accurate mengubah tampilan

Asisten mengenali halaman dari class `bank-reconcile-content`, kartu `panelreconcilenotmatche`, dan tombol
`button[name="btnAddStatement"]`; Histori Bank dari class `bank-book-content` dan tabel `bank-book-grid-list`. Bila Accurate mengubah ini, asisten tidak menemukan kartu atau tombol
dan tidak mengklik apa pun. Perbaikannya: jalankan skrip pembaca struktur halaman di Console (lihat
riwayat pengembangan), lalu sesuaikan fungsi `readAccurate()`.
