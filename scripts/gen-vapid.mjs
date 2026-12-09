#!/usr/bin/env node
// Cetak pasangan VAPID key baru untuk Web Push. Simpan ke .env (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY).
import { generateVAPIDKeys } from 'web-push';

const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
