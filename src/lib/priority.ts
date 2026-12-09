/** Skor urgensi "Fokus Hari Ini" (ARCHITECTURE §6). Fungsi murni. */

export type Priority = 'low' | 'medium' | 'high';
export type Status = 'todo' | 'doing' | 'done';

export interface ScorableTask {
  dueAt: Date;
  priority: Priority;
  status: Status;
}

export interface Urgency {
  score: number;
  reasons: string[];
}

export const PRIORITY_SCORE: Record<Priority, number> = { high: 30, medium: 15, low: 0 };
export const PRIORITY_RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1 };
export const PRIORITY_LABEL: Record<Priority, string> = { high: 'tinggi', medium: 'sedang', low: 'rendah' };

export function timeScore(hoursLeft: number): number {
  if (hoursLeft <= 0) return 100;
  if (hoursLeft <= 24) return 80;
  if (hoursLeft <= 72) return 60;
  if (hoursLeft <= 168) return 35;
  return 10;
}

function timeReason(hoursLeft: number): string {
  if (hoursLeft <= 0) return 'Sudah lewat deadline';
  if (hoursLeft <= 24) return 'Deadline < 24 jam';
  if (hoursLeft <= 72) return 'Deadline ≤ 3 hari';
  if (hoursLeft <= 168) return 'Deadline minggu ini';
  return 'Deadline masih lama';
}

/** Skor urgensi; tugas selesai mengembalikan null (tidak dihitung). */
export function urgency(task: ScorableTask, now: Date): Urgency | null {
  if (task.status === 'done') return null;
  const hoursLeft = (task.dueAt.getTime() - now.getTime()) / 3_600_000;
  const score = timeScore(hoursLeft) + PRIORITY_SCORE[task.priority] + (task.status === 'doing' ? 5 : 0);
  const reasons = [timeReason(hoursLeft), `Prioritas ${PRIORITY_LABEL[task.priority]}`];
  if (task.status === 'doing') reasons.push('Sedang dikerjakan');
  return { score, reasons };
}

/** Ambil n tugas dengan skor tertinggi; tie-break due_at asc. */
export function topFocus<T extends ScorableTask>(
  tasks: T[],
  now: Date,
  n = 3,
): Array<{ task: T; score: number; reasons: string[] }> {
  return tasks
    .map((task) => ({ task, u: urgency(task, now) }))
    .filter((x): x is { task: T; u: Urgency } => x.u !== null)
    .sort((a, b) => b.u.score - a.u.score || a.task.dueAt.getTime() - b.task.dueAt.getTime())
    .slice(0, n)
    .map(({ task, u }) => ({ task, score: u.score, reasons: u.reasons }));
}

/** Komparator urutan standar daftar tugas: due_at asc, priority desc, created_at asc. */
export function compareTasks(
  a: ScorableTask & { createdAt: Date },
  b: ScorableTask & { createdAt: Date },
): number {
  return (
    a.dueAt.getTime() - b.dueAt.getTime() ||
    PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
    a.createdAt.getTime() - b.createdAt.getTime()
  );
}
