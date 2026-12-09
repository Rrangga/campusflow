#!/usr/bin/env node
// Hasilkan ikon PWA dari public/icons/icon.svg. Jalankan: npm run icons (hasil PNG di-commit).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svg = await readFile(`${dir}icon.svg`, 'utf8');

const STAR =
  'M256 92c12 104 60 152 164 164-104 12-152 60-164 164-12-104-60-152-164-164 104-12 152-60 164-164z';
const GRADIENT =
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2767ed"/><stop offset="1" stop-color="#73a2ff"/></linearGradient></defs>';

/** Latar penuh (tanpa sudut transparan) dengan bintang diskalakan ke area aman. */
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${GRADIENT}<rect width="512" height="512" fill="url(#g)"/><path fill="#fff" transform="translate(256 256) scale(${scale}) translate(-256 -256)" d="${STAR}"/></svg>`;

/** Monokrom: bintang putih di atas transparan (Android memakai kanal alfa untuk badge). */
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="#fff" transform="translate(256 256) scale(1.15) translate(-256 -256)" d="${STAR}"/></svg>`;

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
