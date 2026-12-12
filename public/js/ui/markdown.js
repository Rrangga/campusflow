/**
 * Markdown sederhana untuk jawaban asisten: paragraf, judul, daftar, tabel, blok kode, kode, tebal.
 * Seluruh teks di-escape lebih dulu; tautan sengaja tetap teks biasa (alamat dari AI belum tentu benar).
 */
import { esc } from '../utils.js';

const inline = (s) =>
  esc(s)
    .split(/(`[^`]+`)/)
    .map((part) =>
      /^`[^`]+`$/.test(part)
        ? `<code>${part.slice(1, -1)}</code>`
        : part.replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>'),
    )
    .join('');

const ITEM = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/;
const cells = (row) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => inline(c.trim()));

export function markdown(src) {
  const lines = src.replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null; // 'ul' | 'ol'
  const endPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const endList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const end = () => {
    endPara();
    endList();
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      end();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre tabindex="0"><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      end();
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      const tr = (cols, tag) => `<tr>${cols.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
      out.push(
        `<div class="md-table" tabindex="0"><table><thead>${tr(head, 'th')}</thead><tbody>${rows.map((r) => tr(r, 'td')).join('')}</tbody></table></div>`,
      );
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      endPara();
      const kind = /\d/.test(item[2]) ? 'ol' : 'ul';
      const nested = item[1].length >= 2 && list;
      if (!nested && list !== kind) {
        endList();
        list = kind;
        out.push(kind === 'ol' ? `<ol start="${parseInt(item[2], 10)}">` : '<ul>');
      }
      out.push(`<li${nested && list !== kind ? ' class="sub"' : ''}>${inline(item[3])}</li>`);
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      end();
      out.push(`<p><strong>${inline(heading[1].replace(/\*\*/g, ''))}</strong></p>`);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line) || !line.trim()) endPara();
    else {
      const last = out.length - 1;
      if (list && /^\s{2,}/.test(line) && out[last].endsWith('</li>')) {
        out[last] = `${out[last].slice(0, -5)}<br>${inline(line.trim())}</li>`; // lanjutan butir daftar
        continue;
      }
      endList();
      para.push(line.trim());
    }
  }
  end();
  return out.join('');
}
