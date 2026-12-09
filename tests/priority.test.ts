import { describe, expect, it } from 'vitest';
import {
  compareTasks,
  timeScore,
  topFocus,
  urgency,
  type Priority,
  type Status,
} from '../src/lib/priority.js';

const NOW = new Date('2026-12-09T08:00:00+07:00');
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const task = (hours: number, priority: Priority = 'medium', status: Status = 'todo', id = '') => ({
  id,
  dueAt: at(hours),
  priority,
  status,
  createdAt: NOW,
});

describe('timeScore (tabel kasus)', () => {
  it.each([
    [-10, 100],
    [0, 100],
    [0.5, 80],
    [24, 80],
    [24.01, 60],
    [72, 60],
    [100, 35],
    [168, 35],
    [168.5, 10],
    [1000, 10],
  ])('hoursLeft=%s → %s', (h, expected) => {
    expect(timeScore(h)).toBe(expected);
  });
});

describe('urgency', () => {
  it.each([
    ['lewat, rendah, todo', task(-1, 'low'), 100, ['Sudah lewat deadline', 'Prioritas rendah']],
    ['<24j, tinggi, todo', task(5, 'high'), 110, ['Deadline < 24 jam', 'Prioritas tinggi']],
    [
      '<24j, sedang, doing',
      task(5, 'medium', 'doing'),
      100,
      ['Deadline < 24 jam', 'Prioritas sedang', 'Sedang dikerjakan'],
    ],
    ['≤3 hari, sedang', task(48, 'medium'), 75, ['Deadline ≤ 3 hari', 'Prioritas sedang']],
    ['minggu ini, tinggi', task(120, 'high'), 65, ['Deadline minggu ini', 'Prioritas tinggi']],
    ['masih lama, rendah', task(500, 'low'), 10, ['Deadline masih lama', 'Prioritas rendah']],
  ])('%s', (_name, t, score, reasons) => {
    expect(urgency(t, NOW)).toEqual({ score, reasons });
  });

  it('tugas selesai tidak dihitung', () => {
    expect(urgency(task(1, 'high', 'done'), NOW)).toBeNull();
  });
});

describe('topFocus', () => {
  it('ambil 3 skor tertinggi, tie-break due_at asc, abaikan done', () => {
    const list = [
      task(200, 'low', 'todo', 'jauh'),
      task(30, 'high', 'todo', 'tiga-puluh-jam-tinggi'), // 60+30=90
      task(10, 'medium', 'todo', 'sepuluh-jam'), // 80+15=95
      task(2, 'medium', 'todo', 'dua-jam'), // 95, due lebih awal
      task(1, 'high', 'done', 'selesai'),
    ];
    expect(topFocus(list, NOW).map((f) => f.task.id)).toEqual([
      'dua-jam',
      'sepuluh-jam',
      'tiga-puluh-jam-tinggi',
    ]);
  });

  it('kurang dari 3 tugas aktif', () => {
    expect(topFocus([task(1, 'high', 'done')], NOW)).toEqual([]);
  });
});

describe('compareTasks (urutan proposal Bab 3.3)', () => {
  it('due asc, priority desc, created asc', () => {
    const a = { ...task(10, 'low'), id: 'a' };
    const b = { ...task(10, 'high'), id: 'b' };
    const c = { ...task(5, 'low'), id: 'c' };
    const d = { ...task(10, 'high'), id: 'd', createdAt: new Date(NOW.getTime() + 1000) };
    expect([a, b, c, d].sort(compareTasks).map((t) => t.id)).toEqual(['c', 'b', 'd', 'a']);
  });
});
