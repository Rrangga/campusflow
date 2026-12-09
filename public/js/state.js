/** State aplikasi di memori (sumber kebenaran tetap di server). */
export const state = {
  /** @type {null | Record<string, any>} */
  user: null,
  /** @type {null | { appName: string, version: string, vapidPublicKey: string, registrationOpen: boolean }} */
  meta: null,
};
