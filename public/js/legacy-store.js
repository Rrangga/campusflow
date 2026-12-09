// Sementara: data tugas & berita masih lokal sampai modul API-nya selesai (Sprint 2–3).
const seedTasks = [
  {
    id: 1,
    title: 'Proyek Akhir Web Semantik & Knowledge Graph',
    course: 'Web Semantik',
    description: 'Membuat prototipe dan laporan proyek.',
    date: '2026-12-04',
    status: 'doing',
  },
  {
    id: 2,
    title: 'Laporan Praktikum Jaringan',
    course: 'Jaringan Komputer',
    description: 'Analisis paket Wireshark dan routing BGP.',
    date: '2026-12-07',
    status: 'todo',
  },
  {
    id: 3,
    title: 'Essay Kritis: Akuntabilitas Etika AI',
    course: 'Etika Profesi',
    description: 'Analisis studi kasus dan referensi.',
    date: '2026-12-10',
    status: 'todo',
  },
  {
    id: 4,
    title: 'Analisis Kompleksitas Algoritma',
    course: 'Algoritma & Pemrograman',
    description: 'Dynamic Programming & Greedy Optimization.',
    date: '2026-12-01',
    status: 'done',
  },
];

export const news = [
  {
    category: 'Akademik',
    title: 'Jadwal Pengisian KRS Semester Genap 2026/2027',
    date: '1 Des 2026',
    source: 'Bagian Akademik',
    desc: 'Pengisian Kartu Rencana Studi (KRS) semester genap akan dilaksanakan sesuai kalender akademik. Mahasiswa diimbau memeriksa jadwal dan berkonsultasi dengan dosen wali.',
    url: 'https://uinsgd.ac.id/',
  },
  {
    category: 'Beasiswa',
    title: 'Pendaftaran Beasiswa Prestasi Unggulan Dibuka',
    date: '30 Nov 2026',
    source: 'Kemahasiswaan',
    desc: 'Kesempatan beasiswa bagi mahasiswa berprestasi. Persiapkan transkrip nilai, surat rekomendasi, dan dokumen pendukung sesuai persyaratan.',
    url: 'https://uinsgd.ac.id/',
  },
  {
    category: 'Jadwal',
    title: 'Perubahan Ruang Kuliah Sistem Terdistribusi',
    date: '29 Nov 2026',
    source: 'Program Studi Teknik Informatika',
    desc: 'Perkuliahan Sistem Terdistribusi pada pekan ini dilaksanakan di Gedung B, Ruang 301. Periksa kembali jadwal sebelum berangkat.',
    url: 'https://uinsgd.ac.id/',
  },
  {
    category: 'Akademik',
    title: 'Pengingat Pengumpulan Nilai Akhir Semester',
    date: '27 Nov 2026',
    source: 'Fakultas Sains dan Teknologi',
    desc: 'Dosen dan mahasiswa diminta memperhatikan periode finalisasi nilai sesuai kalender akademik yang berlaku.',
    url: 'https://uinsgd.ac.id/',
  },
];

export const state = {
  tasks: JSON.parse(localStorage.getItem('cf_tasks') || 'null') || seedTasks,
};

export function saveTasks() {
  localStorage.setItem('cf_tasks', JSON.stringify(state.tasks));
}

// Helper format lama (hanya untuk halaman yang belum dipindah ke API).
export const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
export const fmt = (d) =>
  new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
export function deadline(t) {
  if (t.status === 'done') return ['Selesai', 'deadline-safe'];
  const d = Math.ceil((new Date(t.date + 'T23:59:00') - new Date()) / 86400000);
  if (d < 0) return [`Terlambat ${Math.abs(d)} hari`, 'deadline-late'];
  if (d === 0) return ['Hari ini', 'deadline-today'];
  return [`${d} hari lagi`, d <= 3 ? 'deadline-soon' : 'deadline-safe'];
}
