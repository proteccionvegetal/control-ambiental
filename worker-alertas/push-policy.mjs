import { Buffer } from 'node:buffer';

export const AREAS = Object.freeze({
  invernadero: 'Invernadero',
  camara: 'Cámara controlada',
  oficina: 'Oficina',
});
export const MESSAGES = Object.freeze({
  door_open: 'Puerta abierta simulada.',
  test_alert: 'Alerta de prueba enviada desde el control de la simulación.',
  corte: 'Corte de energía simulado.',
  temperatura_alta: 'Temperatura alta simulada.',
  temperatura_baja: 'Temperatura baja simulada.',
  humedad_alta: 'Humedad alta simulada.',
  humedad_baja: 'Humedad baja simulada.',
  co2_alto: 'CO₂ elevado simulado.',
});
const idRE = /^[a-zA-Z0-9_-]{16,64}$/;
const deviceRE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const b64 = /^[A-Za-z0-9_-]+$/;

export function isDeviceId(x) { return typeof x === 'string' && deviceRE.test(x); }
export function endpointAllowed(x) {
  if (typeof x !== 'string' || x.length > 1200) return false;
  // Intentional Chrome/Android-only rollout. No aliases, query keys, ports,
  // percent escapes, redirects, user info, fragments, or arbitrary path.
  if (!/^https:\/\/fcm\.googleapis\.com\/fcm\/send\/[A-Za-z0-9_:-]{18,1150}$/.test(x)) return false;
  const u = new URL(x);
  return u.origin === 'https://fcm.googleapis.com' && u.href === x;
}
export function canonicalKey(x, bytes, marker) {
  if (typeof x !== 'string' || x.length !== Math.ceil(bytes * 4 / 3) || !b64.test(x)) return false;
  const raw = Buffer.from(x, 'base64url');
  return raw.length === bytes && raw.toString('base64url') === x &&
    (marker === undefined || raw[0] === marker);
}
export function cleanSubscription(x, now = Date.now()) {
  if (!plain(x) || !endpointAllowed(x.endpoint) || !plain(x.keys) ||
      !canonicalKey(x.keys.p256dh, 65, 4) || !canonicalKey(x.keys.auth, 16)) return null;
  const expirationTime = x.expirationTime ?? null;
  if (expirationTime !== null && (!Number.isSafeInteger(expirationTime) || expirationTime <= now)) return null;
  return { endpoint: x.endpoint, expirationTime, keys: { p256dh: x.keys.p256dh, auth: x.keys.auth } };
}
export function cleanAlert(x) {
  if (!plain(x) || typeof x.id !== 'string' || !idRE.test(x.id) ||
      typeof x.area !== 'string' || !Object.hasOwn(AREAS, x.area) ||
      typeof x.code !== 'string' || !Object.hasOwn(MESSAGES, x.code)) return null;
  return { v: 1, id: x.id, area: x.area, code: x.code };
}
