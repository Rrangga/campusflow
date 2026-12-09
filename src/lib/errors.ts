export type FieldErrors = Record<string, string>;

/** Error aplikasi yang aman ditampilkan ke klien. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: FieldErrors,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (message = 'Data tidak ditemukan.') => new AppError(404, 'NOT_FOUND', message);
export const unauthenticated = (message = 'Silakan masuk terlebih dahulu.') =>
  new AppError(401, 'UNAUTHENTICATED', message);
export const validationError = (fields: FieldErrors, message = 'Periksa kembali isian kamu.') =>
  new AppError(400, 'VALIDATION_ERROR', message, fields);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);
