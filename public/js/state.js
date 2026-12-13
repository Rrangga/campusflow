/** State aplikasi di memori (sumber kebenaran tetap di server). */
export const state = {
  /** @type {null | Record<string, any>} */
  user: null,
  /** @type {null | { appName: string, version: string, vapidPublicKey: string, registrationOpen: boolean, ai: { fast: boolean, deep: boolean } }} */
  meta: null,
};

/** Mode chat AI yang tersedia di server, urut dari yang termurah. Kosong = pakai asisten berbasis aturan. */
export const aiModes = () => ['fast', 'deep'].filter((m) => state.meta?.ai?.[m]);
