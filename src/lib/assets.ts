import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Cloudflare mengganti `no-cache` pada .js/.css menjadi max-age 4 jam, sehingga setelah deploy
 * browser bisa memakai HTML baru dengan JS/CSS lama. Karena itu index.html menunjuk aset lewat
 * prefix `/v-<hash isi public>/`. Import relatif antar-modul JS otomatis mewarisi prefix itu.
 */
export function assetVersion(publicDir: string): string {
  const hash = createHash('sha256');
  const files = readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name))
    .sort();
  for (const file of files) hash.update(path.relative(publicDir, file)).update(readFileSync(file));
  return hash.digest('hex').slice(0, 12);
}

export const renderIndex = (publicDir: string, version: string): string =>
  readFileSync(path.join(publicDir, 'index.html'), 'utf8')
    // Sprite punya ?v= sendiri dan dipakai bersama modul JS, jadi dibiarkan.
    .replace(/(href|src)="\/(css|js|icons|manifest)(?!\/sprite)/g, `$1="/v-${version}/$2`);
