/** Escape karakter wildcard LIKE/ILIKE (\, %, _) agar input user dicari apa adanya. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
