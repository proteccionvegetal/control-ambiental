import webpush from 'web-push';
import { canonicalKey, cleanAlert, cleanSubscription, endpointAllowed, isDeviceId } from './push-policy.mjs';

const MAX_DEVICES = 4;
const STORE = 'ca:push:devices:v1';
const ALERTS = 'ca:push:alerts:v1';
const PAUSE_MS = 15_000;
const TTL_MS = 10 * 60_000;
const MAX_ALERT_IDS = 64;

export function publicVapidKey(env) {
  if (!canonicalKey(env?.VAPID_PUBLIC_KEY, 65, 4) || !canonicalKey(env?.VAPID_PRIVATE_KEY, 32) ||
      typeof env?.VAPID_SUBJECT !== 'string' || env.VAPID_SUBJECT.length > 160 ||
      (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.VAPID_SUBJECT) &&
       env.VAPID_SUBJECT !== "https://proteccionvegetal.github.io/control-ambiental/")) return null;
  return env.VAPID_PUBLIC_KEY;
}

// No transport is called before the alert, subscription and VAPID settings pass validation.
// Never return or log provider responses, headers, the endpoint, credentials, or detailed errors.
export async function sendOnePush(env, subscription, alert, fetcher = fetch) {
  const sub = cleanSubscription(subscription);
  if (!sub || !publicVapidKey(env) || !cleanAlert(alert)) return 'invalid';
  try {
    const payload = JSON.stringify(cleanAlert(alert));
    const detail = webpush.generateRequestDetails(sub, payload, {
      vapidDetails: { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY },
      TTL: 120, urgency: 'normal', topic: 'controlambiental', contentEncoding: 'aes128gcm',
    });
    if (detail.endpoint !== sub.endpoint || !endpointAllowed(detail.endpoint) ||
        detail.method !== 'POST' || !detail.body || detail.body.length > 2048) return 'invalid';
    const headers = new Headers(detail.headers);
    headers.delete('content-length'); // Fetch supplies its own length.
    const response = await fetcher(detail.endpoint, {
      method: 'POST', headers, body: Uint8Array.from(detail.body),
      redirect: 'manual', signal: AbortSignal.timeout(6000),
    });
    // Do not read an error body that could include sensitive data.
    await response.body?.cancel().catch(() => {});
    if (response.status === 404 || response.status === 410) return 'expired';
    return response.status >= 200 && response.status < 300 ? 'accepted' : 'failed';
  } catch { return 'failed'; }
}

// Invoke only after the room has authenticated the linked viewer. Never accept subscriptions
// without explicit opt-in. Expose no list endpoint and no arbitrary send endpoint.
export async function putSubscription(storage, deviceId, input, optedIn, now = Date.now(), role = 'viewer') {
  const sub = cleanSubscription(input, now);
  if (optedIn !== true || !isDeviceId(deviceId) || !sub) return 'invalid';
  return storage.transaction(async tx => {
    const active = (await tx.get(STORE) ?? []).filter(x => cleanSubscription(x.subscription, now));
    const other = active.filter(x => x.deviceId !== deviceId && x.subscription.endpoint !== sub.endpoint);
    if (other.length >= MAX_DEVICES) return 'limit';
    // registration UUID is generated with platform RNG; used only to avoid an expiry race.
    await tx.put(STORE, [...other, { deviceId, registration: crypto.randomUUID(), subscription: sub, controller:role==='controller' }]);
    return 'saved';
  });
}
export async function removeSubscription(storage, deviceId, registration = null) {
  if (!isDeviceId(deviceId)) return 'invalid';
  return storage.transaction(async tx => {
    const devices = await tx.get(STORE) ?? [];
    await tx.put(STORE, devices.filter(x => x.deviceId !== deviceId ||
      (registration !== null && x.registration !== registration)));
    return 'removed';
  });
}
export async function clearSubscriptions(storage) { await storage.delete(STORE); }
export async function clearControllerSubscriptions(storage) {
  await storage.transaction(async tx=>{
    const devices=(await tx.get(STORE)??[]).filter(d=>d.controller!==true);
    await tx.put(STORE,devices);
  });
}
export async function deliverySummary(storage, now = Date.now()) {
  const devices=(await storage.get(STORE) ?? []).filter(x=>cleanSubscription(x.subscription,now)).length;
  const last=await storage.get("ca:push:delivery:v1") ?? null;
  return {devices,last};
}
export async function recordDelivery(storage, outcome, at) {
  const value={at,attempted:outcome.attempted,accepted:outcome.accepted};
  await storage.transaction(async tx=>{
    const prior=await tx.get("ca:push:delivery:v1");
    if(!prior || prior.at<=at)await tx.put("ca:push:delivery:v1",value);
  });
}

// Trigger only on newly committed, verified synthetic alerts, not on every snapshot replay.
// Each room has two fixed lanes (door / general) with one batch each every 15 seconds.
// The dedicated door lane is not silenced by an environmental threshold. Favor avoiding duplicate
// notifications over retries. Do this in the DO (consistent per-room storage).
export async function notifyNewAlert(storage, env, input, fetcher = fetch, now = Date.now()) {
  const alert = cleanAlert(input);
  if (!alert || !publicVapidKey(env)) return { attempted: 0, accepted: 0 };
  const devices = await storage.transaction(async tx => {
    const active = (await tx.get(STORE) ?? []).filter(x => cleanSubscription(x.subscription, now));
    if (active.length === 0) return [];
    const old = await tx.get(ALERTS) ?? { ids: [] };
    const bucket = alert.code === 'test_alert' ? 'test' : alert.code === 'door_open' ? 'door' : 'general';
    const last = old.timestamps ?? { general: old.last ?? 0, door: 0 };
    const ids = old.ids.filter(x => x.at + TTL_MS > now).slice(-(MAX_ALERT_IDS - 1));
    if (ids.some(x => x.id === alert.id) || (last[bucket] && now - last[bucket] < PAUSE_MS)) return [];
    await tx.put(ALERTS, { timestamps: { ...last, [bucket]: now }, ids: [...ids, { id: alert.id, at: now }] });
    return active;
  });
  const results = await Promise.all(devices.map(async d => {
    const status = await sendOnePush(env, d.subscription, alert, fetcher);
    if (status === 'expired') await removeSubscription(storage, d.deviceId, d.registration);
    return status;
  }));
  return { attempted: results.length, accepted: results.filter(x => x === 'accepted').length };
}
