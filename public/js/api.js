/** Wrapper fetch untuk /api: JSON, cookie same-origin, error terstruktur. */
export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

let unauthorizedHandler = () => {};
export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

/**
 * @param {string} path path setelah /api, mis. '/tasks'
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, allow401?: boolean }} [opts]
 */
export async function api(path, { method = 'GET', body, signal, allow401 = false } = {}) {
  let res;
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Tidak dapat terhubung ke server. Periksa koneksi internetmu.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    const err = new ApiError(
      res.status,
      e.code ?? `HTTP_${res.status}`,
      e.message ?? 'Terjadi kesalahan. Coba lagi.',
      e.fields,
    );
    if (res.status === 401 && !allow401) unauthorizedHandler(err);
    throw err;
  }
  return data;
}

export const get = (path, opts) => api(path, { ...opts, method: 'GET' });
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
export const patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body });
export const remove = (path, body, opts) => api(path, { ...opts, method: 'DELETE', body });
export const put = (path, body, opts) => api(path, { ...opts, method: 'PUT', body });
