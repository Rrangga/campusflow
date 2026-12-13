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

async function request(path, { method = 'GET', body, signal, accept = 'application/json' }) {
  const headers = { Accept: accept };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    return await fetch(`/api${path}`, {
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
}

function toError(res, data, allow401) {
  const e = data?.error ?? {};
  const err = new ApiError(
    res.status,
    e.code ?? `HTTP_${res.status}`,
    e.message ?? 'Terjadi kesalahan. Coba lagi.',
    e.fields,
  );
  if (res.status === 401 && !allow401) unauthorizedHandler(err);
  return err;
}

/**
 * @param {string} path path setelah /api, mis. '/tasks'
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, allow401?: boolean }} [opts]
 */
export async function api(path, { allow401 = false, ...opts } = {}) {
  const res = await request(path, opts);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw toError(res, data, allow401);
  return data;
}

/**
 * POST yang dijawab server-sent events (EventSource hanya mendukung GET).
 * @param {{ signal?: AbortSignal, onEvent: (event: string, data: any) => void }} opts
 */
export async function postStream(path, body, { signal, onEvent }) {
  const res = await request(path, { method: 'POST', body, signal, accept: 'text/event-stream' });
  if (!res.ok) throw toError(res, await res.json().catch(() => null));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    let chunk;
    try {
      chunk = await reader.read();
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      return; // koneksi putus di tengah: pemanggil melihat tidak ada event penutup
    }
    if (chunk.done) return;
    buffer += chunk.value;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop();
    for (const block of blocks) {
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data) onEvent(event, JSON.parse(data));
    }
  }
}

export const get = (path, opts) => api(path, { ...opts, method: 'GET' });
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
export const patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body });
export const remove = (path, body, opts) => api(path, { ...opts, method: 'DELETE', body });
export const put = (path, body, opts) => api(path, { ...opts, method: 'PUT', body });

/** Unggah satu berkas mentah (application/octet-stream) dengan nama di header X-File-Name. */
export async function uploadFile(path, file, method = 'POST') {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'dokumen'),
      },
      body: file,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'Tidak dapat terhubung ke server. Periksa koneksi internetmu.');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw toError(res, data, false);
  return data;
}

export const putFile = (path, file) => uploadFile(path, file, 'PUT');
