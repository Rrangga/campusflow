import { estimateInput, estimateTokens, ProviderError, type ChatProvider } from './types.js';

const ANSWER = `Ini jawaban contoh dari stub pengembangan, bukan dari model AI.

1. **Pahami dulu** apa yang diminta soal.
2. Pecah menjadi langkah kecil, misalnya \`SELECT\` lalu \`JOIN\`.

\`\`\`sql
SELECT m.nama, COUNT(*) AS jumlah_pinjam
FROM mahasiswa m JOIN peminjaman p ON p.mahasiswa_id = m.id
GROUP BY m.nama;
\`\`\`

Langkah berikutnya: coba tulis versimu sendiri, lalu tempel di sini untuk dicek.`;

/** Hanya untuk dev lokal tanpa kunci, agar layar chat bisa dicoba. */
export const stubProvider: ChatProvider = {
  async stream(req, onText) {
    for (const piece of ANSWER.match(/[\s\S]{1,12}/g) ?? []) {
      await new Promise((r) => setTimeout(r, 25));
      if (req.signal.aborted) throw new ProviderError('aborted', 'dibatalkan');
      onText(piece);
    }
    return { inputTokens: estimateInput(req), outputTokens: estimateTokens(ANSWER), stopReason: 'end' };
  },
};
