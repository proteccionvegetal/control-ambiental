import test from 'node:test';
import assert from 'node:assert/strict';
import { DIAL_START,DIAL_SWEEP,dialValue } from './setpoint-dial.js';
const pos=deg=>[Math.sin(deg*Math.PI/180),-Math.cos(deg*Math.PI/180)];
test('dial follows the visible arc, respects limits and rounds to a step',()=>{
  assert.equal(dialValue(...pos(DIAL_START+1),10,30,.5),10);
  assert.equal(dialValue(...pos(DIAL_START+DIAL_SWEEP/2),10,30,.5),20);
  assert.equal(dialValue(...pos(DIAL_START+DIAL_SWEEP-1),10,30,.5),30);
  assert.equal(dialValue(...pos(DIAL_START+DIAL_SWEEP+12),10,30,.5),30);
  assert.equal(dialValue(...pos(DIAL_START-12),10,30,.5),10);
  assert.equal(dialValue(...pos(DIAL_START+DIAL_SWEEP*.55),0,100,10),60);
});
