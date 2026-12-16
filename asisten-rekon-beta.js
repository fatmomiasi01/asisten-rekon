/*
 * ASISTEN REKON
 * Muncul sebagai tombol "Asisten Rekon" di kanan bawah saat halaman Kas & Bank > Rekonsiliasi Bank dibuka.
 *
 * Yang dilakukan:   membaca kartu jurnal yang tampil dan file mutasi bank yang Anda pilih, mencocokkan,
 *                   mewarnai kartu (hijau = pasti, kuning = cek), menekan "Ada di Rekening Koran" untuk kartu
 *                   hijau SETELAH Anda menyetujui, dan menulis salinan mutasi yang barisnya sudah ditandai.
 *                   Dari Histori Bank, asisten hanya MEMBACA jurnal mana yang sudah ✓ (tidak mengklik apa pun).
 * Yang TIDAK dilakukan: tidak menekan tombol Accurate lain, tidak mengubah file asli dari bank, dan tidak
 *                   mengirim data ke mana pun. Semua diproses di browser ini.
 */
(() => {
'use strict';
if (window.__AR_ON__) { const b0 = document.getElementById('ar-launch'); if (b0) b0.click(); return; }
const VERSION = '1.5.1-beta';
// Fase 3 ("Centang semua hijau") hanya aktif di versi beta sampai disetujui untuk tim.
const BATCH = true;
let ackAll = false;
const DAY = 86400000;
const MONTHS = {jan:1,feb:2,peb:2,mar:3,apr:4,mei:5,may:5,jun:6,jul:7,agu:8,agt:8,ags:8,aug:8,sep:9,okt:10,oct:10,nov:11,nop:11,des:12,dec:12};
const BULAN = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];

/* ---------- pembaca angka & tanggal ---------- */
function mk(y, mo, d){ if(!(mo>=1&&mo<=12&&d>=1&&d<=31&&y>1900)) return null; return Date.UTC(y, mo-1, d); }
function parseDate(v, defYear, order){
  if (v instanceof Date && !isNaN(v)) { const t = new Date(v.getTime() + 12*3600e3); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()); }
  if (typeof v === 'number') { if (v > 20000 && v < 80000) return Math.round(v - 25569) * DAY; return null; }
  const s = String(v ?? '').trim().replace(/^['"`]+/, ''); if (!s) return null;
  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/); if (m) return mk(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})(?:[-\/.](\d{2,4}))?(?![\d])/);
  if (m) { let y = m[3] ? +m[3] : defYear; if (y < 100) y += 2000; return order === 'mdy' ? mk(y, +m[1], +m[2]) : mk(y, +m[2], +m[1]); }
  m = s.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]{3,})\.?[\s\-\/]+(\d{2,4})/);
  if (m) { const mo = MONTHS[m[2].slice(0,3).toLowerCase()]; let y = +m[3]; if (y < 100) y += 2000; return mo ? mk(y, mo, +m[1]) : null; }
  return null;
}
function normInd(v){
  const s = String(v ?? '').trim().toUpperCase().replace(/[^A-Z]/g,'');
  if (!s) return null;
  if (/^(CR|C|K|KR|KREDIT|CREDIT)$/.test(s)) return 'CR';
  if (/^(DB|DR|D|DEBIT|DEBET)$/.test(s)) return 'DB';
  return null;
}
// Unduhan bulanan KlikBCA menulis saldo sebagai teks ilmiah, mis. "4.9140167498E8".
const SCI = /^-?\d+(\.\d+)?E[+-]?\d+$/i;
function parseAmount(v){
  if (typeof v === 'string' && SCI.test(v.trim())) v = Number(v);
  if (typeof v === 'number') return {v: isFinite(v) ? Math.round(v*100) : null, flag:null};
  let s = String(v ?? '').trim(); if (!s) return {v:null, flag:null};
  let flag = null;
  const fm = s.match(/[\s\d](CR|DB|DR|D|K)\.?\s*$/i);
  if (fm) { flag = normInd(fm[1]); s = s.slice(0, fm.index + 1).trim(); }
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/^\s*(Rp\.?\s*)?-|-\s*$/i.test(s)) neg = true;
  if (/[A-Za-z]{2,}/.test(s.replace(/^Rp\.?/i, ''))) return {v:null, flag:null};
  s = s.replace(/[^\d.,]/g, '');
  if (!/\d/.test(s)) return {v:null, flag};
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  let dec = '';
  if (lc >= 0 && ld >= 0) dec = lc > ld ? ',' : '.';
  else if (lc >= 0) { const p = s.split(','); dec = (p.length === 2 && p[1].length !== 3) ? ',' : ''; }
  else if (ld >= 0) { const p = s.split('.'); dec = (p.length === 2 && p[1].length !== 3) ? '.' : ''; }
  let ip = s, fr = '';
  if (dec) { const i = s.lastIndexOf(dec); ip = s.slice(0, i); fr = s.slice(i+1); }
  ip = ip.replace(/[.,]/g, '');
  const n = Number(ip || '0') + (fr ? Number('0.' + fr) : 0);
  if (!isFinite(n)) return {v:null, flag};
  let c = Math.round(n*100); if (neg) c = -c;
  return {v:c, flag};
}
function parseCSV(text){
  const first = text.split(/\r?\n/).slice(0, 15).join('\n');
  const counts = {',':0, ';':0, '\t':0, '|':0};
  for (const ch of first) if (ch in counts) counts[ch]++;
  const delim = Object.entries(counts).sort((a,b) => b[1]-a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i+1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i+1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}

/* ---------- pembaca file mutasi bank ---------- */
const KW = {
  date:/^(tgl|tanggal|date|post(ing)? ?date|trans(action)? ?date|value date|tgl\.? ?trans)/i,
  desc:/keterangan|deskripsi|uraian|description|remark|berita|memo|narasi|detail/i,
  ref:/no\.? ?(bukti|ref|referensi|transaksi)|journal|^ref|referensi/i,
  bal:/saldo|balance/i,
  debit:/^(debit|debet|db|dr|mutasi debet|mutasi debit|keluar|penarikan|withdraw)$/i,
  credit:/^(kredit|credit|cr|mutasi kredit|masuk|setoran|deposit)$/i,
  amount:/^(mutasi|nominal|jumlah|amount|nilai)/i,
  ind:/^(d\/?k|db\/?cr|cr\/?db|d\/?c|dc|dk|tipe mutasi|debit\/credit)$/i
};
function detectHeader(rows){
  let best = 0, bestScore = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    let sc = 0;
    for (const c of rows[i] || []) { const s = String(c ?? '').trim(); if (!s || s.length > 40) continue; for (const k in KW) if (KW[k].test(s)) { sc++; break; } }
    if (sc > bestScore) { bestScore = sc; best = i; }
  }
  return bestScore >= 2 ? best : 0;
}
function detectIndCol(rows, h, skip){
  let n = 0; for (let i = h + 1; i < Math.min(rows.length, h + 60); i++) n = Math.max(n, (rows[i] || []).length);
  for (let c = 0; c < n; c++) {
    if (skip.includes(c)) continue;
    let filled = 0, hits = 0;
    for (let i = h + 1; i < Math.min(rows.length, h + 60); i++) {
      const v = String((rows[i] || [])[c] ?? '').trim(); if (!v) continue;
      filled++; if (normInd(v)) hits++;
    }
    if (hits >= 3 && hits / filled >= 0.8) return c;
  }
  return -1;
}
function guessMap(rows, h){
  const head = (rows[h] || []).map(x => String(x ?? '').trim());
  const find = (re, not=[]) => head.findIndex((s, i) => s && re.test(s) && !not.includes(i));
  const m = {date:find(KW.date), desc:-1, ref:-1, in:-1, out:-1, amount:-1, ind:-1, bal:find(KW.bal)};
  const deb = find(KW.debit, [m.bal]), cre = find(KW.credit, [m.bal]);
  m.desc = find(KW.desc, [m.date, m.bal, deb, cre]);
  m.ref = find(KW.ref, [m.date, m.desc, m.bal, deb, cre]);
  let mode = 'split';
  if (deb >= 0 && cre >= 0) { m.in = cre; m.out = deb; }
  else {
    mode = 'single';
    m.amount = find(KW.amount, [m.bal, m.desc]);
    if (m.amount < 0) m.amount = deb >= 0 ? deb : cre;
    m.ind = find(KW.ind);
    if (m.ind < 0) m.ind = detectIndCol(rows, h, [m.date, m.desc, m.amount, m.bal, m.ref]);
  }
  if (m.date < 0) m.date = 0;
  return {map:m, mode};
}
function detectDateOrder(rows, h, c){
  const A = new Set(), B = new Set(); let aBig = false, bBig = false;
  for (let i = h + 1; i < Math.min(rows.length, h + 600); i++) {
    const v = (rows[i] || [])[c]; if (typeof v !== 'string') continue;
    const m = v.trim().replace(/^['"`]+/, '').match(/^(\d{1,2})[-\/.](\d{1,2})(?:[-\/.]\d{2,4})?(?!\d)/); if (!m) continue;
    const a = +m[1], b = +m[2]; A.add(a); B.add(b); if (a > 12) aBig = true; if (b > 12) bBig = true;
  }
  if (aBig) return 'dmy';
  if (bBig) return 'mdy';
  return A.size === 1 && B.size > 1 ? 'mdy' : 'dmy';
}
function findAcctNo(rows, h){
  for (let i = 0; i < Math.max(h, 0) && i < 30; i++) for (const c of rows[i] || []) {
    const d = String(c ?? '').replace(/[\s\-.]/g, '').match(/\d{8,16}/);
    if (d && !/^20\d{6}$/.test(d[0])) return d[0];
  }
  return '';
}
const LABEL_RE = /^(saldo awal|saldo akhir|opening balance|closing balance|beginning balance|ending balance)\b/i;
function rowLabel(r){ for (const c of r) { const m = String(c ?? '').trim().match(LABEL_RE); if (m) return /awal|opening|beginning/i.test(m[1]) ? 'open' : 'close'; } return null; }
function lastNumber(r){ for (let i = r.length - 1; i >= 0; i--) { const s = r[i]; if (s === '' || s == null || LABEL_RE.test(String(s).trim())) continue; const p = parseAmount(s); if (p.v != null) return p.v; } return null; }

function parseBank(rows, defYear){
  const h = detectHeader(rows), {map:m, mode} = guessMap(rows, h);
  const order = detectDateOrder(rows, h, m.date);
  const yr = rows.slice(0, h).flat().join(' ').match(/\b\d{1,2}[\/\-]\d{1,2}[\/\-](20\d\d)\b/);
  const y = yr ? +yr[1] : defYear;
  const recs = []; let open = null, close = null;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const lab = rowLabel(r);
    if (lab) { const v = lastNumber(r); if (v != null) { if (lab === 'open') { if (open == null) open = v; } else close = v; } continue; }
    const date = parseDate(r[m.date], y, order); if (date == null) continue;
    let amt = 0;
    if (mode === 'split') amt = Math.abs(parseAmount(r[m.in]).v || 0) - Math.abs(parseAmount(r[m.out]).v || 0);
    else {
      const p = parseAmount(r[m.amount]); if (p.v == null) continue;
      const ind = m.ind >= 0 ? normInd(r[m.ind]) : p.flag;
      amt = ind ? (ind === 'CR' ? Math.abs(p.v) : -Math.abs(p.v)) : p.v;
    }
    if (!amt) continue;
    recs.push({id:'b' + i, row:i, side:'bank', date, amt, desc: m.desc >= 0 ? String(r[m.desc] ?? '').trim() : '', ref: m.ref >= 0 ? String(r[m.ref] ?? '').trim() : '',
      bal: m.bal >= 0 ? parseAmount(r[m.bal]).v : null});
  }
  const wb = recs.filter(r => r.bal != null);
  if (wb.length) {
    const rev = recs.length > 1 && recs[0].date > recs[recs.length - 1].date;
    const f = rev ? wb[wb.length - 1] : wb[0], l = rev ? wb[0] : wb[wb.length - 1];
    if (open == null) open = f.bal - f.amt;
    if (close == null) close = l.bal;
  }
  return {recs, open, close, acctNo: findAcctNo(rows, h), header: (rows[h] || []).join(' | '), h, map:m};
}

/* ---------- pencocokan ---------- */
const STOP = /^(TRSF|E-BANKING|BANKING|BANK|PEMBAYARAN|PENERIMAAN|BAYAR|TRANSFER|SETORAN|DARI|UNTUK|KEPADA|FTSCY|SWITCHING|KLIRING|JURNAL|UMUM|UTANG|PIUTANG|BEBAN|BIAYA|ADMIN|ADMINISTRASI|PAYMENT|FULL|CAMPAIGN|MARKETING|LAINNYA|INFLUENCER|INDONESIA|TRANSAKSI|ONLINE|KORSET|RORO|JONGGRANG|JONGGRAN|MATERNITY|NURSING|WEAR|OWNING|KONTEN|KONTE|AFFILIATE|REWARD|STREAMING|LIVE|PROJECT|JANUARI|FEBRUARI|MARET|APRIL|JUNI|JULI|AGUSTUS|SEPTEMBER|OKTOBER|NOVEMBER|DESEMBER|PELUNASAN|\d{1,4})$/;
function tokens(s){ return (String(s).toUpperCase().match(/[A-Z0-9][A-Z0-9\-]{3,}/g) || []).filter(t => !STOP.test(t)); }
// Berita transfer = keterangan mutasi tanpa kode teknis bank (jenis transaksi, kode cabang/terminal,
// nomor referensi, nominal). Contoh: "TRSF E-BANKING DB - 2610/FTSCY/WS95321 BCA2610261435 DP Ranis" -> "DP RANIS".
function berita(desc){
  return String(desc || '').toUpperCase()
    .replace(/^(TRSF E-BANKING|BI-FAST|SWITCHING|KR OTOMATIS|BYR VIA E-BANKING|FLAZZ BCA|KARTU KREDIT|TRF|TRANSFER)\s*(DB|CR)?\s*-?\s*/, '')
    .replace(/\b\d{4}\/[A-Z]{5}\/[A-Z]{2}\d{5}\b/g, ' ')
    .replace(/\bBCA\d{8,}\b/g, ' ')
    .replace(/\b(?:BIF )?(?:TRANSFER|BIAYA TXN)\s+(?:KE|DR)\b|\bMBB\b|\/KPO BCA\b/g, ' ')
    .replace(/\b\d+([.,]\d+)*\b/g, ' ')
    .replace(/[-\/:]+/g, ' ').replace(/\s+/g, ' ').trim();
}
// Nama perusahaan di mutasi yang sebenarnya merek marketplace.
const ALIAS = {ECART:'LAZADA', SHOPEEPAY:'SHOPEE', AIRPAY:'SHOPEE', TOKOPEDIA:'TOKOPEDIA', TIKTOK:'TIKTOK'};
// Berita "berisi" kalau ada kata yang bisa dibandingkan. Pembayaran Virtual Account (FTFVA) tidak membawa berita.
// Kata yang muncul di banyak transaksi bulan itu (mis. "KORSET", "RORO", "MATERNITY", "KOL") tidak
// membedakan apa pun, jadi tidak dihitung sebagai bukti kecocokan. Dihitung ulang setiap pencocokan.
let GENERIC = new Set();
const KEEP = /^(GAJI|PAYROLL|BPJS|PAJAK|PPH|PLN|LISTRIK|SEWA|LAZADA|SHOPEE|TOKOPEDIA|TIKTOK)$/;
function buildGeneric(bank, book){
  const df = docs => { const m = new Map(); docs.forEach(d => new Set(tokens(d)).forEach(t => m.set(t, (m.get(t) || 0) + 1))); return m; };
  const kb = df(book.map(k => k.desc)), bb = df(bank.map(b => berita(b.desc)));
  const limK = Math.max(2, book.length * 0.1), limB = Math.max(5, bank.length * 0.03);
  GENERIC = new Set();
  kb.forEach((n, t) => { if (n > limK && !KEEP.test(t)) GENERIC.add(t); });
  bb.forEach((n, t) => { if (n > limB && !KEEP.test(t)) GENERIC.add(t); });
}
function informative(b){
  if (/\/FTFVA\//i.test(b.desc)) return false;
  return tokens(berita(b.desc)).some(t => /[A-Z]{4,}/.test(t) && !GENERIC.has(t));
}
// Nama dicocokkan per kata utuh ("BANK" tidak cocok dengan "E-BANKING"); kata panjang boleh terpotong
// (bank sering memotong nama: "MAHARD" = "MAHARDIKA"). KlikBCA juga menyisipkan spasi di tengah kata
// ("transpor t", "Ning sih"), jadi kata ≥5 huruf dicari juga di berita yang spasinya dihapus.
function nameScore(bank, book){
  let full = String(bank.desc + ' ' + bank.ref).toUpperCase();
  for (const k in ALIAS) if (full.includes(k)) full += ' ' + ALIAS[k];
  const bw = full.match(/[A-Z0-9]+/g) || [];
  const squash = full.replace(/[^A-Z0-9]/g, '');
  let n = 0;
  for (const t of new Set(tokens(book.desc + ' ' + book.ref))) {
    if (GENERIC.has(t)) continue;
    if ((t.includes('-') && full.includes(t)) || bw.some(w => w === t || (w.length >= 5 && t.startsWith(w)) || (t.length >= 5 && w.startsWith(t)))
      || (t.length >= 5 && !/^\d+$/.test(t) && squash.includes(t))) n++;
  }
  return Math.min(n, 3);
}
function subset(cands, target, maxN, budget){
  const c = cands.slice().sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt));
  const a = c.map(x => Math.abs(x.amt)), T = Math.abs(target), n = a.length;
  const suf = new Array(n + 1).fill(0); for (let i = n - 1; i >= 0; i--) suf[i] = suf[i+1] + a[i];
  let res = null; const pick = [];
  const go = (i, sum) => {
    if (res || --budget < 0) return;
    if (sum === T) { if (pick.length >= 2) res = pick.map(j => c[j]); return; }
    if (i >= n || pick.length >= maxN || sum + suf[i] < T) return;
    for (let j = i; j < n && !res; j++) {
      if (sum + a[j] > T) continue;
      if (sum + suf[j] < T) break;
      pick.push(j); go(j + 1, sum + a[j]); pick.pop();
    }
  };
  go(0, 0);
  return res;
}
/* Biaya BI-FAST ("BIAYA TXN KE 009 NAMA") hanya boleh menempel ke transfer ke penerima yang sama
   ("TRANSFER KE 009 NAMA") di hari yang sama. Jurnal Accurate sering mencatat transfer + biaya sekaligus. */
function feeBundles(bank){
  const key = (r, kind) => { const m = String(r.desc).toUpperCase().match(new RegExp(kind + '\\s+KE\\s+(\\d{3}\\s+.+?)\\s+MBB')); return m ? m[1].replace(/\s+/g, ' ') : null; };
  const fees = bank.filter(r => key(r, 'BIAYA TXN')), out = [], taken = new Set();
  for (const t of bank) {
    const kt = key(t, 'TRANSFER'); if (!kt) continue;
    const f = fees.find(x => !taken.has(x.id) && x.date === t.date && key(x, 'BIAYA TXN') === kt && Math.sign(x.amt) === Math.sign(t.amt));
    if (!f) continue;
    taken.add(f.id);
    out.push({id:'fee:' + t.id, side:'bank', bundle:[t, f], date:t.date, amt:t.amt + f.amt, desc:t.desc + ' (+ biaya BI-FAST)', ref:''});
  }
  return out;
}
/* Hijau (pasti): 1 mutasi = 1 jurnal, nominal persis, tanggal ±3 hari, dan tidak ada kandidat lain
   dengan nominal sama di sekitarnya. Semua yang lain kuning (saran) dan harus dicek manusia.
   cutoff: mutasi bank s.d. tanggal ini dianggap sudah direkon mingguan; hanya dipakai sebagai pasangan
   untuk kartu yang masih tersisa, tidak dilaporkan sebagai "hanya bank". */
function classify(bank, book, cutoff){
  buildGeneric(bank, book);
  const used = new Set(), pasti = [], saran = [];
  const tol = 3 * DAY;
  const parts = b => b.bundle || [b];
  const free = b => parts(b).every(x => !used.has(x.id));
  const take = b => parts(b).forEach(x => used.add(x.id));
  const flat = list => list.flatMap(parts);
  const cands = bank.concat(feeBundles(bank));
  const pairs = [];
  for (const b of cands) for (const k of book) if (b.amt === k.amt) {
    const dd = Math.abs(b.date - k.date); if (dd <= 14 * DAY) pairs.push({b, k, dd, ns: nameScore(b, k)});
  }
  const near = pairs.filter(p => p.dd <= tol), cb = new Map(), ck = new Map();
  near.forEach(p => { cb.set(p.b.id, (cb.get(p.b.id) || 0) + 1); ck.set(p.k.id, (ck.get(p.k.id) || 0) + 1); });
  // Transfer tanpa biaya didahulukan; paket transfer+biaya hanya bila transfernya sendiri tidak pas.
  near.sort((x, y) => ((x.b.bundle ? 1 : 0) - (y.b.bundle ? 1 : 0)) || (x.dd / DAY - x.ns * 0.6) - (y.dd / DAY - y.ns * 0.6));
  for (const p of near) {
    if (!free(p.b) || used.has(p.k.id)) continue;
    take(p.b); used.add(p.k.id);
    const unique = cb.get(p.b.id) === 1 && ck.get(p.k.id) === 1;
    if (p.b.bundle) {
      if (unique && p.ns) pasti.push({b:p.b.bundle, k:[p.k], why:'Transfer + biaya BI-FAST ke penerima yang sama'});
      else saran.push({b:p.b.bundle, k:[p.k], why:'Transfer + biaya BI-FAST ke penerima yang sama' + (p.ns ? ' · nama mirip' : '')});
    } else if (!unique && p.ns && near.every(q => q === p || (q.k !== p.k && q.b !== p.b) || !q.ns)) {
      // Nominal kembar, tapi hanya pasangan ini yang namanya cocok (dari sisi bank maupun jurnal).
      pasti.push({b:[p.b], k:[p.k], why:'Nominal kembar, dipastikan lewat nama di berita transfer'});
    } else if (unique && (p.ns || !informative(p.b))) pasti.push({b:[p.b], k:[p.k], why: p.ns ? 'Nominal, tanggal & berita cocok' : 'Nominal & tanggal cocok (mutasi tanpa berita)'});
    else if (unique) saran.push({b:[p.b], k:[p.k], why:'Nominal sama, tapi berita transfer berbeda dengan keterangan jurnal'});
    else saran.push({b:[p.b], k:[p.k], why:'Ada nominal kembar di sekitar tanggal ini' + (p.ns ? ' · nama mirip' : ' · pastikan pasangannya')});
  }
  const left = () => [cands.filter(free), book.filter(x => !used.has(x.id))];
  // Gabungan: dengan kesamaan nama boleh banyak jurnal (±3 hari); tanpa kesamaan nama maksimal 3 jurnal di hari yang sama.
  let [ub, uk] = left();
  for (const s of ub.filter(b => !b.bundle).sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt))) {
    if (!free(s)) continue;
    const base = uk.filter(k => !used.has(k.id) && Math.sign(k.amt) === Math.sign(s.amt) && Math.abs(k.amt) < Math.abs(s.amt) && Math.abs(k.date - s.date) <= tol);
    if (base.length < 2) continue;
    const named = base.filter(k => nameScore(s, k) > 0), sameDay = base.filter(k => k.date === s.date);
    let f = null, why = '';
    if (named.length >= 2 && (f = subset(named, s.amt, 16, 150000))) why = `Transfer gabungan ${f.length} jurnal · nama mirip`;
    else if (sameDay.length >= 2 && (f = subset(sameDay, s.amt, 3, 60000))) why = `Transfer gabungan ${f.length} jurnal di hari yang sama`;
    if (!f) continue;
    take(s); f.forEach(x => used.add(x.id));
    saran.push({b:[s], k:f, why});
  }
  // 1 jurnal dibayar beberapa kali: semua mutasinya harus menyebut nama yang sama dengan jurnal.
  // Pengecualian: setoran penjualan yang masuk lewat beberapa settlement EDC/QRIS (berita "MID ...").
  const isEdc = b => b.amt > 0 && /\bMID\b|KARTU KREDIT|QRIS/i.test(b.desc);
  [ub, uk] = left();
  for (const k of uk.slice().sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt))) {
    if (used.has(k.id)) continue;
    const near = flat(ub).filter(b => !used.has(b.id) && Math.sign(b.amt) === Math.sign(k.amt) && Math.abs(b.amt) < Math.abs(k.amt) && Math.abs(b.date - k.date) <= tol);
    const named = near.filter(b => nameScore(b, k) > 0), edc = k.amt > 0 ? near.filter(isEdc) : [];
    let f = named.length >= 2 ? subset(named, k.amt, 6, 60000) : null, why = 'nama mirip';
    if (!f && edc.length >= 2) { f = subset(edc, k.amt, 14, 150000); why = 'setoran EDC/QRIS'; }
    if (!f) continue;
    f.forEach(x => used.add(x.id)); used.add(k.id);
    saran.push({b:f, k:[k], why: why === 'nama mirip' ? `1 jurnal dibayar ${f.length}× di bank · nama mirip` : `1 jurnal = ${f.length} setoran EDC/QRIS di bank`});
  }
  // Bagian dari transfer massal (mis. payroll): jurnal bernama sama dengan mutasi yang lebih besar, ±1 hari.
  // Sisa nominal mutasi TIDAK diasumsikan beres: dihitung sebagai pos rekonsiliasi sampai terbukti sudah dijurnal.
  [ub, uk] = left();
  for (const b of flat(ub).filter(x => !used.has(x.id)).sort((x, y) => Math.abs(y.amt) - Math.abs(x.amt))) {
    const ks = uk.filter(k => !used.has(k.id) && Math.sign(k.amt) === Math.sign(b.amt) && Math.abs(k.amt) < Math.abs(b.amt) && Math.abs(k.date - b.date) <= DAY && nameScore(b, k) > 0);
    const tot = ks.reduce((s, k) => s + Math.abs(k.amt), 0);
    if (!ks.length || tot > Math.abs(b.amt)) continue;
    used.add(b.id); ks.forEach(k => used.add(k.id));
    const rem = Math.sign(b.amt) * (Math.abs(b.amt) - tot);
    saran.push({b:[b], k:ks, partial:true, rem, why:`Bagian dari transfer massal ${fmt(b.amt)} · sisa ${fmt(rem)} belum terlihat jurnalnya: pastikan sudah dijurnal (bisa jadi tercatat di rekening lain)`});
  }
  // Nominal sama tapi tanggal lebih jauh (s.d. 14 hari).
  for (const p of pairs.filter(p => !p.b.bundle).sort((x, y) => x.dd - y.dd)) {
    if (!free(p.b) || used.has(p.k.id)) continue;
    // Tanggal jauh DAN berita menyebut hal lain: hampir pasti transaksi berbeda, jangan disarankan.
    if (!p.ns && informative(p.b)) continue;
    take(p.b); used.add(p.k.id);
    saran.push({b:[p.b], k:[p.k], why:`Nominal sama, beda ${Math.round(p.dd / DAY)} hari${p.ns ? ' · nama mirip' : ''}`});
  }
  const rest = bank.filter(b => !used.has(b.id));
  const isOld = b => cutoff != null && b.date <= cutoff;
  const massRem = saran.filter(g => g.partial).reduce((s, g) => s + g.rem, 0);
  return {pasti, saran, massRem, bankOnly: rest.filter(b => !isOld(b)), bankOld: rest.filter(isOld), bookOnly: book.filter(k => !used.has(k.id))};
}
function guessCat(r){
  const s = (r.desc + ' ' + r.ref).toUpperCase();
  if (/PAJAK|PPH|TAX/.test(s)) return 'Beban pajak bunga (PPh final)';
  if (/BUNGA|JASA GIRO|INTEREST/.test(s)) return 'Pendapatan bunga / jasa giro';
  if (/BIAYA|ADM|ADMIN|FEE|CHARGE|PROVISI|MATERAI|BI-?FAST|SKN|RTGS|TXN/.test(s)) return 'Beban administrasi bank';
  if (r.amt > 0) return 'Penerimaan belum dicatat: telusuri pengirimnya';
  return 'Pengeluaran belum dicatat: telusuri';
}

/* ---------- pembaca layar Accurate ---------- */
// Accurate membuka modul sebagai tab di dalam halaman; pakai halaman rekonsiliasi yang sedang terlihat.
const visibleRoot = () => [...document.querySelectorAll('.bank-reconcile-content')].find(e => e.offsetParent !== null) || null;
function readAccurate(){
  const root = visibleRoot();
  if (!root) return {error:'Halaman Rekonsiliasi Bank tidak ditemukan. Buka Kas & Bank → Rekonsiliasi Bank dulu.'};
  const cards = [...root.querySelectorAll('.panelreconcilenotmatche')];
  const recs = [], bad = [];
  cards.forEach((card, i) => {
    const lines = card.innerText.split('\n').map(s => s.trim()).filter(Boolean);
    const dl = lines.find(l => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(l));
    const al = lines.find(l => /^\((Cr|Dr)\)\s*[\d.,]+$/i.test(l));
    if (!dl || !al) { bad.push(i); return; }
    const am = al.match(/^\((Cr|Dr)\)\s*([\d.,]+)$/i), v = parseAmount(am[2]).v;
    const isRef = l => !/\s/.test(l) && /\d/.test(l) && /[.\-\/]/.test(l) && l !== dl && l.length < 40;
    // Nomor bukti (mis. JV.2026.10.86783) ada di baris bawah, di luar kotak kartu.
    const box = card.parentElement && card.parentElement.querySelectorAll('.panelreconcilenotmatche').length === 1 ? card.parentElement : card;
    const outer = box.innerText.split('\n').map(s => s.trim()).filter(Boolean);
    const ref = [...lines].reverse().find(isRef) || [...outer].reverse().find(isRef) || '';
    const desc = lines.filter(l => l !== dl && l !== al && l !== ref).join(' · ');
    let row = card, guard = 0;
    while (row.parentElement && guard++ < 10 && !row.querySelector('button[name="btnAddStatement"]')) row = row.parentElement;
    const btn = row.querySelector('button[name="btnAddStatement"]');
    const own = btn && row.querySelectorAll('.panelreconcilenotmatche').length === 1;
    recs.push({id:'k' + i, side:'book', card, box, btn: own ? btn : null, date: parseDate(dl, 2000, 'dmy'), amt: /dr/i.test(am[1]) ? v : -v, desc, ref});
  });
  const txt = root.innerText;
  const sm = txt.match(/Saldo\s+Rp\s*(-?[\d.,]+)/i);
  const pm = txt.match(/(\d+)\s+data belum cocok/i);
  // Accurate membuka modul lain (Histori Bank, Rekening Koran) sebagai tab tersembunyi yang juga punya
  // kotak rekening & tanggal: hanya baca yang sedang terlihat.
  const visible = e => e.offsetParent !== null;
  let acct = '';
  for (const e of document.querySelectorAll('span, div, li, a, label')) {
    if (e.children.length || e.closest('.panelreconcilenotmatche') || e.closest('#ar-panel') || !visible(e)) continue;
    const t = (e.textContent || '').trim();
    if (/\|\|\s*\d{6,}/.test(t) && t.length < 80) { acct = t; break; }
  }
  const dates = [...document.querySelectorAll('input')].filter(visible).map(x => x.value).filter(v => /^\d{2}\/\d{2}\/\d{4}$/.test(v));
  // Tampilan terbalik (Rekening Bank di kiri) memakai susunan kartu lain: jangan dicentang dari asisten.
  const up = txt.toUpperCase(), ij = up.indexOf('JURNAL ACCURATE'), ib = up.indexOf('REKENING BANK');
  const reversed = ij > -1 && ib > -1 && ib < ij;
  const more = findMore(root);
  return {recs, bad, saldo: sm ? parseAmount(sm[1]).v : null, pending: pm ? +pm[1] : null, acct, dateFrom: dates[0] || '', dateTo: dates[1] || '', reversed, hasMore: !!more};
}
// Tombol "Tampilkan Selanjutnya" milik Accurate (memuat kartu berikutnya; tidak mengubah data).
function findMore(root){
  const re = /^\s*Tampilkan Selanjutnya\s*$/i;
  const scope = root.parentElement || document;
  return [...scope.querySelectorAll('button, a, span, div')].find(e => e.offsetParent !== null && re.test(e.textContent || '') && ![...e.children].some(c => re.test(c.textContent || ''))) || null;
}

/* ---------- panel ---------- */
const fmt = c => c == null ? '—' : (c < 0 ? '−' : '') + (Math.abs(c) / 100).toLocaleString('id-ID', {minimumFractionDigits:2, maximumFractionDigits:2});
const fd = t => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2,'0')} ${BULAN[d.getUTCMonth()]}`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const sum = a => a.reduce((s, r) => s + r.amt, 0);
let bankData = null, result = null, acc = null;
/* ---------- Fase 2: centang satu per satu ----------
   Asisten hanya menekan tombol asli "Ada di Rekening Koran" milik Accurate (alur Accurate tetap
   berlaku, termasuk dialog konfirmasinya), satu kartu hijau setiap kali, setelah dua kali klik
   di panel. Setelah itu asisten menunggu sampai Accurate benar-benar menandai kartu itu;
   kalau tidak terjadi dalam 60 detik, asisten berhenti dan tidak mengklik apa pun lagi. */
let busy = false, halted = '', armed = -1, armTimer = null;
const LOG_KEY = 'asisten-rekon-log';
function readLog(){ try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch (e) { return []; } }
function addLog(x){ try { const l = readLog(); l.push(x); localStorage.setItem(LOG_KEY, JSON.stringify(l.slice(-1500))); } catch (e) {} }
const sessionLog = [];
/* ---------- tanda rekon per baris mutasi ----------
   Setiap centang dicatat ke baris mutasinya: no. bukti, tanggal centang, dan nominal yang tercocok. Catatan ini
   disimpan di browser (per rekening) DAN di file Excel bertanda ("... - REKON.xlsx"), sehingga bisa dibawa ke
   laptop lain atau dipakai lagi saat rekon bulanan. Satu baris dikenali dari tanggal + nominal + keterangan,
   jadi tandanya tetap ketemu walau filenya diunduh ulang dari bank. */
// "BIF" hanya muncul di sebagian jenis unduhan KlikBCA ("BIF TRANSFER KE" vs "TRANSFER   KE"), jadi diabaikan.
const normDesc = s => String(s || '').toUpperCase().replace(/\bBIF\b/g, '').replace(/[^A-Z0-9]/g, '');
const baseOf = sig => sig.slice(0, sig.lastIndexOf('#'));
function signBank(recs){ const seen = {}; recs.forEach(r => { const base = `${r.date}|${r.amt}|${normDesc(r.desc)}`; seen[base] = (seen[base] || 0) + 1; r.sig = base + '#' + seen[base]; }); }
const nz = s => String(s || '').replace(/^0+/, '');
const acctDigits = s => (String(s || '').match(/\d{6,}/) || [''])[0];
const tandaKey = () => 'asisten-rekon-tanda:' + (acctDigits(acc && acc.acct) || (acc && acc.acct) || '');
const tandaMem = {}; let memOnly = false;
function readTanda(){
  const key = tandaKey();
  if (memOnly && tandaMem[key]) return tandaMem[key];
  try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); } catch (e) {}
  return migrateLama();
}
function writeTanda(m){
  const key = tandaKey(), lim = Date.now() - 150 * DAY;
  // Catatan di browser cukup ±5 bulan terakhir; yang lebih lama tetap ada di file Excel bertanda.
  for (const s in m) if (+s.split('|')[0] < lim && !(bankData && bankData.sigSet && bankData.sigSet.has(s))) delete m[s];
  tandaMem[key] = m;
  try { localStorage.setItem(key, JSON.stringify(m)); memOnly = false; } catch (e) { memOnly = true; }
}
// Ingatan versi 1.2.x (daftar mutasi yang dipakai mencentang + riwayat centang) dibawa ke format baru.
function migrateLama(){
  const out = {};
  try {
    const old = JSON.parse(localStorage.getItem('asisten-rekon-usedbank:' + ((acc && acc.acct) || '')) || '[]');
    const log = readLog().filter(e => e.rekening === acc.acct && !e.batal && e.sigs);
    old.forEach(s => {
      const m = String(s).match(/^(-?\d+)\|(-?\d+)\|([\s\S]*)#(\d+)$/); if (!m) return;
      const base = `${m[1]}|${m[2]}|${normDesc(m[3])}`; let n = +m[4]; while (out[base + '#' + n]) n++;
      const e = log.filter(x => x.sigs.includes(s)).pop();
      out[base + '#' + n] = e ? {refs:[{no:e.noBukti, d:null, a:parseAmount(String(e.nominal).replace('−', '-')).v, p:+m[2], at:e.waktu, via:'asisten', n:0}]} : {man:true, note:'Dicentang lewat asisten (versi lama)'};
    });
  } catch (e) {}
  return out;
}
const matched = t => ((t && t.refs) || []).reduce((s, r) => s + r.p, 0);
// done = sudah direkon penuh · part = baru sebagian nominal (transfer gabungan/massal) · cek = sudah diperiksa, belum dicentang
function stateOf(t, amt){
  if (!t) return '';
  if (t.man) return 'done';
  if (t.refs && t.refs.length) return Math.abs(matched(t)) >= Math.abs(amt) ? 'done' : 'part';
  return t.cek ? 'cek' : '';
}
const keyOf = k => `${k.ref || k.desc.slice(0, 30)}|${k.amt}|${k.date}`;
const countKey = (recs, key) => recs.filter(x => keyOf(x) === key).length;
// g = pasangan (mutasi g.b, jurnal g.k); k = kartu yang baru saja dicentang; nSame = jumlah kartu kembar sebelum dicentang.
function recordTick(g, k, via, nSame){
  const m = readTanda(), at = new Date().toISOString(), single = g.k.length === 1 && !g.partial;
  (single ? g.b : [g.b[0]]).forEach(b => {
    const t = m[b.sig] || (m[b.sig] = {});
    (t.refs || (t.refs = [])).push({no:k.ref || k.desc.slice(0, 30), d:k.date, a:k.amt, p: single ? b.amt : k.amt, at, via, n:Math.max(0, (nSame || 1) - 1)});
  });
  writeTanda(m); dirty++;
}
function logTick(g, k, via, nSame){
  const entry = {waktu:new Date().toISOString(), rekening:acc.acct, noBukti:k.ref || k.desc.slice(0, 30), tanggal:fd(k.date), nominal:fmt(k.amt), keterangan:k.desc.slice(0, 80),
    alasan: via === 'asisten' ? g.why : (g ? 'Dicentang langsung di Accurate · ' + g.why : 'Dicentang langsung di Accurate, tanpa pasangan di file mutasi'),
    mutasiBank: g ? g.b.map(b => `${fd(b.date)} ${fmt(b.amt)} ${b.desc.slice(0, 80)}`).join(' + ') : '', key:keyOf(k), n:Math.max(0, (nSame || 1) - 1), manual: via !== 'asisten'};
  sessionLog.push(entry); addLog(entry);
}
// Kartu yang bertanda "sudah direkon" tapi muncul lagi di daftar belum cocok berarti centangnya dibatalkan
// (mis. lewat Histori Bank): tandanya dicabut supaya mutasinya dicocokkan ulang.
function dropUndone(){
  if (!acc.acct || acc.reversed) return;
  const full = new Map(), loose = new Map(), add = (mp, x) => mp.set(x, (mp.get(x) || 0) + 1);
  acc.recs.forEach(k => { add(full, keyOf(k)); add(loose, `${k.ref}|${k.amt}`); });
  const m = readTanda(), gone = new Map(); let changed = false;
  for (const s in m) {
    const t = m[s]; if (!t.refs || !t.refs.length) continue;
    const keep = t.refs.filter(r => { const c = r.d != null ? full.get(`${r.no}|${r.a}|${r.d}`) : loose.get(`${r.no}|${r.a}`); if ((c || 0) > (r.n || 0)) { gone.set(r.no, r); return false; } return true; });
    if (keep.length !== t.refs.length) { changed = true; t.refs = keep; if (!keep.length && !t.cek && !t.man) delete m[s]; }
  }
  if (changed) { writeTanda(m); dirty++; }
  sessionLog.forEach(e => { if (!e.batal && (gone.has(e.noBukti) || (e.key && (full.get(e.key) || 0) > (e.n || 0)))) { e.batal = true; gone.delete(e.noBukti); addLog({...e, waktu:new Date().toISOString(), catatan:'dibatalkan di Accurate'}); } });
  gone.forEach((r, no) => { const e = {waktu:new Date().toISOString(), rekening:acc.acct, noBukti:no, tanggal:r.d != null ? fd(r.d) : '', nominal:fmt(r.a), keterangan:'', alasan:'', mutasiBank:'', batal:true, catatan:'dibatalkan di Accurate'}; sessionLog.push(e); addLog(e); });
}
function setManual(sig, kind, note){
  const m = readTanda(), t = m[sig] || (m[sig] = {});
  if (kind === 'man') { t.man = true; t.at = new Date().toISOString(); t.note = note || t.note || ''; }
  else if (kind === 'cek') { t.cek = true; t.at = new Date().toISOString(); t.note = note || ''; }
  else { delete t.man; delete t.cek; delete t.note; delete t.at; if (!t.refs || !t.refs.length) delete m[sig]; }
  writeTanda(m); dirty++; run();
}

/* ---------- membaca tanda dari file bertanda ---------- */
const MK = ['REKON: Status', 'REKON: No. bukti Accurate', 'REKON: Tanggal dicentang', 'REKON: Catatan', 'REKON: Data (jangan diubah)'];
function splitMarks(rows){
  const hi = rows.slice(0, 60).findIndex(r => (r || []).some(c => String(c).trim() === MK[0]));
  if (hi < 0) return {rows, marks:null};
  const cols = MK.map(x => rows[hi].findIndex(c => String(c).trim() === x)), skip = new Set(cols.filter(c => c >= 0)), marks = {};
  rows.forEach((r, i) => { if (i > hi) { const v = cols.map(c => c < 0 ? '' : String((r || [])[c] ?? '').trim()); if (v[0]) marks[i] = {status:v[0], no:v[1], tgl:v[2], note:v[3], data:v[4]}; } });
  return {rows: rows.map(r => (r || []).filter((_, j) => !skip.has(j))), marks};
}
function markFromFile(x, amt){
  const st = x.status.toUpperCase();
  if (/^(BELUM|SEBELUM)/.test(st)) return null;
  let d = {}; try { d = JSON.parse(x.data || '{}') || {}; } catch (e) {}
  const refs = (Array.isArray(d.r) ? d.r : []).map(r => ({no:String(r[0]), d:r[1], a:r[2], p:r[3], at:r[4], via:r[5], n:r[6] || 0})).filter(r => isFinite(r.p));
  if (/DIPERIKSA/.test(st)) return {cek:true, note:d.c || (x.data ? '' : x.note), at:d.t};
  if (/^SEBAGIAN/.test(st)) return refs.length ? {refs} : null;
  if (!/^(✓|V$|X$|OK|DONE|SUDAH|LUNAS|COCOK)/.test(st)) return null;
  if (refs.length && Math.abs(matched({refs})) >= Math.abs(amt)) return {refs};
  // Status "SUDAH ..." yang diketik sendiri di Excel juga dihormati.
  return {man:true, at:d.t, note: d.c || (x.data ? '' : [x.no, x.note].filter(Boolean).join(' · ')) || 'Ditandai di Excel', ...(refs.length ? {refs} : {})};
}
const markId = t => (t.refs || []).map(r => r.no + '@' + r.at).sort().join('+') || (t.man ? 'man' : 'cek');
function mergeMark(cur, t, amt){
  // Satu jurnal hanya dihitung sekali, walau dicatat dari centang asisten (ada jamnya) dan dari Histori Bank (tanpa jam).
  // Dua jurnal dengan no. bukti sama di satu transfer (mis. gaji) tetap dua-duanya.
  const sisa = (cur.refs || []).slice();
  (t.refs || []).forEach(r => {
    const i = sisa.findIndex(q => q.no === r.no && (q.p === amt || ((q.a === r.a || q.a == null || r.a == null) && q.p === r.p && (q.at === r.at || !q.at || !r.at))));
    if (i > -1) sisa.splice(i, 1); else (cur.refs || (cur.refs = [])).push(r);
  });
  if (stateOf(cur, amt) !== 'done' && t.man) { cur.man = true; cur.note = t.note; cur.at = t.at; }
  if (t.cek && !cur.cek && !stateOf(cur, amt)) { cur.cek = true; cur.note = t.note; cur.at = t.at; }
}
// Kemiripan dua keterangan (0..1). No. referensi BCA atau kode tanggal yang berbeda = pasti transaksi lain.
const refBca = s => (s.match(/BCA(\d{15})/) || [])[1], kodeTgl = s => (s.match(/(?:DB|CR)(\d{4})(?:FT|PY)[A-Z]{3}/) || [])[1];
function mirip(a, b){
  if (a === b) return 1;
  const ra = refBca(a), rb = refBca(b), ka = kodeTgl(a), kb = kodeTgl(b);
  if (ra && rb) return ra === rb ? 1 : 0;
  if (ka && kb && ka !== kb) return 0;
  const g = new Map(); let n = 0;
  for (let i = 0; i < a.length - 1; i++) { const x = a.substr(i, 2); g.set(x, (g.get(x) || 0) + 1); }
  for (let i = 0; i < b.length - 1; i++) { const x = b.substr(i, 2), c = g.get(x) || 0; if (c) { n++; g.set(x, c - 1); } }
  return a.length + b.length > 2 ? 2 * n / (a.length + b.length - 2) : 0;
}
/* Unduhan mingguan dan bulanan dari bank bisa menulis keterangan yang sedikit berbeda untuk transaksi yang sama.
   Tanda yang barisnya tidak ketemu persis dipindahkan ke baris yang nominal dan tanggalnya sama serta keterangannya
   mirip. Kalau ada dua calon yang sama kuat tapi berbeda isi, tidak ditebak. Hasil: jumlah tanda yang tidak ketemu. */
let needAdopt = false;
function adopt(){
  const m = readTanda(), recs = bankData.recs, set = bankData.sigSet, ds = recs.map(b => b.date), lo = Math.min(...ds), hi = Math.max(...ds);
  const orphans = Object.keys(m).filter(s => !set.has(s) && +s.split('|')[0] >= lo - 4 * DAY && +s.split('|')[0] <= hi + 4 * DAY).sort();
  if (!orphans.length) return 0;
  const byAmt = new Map(), paired = new Set(); let lost = 0;
  recs.forEach(b => { if (!byAmt.has(b.amt)) byAmt.set(b.amt, []); byAmt.get(b.amt).push(b); });
  for (const s of orphans) {
    const p = baseOf(s).split('|'), date = +p[0], amt = +p[1], desc = normDesc(p[2]);
    const cand = (byAmt.get(amt) || []).map(b => { const d = normDesc(b.desc), gap = Math.abs(b.date - date), sim = mirip(desc, d), k = kodeTgl(desc);
      return {b, d, sim, ok: gap === 0 ? sim >= 0.72 : gap <= 4 * DAY && !!k && k === kodeTgl(d) && sim >= 0.93}; }).filter(c => c.ok).sort((x, y) => y.sim - x.sim);
    const top = cand.filter(c => c.sim >= cand[0].sim - 0.03);
    if (!top.length || top.some(c => c.d !== top[0].d)) { if (date >= lo && date <= hi) lost++; continue; }
    const id = markId(m[s]), same = top.find(c => m[c.b.sig] && !paired.has(c.b.sig) && markId(m[c.b.sig]) === id);
    let to = same;
    if (!to && top.length > 1) to = top.find(c => !stateOf(m[c.b.sig], amt));
    if (!to && top.length === 1) to = top[0];
    if (!to) { lost++; continue; }
    if (!same) mergeMark(m[to.b.sig] || (m[to.b.sig] = {}), m[s], amt);
    paired.add(to.b.sig); delete m[s];
  }
  writeTanda(m);
  return lost;
}
// Menggabungkan tanda dari file ke catatan browser tanpa menghitung centang yang sama dua kali.
function harvest(recs, marks){
  const m = readTanda(), id = markId;
  const times = {}, had = {}, seen = {}; let added = 0;
  recs.forEach(b => { const x = baseOf(b.sig); times[x] = (times[x] || 0) + 1; });
  for (const s in m) { const x = baseOf(s) + '~' + id(m[s]); had[x] = (had[x] || 0) + 1; }
  for (const b of recs) {
    const x = marks[b.row]; if (!x) continue;
    const t = markFromFile(x, b.amt); if (!t) continue;
    const base = baseOf(b.sig);
    if (times[base] === 1) {
      const cur = m[b.sig] || (m[b.sig] = {}), before = JSON.stringify(cur);
      mergeMark(cur, t, b.amt);
      if (JSON.stringify(cur) !== before) added++;
    } else {
      // Beberapa baris kembar persis (tanggal, nominal, keterangan sama): pakai baris kembar pertama yang masih kosong.
      const key = base + '~' + id(t); seen[key] = (seen[key] || 0) + 1;
      if ((had[key] || 0) >= seen[key]) continue;
      let n = 1; while (n < times[base] && m[base + '#' + n] && stateOf(m[base + '#' + n], b.amt)) n++;
      if (m[base + '#' + n] && stateOf(m[base + '#' + n], b.amt)) continue;
      m[base + '#' + n] = t; added++;
    }
  }
  for (const s in m) if (!stateOf(m[s], +s.split('|')[1])) delete m[s];
  writeTanda(m);
  return added;
}

/* ---------- membaca Histori Bank ----------
   Menu Kas & Bank > Histori Bank memuat SEMUA jurnal sebuah rekening, dan kolom # (✓) menandai yang sudah
   direkon. Asisten hanya membaca data tabel itu dari memori halaman; tidak ada yang diklik atau diubah di sana.
   Accurate mencatat jurnal mana yang sudah direkon, bukan baris mutasi mana pasangannya, jadi pasangannya
   tetap dicari di sini. Yang tidak pasti hanya diusulkan ("perlu dicek"), tidak langsung ditandai. */
const histSnap = {};   // no. rekening -> hasil baca terakhir
let histOn = null;     // hasil baca yang sedang dipakai untuk file mutasi yang terbuka
function readHist(root){
  const bad = error => ({error});
  const jq = window.jQuery, el = root.querySelector('[id^="bank-book-grid-list"]'), grid = jq && el && jq(el).data('sgrid');
  if (!grid || typeof grid.getData !== 'function') return bad('Tabel Histori Bank belum terbaca.');
  const d = grid.getData(), list = Array.isArray(d) ? d : [];
  const chip = [...root.querySelectorAll('span, div, li, a, label')].filter(e => !e.children.length).map(e => (e.textContent || '').trim()).find(t => /\|\|\s*\d{6,}/.test(t) && t.length < 80) || '';
  const first = list[0], c = v => Math.round(v * 100);
  const raw = list.filter(x => x && x.transNumber && x.transDateView && typeof x.amount === 'number');
  if (!chip || !raw.length || !first || first.transactionTypeName !== 'Saldo Awal') return bad('Histori Bank masih kosong atau belum selesai dimuat.');
  const recs = raw.map((x, i) => ({id:'h' + i, side:'book', date:parseDate(x.transDateView, 2000, 'dmy'), amt:c(x.amount), ref:String(x.transNumber).trim(), desc:String(x.description || '').trim(), ok:x.reconciled === true}));
  const open = c(first.balance), close = c(raw[raw.length - 1].balance);
  // Saldo awal + semua mutasi harus sama dengan saldo baris terakhir; kalau tidak, tabelnya belum lengkap.
  if (recs.some(r => r.date == null) || open + sum(recs) !== close) return bad('Isi Histori Bank belum lengkap (saldo awal + mutasi tidak sama dengan saldo akhir). Klik tombol refresh di Histori Bank, lalu coba lagi.');
  const dates = [...root.querySelectorAll('input')].map(x => x.value).filter(v => /^\d{2}\/\d{2}\/\d{4}$/.test(v));
  return {acct:chip, no:nz(acctDigits(chip)), recs, open, close, from:dates[0] || '', to:dates[1] || '', at:Date.now()};
}
function snapHist(onlyVisible){
  let err = '';
  document.querySelectorAll('.bank-book-content').forEach(r => {
    if (onlyVisible && r.offsetParent === null) return;
    let h; try { h = readHist(r); } catch (e) { h = {error:'Histori Bank tidak bisa dibaca: ' + e.message}; }
    if (h.error) err = h.error; else if (h.no) histSnap[h.no] = h;
  });
  return err;
}
/* Mencocokkan mutasi dengan jurnal Histori Bank (ok = sudah ✓).
   sure = baris yang pasti sudah direkon; maybe = perlu dicek orang; left = jurnal ✓ tanpa pasangan di file.
   Dasarnya: jurnal ber-✓ pasti ada di bank. Jadi kalau di sekelompok nominal yang sama jumlah mutasi = jumlah
   jurnal dan semuanya ✓, semua mutasi di kelompok itu sudah direkon, walau pasangan persisnya bisa tertukar. */
function matchHist(bank, books){
  const TOL = 3 * DAY, lo = Math.min(...bank.map(b => b.date)), hi = Math.max(...bank.map(b => b.date));
  buildGeneric(bank, books);
  const near = books.filter(k => k.date >= lo - TOL && k.date <= hi + TOL);
  const isFee = new Set(), cand = [];
  const bundles = feeBundles(bank); bundles.forEach(x => isFee.add(x.bundle[1].id));
  bank.forEach(b => cand.push({b:[b], amt:b.amt, date:b.date, desc:b.desc, ref:b.ref, prt:b.prt}));
  bundles.forEach(x => cand.push({b:x.bundle, amt:x.amt, date:x.date, desc:x.desc, ref:'', prt:x.bundle.some(b => b.prt)}));
  const byAmt = new Map(); cand.forEach(c => { if (!byAmt.has(c.amt)) byAmt.set(c.amt, []); byAmt.get(c.amt).push(c); });
  const edges = new Map();   // jurnal -> calon mutasi, terbaik dulu
  near.forEach(k => edges.set(k, (byAmt.get(k.amt) || []).map(c => ({c, dd:Math.abs(c.date - k.date) / DAY, ns:nameScore(c, k)})).filter(e => e.dd <= 3)
    .sort((x, y) => (y.ns * 2 - y.dd - (y.c.b.length > 1 ? 0.5 : 0)) - (x.ns * 2 - x.dd - (x.c.b.length > 1 ? 0.5 : 0)))));
  // Pasangan terbanyak yang mungkin (jurnal bernama cocok didahulukan).
  const owner = new Map(), pick = new Map();
  const put = (k, e) => { pick.set(k, e); e.c.b.forEach(b => owner.set(b.id, k)); };
  const drop = k => { const e = pick.get(k); if (e) { e.c.b.forEach(b => { if (owner.get(b.id) === k) owner.delete(b.id); }); pick.delete(k); } };
  const assign = (k, seen) => {
    for (const e of edges.get(k)) {
      const key = e.c.b.map(b => b.id).join('+'); if (seen.has(key)) continue; seen.add(key);
      const holders = [...new Set(e.c.b.map(b => owner.get(b.id)).filter(Boolean))];
      if (!holders.length) { put(k, e); return true; }
      if (holders.length > 1 || seen.size > 400) continue;
      const h = holders[0], old = pick.get(h); drop(h); put(k, e);
      if (assign(h, seen)) return true;
      drop(k); put(h, old);
    }
    return false;
  };
  const order = near.filter(k => edges.get(k).length).sort((a, b) => (edges.get(b)[0].ns - edges.get(a)[0].ns) || (edges.get(a).length - edges.get(b).length) || (a.date - b.date));
  order.forEach(k => assign(k, new Set()));
  // Kelompok: mutasi dan jurnal yang nominal & tanggalnya bisa saling tertukar. Baris biaya BI-FAST tidak
  // ikut menyambung kelompok, supaya satu biaya yang belum dijurnal tidak membuat semuanya meragukan.
  const par = new Map(), find = x => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; }, uni = (a, b) => { [a, b].forEach(x => { if (!par.has(x)) par.set(x, x); }); par.set(find(a), find(b)); };
  order.forEach(k => edges.get(k).forEach(e => uni(k, e.c.b[0].id)));
  const grp = new Map(); for (const x of par.keys()) { const r = find(x); if (!grp.has(r)) grp.set(r, {b:[], k:[]}); typeof x === 'string' ? grp.get(r).b.push(x) : grp.get(r).k.push(x); }
  const sure = [], maybe = [], usedK = new Set(), usedB = new Set();
  const add = (list, b, k, why) => { list.push({b, k, why}); b.forEach(x => usedB.add(x.id)); k.forEach(x => usedK.add(x)); };
  for (const g of grp.values()) {
    const feeOnly = g.b.every(id => isFee.has(id));
    const rowsLeft = g.b.filter(id => !owner.has(id)).length;
    const closed = g.k.every(k => k.ok && pick.has(k)) && !rowsLeft;
    for (const k of g.k) {
      const e = pick.get(k); if (!e || !k.ok) continue;
      const rival = g.k.some(q => q !== k && edges.get(q).some(x => x.ns && x.c.b[0].id === e.c.b[0].id)) || edges.get(k).some(x => x !== e && x.ns && x.c.b[0].id !== e.c.b[0].id);
      // Di tepi rentang file, pasangan aslinya bisa saja di luar file.
      const solo = g.k.length === 1 && g.b.length === 1;
      const edge = (e.dd > 0 || !solo) && !e.ns && (k.date - TOL < lo || k.date + TOL > hi);
      const far = solo && e.dd > 1 && !e.ns && informative(e.c.b[0]);
      if (e.c.prt) add(maybe, e.c.b, [k], 'Sisa dari transfer gabungan');
      else if (closed && !edge && !far) add(sure, e.c.b, [k], solo ? '' : 'kembar');
      else if (e.ns && !rival) add(sure, e.c.b, [k], '');
      else add(maybe, e.c.b, [k], closed ? (edge ? 'Dekat batas tanggal file: pasangannya bisa saja di luar file' : `Nominal sama, beda ${e.dd} hari, berita berbeda`) : 'Nominal kembar: tidak semuanya sudah dijurnal atau ✓, pastikan pasangannya');
    }
  }
  // Sisa: 1 mutasi = beberapa jurnal, atau 1 jurnal = beberapa mutasi. Selalu perlu dicek orang.
  const same = (a, b) => Math.sign(a.amt) === Math.sign(b.amt) && Math.abs(a.amt) < Math.abs(b.amt);
  const freeK = () => books.filter(k => k.ok && !usedK.has(k) && k.date >= lo - 31 * DAY && k.date <= hi + 31 * DAY), freeB = () => bank.filter(b => !usedB.has(b.id));
  const combo = (x, pool, named) => { const p = pool.filter(y => same(y, x)), w = d => p.filter(y => Math.abs(y.date - x.date) <= d * DAY), nm = p.filter(y => named(y));
    for (const [list, n] of [[nm.filter(y => Math.abs(y.date - x.date) <= TOL), 16], [w(0), 5], [w(3), 4], [nm, 8], [w(31), 4]]) { if (list.length < 2) continue; const f = subset(list, x.amt, n, 60000); if (f) return f; } return null; };
  freeB().sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt)).forEach(b => { const f = combo(b, freeK(), k => nameScore(b, k) > 0); if (f) add(maybe, [b], f, `1 transfer = ${f.length} jurnal yang semuanya sudah ✓`); });
  freeK().sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt)).forEach(k => { if (usedK.has(k)) return; const f = combo(k, freeB(), b => nameScore(b, k) > 0); if (f) add(maybe, f, [k], `1 jurnal = ${f.length} transfer`); });
  // Nominal sama, tanggal lebih jauh.
  freeK().forEach(k => { const c = freeB().filter(b => b.amt === k.amt && Math.abs(b.date - k.date) <= 14 * DAY && (nameScore(b, k) || !informative(b))).sort((x, y) => Math.abs(x.date - k.date) - Math.abs(y.date - k.date))[0]; if (c) add(maybe, [c], [k], `Nominal sama, beda ${Math.round(Math.abs(c.date - k.date) / DAY)} hari`); });
  return {sure, maybe, left:books.filter(k => k.ok && !usedK.has(k) && k.date >= lo - DAY)};
}
// Jurnal ✓ yang sudah tercatat di tanda (dari centang asisten atau file mingguan) tidak dipakai dua kali.
function applyHist(){
  const m = readTanda(), used = new Map(), shown = new Map(), key = (no, a) => `${no}|${a}`;
  for (const s in m) (m[s].refs || []).forEach(r => { if (r.a) used.set(key(r.no, r.a), (used.get(key(r.no, r.a)) || 0) + r.p / r.a); });
  // Kartu yang masih tampil di layar Rekonsiliasi Bank = belum direkon (mis. ✓-nya baru dibatalkan).
  const un = histOn.recs.filter(k => !k.ok); un.forEach(k => shown.set(keyOf(k), (shown.get(keyOf(k)) || 0) - 1));
  acc.recs.forEach(k => shown.set(keyOf(k), (shown.get(keyOf(k)) || 0) + 1));
  const books = [];
  histOn.recs.forEach(k => {
    if (!k.ok) { books.push({...k}); return; }
    const u = used.get(key(k.ref, k.amt)) || 0; if (u > 0.5) { used.set(key(k.ref, k.amt), u - 1); return; }
    const s = shown.get(keyOf(k)) || 0; if (s > 0) { shown.set(keyOf(k), s - 1); books.push({...k, ok:false}); return; }
    books.push({...k});
  });
  const bank = [];
  bankData.recs.forEach(b => {
    const t = m[b.sig], st = stateOf(t, b.amt);
    // Baris yang ditandai manual tanpa no. bukti tetap ikut, supaya jurnalnya tidak menempel ke baris kembar lain.
    if (st === 'part') bank.push({...b, amt:b.amt - matched(t), prt:true});
    else if (st !== 'done' || !(t.refs || []).length) bank.push({...b, man: st === 'done'});
  });
  const out = {added:0, sure:0, maybe:[], left:[], total:histOn.recs.filter(k => k.ok).length};
  if (!bank.length) return out;
  const r = matchHist(bank, books), lo = Math.min(...bankData.recs.map(b => b.date)), hi = Math.max(...bankData.recs.map(b => b.date));
  const inR = books.filter(k => k.ok && k.date >= lo && k.date <= hi).length, hit = r.sure.concat(r.maybe).reduce((s, g) => s + g.k.length, 0);
  // Hampir semua jurnal ✓ tidak ada di file: besar kemungkinan rekening/tanggalnya keliru. Jangan menandai apa pun.
  if (inR >= 8 && hit < inR * 0.5) { out.error = `Hanya ${hit} dari ${inR} jurnal ✓ di Histori Bank yang ketemu di file mutasi ini. Pastikan rekening dan tanggal di Histori Bank benar, klik tombol refresh di sana, lalu baca lagi.`; return out; }
  r.sure.forEach(g => { if (g.b.some(b => b.man)) return; histTick(m, g, g.why); out.added += g.b.length; });
  if (out.added) { writeTanda(m); dirty++; }
  out.maybe = r.maybe.filter(g => !g.b.some(b => b.man)); { const akhir = parseDate(acc.dateTo, 2000, 'dmy'); out.left = r.left.filter(k => akhir == null || k.date <= akhir); }
  return out;
}
// Tanggal centang tidak tercatat di Histori Bank, jadi "at" dikosongkan.
function histTick(m, g, why){
  const un = histOn ? histOn.recs.filter(k => !k.ok) : [], one = g.k.length === 1;
  g.b.forEach(b => g.k.forEach(k => { const t = m[b.sig] || (m[b.sig] = {});
    (t.refs || (t.refs = [])).push({no:k.ref, d:k.date, a:k.amt, p: one ? b.amt : k.amt, at:'', via: why === 'kembar' ? 'histori2' : 'histori', n:countKey(un, keyOf(k))}); }));
}
function confirmHist(list){ const m = readTanda(); list.forEach(g => histTick(m, g, '')); writeTanda(m); dirty++; run(); }
function useHist(){
  const err = snapHist(false), no = nz(acctDigits(acc && acc.acct)), h = histSnap[no];
  if (err || !h) {
    const lain = err ? null : Object.values(histSnap).sort((x, y) => y.at - x.at)[0];
    alert('Asisten Rekon\n\n' + (lain ? `Histori Bank yang terbuka adalah ${lain.acct}, bukan ${acc.acct}.\n\n` : err ? err + '\n\n' : 'Histori Bank belum dibuka.\n\n')
      + `1. Buka Kas & Bank > Histori Bank di tab Accurate ini.\n2. Pilih rekening ${acc.acct}, isi tanggal sebulan penuh, lalu klik tombol refresh.\n3. Setelah tabelnya tampil, kembali ke Rekonsiliasi Bank dan klik tombol ini lagi.\n\nJangan klik tanda ✓ di Histori Bank: itu membatalkan rekonnya.`);
    return;
  }
  histOn = h; infoNote = ''; run();
  if (hist && hist.error) { alert('Asisten Rekon\n\n' + hist.error); histOn = null; run(); return; }
  const c = {}; statusList().forEach(x => { c[x.st] = (c[x.st] || 0) + 1; });
  infoNote = `Histori Bank ${h.from} s/d ${h.to} dibaca: ${hist.total} jurnal sudah ✓. Hasil di file: ${c.done || 0} baris sudah direkon${c.duga ? `, ${c.duga} perlu dicek` : ''}${c.belum ? `, ${c.belum} belum` : ''}.`;
  const pd = s => parseDate(s, 2000, 'dmy'), ds = bankData.recs.map(b => b.date);
  if (pd(h.from) > Math.min(...ds) || pd(h.to) < Math.max(...ds)) infoNote += ` Perhatian: rentang Histori Bank lebih pendek dari file mutasi (${fd(Math.min(...ds))}–${fd(Math.max(...ds))}), jadi baris di luar rentang itu tetap terbaca BELUM.`;
  render();
}
let hist = null;
/* Saldo di layar Rekonsiliasi Bank ikut memuat jurnal SETELAH tanggal akhir periode, jadi tidak bisa dibandingkan
   dengan saldo akhir mutasi bulan lalu. Kalau Histori Bank dipakai, saldo buku dihitung per tanggal akhir periode. */
function bookBal(){
  const pd = s => parseDate(s, 2000, 'dmy');
  if (histOn && hist && pd(histOn.to) != null) {
    const akhir = pd(acc.dateTo), end = akhir != null ? Math.min(akhir, pd(histOn.to)) : pd(histOn.to);
    if (end >= Math.max(...bankData.recs.map(b => b.date))) { const d = new Date(end); return {v:histOn.open + sum(histOn.recs.filter(k => k.date <= end)), src:`per ${p2d(d.getUTCDate())}/${p2d(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}, Histori Bank`, hist:true}; }
  }
  return {v:acc.saldo, src:'layar Accurate', hist:false};
}
const p2d = n => String(n).padStart(2, '0');

/* ---------- menulis file Excel bertanda ---------- */
const STAT = {done:'SUDAH DIREKON', part:'SEBAGIAN', cek:'SUDAH DIPERIKSA', duga:'PERLU DICEK', belum:'BELUM', old:'SEBELUM TGL REKON'};
const jam = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; };
function statusList(){
  const m = readTanda(), hint = new Map(), nos = g => g.k.map(k => k.ref || k.desc.slice(0, 30)).join(', ');
  if (result) {
    result.pasti.forEach(g => g.b.forEach(b => hint.set(b.sig, `Siap dicentang: ${nos(g)}`)));
    result.saran.forEach(g => g.b.forEach(b => hint.set(b.sig, `Perlu dicek: ${nos(g)} · ${g.why}`)));
    result.bankOnly.forEach(b => hint.set(b.sig, `Belum ada jurnalnya · ${guessCat(b)}`));
  }
  const duga = new Map(); if (result && hist) hist.maybe.forEach(g => g.b.forEach(b => duga.set(b.sig, g)));
  const old = new Set(result ? result.bankOld.map(b => b.sig) : []);
  return bankData.recs.map(b => {
    const t = m[b.sig] || {}, s = stateOf(t, b.amt), refs = t.refs || [];
    const o = {rec:b, st:s === 'part' ? s : s && s !== 'cek' ? s : duga.has(b.sig) ? 'duga' : s || (old.has(b.sig) ? 'old' : 'belum'), no:[...new Set(refs.map(r => r.no))].join(', '), tgl:'', note:'', data:''};
    if (t.man && !o.no) o.no = (String(t.note || '').match(/[A-Z0-9]{2,}[.\-\/][A-Z0-9.\-\/]*\d/i) || [''])[0];
    const last = refs.map(r => r.at).concat(t.at || []).filter(Boolean).sort().pop();
    if (s) o.tgl = last ? jam(last) : '';
    if (o.st === 'duga') { const g = duga.get(b.sig); o.no = [...new Set(g.k.map(k => k.ref))].join(', '); o.note = [`Kemungkinan sudah direkon (✓ di Histori Bank): ${g.why}`, t.note].filter(Boolean).join(' · '); }
    else if (s === 'done') o.note = t.man ? ['Ditandai manual', t.note].filter(Boolean).join(' · ') : (refs.some(r => r.via === 'histori2') ? 'Sudah ✓ di Histori Bank · nominal kembar, no. bukti bisa tertukar antarbaris' : refs.some(r => r.via === 'histori') ? 'Sudah ✓ di Histori Bank' : refs.some(r => r.via !== 'asisten') ? 'Dicentang langsung di Accurate (pasangan menurut saran asisten)' : 'Dicentang lewat asisten');
    else if (s === 'part') o.note = `Baru tercocok ${fmt(matched(t))}, sisa ${fmt(b.amt - matched(t))}` + (hint.has(b.sig) ? ' · ' + hint.get(b.sig) : '');
    else if (s === 'cek') o.note = [t.note, hint.get(b.sig)].filter(Boolean).join(' · ');
    else if (o.st === 'old') o.note = `Tidak ada kartu pasangannya di layar; dianggap sudah direkon (rekon terakhir s.d. ${getCut()})`;
    else o.note = hint.get(b.sig) || '';
    if (s) { const d = {}; if (refs.length) d.r = refs.map(r => [r.no, r.d, r.a, r.p, r.at, r.via, r.n || 0]); if (t.note) d.c = t.note; if (t.at) d.t = t.at; o.data = JSON.stringify(d); if (o.data.length > 30000) o.data = ''; }
    return o;
  });
}
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
// File .xlsx adalah ZIP berisi XML; ditulis langsung di sini (tanpa kompresi) supaya bisa berwarna dan tanpa pustaka tambahan.
function zip(files){
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
  const head = (sig, arr) => { const b = new DataView(new ArrayBuffer(4 + arr.reduce((s, x) => s + x[0], 0))); b.setUint32(0, sig, true); let p = 4; arr.forEach(([n, v]) => { n === 2 ? b.setUint16(p, v, true) : b.setUint32(p, v, true); p += n; }); return new Uint8Array(b.buffer); };
  files.forEach(([name, text]) => {
    const nm = enc.encode(name), d = enc.encode(text); let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); c = (c ^ 0xFFFFFFFF) >>> 0;
    const meta = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x5C21], [4, c], [4, d.length], [4, d.length], [2, nm.length], [2, 0]];
    const h = head(0x04034b50, meta); parts.push(h, nm, d);
    dir.push(head(0x02014b50, [[2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, off]]), nm);
    off += h.length + nm.length + d.length;
  });
  const size = dir.reduce((s, x) => s + x.length, 0);
  const all = parts.concat(dir, head(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, off], [2, 0]]));
  const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0; all.forEach(x => { out.set(x, p); p += x.length; });
  return out;
}
const xml = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const colName = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
// Gaya sel = warna × jenis isi. Warna: 0 polos, lalu urutan FILL. Jenis: teks, tanggal, tanggal+jam, angka, tebal.
const FILL = {done:['FFDDF3E4', 'FF1F9D55'], part:['FFFFEFC2', 'FF9A6700'], cek:['FFDCE9FB', 'FF1F5FB0'], duga:['FFFFF6DB', 'FF8A6D00'], belum:['FFFBE0DE', 'FFB3261E'], old:['FFECEFED', 'FF5A6761']};
const FK = Object.keys(FILL), KIND = ['t', 'd', 'dt', 'n', 'b'];
const sty = (f, kind) => (f ? FK.indexOf(f) + 1 : 0) * KIND.length + KIND.indexOf(kind), HEAD = (FK.length + 1) * KIND.length;
function stylesXml(){
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>', '<font><b/><sz val="11"/><name val="Calibri"/></font>', '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>']
    .concat(FK.map(k => `<font><b/><sz val="11"/><color rgb="${FILL[k][1]}"/><name val="Calibri"/></font>`));
  const solid = c => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'].concat(FK.map(k => solid(FILL[k][0])), solid('FF1D5C4F'));
  const num = {t:0, d:164, dt:165, n:4, b:0}, xfs = [];
  for (let f = 0; f <= FK.length; f++) KIND.forEach(k => xfs.push(`<xf numFmtId="${num[k]}" fontId="${k === 'b' ? (f ? f + 2 : 1) : 0}" fillId="${f ? f + 1 : 0}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`));
  xfs.push(`<xf numFmtId="0" fontId="2" fillId="${FK.length + 2}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy\\ hh:mm"/></numFmts><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
// rows: baris berisi sel {v, s} atau null.
function sheetXml(rows, o){
  const body = rows.map((r, i) => `<row r="${i + 1}">` + r.map((c, j) => { if (!c || (c.v === '' && !c.s)) return ''; const a = colName(j) + (i + 1), s = c.s ? ` s="${c.s}"` : '';
    return c.v === '' || c.v == null ? `<c r="${a}"${s}/>` : typeof c.v === 'number' ? `<c r="${a}"${s}><v>${c.v}</v></c>` : `<c r="${a}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(String(c.v).slice(0, 32000))}</t></is></c>`; }).join('') + '</row>').join('');
  const pane = o.freeze ? `<pane ySplit="${o.freeze}" topLeftCell="A${o.freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${o.active ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${o.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${o.hide === i ? ' hidden="1"' : ''}/>`).join('')}</cols><sheetData>${body}</sheetData>${o.filter ? `<autoFilter ref="${o.filter}"/>` : ''}</worksheet>`;
}
function workbook(sheets){
  const ns = 'http://schemas.openxmlformats.org/', hd = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const flt = sheets.map((s, i) => s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${s.name}'!${s.filter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '').join('');
  return zip([
    ['[Content_Types].xml', `${hd}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${hd}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${hd}<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${flt ? `<definedNames>${flt}</definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `${hd}<Relationships xmlns="${ns}package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', stylesXml()]
  ].concat(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s)])));
}
// Salinan mutasi bank apa adanya + kolom REKON di kanan. File asli dari bank tidak disentuh.
function buildMarked(){
  const src = bankData.rows, h = bankData.h, mp = bankData.map, list = statusList(), by = new Map(list.map(x => [x.rec.row, x]));
  const used = r => { let n = (r || []).length; while (n && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; };
  const W = Math.max(1, ...src.slice(h, h + 400).map(used)), nums = [mp.amount, mp.in, mp.out, mp.bal].filter(c => c >= 0);
  const val = (v, j, x) => {
    if (v instanceof Date) { const s = Math.round(((v.getTime() - v.getTimezoneOffset() * 60000) / DAY + 25569) * 1440) / 1440; return s % 1 ? [s, 'dt'] : [s, 'd']; }
    if (typeof v === 'number') return [v, nums.includes(j) ? 'n' : 't'];
    if (SCI.test(String(v).trim())) return [Number(v), 'n'];
    if (x && j === mp.date && /^['"`]?\d{1,2}[-\/]\d{1,2}([-\/]\d{2,4})?$/.test(String(v).trim())) return [x.rec.date / DAY + 25569, 'd'];
    if (x && nums.includes(j) && /\d/.test(v) && !/[A-Za-z]/.test(v)) { const p = parseAmount(v); if (p.v != null) return [p.v / 100, 'n']; }
    return [v == null ? '' : String(v), 't'];
  };
  let last = h;
  const rows = src.map((r, i) => {
    const x = by.get(i), tint = x && x.st !== 'belum' ? x.st : null, out = [];
    for (let j = 0; j < Math.max(W, used(r)); j++) { if (i === h) { out.push({v:String((r || [])[j] ?? ''), s:HEAD}); continue; } const [v, k] = val((r || [])[j], j, x); out.push({v, s:sty(tint, k)}); }
    if (i === h) MK.forEach((t, q) => { out[W + q] = {v:t, s:HEAD}; });
    if (x) { last = i; [STAT[x.st], x.no, x.tgl, x.note, x.data].forEach((v, q) => { out[W + q] = {v, s:sty(x.st, q ? 't' : 'b')}; }); }
    return out;
  });
  const widths = []; for (let j = 0; j < W; j++) widths.push(Math.min(78, Math.max(11, ...rows.slice(h, h + 400).map(r => r[j] ? (typeof r[j].v === 'number' ? 17 : String(r[j].v).length + 2) : 0))));
  const tot = {}; list.forEach(x => { const t = tot[x.st] || (tot[x.st] = {n:0, i:0, o:0}); t.n++; if (x.rec.amt > 0) t.i += x.rec.amt; else t.o -= x.rec.amt; });
  const T = v => ({v, s:0}), B = v => ({v, s:sty(null, 'b')}), N = v => ({v:v / 100, s:sty(null, 'n')}), H = v => ({v, s:HEAD});
  const sum2 = [[B('Ringkasan tanda rekon')], [T('Rekening'), T(acc.acct)], [T('File mutasi asal'), T(bankData.name)], [T('Diperbarui'), T(jam(new Date().toISOString()))], [],
    [H('Status'), H('Jumlah baris'), H('Uang masuk'), H('Uang keluar'), H('Artinya')]]
    .concat(['done', 'part', 'cek', 'duga', 'belum', 'old'].map(k => { const t = tot[k] || {n:0, i:0, o:0}; return [{v:STAT[k], s:sty(k, 'b')}, T(t.n), N(t.i), N(t.o), T({done:'Jurnalnya sudah dicentang di Accurate', part:'Baru sebagian nominalnya yang dicentang (transfer gabungan / massal)', cek:'Sudah diperiksa orang, belum dicentang di Accurate', duga:'Kemungkinan sudah direkon (jurnalnya ✓ di Histori Bank), pasangannya perlu dipastikan', belum:'Masih harus dikerjakan', old:'Dianggap sudah direkon menurut tanggal rekon terakhir, tanpa no. bukti'}[k])]; }))
    .concat([[], [T('Unggah file ini lagi di Asisten Rekon untuk melanjutkan. Baris yang SUDAH DIREKON tidak akan dicocokkan lagi.')], [T('Boleh mengganti isi kolom "REKON: Status" sendiri (mis. SUDAH DIREKON). Judul kolom REKON jangan diubah.')]]);
  return workbook([{name:'Mutasi', rows, widths:widths.concat([20, 24, 18, 60, 10]), hide:W + 4, freeze:h + 1, filter:`A${h + 1}:${colName(W + 3)}${last + 1}`, active:true},
    {name:'Ringkasan', rows:sum2, widths:[24, 26, 18, 18, 70]}]);
}
/* Menyimpan: di Chrome/Edge lokasi file dipilih sekali, lalu file itu diperbarui sendiri setiap ada centang baru.
   Di browser lain, file diunduh setiap kali tombolnya diklik. */
let dirty = 0, saveHandle = null, savedAt = '', savedName = '', saveErr = '', saveTimer = null, saving = Promise.resolve();
const markedName = () => bankData.name.replace(/\.(csv|txt|xlsx?|xlsm)$/i, '').replace(/ - REKON( \(\d+\))?$/i, '') + ' - REKON.xlsx';
function downloadBlob(blob, name){ const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function saveMarked(){
  if (!result) return;
  if (!saveHandle && window.showSaveFilePicker) {
    try { saveHandle = await window.showSaveFilePicker({suggestedName:markedName(), types:[{description:'Excel', accept:{[XLSX_MIME]:['.xlsx']}}]}); }
    catch (e) { if (e && e.name === 'AbortError') return; saveHandle = null; }
  }
  return writeMarked(true);
}
function writeMarked(manual){
  return saving = saving.then(async () => {
    if (!result || !bankData) return;
    const h = saveHandle, n = dirty;
    if (!h && !manual) return;
    try {
      const bytes = buildMarked();
      if (h) { const w = await h.createWritable(); await w.write(bytes); await w.close(); savedName = h.name || markedName(); }
      else { savedName = markedName(); downloadBlob(new Blob([bytes], {type:XLSX_MIME}), savedName); }
      dirty = Math.max(0, dirty - n); savedAt = jam(new Date().toISOString()).slice(11); saveErr = '';
    } catch (e) { saveErr = `File "${savedName || (h && h.name) || 'REKON'}" gagal diperbarui. Kalau sedang terbuka di Excel, tutup dulu, lalu klik Simpan lagi. (${(e && e.message) || e})`; }
    render();
  });
}
function autosave(){ if (!saveHandle || !dirty) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => writeMarked(false), 1500); }

/* Kartu kuning dicentang orangnya sendiri di Accurate. Asisten memperhatikan klik itu (tidak mengubahnya), menunggu
   sampai kartunya hilang dari daftar, lalu menandai baris mutasinya juga. Batal di dialog Accurate = tidak ditandai. */
const watching = new Set();
async function watchManual(btn){
  if (busy || !result || !acc || acc.error) return;
  const a0 = readAccurate(), k = (a0.recs || []).find(x => x.btn === btn); if (!k || a0.reversed || a0.acct !== acc.acct) return;
  const key = keyOf(k), n0 = countKey(a0.recs, key); if (watching.has(key)) return;
  const g = result.pasti.concat(result.saran).find(x => x.k.some(y => keyOf(y) === key)) || null;
  watching.add(key);
  try {
    const gone = await waitFor(() => !btn.isConnected || btn.offsetParent === null, 120000); if (!gone) return;
    await sleep(1200);
    const a = readAccurate();
    if (a.error || a.acct !== a0.acct || a.dateFrom !== a0.dateFrom || a.dateTo !== a0.dateTo || countKey(a.recs, key) >= n0 || (a0.recs.length > 1 && !a.recs.length)) return;
    if (g) recordTick(g, k, 'manual', n0);
    logTick(g, k, 'manual', n0);
    infoNote = g ? `${k.ref || 'Kartu'} dicentang di Accurate, baris mutasinya ikut ditandai.` : `${k.ref || 'Kartu'} dicentang di Accurate, tapi belum ada pasangannya di file mutasi. Kalau barisnya ada di daftar "Hanya di mutasi bank", klik "Sudah direkon" di baris itu.`;
    if (!busy) run();
  } finally { watching.delete(key); }
}
function waitFor(test, ms){
  return new Promise(res => { const t0 = Date.now(); const iv = setInterval(() => { let ok = false; try { ok = test(); } catch (e) {} if (ok || Date.now() - t0 > ms) { clearInterval(iv); res(ok); } }, 400); });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let batch = null, stopBatch = false, clickedOnce = false;
// Satu centang: cari ulang kartunya di layar (daftar Accurate bisa digambar ulang setelah centang
// sebelumnya), periksa isinya masih sama, tekan tombol aslinya, lalu tunggu Accurate menandainya.
async function tickOne(g){
  const k0 = g.k[0];
  if (acc && acc.reversed) { halted = 'Tampilan Rekonsiliasi Bank sedang terbalik (Rekening Bank di kiri). Kembalikan ke Jurnal Accurate di kiri, lalu Baca ulang.'; return false; }
  const fresh = readAccurate();
  const k = (fresh.recs || []).find(x => x.amt === k0.amt && x.date === k0.date && (k0.ref ? x.ref === k0.ref : x.desc === k0.desc));
  if (!k || !k.btn || !k.btn.isConnected || k.btn.offsetParent === null) { halted = `Kartu ${k0.ref || ''} ${fmt(k0.amt)} tidak ditemukan lagi di layar. Klik "Baca ulang Accurate" dulu.`; return false; }
  // Kartu + baris nomor bukti di bawahnya (nomor bukti berada di luar kotak kartu).
  const nSame = countKey(fresh.recs, keyOf(k0)), txt = (k.box && k.box.isConnected ? k.box : k.card).innerText;
  const amtTxt = (Math.abs(k.amt) / 100).toLocaleString('id-ID', {maximumFractionDigits:2});
  if ((k0.ref && !txt.includes(k0.ref)) || !txt.replace(/\s/g, '').includes(amtTxt.replace(/\s/g, ''))) { halted = 'Isi kartu tidak sama dengan saat dicocokkan. Klik "Baca ulang Accurate" dulu.'; return false; }
  k.card.scrollIntoView({block:'center', behavior:'smooth'});
  k.btn.click();
  // Klik pertama di sesi ini menunggu dialog konfirmasi Accurate, jadi diberi waktu lebih lama.
  const ok = await waitFor(() => !k.btn.isConnected || k.btn.offsetParent === null || !k.card.isConnected, clickedOnce ? 30000 : 60000);
  if (!ok) { halted = `Accurate belum menandai ${k0.ref || 'kartu'} (mungkin dialog konfirmasi dibatalkan atau ada pesan error). Asisten berhenti mengklik. Periksa kartunya, lalu klik "Baca ulang Accurate" untuk melanjutkan.`; return false; }
  clickedOnce = true;
  recordTick(g, k0, 'asisten', nSame); logTick(g, k0, 'asisten', nSame);
  return true;
}
async function tickCard(i){
  if (busy || halted || !result) return;
  const g = result.pasti[i]; if (!g || g.k.length !== 1) return;
  busy = true; render();
  const ok = await tickOne(g);
  busy = false;
  if (ok) setTimeout(run, 1200); else render();
}
// Fase 3 (hanya di versi beta): semua kartu hijau dicentang berurutan, berhenti di kartu pertama yang janggal.
async function tickAll(){
  if (busy || halted || !result) return;
  const list = result.pasti.filter(g => g.k.length === 1 && g.k[0].btn);
  if (!list.length) return;
  busy = true; stopBatch = false; batch = {done:0, total:list.length}; render();
  for (const g of list) {
    if (stopBatch) break;
    if (!(await tickOne(g))) break;
    batch.done++; render();
    await sleep(700);
  }
  infoNote = stopBatch ? `Dihentikan setelah ${batch.done} dari ${batch.total} kartu.` : (halted ? '' : `${batch.done} kartu hijau tercentang.`);
  batch = null; busy = false; stopBatch = false;
  render();
  setTimeout(run, 1200);
}
// Klik "Tampilkan Selanjutnya" berulang sampai semua kartu belum cocok termuat. Tidak mengubah data.
async function loadAll(){
  if (busy) return;
  const root = visibleRoot(); if (!root) return;
  busy = true; batch = {loading:true}; render();
  for (let i = 0; i < 80; i++) {
    const a0 = readAccurate();
    if (a0.pending != null && a0.recs.length >= a0.pending) break;
    const more = findMore(root); if (!more) break;
    const before = root.querySelectorAll('.panelreconcilenotmatche').length;
    more.click();
    if (!(await waitFor(() => root.querySelectorAll('.panelreconcilenotmatche').length > before, 20000))) break;
    await sleep(300);
  }
  batch = null; busy = false; run();
}
let infoNote = '';
// "Rekon terakhir sampai tanggal" diingat per rekening di browser ini (format yyyy-mm-dd).
const cutKey = () => 'asisten-rekon-cutoff:' + ((acc && acc.acct) || '');
function getCut(){ try { return localStorage.getItem(cutKey()) || ''; } catch (e) { return ''; } }
function setCut(v){ try { if (v) localStorage.setItem(cutKey(), v); else localStorage.removeItem(cutKey()); } catch (e) {} }
function cutTs(){ const v = getCut(); const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null; }

function css(){
  if (document.getElementById('ar-style')) return;
  const st = document.createElement('style'); st.id = 'ar-style';
  st.textContent = `
  #ar-panel{position:fixed;right:16px;bottom:16px;width:420px;max-height:82vh;overflow:auto;z-index:99999;background:#fff;color:#17201c;border:1px solid #c9d3ce;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.18);font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
  #ar-panel .h{position:sticky;top:0;background:#1d5c4f;color:#fff;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;gap:8px;border-radius:10px 10px 0 0}
  #ar-panel .h b{font-size:14px} #ar-panel .h span{font-size:11px;background:#fff3;padding:2px 7px;border-radius:9px}
  #ar-panel .b{padding:12px;display:flex;flex-direction:column;gap:12px}
  #ar-panel button{font:inherit;border:1px solid #1d5c4f;background:#1d5c4f;color:#fff;border-radius:6px;padding:6px 10px;cursor:pointer}
  #ar-panel button.q{background:#fff;color:#1d5c4f}
  #ar-panel .row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
  #ar-panel .chk{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid #eef1ef}
  #ar-panel .ok{color:#277447;font-weight:600} #ar-panel .bad{color:#ad342d;font-weight:600} #ar-panel .warn{color:#8d5a0c;font-weight:600}
  #ar-panel .tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
  #ar-panel .tile{border-radius:8px;padding:6px 8px;background:#f2f4f2} #ar-panel .tile b{display:block;font-size:17px}
  #ar-panel .t-ok{background:#ddf0e3} #ar-panel .t-sr{background:#fbefcf} #ar-panel .t-b{background:#f7e1df}
  #ar-panel h4{margin:0 0 4px;font-size:13px}
  #ar-panel .it{padding:6px 8px;border:1px solid #e3e8e5;border-radius:6px;margin-top:4px;cursor:pointer}
  #ar-panel .it:hover{background:#f6f8f7}
  #ar-panel .it small{color:#5a6761} #ar-panel .n{font-family:ui-monospace,Menlo,monospace;white-space:nowrap}
  #ar-panel .rl{display:flex;justify-content:space-between;gap:8px;padding:2px 0} #ar-panel .rl.t{border-top:1px solid #17201c;font-weight:700;margin-top:2px}
  #ar-panel .note{background:#f2f4f2;border-radius:6px;padding:8px;color:#4a5751;font-size:12px}
  .ar-ok,.ar-sr,.ar-no{position:relative !important;border-radius:6px}
  .ar-ok{box-shadow:0 0 0 4px #1f9d55, inset 10px 0 0 #1f9d55 !important}
  .ar-sr{box-shadow:0 0 0 4px #f0a500, inset 10px 0 0 #f0a500 !important}
  .ar-no{box-shadow:0 0 0 4px #d64541, inset 10px 0 0 #d64541 !important}
  .ar-ok{background-color:#cdf3d9 !important} .ar-sr{background-color:#ffeab3 !important} .ar-no{background-color:#fcdcda !important}
  .ar-ok *,.ar-sr *,.ar-no *{background-color:transparent !important}
  .ar-ok::after,.ar-sr::after,.ar-no::after{content:attr(data-ar);position:absolute;right:10px;bottom:8px;max-width:60%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:4px 12px;border-radius:14px;font:700 12.5px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;z-index:3;pointer-events:none;box-shadow:0 2px 6px rgba(0,0,0,.2)}
  .ar-ok::after{background:#1f9d55} .ar-sr::after{background:#c98400} .ar-no::after{background:#d64541}
  #ar-launch{position:fixed;right:16px;bottom:16px;z-index:99999;border:0;border-radius:22px;padding:10px 16px;background:#1d5c4f;color:#fff;font:600 13px system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.2);cursor:pointer}
  .ar-flash{animation:arf .7s 4}@keyframes arf{50%{box-shadow:0 0 0 12px rgba(29,92,79,.55) !important}}`;
  document.head.appendChild(st);
}
function clearMarks(){ document.querySelectorAll('.ar-ok,.ar-sr,.ar-no').forEach(e => { e.classList.remove('ar-ok','ar-sr','ar-no'); e.removeAttribute('data-ar'); }); }
function mark(){
  clearMarks(); if (!result) return;
  // Ditandai di kotak luar (kartu + baris no. bukti) supaya bingkai dan label tidak terpotong.
  const tag = (k, cls, text) => { const t = target(k); t.classList.add(cls); t.setAttribute('data-ar', text); };
  result.pasti.forEach(g => g.k.forEach(k => tag(k, 'ar-ok', `✓ PASTI · bank ${fd(g.b[0].date)} · ${shortB(g.b[0]).slice(0, 40)}`)));
  result.saran.forEach(g => g.k.forEach(k => tag(k, 'ar-sr', `? CEK · ${g.why}`)));
  result.bookOnly.forEach(k => tag(k, 'ar-no', '✕ BELUM DI BANK'));
}
const target = k => (k.box && k.box.isConnected ? k.box : k.card);
// Baris mutasi bank di panel: berita transfer ditonjolkan, keterangan lengkap muncul saat mouse diarahkan.
const shortB = b => { const t = berita(b.desc); return t || b.desc; };
const bankLine = b => `<div class="rl" title="${esc(b.desc)}"><span>Bank ${fd(b.date)} · <b>${esc(shortB(b).slice(0, 70))}</b>${/\/FTFVA\//i.test(b.desc) ? ' <small>(VA, tanpa berita)</small>' : ''}</span><span class="n">${b.prt ? 'sisa ' : ''}${fmt(b.amt)}</span></div>`;
// Gulir ke kartu di daftar Accurate dan buat berkedip.
function goTo(k){
  if (!k) return;
  const t = target(k); if (!t || !t.isConnected) return;
  t.scrollIntoView({block:'center', behavior:'smooth'});
  t.classList.remove('ar-flash'); void t.offsetWidth; t.classList.add('ar-flash');
  setTimeout(() => t.classList.remove('ar-flash'), 3000);
}
function run(){
  acc = readAccurate();
  if (acc.error || !bankData) { result = null; clearMarks(); render(); return; }
  // Rekening di layar diganti tapi file mutasinya masih rekening lain: jangan cocokkan apa pun.
  const accDigits = nz(acctDigits(acc.acct));
  if (bankData.acctNo && accDigits && bankData.acctNo !== accDigits) { result = null; clearMarks(); render(); return; }
  // Tanda yang sudah ada di file (file bertanda dari sesi atau laptop lain) digabung sekali saat file dibuka.
  if (bankData.marks) { const n = harvest(bankData.recs, bankData.marks); bankData.marks = null; if (n) infoNote = `${n} baris bertanda dari file ini dikenali.`; }
  if (needAdopt) { needAdopt = false; const lost = adopt(); if (lost) infoNote = [infoNote, `${lost} tanda rekon di rentang tanggal ini tidak ketemu barisnya di file. Periksa baris yang masih BELUM.`].filter(Boolean).join(' '); }
  dropUndone();
  hist = histOn && histOn.no === accDigits && !acc.reversed ? applyHist() : null;
  const tanda = readTanda(), fresh = []; let nDone = 0;
  bankData.recs.forEach(b => {
    const st = stateOf(tanda[b.sig], b.amt);
    if (st === 'done') nDone++;
    else if (st === 'part') fresh.push({...b, full:b.amt, amt:b.amt - matched(tanda[b.sig]), prt:true});
    else fresh.push(b);
  });
  // Baris yang diduga sudah direkon disisihkan dulu, supaya kartu yang belum direkon dipasangkan ke baris kembar lainnya.
  const dg = hist ? hist.maybe.flatMap(g => g.b) : [], dgSig = new Set(dg.map(b => b.sig));
  result = classify(fresh.filter(b => !dgSig.has(b.sig)), acc.recs, cutTs());
  if (dg.length) {
    const kembar = g => g.b.some(b => dg.some(x => x.amt === b.amt && Math.abs(x.date - b.date) <= 3 * DAY)), tr = result.pasti.filter(kembar);
    result.pasti = result.pasti.filter(g => !tr.includes(g));
    // Kartu yang tersisa boleh diusulkan ke baris yang diduga sudah direkon, tapi tidak pernah otomatis hijau.
    const sisa = classify(fresh.filter(b => dgSig.has(b.sig)), result.bookOnly, null), usul = sisa.pasti.concat(sisa.saran.filter(g => !g.partial)), dipakai = new Set(usul.flatMap(g => g.k));
    result.saran = tr.map(g => ({...g, why:'Nominal kembar dengan baris yang mungkin sudah direkon, pastikan pasangannya'}))
      .concat(usul.map(g => ({...g, why:'Mutasi ini mungkin sudah direkon dengan jurnal lain (lihat "Kemungkinan sudah direkon")'})), result.saran);
    result.bookOnly = result.bookOnly.filter(k => !dipakai.has(k)); result.ragu = [...dipakai];
  }
  // Sisa dari mutasi yang baru tercocok sebagian selalu diperiksa orang, tidak pernah otomatis hijau.
  const prt = result.pasti.filter(g => g.b.some(b => b.prt));
  if (prt.length) { result.pasti = result.pasti.filter(g => !prt.includes(g)); result.saran = prt.map(g => ({...g, why:'Sisa dari transfer gabungan yang sudah dicentang sebagian'})).concat(result.saran); }
  result.preUsed = nDone;
  autosave();
  mark(); render();
}
// Ringkasan tanda di file mutasi + tombol simpan.
function tandaBox(){
  const L = statusList(), c = k => L.filter(x => x.st === k).length, man = L.filter(x => x.st === 'done' && x.note.startsWith('Ditandai manual'));
  const tile = (k, t) => c(k) ? `<span style="background:#${FILL[k][0].slice(2)};color:#${FILL[k][1].slice(2)};border-radius:9px;padding:1px 8px;font-weight:600">${t} ${c(k)}</span>` : '';
  const state = saveErr ? `<span class="bad">${esc(saveErr)}</span>`
    : saveHandle && savedAt ? `<span class="ok">Tersimpan ${savedAt} di ${esc(savedName)}.</span> Setiap centang baru ikut tersimpan sendiri selama panel ini terbuka.${dirty ? ' <b>Menyimpan…</b>' : ''}`
    : dirty ? `<span class="bad">${savedAt ? 'Ada tanda baru yang' : 'Tanda sesi ini'} belum tersimpan ke file.</span> Klik Simpan sebelum menutup tab.`
    : savedAt ? `<span class="ok">Terunduh ${savedAt}: ${esc(savedName)}.</span>` : 'File asli dari bank tidak diubah; asisten membuat salinan yang setiap barisnya bertanda.';
  return `<div class="note" style="background:#eef6f2;color:#17201c"><h4>Tanda di file mutasi · ${L.length} baris</h4>
    <div class="row" style="margin-bottom:6px">${tile('done', 'Sudah direkon')}${tile('part', 'Sebagian')}${tile('cek', 'Diperiksa')}${tile('duga', 'Perlu dicek')}${tile('belum', 'Belum')}${tile('old', 'Sebelum tgl rekon')}</div>
    <div class="row"><button id="ar-save" ${busy ? 'disabled' : ''}>Simpan file bertanda (Excel)</button></div>
    <div style="margin-top:6px">${state}</div>
    ${c('done') ? `<div style="margin-top:6px">${c('done')} baris yang sudah direkon tidak dicocokkan lagi, jadi tidak dobel. <button class="q" id="ar-forget" style="padding:1px 6px">Hapus semua tanda</button></div>` : ''}
    ${man.length ? `<div style="margin-top:6px"><b>Ditandai manual (${man.length})</b>${man.slice(0, 30).map(x => `<div class="rl"><span>${fd(x.rec.date)} · ${esc(shortB(x.rec).slice(0, 40))}</span><span class="n">${fmt(x.rec.amt)} <button class="q" data-tanda="off" data-row="${x.rec.row}" style="padding:0 6px">Batal</button></span></div>`).join('')}</div>` : ''}
    ${memOnly ? '<div class="bad" style="margin-top:6px">Penyimpanan browser penuh: tanda hanya bertahan sampai tab ditutup. Simpan file bertanda sekarang.</div>' : ''}</div>`;
}
function tandaBtns(b){
  const t = readTanda()[b.sig] || {};
  return `<div class="row" style="justify-content:flex-end;margin-top:4px">${t.cek ? `<small class="ok" style="margin-right:auto">✓ Sudah diperiksa${t.note ? ' · ' + esc(t.note) : ''}</small><button class="q" data-tanda="off" data-row="${b.row}" style="padding:1px 8px">Batal</button>` : `<button class="q" data-tanda="cek" data-row="${b.row}" style="padding:1px 8px">Sudah diperiksa</button>`}<button class="q" data-tanda="man" data-row="${b.row}" style="padding:1px 8px" title="Jurnalnya sudah dicentang di Accurate, tapi bukan lewat asisten">Sudah direkon</button></div>`;
}
function render(){
  let p = document.getElementById('ar-panel');
  if (!p) { p = document.createElement('div'); p.id = 'ar-panel'; document.body.appendChild(p); }
  const a = acc || readAccurate();
  let body = '';
  if (a.error) body = `<div class="note bad">${esc(a.error)}</div>`;
  else {
    const accDigits = nz(acctDigits(a.acct));
    const checks = [
      ['Rekening di Accurate', a.acct ? esc(a.acct) : '<span class="warn">tidak terbaca</span>'],
      ['Periode di Accurate', `${esc(a.dateFrom)} s/d ${esc(a.dateTo)}`],
      ['Kartu jurnal terbaca', a.pending != null && a.pending > a.recs.length
        ? `<span class="bad">${a.recs.length} dari ${a.pending}</span> <button class="q" id="ar-loadall" style="padding:1px 6px" ${busy ? 'disabled' : ''}>${batch && batch.loading ? 'Memuat…' : 'Muat semua kartu'}</button>`
        : `<span class="ok">${a.recs.length}${a.pending != null ? ' dari ' + a.pending : ''}</span>`],
      ['Kartu tanpa tombol pasangan', a.recs.filter(r => !r.btn).length ? `<span class="warn">${a.recs.filter(r => !r.btn).length}</span>` : '<span class="ok">0</span>'],
      ['Saldo buku (layar Accurate)', fmt(a.saldo)]
    ];
    if (bankData) {
      const ds = bankData.recs.map(r => r.date);
      checks.push(['File mutasi', `${esc(bankData.name)} · ${bankData.recs.length} transaksi · ${fd(Math.min(...ds))}–${fd(Math.max(...ds))}`]);
      checks.push(['No. rekening di file', !bankData.acctNo ? '<span class="warn">tidak ada di file</span>'
        : bankData.acctNo === accDigits ? `<span class="ok">${bankData.acctNo} ✓ sama</span>` : `<span class="bad">${bankData.acctNo} ✕ BERBEDA dengan Accurate</span>`]);
      if (result && bookBal().hist) checks.push(['Saldo buku (' + bookBal().src + ')', fmt(bookBal().v)]);
      checks.push(['Saldo bank (file)', `${fmt(bankData.open)} → ${fmt(bankData.close)}`]);
      checks.push(['Rekon mingguan terakhir s.d.', `<input type="date" id="ar-cut" value="${esc(getCut())}" style="font:inherit;padding:2px 4px;border:1px solid #c9d3ce;border-radius:4px">`]);
    }
    body += `<div>${checks.map(([k, v]) => `<div class="chk"><span>${k}</span><span style="text-align:right">${v}</span></div>`).join('')}</div>`;
    // Peringatan yang menentukan benar/tidaknya hasil: tampilan terbalik, kartu belum termuat, rentang tanggal.
    const warns = [];
    if (a.reversed) warns.push('Tampilan sedang terbalik (Rekening Bank di kiri). Asisten hanya bekerja dengan Jurnal Accurate di kiri; centang dinonaktifkan.');
    if (a.pending != null && a.pending > a.recs.length) warns.push(`Baru ${a.recs.length} dari ${a.pending} kartu yang termuat. Klik <b>Muat semua kartu</b> sebelum mencentang, supaya pasangan tidak salah.`);
    if (bankData) {
      const pd = s => { const m = String(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : null; };
      const f0 = Math.min(...bankData.recs.map(r => r.date)), f1 = Math.max(...bankData.recs.map(r => r.date));
      const a0 = pd(a.dateFrom), a1 = pd(a.dateTo);
      if (a1 != null && a1 < f1) warns.push(`Tanggal akhir di Accurate (${esc(a.dateTo)}) lebih awal dari mutasi terakhir di file (${fd(f1)}). Jurnal setelah ${esc(a.dateTo)} tidak tampil, jadi mutasinya terbaca "hanya bank". Samakan tanggal akhirnya.`);
      if (a0 != null && a0 > f0 && !(cutTs() != null && cutTs() >= a0 - DAY)) warns.push(`Tanggal awal di Accurate (${esc(a.dateFrom)}) lebih lambat dari awal file (${fd(f0)}). Mundurkan tanggal awal (mis. awal tahun) agar jurnal lama yang belum cocok ikut tampil.`);
    }
    if (warns.length) body += warns.map(w => `<div class="note warn">${w}</div>`).join('');
    body += `<div class="row"><button id="ar-file">${bankData ? 'Ganti file mutasi' : 'Pilih file mutasi bank'}</button><button class="q" id="ar-reload">Baca ulang Accurate</button>${bankData && result ? '<button class="q" id="ar-old">Ambil tanda dari file lama</button>' : ''}</div>`;
    if (bankData && result) body += `<div class="row" style="align-items:center"><button id="ar-hist" ${busy ? 'disabled' : ''}>Baca yang sudah direkon dari Histori Bank</button>${histOn && hist ? `<small class="ok">✓ dipakai · dibaca ${jam(new Date(histOn.at).toISOString()).slice(11)}</small>` : ''}</div>`;
    if (!bankData) body += `<div class="note">Pilih file mutasi dari internet banking (KlikBCA Bisnis / BNIDirect), bukan laporan Accurate. Kalau sudah punya file bertanda (<b>… - REKON.xlsx</b>), pilih file itu untuk melanjutkan. File hanya dibaca di browser ini.</div>`;
  }
  if (result && !a.error) {
    const r = result, nS = r.saran.reduce((s, g) => s + g.k.length, 0), nP = r.pasti.length;
    body += `<div class="tiles"><div class="tile t-ok">Pasti<b>${nP}</b></div><div class="tile t-sr">Saran<b>${nS}</b></div><div class="tile t-b">Hanya bank<b>${r.bankOnly.length}</b></div><div class="tile">Hanya Accurate<b>${r.bookOnly.length}</b></div></div>
      <div class="note">Kartu hijau = pasangan pasti, bisa dicentang dari daftar di bawah (satu per satu). Kuning = saran: periksa, lalu klik sendiri di Accurate bila benar (baris mutasinya ikut ditandai). Merah = belum ada di bank, biarkan.</div>
      ${halted ? `<div class="note bad">${esc(halted)}</div>` : ''}
      ${infoNote && !busy ? `<div class="note ok">${esc(infoNote)}</div>` : ''}
      ${batch && batch.total ? `<div class="note"><b>Mencentang ${batch.done} dari ${batch.total}…</b> Jangan menutup atau mengganti tab. <button class="q" id="ar-stop" style="padding:1px 8px">Hentikan</button></div>` : ''}
      ${tandaBox()}
      ${r.bankOld.length ? `<div class="note">${r.bankOld.length} mutasi s.d. ${esc(getCut())} tidak punya pasangan di layar dan dianggap <b>sudah direkon sebelumnya</b>, jadi tidak dihitung.</div>`
        : (!getCut() && r.bankOnly.length > 30 ? `<div class="note warn">Banyak mutasi "hanya bank". Kalau tim sudah rekon mingguan, isi tanggal <b>Rekon mingguan terakhir s.d.</b> di atas.</div>` : '')}`;
    const item = (g, i, kind) => `<div class="it" data-go="${kind}:${i}"><small>${esc(g.why)}</small>
      ${g.b.map(bankLine).join('')}
      ${g.k.map(k => `<div class="rl"><span>Accurate ${fd(k.date)} · ${esc(k.ref || k.desc.slice(0, 40))}</span><span class="n">${fmt(k.amt)}</span></div>`).join('')}</div>`;
    const canTick = !busy && !halted && !a.reversed && !(a.pending != null && a.pending > a.recs.length);
    const nAll = r.pasti.filter(g => g.k.length === 1 && g.k[0].btn).length, totAll = r.pasti.reduce((s, g) => s + g.k[0].amt, 0);
    if (r.pasti.length) body += `<div><h4>Siap dicentang · pasti (${r.pasti.length})</h4>
      <div class="note">Klik <b>Centang</b>, lalu klik sekali lagi untuk yakin. Klik pertama di sesi ini memunculkan konfirmasi dari Accurate: pilih Ya/OK di sana.</div>
      ${BATCH && nAll > 1 ? `<div class="note" style="background:#e7f4ec"><label style="display:flex;gap:6px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="ar-ack" ${ackAll ? 'checked' : ''} ${canTick ? '' : 'disabled'}> <span>Saya sudah memeriksa daftar hijau di bawah dan kartu hijau di layar Accurate.</span></label>
        <div class="row" style="margin-top:6px"><button id="ar-tickall" ${canTick && ackAll ? '' : 'disabled style="opacity:.5"'}>Centang semua hijau (${nAll} · ${fmt(totAll)})</button></div>
        <small>Dicentang satu per satu secara berurutan dan berhenti di kartu pertama yang janggal.</small></div>` : ''}
      ${r.pasti.map((g, i) => { const k = g.k[0], live = canTick;
        return `<div class="it" data-go="p:${i}" title="Klik untuk menampilkan kartunya di Accurate"><small>${esc(g.why)} · klik untuk lihat kartu</small>
        ${g.b.map(bankLine).join('')}
        <div class="rl"><span>Accurate ${fd(k.date)} · ${esc(k.ref || k.desc.slice(0, 40))}</span><span class="n">${fmt(k.amt)}</span></div>
        <div class="row" style="justify-content:flex-end;margin-top:4px">${k.btn ? `<button data-tick="${i}" ${live ? '' : 'disabled'} style="${live ? '' : 'opacity:.5'}">${armed === i ? `Yakin centang ${esc(k.ref || '')} ${fmt(k.amt)}?` : (busy ? 'Menunggu Accurate…' : 'Centang di Accurate')}</button>` : '<small class="warn">Tombol Accurate tidak ditemukan untuk kartu ini</small>'}</div></div>`; }).join('')}</div>`;
    if (sessionLog.length) body += `<div><h4>Sudah dicentang sesi ini (${sessionLog.filter(e => !e.batal).length})</h4>${sessionLog.map(e => e.batal
        ? `<div class="rl" style="color:#8d5a0c"><span>↩ <s>${esc(e.noBukti)}</s> · dibatalkan di Accurate</span><span class="n"><s>${esc(e.nominal)}</s></span></div>`
        : `<div class="rl"><span>✓ ${esc(e.noBukti)} · ${esc(e.tanggal)}</span><span class="n">${esc(e.nominal)}</span></div>`).join('')}
      <div class="note" style="margin-top:6px">Salah centang? Buka Kas &amp; Bank → <b>Histori Bank</b>, cari no. bukti di atas, klik tanda ✓ di kolom # untuk membatalkan. Saat kembali ke sini, asisten mendeteksi pembatalannya sendiri.</div></div>`;
    if (hist && hist.maybe.length) body += `<div><h4>Kemungkinan sudah direkon (${hist.maybe.reduce((s, g) => s + g.b.length, 0)} baris): pastikan</h4>
      <div class="note">Jurnalnya sudah ✓ di Histori Bank, tapi pasangannya tidak bisa dipastikan sendiri. Kalau benar, klik <b>Benar</b>. Yang berubah hanya tanda di file mutasi.${hist.maybe.length > 1 ? ' <button class="q" id="ar-duga-all" style="padding:1px 8px">Semua benar</button>' : ''}</div>
      ${hist.maybe.map((g, i) => `<div class="it"><small>${esc(g.why)}</small>${g.b.map(bankLine).join('')}${g.k.map(k => `<div class="rl"><span>Accurate ✓ ${fd(k.date)} · ${esc(k.ref)} · ${esc(k.desc.slice(0, 40))}</span><span class="n">${fmt(k.amt)}</span></div>`).join('')}
        <div class="row" style="justify-content:flex-end;margin-top:4px"><button class="q" data-duga="${i}" style="padding:1px 8px">Benar, sudah direkon</button></div></div>`).join('')}</div>`;
    if (hist && hist.left.length) body += `<div><h4>Sudah ✓ di Accurate, tapi tidak ada di file mutasi (${hist.left.length}): periksa</h4>${hist.left.map(k => `<div class="rl"><span>${fd(k.date)} · ${esc(k.ref)} · ${esc(k.desc.slice(0, 40))}</span><span class="n">${fmt(k.amt)}</span></div>`).join('')}</div>`;
    if (r.saran.length) body += `<div><h4>Saran untuk dicek (${r.saran.length})</h4>${r.saran.map((g, i) => item(g, i, 's')).join('')}</div>`;
    if (r.bookOnly.length) body += `<div><h4>Belum ada di mutasi bank (${r.bookOnly.length}): biarkan</h4>${r.bookOnly.map((k, i) => `<div class="it" data-go="n:${i}" title="Klik untuk menampilkan kartunya di Accurate"><div class="rl"><span>Accurate ${fd(k.date)} · ${esc(k.ref || k.desc.slice(0, 40))}</span><span class="n">${fmt(k.amt)}</span></div></div>`).join('')}</div>`;
    if (r.bankOnly.length) body += `<div><h4>Hanya di mutasi bank (${r.bankOnly.length}): perlu jurnal di Accurate</h4>${r.bankOnly.map(b => `<div class="it">${bankLine(b)}<small>${b.prt ? 'Sisa transfer yang baru tercocok sebagian' : 'Usulan: ' + esc(guessCat(b))}</small>${tandaBtns(b)}</div>`).join('')}</div>`;
    const bk = bookBal();
    if (bankData.close != null && bk.v != null) {
      const lf = bk.hist ? hist.left : [], rg = r.ragu || [], adjB = bankData.close + sum(r.bookOnly) + sum(lf) + sum(rg), adjK = bk.v + sum(r.bankOnly) + (r.massRem || 0), diff = adjB - adjK;
      body += `<div><h4>Rekonsiliasi (dengan asumsi semua saran benar)</h4>
        <div class="rl"><span>Saldo bank (file)</span><span class="n">${fmt(bankData.close)}</span></div>
        <div class="rl"><span>+/− pos belum di bank (${r.bookOnly.length})</span><span class="n">${fmt(sum(r.bookOnly))}</span></div>
        ${lf.length ? `<div class="rl warn"><span>+/− sudah ✓ tapi mutasinya tidak ketemu (${lf.length})</span><span class="n">${fmt(sum(lf))}</span></div>` : ''}
        ${rg.length ? `<div class="rl warn"><span>+/− kartu bernominal kembar yang barisnya masih diragukan (${rg.length})</span><span class="n">${fmt(sum(rg))}</span></div>` : ''}
        <div class="rl t"><span>Bank disesuaikan</span><span class="n">${fmt(adjB)}</span></div>
        <div class="rl"><span>Saldo buku (${bk.src})</span><span class="n">${fmt(bk.v)}</span></div>
        <div class="rl"><span>+/− pos hanya di bank (${r.bankOnly.length})</span><span class="n">${fmt(sum(r.bankOnly))}</span></div>
        ${r.massRem ? `<div class="rl"><span>+/− sisa transfer massal belum terlihat jurnalnya</span><span class="n">${fmt(r.massRem)}</span></div>` : ''}
        <div class="rl t"><span>Buku disesuaikan</span><span class="n">${fmt(adjK)}</span></div>
        <div class="rl t"><span>Selisih</span><span class="n ${diff === 0 ? (lf.length + rg.length ? 'warn' : 'ok') : 'bad'}">${diff === 0 ? (lf.length + rg.length ? '0,00 · periksa dulu pos berwarna kuning di atas' : 'Seimbang · 0,00') : fmt(diff)}</span></div>
        ${bk.hist && a.saldo != null && a.saldo !== bk.v ? `<div class="note">Saldo di layar Accurate ${fmt(a.saldo)} berbeda ${fmt(a.saldo - bk.v)} karena ikut memuat jurnal setelah tanggal akhir periode. Yang dipakai di sini saldo Histori Bank.</div>` : ''}
        ${diff === 0 ? '' : `<div class="note">${bk.hist ? '' : 'Saldo di layar Accurate bisa memuat jurnal setelah tanggal akhir periode; klik <b>Baca yang sudah direkon dari Histori Bank</b> supaya saldonya pas per tanggal akhir. '}Selisih biasanya berarti: file mutasi memuat hari yang sudah direkon sebelumnya (jurnalnya sudah dicentang sehingga tidak tampil di layar), tanggal akhir di Accurate berbeda dengan tanggal akhir file, atau tanggal awal di Accurate kurang mundur sehingga pos lama tidak tampil.</div>`}</div>`;
    }
    body += `<div class="row"><button class="q" id="ar-export">Unduh kertas kerja (CSV)</button><button class="q" id="ar-copy">Salin hasil untuk Claude</button></div>`;
  }
  p.innerHTML = `<div class="h"><b>Asisten Rekon <small style="font-weight:400;opacity:.8">v${VERSION}</small></b><span>${BATCH ? 'BETA · centang semua' : 'centang satu per satu'}</span><button class="q" id="ar-close" style="padding:2px 8px">×</button></div><div class="b">${body}</div>`;
  const on = (id, fn) => { const e = p.querySelector('#' + id); if (e) e.onclick = fn; };
  on('ar-close', () => { clearMarks(); p.remove(); });
  on('ar-reload', () => { halted = ''; run(); });
  on('ar-save', saveMarked);
  on('ar-old', () => chooseFiles(true, takeMarks));
  on('ar-forget', () => { if (!confirm('Hapus semua tanda rekon untuk baris di file ini?\n\nCentang di Accurate TIDAK berubah, tapi baris yang sudah direkon akan terbaca "belum" lagi.')) return; const m = readTanda(); bankData.recs.forEach(b => { delete m[b.sig]; }); writeTanda(m); histOn = null; infoNote = ''; dirty++; run(); });
  on('ar-hist', useHist);
  on('ar-duga-all', () => { const l = hist.maybe, n = l.reduce((s, g) => s + g.b.length, 0); if (confirm(`Tandai ${n} baris ini SUDAH DIREKON?\n\nJurnal pasangannya sudah ✓ di Accurate. Yang berubah hanya tanda di file mutasi; di Accurate tidak ada yang diklik.`)) confirmHist(l); });
  p.querySelectorAll('[data-duga]').forEach(el => el.onclick = ev => { ev.stopPropagation(); const g = hist && hist.maybe[+el.dataset.duga]; if (g) confirmHist([g]); });
  p.querySelectorAll('[data-tanda]').forEach(el => el.onclick = ev => {
    ev.stopPropagation();
    const b = bankData.recs.find(x => x.row === +el.dataset.row), kind = el.dataset.tanda; if (!b) return;
    let note = '';
    if (kind !== 'off') { note = prompt(kind === 'man' ? 'Tandai SUDAH DIREKON: jurnalnya sudah dicentang di Accurate.\nNo. bukti atau catatan (boleh kosong):' : 'Tandai SUDAH DIPERIKSA (belum dicentang di Accurate).\nCatatan (boleh kosong):', ''); if (note === null) return; }
    setManual(b.sig, kind, note.trim().slice(0, 200));
  });
  on('ar-file', pickFile);
  on('ar-copy', copyResult);
  on('ar-export', exportCsv);
  on('ar-loadall', loadAll);
  on('ar-stop', () => { stopBatch = true; });
  on('ar-tickall', () => { if (ackAll) { ackAll = false; infoNote = ''; tickAll(); } });
  const ack = p.querySelector('#ar-ack'); if (ack) ack.onchange = () => { ackAll = ack.checked; render(); };
  p.querySelectorAll('[data-tick]').forEach(el => el.onclick = ev => {
    ev.stopPropagation();
    const i = +el.dataset.tick;
    if (armed !== i) { armed = i; clearTimeout(armTimer); armTimer = setTimeout(() => { armed = -1; render(); }, 5000); render(); goTo(result.pasti[i] && result.pasti[i].k[0]); return; }
    armed = -1; clearTimeout(armTimer); tickCard(i);
  });
  const cutIn = p.querySelector('#ar-cut'); if (cutIn) cutIn.onchange = () => { setCut(cutIn.value); run(); };
  p.querySelectorAll('[data-go]').forEach(el => el.onclick = () => {
    const [kind, i] = el.dataset.go.split(':');
    const k = kind === 's' ? (result.saran[+i] || {k:[]}).k[0] : kind === 'p' ? (result.pasti[+i] || {k:[]}).k[0] : result.bookOnly[+i];
    goTo(k);
  });
}
function chooseFiles(multi, fn){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.csv,.txt,.xlsx,.xls'; inp.multiple = !!multi;
  inp.onchange = () => { if (inp.files.length) fn([...inp.files]); };
  inp.click();
}
async function readRows(f){
  if (/\.(csv|txt)$/i.test(f.name)) return {rows:parseCSV(await f.text()), hint:''};
  if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    // Dikunci ke isi file yang sudah diperiksa: kalau file di CDN berubah, browser menolak menjalankannya.
    s.integrity = 'sha512-r22gChDnGvBylk90+2e/ycr3RVrDi8DIOkIGNhJlKfuyQM4tIRAI062MaV8sfjQKYVGjOBaZBOA87z+IhZE9DA=='; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => no(new Error('Pembaca Excel tidak bisa dimuat di halaman ini. Simpan file sebagai CSV lalu coba lagi.')); document.head.appendChild(s); });
  const wb = XLSX.read(await f.arrayBuffer(), {type:'array', cellDates:true});
  // Sebagian unduhan (mis. mutasi bulanan KlikBCA) hanya menulis no. rekening di nama sheet atau nama file.
  const rk = wb.Sheets.Ringkasan, txt = wb.SheetNames.concat(rk && rk.B2 ? String(rk.B2.v) : []);
  const no = txt.flatMap(s => s.match(/\d{8,16}/g) || []).find(x => !/^20\d{6}$/.test(x)) || '';
  return {rows:XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, raw:true, defval:'', blankrows:true}), hint:no};
}
async function readMutasi(f){
  const raw = await readRows(f), {rows, marks} = splitMarks(raw.rows);
  const a = readAccurate(), y = a.dateTo ? +a.dateTo.slice(6) : new Date().getFullYear();
  const pb = parseBank(rows, y);
  if (/no\.? ?bukti|nama perkiraan|kode #|tipe transaksi|no\.? ?sumber/i.test(pb.header))
    throw new Error('File ini adalah laporan dari Accurate (Histori Buku Besar), bukan mutasi bank. Sisi Accurate sudah dibaca langsung dari layar. Pilih file mutasi yang diunduh dari KlikBCA Bisnis / BNIDirect.');
  if (!pb.recs.length) throw new Error('Tidak ada transaksi terbaca. Judul kolom yang terbaca: ' + pb.header);
  if (!pb.acctNo) pb.acctNo = raw.hint || (f.name.match(/\d{8,16}/) || [''])[0];
  pb.acctNo = nz(pb.acctNo);
  signBank(pb.recs);
  return {...pb, rows, marks, name:f.name, sigSet:new Set(pb.recs.map(b => b.sig))};
}
function pickFile(){
  if (dirty && bankData && result && !saveHandle && !confirm('Tanda di file mutasi yang sekarang belum disimpan ke Excel. Tetap ganti file?\n\n(Tandanya masih diingat browser ini, tapi belum ada di file.)')) return;
  chooseFiles(false, async ([f]) => {
    try {
      const d = await readMutasi(f);
      clearTimeout(saveTimer); await saving;
      bankData = d; histOn = null; needAdopt = true; saveHandle = null; savedAt = savedName = saveErr = infoNote = ''; dirty = 0;
      run();
    } catch (e) { alert('Asisten Rekon: ' + e.message); }
  });
}
// Rekon bulanan: mutasi sebulan penuh + tanda dari file-file mingguan yang sudah dikerjakan.
async function takeMarks(files){
  const out = [], peta = () => JSON.stringify(statusList().map(x => [x.st, x.no])), hit = () => statusList().filter(x => x.st === 'done' || x.st === 'part' || x.st === 'cek').length, p0 = peta(), n0 = hit();
  for (const f of files) {
    try {
      const d = await readMutasi(f), mine = nz(acctDigits(acc && acc.acct));
      if (!d.marks) { out.push(`${f.name}: tidak ada kolom REKON di file ini (bukan file bertanda).`); continue; }
      if (d.acctNo && mine && d.acctNo !== mine) { out.push(`${f.name}: rekening ${d.acctNo}, berbeda dengan Accurate (${mine}). Dilewati.`); continue; }
      const k = d.recs.filter(b => d.marks[b.row] && markFromFile(d.marks[b.row], b.amt)).length; harvest(d.recs, d.marks); out.push(`${f.name}: ${k} baris bertanda dibaca.`);
    } catch (e) { out.push(`${f.name}: ${e.message}`); }
  }
  infoNote = ''; needAdopt = true; run();
  if (peta() !== p0) { dirty++; autosave(); render(); }
  alert('Asisten Rekon\n\n' + out.join('\n') + `\n\nBaris bertanda di ${bankData.name}: ${n0} → ${hit()}.` + (infoNote ? '\n' + infoNote : ''));
}
// Kertas kerja untuk arsip/atasan/auditor: semua pasangan, pos rekonsiliasi, ringkasan saldo, dan
// riwayat centang lewat asisten untuk rekening ini. Dibuat di browser, langsung diunduh.
function exportCsv(){
  if (!result || !acc || !bankData) return;
  const r = result, ac = acc, rows = [];
  const num = c => c == null ? '' : (c / 100).toFixed(2);
  // Format tahun-bulan-hari: dibaca benar oleh Excel di setelan Indonesia maupun Amerika.
  const dt = t => new Date(t).toISOString().slice(0, 10);
  rows.push([`Kertas kerja rekonsiliasi bank · Asisten Rekon v${VERSION}`]);
  rows.push(['Rekening', ac.acct]); rows.push(['Periode di Accurate', `${ac.dateFrom} s/d ${ac.dateTo}`]);
  rows.push(['File mutasi', bankData.name]); rows.push(['Rekon mingguan terakhir s.d.', getCut() || '-']); rows.push(['Dibuat', new Date().toLocaleString('id-ID')]);
  rows.push([]);
  rows.push(['Status', 'Alasan', 'Tanggal jurnal', 'No. bukti', 'Keterangan jurnal', 'Nominal jurnal', 'Tanggal bank', 'Keterangan / berita bank', 'Nominal bank']);
  const grp = (status, g) => { const n = Math.max(g.k.length, g.b.length); for (let i = 0; i < n; i++) { const k = g.k[i], b = g.b[i];
    rows.push([i ? '' : status, i ? '' : g.why, k ? dt(k.date) : '', k ? k.ref : '', k ? k.desc : '', k ? num(k.amt) : '', b ? dt(b.date) : '', b ? b.desc : '', b ? num(b.amt) : '']); } };
  r.pasti.forEach(g => grp('PASTI', g));
  r.saran.forEach(g => grp('SARAN - PERLU DICEK', g));
  if (hist) { hist.maybe.forEach(g => grp('KEMUNGKINAN SUDAH DIREKON - PERLU DICEK', g)); hist.left.forEach(k => rows.push(['SUDAH CENTANG TAPI TIDAK ADA DI FILE', 'Jurnal sudah ✓ di Histori Bank, mutasinya tidak ketemu', dt(k.date), k.ref, k.desc, num(k.amt), '', '', ''])); }
  r.bookOnly.forEach(k => rows.push(['BELUM DI BANK', 'Jurnal belum ada di mutasi bank', dt(k.date), k.ref, k.desc, num(k.amt), '', '', '']));
  r.bankOnly.forEach(b => rows.push(['HANYA DI BANK', 'Usulan: ' + guessCat(b), '', '', '', '', dt(b.date), b.desc, num(b.amt)]));
  const bk = bookBal();
  if (bankData.close != null && bk.v != null) {
    const lf = bk.hist ? hist.left : [], rg = r.ragu || [], adjB = bankData.close + sum(r.bookOnly) + sum(lf) + sum(rg), adjK = bk.v + sum(r.bankOnly) + (r.massRem || 0);
    rows.push([]); rows.push(['Rekonsiliasi (dengan asumsi semua saran benar)']);
    rows.push(['Saldo bank (file)', num(bankData.close)]); rows.push(['+/- pos belum di bank', num(sum(r.bookOnly))]); if (lf.length) rows.push(['+/- sudah centang tapi mutasinya tidak ketemu', num(sum(lf))]); if (rg.length) rows.push(['+/- kartu bernominal kembar yang barisnya masih diragukan', num(sum(rg))]); rows.push(['Bank disesuaikan', num(adjB)]);
    rows.push([`Saldo buku (${bk.src})`, num(bk.v)]); rows.push(['+/- pos hanya di bank', num(sum(r.bankOnly))]);
    if (r.massRem) rows.push(['+/- sisa transfer massal belum terlihat jurnalnya', num(r.massRem)]);
    rows.push(['Buku disesuaikan', num(adjK)]);
    rows.push(['Selisih', num(adjB - adjK)]);
  }
  rows.push([]); rows.push(['Riwayat centang lewat asisten untuk rekening ini (tersimpan di browser ini)']);
  rows.push(['Waktu', 'No. bukti', 'Tanggal', 'Nominal', 'Keterangan', 'Pasangan mutasi bank', 'Catatan']);
  readLog().filter(e => e.rekening === ac.acct).forEach(e => rows.push([e.waktu, e.noBukti, e.tanggal, e.nominal, e.keterangan, e.mutasiBank, e.catatan || '']));
  const cell = c => { const s = String(c ?? ''); return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = '﻿' + rows.map(x => x.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url; link.download = `Rekon ${(ac.acct.match(/\d{6,}/) || ['bank'])[0]} ${ac.dateFrom.replace(/\//g, '-')} sd ${ac.dateTo.replace(/\//g, '-')}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function copyResult(){
  const r = result, a = acc, L = [];
  L.push(`ASISTEN REKON v${VERSION} · ${a.acct} · ${a.dateFrom}-${a.dateTo} · file ${bankData.name}`);
  { const c = {}; statusList().forEach(x => { c[x.st] = (c[x.st] || 0) + 1; }); L.push('Tanda file: ' + Object.keys(c).map(k => `${STAT[k]} ${c[k]}`).join(' · ')); }
  if (sessionLog.length) { L.push('--- SUDAH DICENTANG SESI INI'); sessionLog.forEach(e => L.push(`  ${e.batal ? '[DIBATALKAN] ' : ''}${e.noBukti} ${e.tanggal} ${e.nominal} <- ${e.mutasiBank}`)); }
  if (halted) L.push('--- BERHENTI: ' + halted);
  L.push(`Kartu ${a.recs.length}/${a.pending} · saldo buku ${fmt(a.saldo)}${bookBal().hist ? ` (${bookBal().src}: ${fmt(bookBal().v)})` : ''} · saldo bank ${fmt(bankData.open)} -> ${fmt(bankData.close)} · no rek file ${bankData.acctNo}`);
  L.push(`PASTI ${r.pasti.length} · SARAN ${r.saran.length} · HANYA BANK ${r.bankOnly.length} · HANYA ACCURATE ${r.bookOnly.length} · SUDAH DIREKON SEBELUMNYA ${r.bankOld.length} (s.d. ${getCut() || '-'})`);
  const g = x => x.b.map(b => `  B ${fd(b.date)} ${fmt(b.amt)} ${b.desc.slice(0, 60)} | berita: ${berita(b.desc).slice(0, 60)}`).concat(x.k.map(k => `  A ${fd(k.date)} ${fmt(k.amt)} ${k.ref} ${k.desc.slice(0, 50)}`)).join('\n');
  if (hist) { L.push(`--- HISTORI BANK ${histOn.from}-${histOn.to} · ✓ ${hist.total} · perlu dicek ${hist.maybe.length} · tidak ada di file ${hist.left.length}`); hist.maybe.forEach(x => L.push('* ' + x.why + '\n' + g(x))); hist.left.forEach(k => L.push(`  ✓ ${fd(k.date)} ${fmt(k.amt)} ${k.ref} ${k.desc.slice(0, 50)}`)); }
  L.push('--- SARAN'); r.saran.forEach(x => L.push('* ' + x.why + '\n' + g(x)));
  L.push('--- HANYA BANK'); r.bankOnly.forEach(b => L.push(`  ${fd(b.date)} ${fmt(b.amt)} ${b.desc.slice(0, 60)}`));
  L.push('--- HANYA ACCURATE'); r.bookOnly.forEach(k => L.push(`  ${fd(k.date)} ${fmt(k.amt)} ${k.ref} ${k.desc.slice(0, 50)}`));
  L.push('--- PASTI (contoh 10)'); r.pasti.slice(0, 10).forEach(x => L.push(g(x)));
  const t = L.join('\n');
  (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => alert('Hasil tersalin. Tempel (Cmd + V) di chat Claude.'), () => { if (typeof copy === 'function') { copy(t); alert('Hasil tersalin.'); } else prompt('Salin teks ini:', t); });
}

window.__ASISTEN_REKON__ = {matchHist, parseCSV, parseBank, classify, parseAmount, parseDate};
if (typeof document === 'undefined' || !document.body) return;

// Tombol "Asisten Rekon" hanya tampil saat halaman Rekonsiliasi Bank terlihat. Saat akun atau tanggal
// di layar diganti (daftar kartu berubah), panel membaca ulang dan mencocokkan ulang sendiri.
let watched = null, mo = null, deb = null;
function tick(){
  // Selagi Histori Bank terlihat, isinya diingat (hanya di memori tab ini) supaya bisa dipakai di Rekonsiliasi Bank.
  snapHist(true);
  const root = visibleRoot();
  const panel = document.getElementById('ar-panel');
  let btn = document.getElementById('ar-launch');
  if (!root) { if (btn) btn.remove(); if (panel) panel.style.display = 'none'; return; }
  css();
  if (panel) panel.style.display = '';
  else if (!btn) {
    btn = document.createElement('button'); btn.id = 'ar-launch'; btn.type = 'button'; btn.textContent = 'Asisten Rekon';
    btn.onclick = () => { btn.remove(); if (bankData) run(); else { acc = readAccurate(); render(); } };
    document.body.appendChild(btn);
  }
  if (root !== watched) {
    if (mo) mo.disconnect();
    watched = root;
    mo = new MutationObserver(() => {
      clearTimeout(deb);
      deb = setTimeout(() => { if (!busy && document.getElementById('ar-panel')) { if (bankData) run(); else { acc = readAccurate(); render(); } } }, 900);
    });
    mo.observe(root, {childList:true, subtree:true});
  }
}
window.__AR_ON__ = true;
// Hanya mendengarkan klik pengguna pada "Ada di Rekening Koran"; klik dari asisten sendiri diabaikan (busy).
document.addEventListener('click', ev => { const b = ev.target && ev.target.closest && ev.target.closest('button[name="btnAddStatement"]'); if (b && !busy) watchManual(b); }, true);
setInterval(tick, 1500);
tick();
{ const b1 = document.getElementById('ar-launch'); if (b1) b1.click(); else alert('Asisten Rekon aktif. Buka Kas & Bank > Rekonsiliasi Bank, tombolnya muncul di kanan bawah.'); }
})();
