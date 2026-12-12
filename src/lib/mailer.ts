import { createTransport } from 'nodemailer';
import type { Env } from '../config/env.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Kirim email teks lewat SMTP dari env. Hanya dipanggil bila EMAIL_ENABLED=true. */
export async function sendMail(env: Env, mail: Mail): Promise<void> {
  const transport = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    // Kredensial dan tautan reset tidak boleh lewat koneksi polos.
    requireTLS: Boolean(env.SMTP_USER),
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 20_000,
  });
  await transport.sendMail({ from: env.MAIL_FROM, ...mail });
}
