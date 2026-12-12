import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Frontend berjalan tanpa build step, jadi impor yang salah baru ketahuan di browser.
 * Tes ini mencocokkan setiap impor bernama dengan ekspor file tujuannya.
 */
const ROOT = resolve('public/js');
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.js'))
  .map((f) => resolve(ROOT, f));

const names = (list: string, pick: 0 | 1) =>
  list
    .split(',')
    .map((part) => part.trim().split(/\s+as\s+/))
    .filter((part) => part[0])
    .map((part) => part[pick] ?? part[0]!);

function exportsOf(file: string): Set<string> {
  const src = readFileSync(file, 'utf8');
  const found = [...src.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+)/gm)].map(
    (m) => m[1]!,
  );
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) found.push(...names(m[1]!, 1));
  return new Set(found);
}

describe('impor modul frontend', () => {
  it('setiap impor relatif menunjuk file dan ekspor yang ada', () => {
    const broken: string[] = [];
    let checked = 0;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const where = file.slice(ROOT.length + 1);
      for (const m of src.matchAll(/^(?:import|export)\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/gm)) {
        const target = resolve(dirname(file), m[2]!);
        if (!existsSync(target)) {
          broken.push(`${where}: ${m[2]} tidak ada`);
          continue;
        }
        const available = exportsOf(target);
        for (const name of names(m[1]!, 0)) {
          checked++;
          if (!available.has(name)) broken.push(`${where}: ${name} tidak diekspor ${m[2]}`);
        }
      }
      for (const m of src.matchAll(/import\(\s*'(\.[^']+)'\s*\)/g)) {
        if (!existsSync(resolve(dirname(file), m[1]!))) broken.push(`${where}: ${m[1]} tidak ada`);
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(broken).toEqual([]);
  });
});
