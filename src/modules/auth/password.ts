import argon2 from 'argon2';

const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

/** Akun tanpa password (hash null) selalu gagal, dengan waktu respons setara. */
export async function verifyPassword(hash: string | null, password: string): Promise<boolean> {
  if (hash === null) return dummyVerify(password);
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Jalankan verifikasi terhadap hash dummy agar waktu respons login untuk user
 * yang tidak ada setara dengan user yang ada (mencegah user enumeration).
 */
export async function dummyVerify(password: string): Promise<false> {
  dummyHash ??= hashPassword('dummy-password-for-timing-equalization');
  await verifyPassword(await dummyHash, password);
  return false;
}
