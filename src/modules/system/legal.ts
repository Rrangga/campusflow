import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { escapeHtml } from '../../lib/html.js';
import { aiConfig, providerName } from '../ai/config.js';

interface LegalPage {
  path: string;
  title: string;
  intro: string;
  sections: Array<[heading: string, items: string[]]>;
}

const UPDATED = '13 Desember 2026';

/** Penyedia AI yang benar-benar aktif di server ini, dibaca dari konfigurasi. */
function aiDisclosure(env: Env): string[] {
  const { fast, deep } = aiConfig(env);
  const modes = [
    ['Cepat', fast],
    ['Teliti', deep],
  ] as const;
  const active = modes.flatMap(([label, c]) => (c ? [{ label, c }] : []));
  if (!active.length)
    return [
      'Chat AI sedang tidak aktif di server ini. Asisten yang tampil menjawab dengan aturan biasa dan tidak mengirim data ke luar.',
    ];
  const items = active.map(
    ({ label, c }) =>
      `Mode ${label} diproses oleh ${providerName(c)} dengan model ${c.model}${c.free ? ', memakai layanan gratis' : ''}.`,
  );
  if (env.AI_FALLBACK_TO_DEEP && fast && deep && !deep.free)
    items.push('Bila mode Cepat sedang penuh, pertanyaanmu bisa dialihkan ke penyedia mode Teliti.');
  return [
    ...items,
    'Yang dikirim: pertanyaanmu, pesan sebelumnya di percakapan itu, dan konteks akademik seperlunya (judul tugas, mata kuliah, deadline, instruksi tugas, teks dokumen tugas yang dilampirkan, dan panduan pengerjaan).',
    'Penyedia dapat menyimpan isi permintaan untuk sementara menurut kebijakannya sendiri.',
    'Nama, NIM, dan email akunmu tidak kami kirimkan; alamat email dan nomor telepon di dalam dokumen lampiran disamarkan. Nama orang lain yang tertulis di dokumen PJ tetap terkirim, jadi jangan melampirkan dokumen yang berisi data pribadi sensitif.',
  ];
}

const pagesFor = (env: Env): LegalPage[] => [
  {
    path: '/privasi',
    title: 'Kebijakan Privasi',
    intro: 'Ringkasan data yang disimpan CampusFlow, untuk apa, dan cara menghapusnya.',
    sections: [
      [
        'Data yang kami simpan',
        [
          'Akun: nama, email, dan NIM (opsional, hanya diperlukan untuk membuat atau bergabung ke kelas). Password disimpan dalam bentuk hash, bukan teks asli.',
          'Profil opsional: universitas, fakultas, program studi, semester, kelas, foto profil, dan nomor WhatsApp.',
          'Isi yang kamu buat: tugas, jadwal, agenda, info kelas, laporan kehadiran dosen, pengajuan izin/sakit beserta surat buktinya, dokumen tugas yang kamu lampirkan, materi/silabus, panduan pengerjaan, dan jawaban formulir yang kamu setujui.',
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
      ['Asisten AI', aiDisclosure(env)],
      [
        'Siapa yang bisa melihat',
        [
          'Tugas, jadwal, dan agenda pribadi hanya terlihat olehmu.',
          'Di dalam kelas, sesama anggota melihat namamu, foto profil, dan nomor WhatsApp (bila kamu mengisinya untuk koordinasi). NIM hanya terlihat oleh kosma dan wakosma kelas itu.',
          'Surat izin/sakit yang kamu unggah hanya terlihat olehmu dan PJ, kosma, atau wakosma mata kuliah terkait.',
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

function render(pages: LegalPage[], page: LegalPage, env: Env, assetPrefix: string): string {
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
  const links = pages
    .map(
      (p) =>
        `<a class="link" href="${p.path}"${p === page ? ' aria-current="page"' : ''}>${escapeHtml(p.title)}</a>`,
    )
    .join(' · ');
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
  const pages = pagesFor(env);
  for (const page of pages) {
    const html = render(pages, page, env, assetPrefix);
    router.get(page.path, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(html);
    });
  }
  return router;
}
