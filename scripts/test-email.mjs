#!/usr/bin/env node
// Uji SMTP tanpa menyentuh database atau data pengguna.
// Memakai pengaturan transport yang sama dengan src/lib/mailer.ts.
//
// Pemakaian:
//   node scripts/test-email.mjs --verify          # cek koneksi + login saja, tidak mengirim
//   node scripts/test-email.mjs tujuan@contoh.com # kirim email uji ke alamat itu
//
// Membaca SMTP_*, MAIL_FROM dari environment, atau dari .env bila belum diset.
// Kata sandi tidak pernah dicetak. Tidak butuh EMAIL_ENABLED=true.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTransport } from 'nodemailer';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dotenv = {};
const envFile = resolve(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m) dotenv[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}
const get = (k, d = '') => process.env[k] || dotenv[k] || d;

const host = get('SMTP_HOST');
const port = Number(get('SMTP_PORT', '587'));
const user = get('SMTP_USER');
const pass = get('SMTP_PASS');
const from = get('MAIL_FROM');
const arg = process.argv[2];

const fail = (msg) => {
  console.error(`GAGAL: ${msg}`);
  process.exit(1);
};

if (!arg) fail('beri alamat tujuan, atau --verify. Contoh: node scripts/test-email.mjs saya@gmail.com');
if (!host) fail('SMTP_HOST kosong di .env');
if (!from) fail('MAIL_FROM kosong di .env');
if (user && !pass) fail('SMTP_USER terisi tetapi SMTP_PASS kosong');

console.log('Konfigurasi terbaca:');
console.log(`  host   : ${host}`);
console.log(`  port   : ${port} (${port === 465 ? 'TLS langsung' : 'STARTTLS'})`);
console.log(`  user   : ${user || '(tanpa login)'}`);
console.log(`  pass   : ${pass ? `terisi (${pass.length} karakter)` : '(kosong)'}`);
console.log(`  from   : ${from}`);
if (get('EMAIL_ENABLED') !== 'true')
  console.log('  catatan: EMAIL_ENABLED belum true; aplikasi belum memakai email sampai diubah.');

// Sama dengan src/lib/mailer.ts
const transport = createTransport({
  host,
  port,
  secure: port === 465,
  requireTLS: Boolean(user),
  auth: user ? { user, pass } : undefined,
  connectionTimeout: 10_000,
  socketTimeout: 20_000,
});

try {
  await transport.verify();
  console.log('OK: koneksi dan login SMTP berhasil.');
  if (arg === '--verify') process.exit(0);
  const stamp = new Date().toISOString();
  const info = await transport.sendMail({
    from,
    to: arg,
    subject: `Uji email CampusFlow ${stamp}`,
    text: `Ini email uji dari CampusFlow.\nDikirim: ${stamp}\n\nJika kamu membacanya di kotak masuk (bukan spam), SMTP sudah benar.\nTidak ada data akun yang terlibat.\n`,
  });
  console.log(`OK: server menerima email (${info.response}).`);
  if (info.rejected?.length) fail(`ditolak untuk: ${info.rejected.join(', ')}`);
  console.log(
    `Sekarang cek inbox ${arg}. Periksa juga folder spam dan, di Gmail, "Show original" untuk melihat SPF/DKIM/DMARC = PASS.`,
  );
} catch (err) {
  const code = err?.code ? ` [${err.code}]` : '';
  fail(`${err?.message ?? err}${code}`);
}
