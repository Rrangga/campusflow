import { and, asc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { agendas, type Agenda } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import { parseDateString } from '../../lib/time.js';
import { timeField } from '../schedule/service.js';

export const AGENDA_NOT_FOUND = 'Agenda tidak ditemukan.';
export const AGENDA_TYPES = ['exam', 'presentation', 'other'] as const;

export const dateField = z
  .string({ error: 'Tanggal wajib diisi' })
  .trim()
  .min(1, 'Tanggal wajib diisi')
  .refine((v) => parseDateString(v) !== null, 'Format tanggal tidak valid (YYYY-MM-DD)');

const title = z
  .string({ error: 'Judul agenda wajib diisi' })
  .trim()
  .min(1, 'Judul agenda wajib diisi')
  .max(120, 'Judul agenda maksimal 120 karakter');
const type = z.enum(AGENDA_TYPES, { error: 'Jenis agenda harus ujian, presentasi, atau lainnya' });
/** Jam opsional: '' atau null = tanpa jam. Tidak dikirim (undefined) = tidak diubah. */
const time = z.union([timeField('Jam'), z.literal(''), z.null()]).optional();
const notes = z
  .string({ error: 'Catatan harus berupa teks' })
  .trim()
  .max(500, 'Catatan maksimal 500 karakter')
  .nullish()
  .transform((v) => (v ? v : null));

export const createAgendaSchema = z.object({
  title,
  type: type.default('other'),
  date: dateField,
  time,
  notes,
});
export const updateAgendaSchema = z
  .object({
    title: title.optional(),
    type: type.optional(),
    date: dateField.optional(),
    time,
    notes: notes.optional(),
  })
  .strict();
export const listAgendaQuery = z.object({ from: dateField.optional(), to: dateField.optional() });

export type CreateAgendaInput = z.output<typeof createAgendaSchema>;
export type UpdateAgendaInput = z.output<typeof updateAgendaSchema>;

export interface AgendaDto {
  id: string;
  title: string;
  type: Agenda['type'];
  date: string;
  time: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const toAgendaDto = (a: Agenda): AgendaDto => ({
  id: a.id,
  title: a.title,
  type: a.type,
  date: a.date,
  time: a.time ? a.time.slice(0, 5) : null,
  notes: a.notes,
  createdAt: a.createdAt.toISOString(),
  updatedAt: a.updatedAt.toISOString(),
});

export async function listAgendas(userId: string, from?: string, to?: string): Promise<Agenda[]> {
  const conds: SQL[] = [eq(agendas.userId, userId)];
  if (from) conds.push(gte(agendas.date, from));
  if (to) conds.push(lte(agendas.date, to));
  return getDb()
    .select()
    .from(agendas)
    .where(and(...conds))
    .orderBy(asc(agendas.date), sql`${agendas.time} asc nulls first`, asc(agendas.createdAt))
    .limit(1000);
}

export async function getAgenda(userId: string, id: string): Promise<Agenda> {
  const [row] = await getDb()
    .select()
    .from(agendas)
    .where(and(eq(agendas.id, id), eq(agendas.userId, userId)))
    .limit(1);
  if (!row) throw notFound(AGENDA_NOT_FOUND);
  return row;
}

export async function createAgenda(userId: string, input: CreateAgendaInput): Promise<Agenda> {
  const [row] = await getDb()
    .insert(agendas)
    .values({ ...input, time: input.time || null, userId })
    .returning();
  return row as Agenda;
}

export async function updateAgenda(userId: string, id: string, input: UpdateAgendaInput): Promise<Agenda> {
  const prev = await getAgenda(userId, id);
  const patch = Object.fromEntries(
    Object.entries(input).filter(([, v]) => v !== undefined),
  ) as Partial<Agenda>;
  if (input.time !== undefined) patch.time = input.time || null;
  if (!Object.keys(patch).length) return prev;
  const [row] = await getDb()
    .update(agendas)
    .set(patch)
    .where(and(eq(agendas.id, id), eq(agendas.userId, userId)))
    .returning();
  if (!row) throw notFound(AGENDA_NOT_FOUND);
  return row;
}

export async function deleteAgenda(userId: string, id: string): Promise<void> {
  const res = await getDb()
    .delete(agendas)
    .where(and(eq(agendas.id, id), eq(agendas.userId, userId)))
    .returning({ id: agendas.id });
  if (!res.length) throw notFound(AGENDA_NOT_FOUND);
}
