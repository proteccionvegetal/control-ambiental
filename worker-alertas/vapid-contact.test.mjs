import test from 'node:test';
import assert from 'node:assert/strict';
import webPush from 'web-push';
import {publicVapidKey} from './push.mjs';
test('accepts the public Lemar Control contact and rejects other web contacts',()=>{
  const {publicKey,privateKey}=webPush.generateVAPIDKeys();
  const values={VAPID_PUBLIC_KEY:publicKey,VAPID_PRIVATE_KEY:privateKey};
  const key=subject=>publicVapidKey({...values,VAPID_SUBJECT:subject});
  assert.equal(key('https://proteccionvegetal.github.io/control-ambiental/'),publicKey);
  assert.equal(key('https://localhost'),null);
  assert.equal(key('https://proteccionvegetal.github.io.example.invalid/'),null);
});
