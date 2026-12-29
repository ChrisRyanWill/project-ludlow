// Project Ludlow's own crypto file (shared/crypto.js, unchanged) plus the four small helpers the quiet room needs.
import sodium from 'libsodium-wrappers-sumo';
import { b64, unb64, utf8 } from './ludlow-crypto.js';
export * from './ludlow-crypto.js';
export const sign = (secretKey, text) => b64(sodium.crypto_sign_detached(utf8('ludlow room v1|' + text), unb64(secretKey)));
export const checkSig = (publicKey, sig, text) => { try { return sodium.crypto_sign_verify_detached(unb64(sig), utf8('ludlow room v1|' + text), unb64(publicKey)); } catch { return false; } };
export const randomBelow = (n) => sodium.randombytes_uniform(n);
