import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { escapeHtml } from '../../lib/html.js';

interface LegalPage {
  path: string;
  title: string;
  intro: string;
  sections: Array<[heading: string, items: string[]]>;
}

const UPDATED = '12 Desember 2026';

const PAGES: LegalPage[] = [
  {
    path: '/privasi',
    title: 'Kebijakan Privasi',
    intro: 'Ringkasan data yang disimpan CampusFlow, untuk apa, dan cara menghapusnya.',
    sections: [
      [
        'Data yang kami simpan',
        [
          'Akun: nama, email, dan NIM (opsional, hanya diperlukan untuk membuat atau bergabung ke kelas). Password disimpan dalam bentuk hash, bukan teks asli.',
          'Profil opsional: universitas, fakultas, program studi, semester, dan kelas.',
          'Isi yang kamu buat: tugas, jadwal, agenda, info kelas, laporan kehadiran dosen, dan jawaban formulir yang kamu setujui.',
          'Percakapan dengan Asisten AI, sampai kamu menghapusnya.',
          'Data teknis seperlunya: sesi login, jenis browser, dan alamat langganan notifikasi perangkatmu.',
        ],
      ],
      [
        'Masuk dengan Google',
        [
          'Kami hanya meminta nama dan alamat email dari akun Google untuk membuat dan mengenali akunmu.',
          'Kami tidak menyimpan token Google dan tidak bisa membuka Gmail, Drive, atau data Google lainnya.',
        ],
      ],
      [
        'Asisten AI',
        [
          'Pertanyaanmu diproses oleh Anthropic lewat API beserta konteks akademik seperlunya: judul tugas, mata kuliah, deadline, dan instruksi tugas.',
          'Nama, NIM, dan email akunmu tidak kami kirimkan. Jangan menulis data pribadi di dalam chat.',
        ],
      ],
      [
        'Siapa yang bisa melihat',
        [
          'Tugas, jadwal, dan agenda pribadi hanya terlihat olehmu.',
          'Di dalam kelas, sesama anggota melihat namamu. NIM hanya terlihat oleh kosma kelas itu.',
          'PJ mata kuliah hanya melihat jumlah tugas yang selesai, bukan status per nama.',
          'Data tidak dijual dan tidak dipakai untuk iklan.',
        ],
      ],
      [
        'Menghapus data',
        [
          'Buka Profil, lalu Hapus akun. Akun beserta tugas, jadwal, agenda, percakapan AI, dan jawaban formulirmu dihapus permanen.',
          'Posting yang kamu buat di kelas tetap ada tanpa namamu, karena dipakai anggota lain.',
        ],
      ],
    ],
  },
  {
    path: '/ketentuan',
    title: 'Ketentuan Penggunaan',
    intro: 'Aturan singkat supaya CampusFlow tetap berguna dan aman untuk semua.',
    sections: [
      [
        'Akunmu',
        [
          'Pakai data yang benar dan jaga kerahasiaan passwordmu.',
          'Satu akun untuk satu orang. Jangan memakai identitas orang lain.',
        ],
      ],
      [
        'Di dalam kelas',
        [
          'Kosma mengelola kelas dan anggotanya. PJ mengelola info dan penugasan mata kuliahnya.',
          'Posting dan laporan kehadiran dosen dibuat oleh mahasiswa. Keduanya bukan pengumuman resmi kampus.',
          'Dilarang mengunggah konten yang melanggar hukum, menyerang orang lain, atau membocorkan data pribadi.',
        ],
      ],
      [
        'Asisten AI',
        [
          'Jawaban AI bisa keliru. Cek ulang hal penting ke dosen, slide, atau buku.',
          'Asisten dibuat untuk membantu belajar, bukan mengerjakan tugas untuk dikumpulkan. Ikuti aturan integritas akademik kampusmu.',
        ],
      ],
      [
        'Layanan',
        [
          'CampusFlow disediakan apa adanya. Pengingat bisa terlambat atau gagal terkirim, jadi tetap cek deadline di sumber resminya.',
          'Akun atau kelas yang disalahgunakan dapat dinonaktifkan.',
        ],
      ],
    ],
  },
];

function render(page: LegalPage, env: Env, assetPrefix: string): string {
  const sections = page.sections
    .map(
      ([heading, items]) =>
        `<section><h2>${escapeHtml(heading)}</h2><ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul></section>`,
    )
    .join('');
  const mail = escapeHtml(env.SUPPORT_EMAIL);
  const contact = env.SUPPORT_EMAIL
    ? `<section><h2>Kontak</h2><p>Pertanyaan atau permintaan soal datamu: <a class="link" href="mailto:${mail}">${mail}</a></p></section>`
    : '';
  const links = PAGES.map(
    (p) =>
      `<a class="link" href="${p.path}"${p === page ? ' aria-current="page"' : ''}>${escapeHtml(p.title)}</a>`,
  ).join(' · ');
  const css = ['tokens', 'base', 'components', 'layout', 'pages']
    .map((f) => `<link rel="stylesheet" href="${assetPrefix}/css/${f}.css">`)
    .join('');
  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(page.title)} — CampusFlow</title><meta name="description" content="${escapeHtml(page.intro)}">
<script src="${assetPrefix}/js/theme-init.js"></script><link rel="icon" href="/icons/icon.svg" type="image/svg+xml">${css}</head>
<body><main class="legal"><a class="link" href="/">CampusFlow</a><h1>${escapeHtml(page.title)}</h1><p class="text-2">${escapeHtml(page.intro)}</p><p class="small text-2">Diperbarui ${UPDATED}</p>${sections}${contact}<p class="small">${links}</p></main></body></html>`;
}

/** Halaman statis publik; juga diperlukan layar persetujuan Google. */
export function legalRouter(env: Env, assetPrefix = ''): Router {
  const router = Router();
  for (const page of PAGES) {
    const html = render(page, env, assetPrefix);
    router.get(page.path, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(html);
    });
  }
  return router;
}
