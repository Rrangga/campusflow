import { z } from 'zod';
import data from './data.json' with { type: 'json' };

export const INFORMATION_CATEGORIES = ['Akademik', 'Beasiswa', 'Jadwal'] as const;

export interface InformationItem {
  id: string;
  category: string;
  title: string;
  date: string;
  source: string;
  summary: string;
  url: string | null;
  sample: true;
}

const itemSchema = z.object({
  id: z.string().min(1),
  category: z.enum(INFORMATION_CATEGORIES),
  title: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.string().min(1),
  summary: z.string().min(1),
  url: z.url({ protocol: /^https$/ }).nullable(),
  sample: z.literal(true),
});

/** Data contoh divalidasi sekali saat modul dimuat (gagal cepat jika JSON rusak). */
const ITEMS: readonly InformationItem[] = Object.freeze(
  z
    .object({ items: z.array(itemSchema) })
    .parse(data)
    .items.toSorted((a, b) => b.date.localeCompare(a.date)),
);

export const informationQuery = z.object({
  category: z.enum(INFORMATION_CATEGORIES, { error: 'Kategori tidak dikenal' }).optional(),
});

/** Daftar informasi (terbaru dulu), opsional difilter kategori. */
export function listInformation(category?: string): InformationItem[] {
  return ITEMS.filter((i) => !category || i.category === category);
}
