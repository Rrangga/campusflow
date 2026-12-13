#!/usr/bin/env node
// Hasilkan ikon PWA dari logo-buatan.jpeg (jika ada di root atau public/icons/) atau public/icons/icon.svg.
// Jalankan: npm run icons (hasil PNG di-commit).
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const customPath = [`${root}logo-buatan.jpeg`, `${dir}logo-buatan.jpeg`].find((p) => existsSync(p));
const svg = await readFile(`${dir}icon.svg`, 'utf8');

const STAR =
  'M256 92c12 104 60 152 164 164-104 12-152 60-164 164-12-104-60-152-164-164 104-12 152-60 164-164z';
const BG = '#5A1C27';
const STAR_FILL = '#FBF7F1';

/** Latar penuh (tanpa sudut transparan) dengan bintang diskalakan ke area aman. */
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${BG}"/><path fill="${STAR_FILL}" transform="translate(256 256) scale(${scale}) translate(-256 -256)" d="${STAR}"/></svg>`;

/** Monokrom: bintang putih di atas transparan (Android memakai kanal alfa untuk badge). */
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="#fff" transform="translate(256 256) scale(1.15) translate(-256 -256)" d="${STAR}"/></svg>`;

if (customPath) {
  console.log(`Memakai logo kustom: ${customPath}`);
  const customBuf = await readFile(customPath);
  for (const [name, size] of [
    ['icon-192.png', 192],
    ['icon-512.png', 512],
    ['maskable-512.png', 512],
    ['apple-touch-icon.png', 180],
    ['favicon-32.png', 32],
  ]) {
    const info = await sharp(customBuf)
      .resize(size, size, { fit: 'cover' })
      .png({ compressionLevel: 9 })
      .toFile(`${dir}${name}`);
    console.log(`${name}: ${info.width}x${info.height}, ${info.size} B`);
  }
  const bInfo = await sharp(Buffer.from(badge), { density: 300 })
    .resize(72, 72)
    .png({ compressionLevel: 9 })
    .toFile(`${dir}badge-72.png`);
  console.log(`badge-72.png: ${bInfo.width}x${bInfo.height}, ${bInfo.size} B`);
} else {
  const outputs = [
    ['icon-192.png', svg, 192],
    ['icon-512.png', svg, 512],
    ['maskable-512.png', fullBleed(0.62), 512],
    ['apple-touch-icon.png', fullBleed(0.8), 180],
    ['badge-72.png', badge, 72],
    ['favicon-32.png', svg, 32],
  ];
  for (const [name, source, size] of outputs) {
    const info = await sharp(Buffer.from(source), { density: 300 })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toFile(`${dir}${name}`);
    console.log(`${name}: ${info.width}x${info.height}, ${info.size} B`);
  }
}
