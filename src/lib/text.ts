/** Potong teks agar muat di kolom varchar(max), dengan elipsis. */
export const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
