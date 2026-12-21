import {test} from 'node:test';
import assert from 'node:assert/strict';
import {consoleScale,dialReading,simulationClock} from './console-face.js';
test('reloj usa minutos de simulación y cambia de día a medianoche',()=>{
 assert.deepEqual(simulationClock(0),{hour:'08',minute:'00',day:1});
 assert.deepEqual(simulationClock(959),{hour:'23',minute:'59',day:1});
 assert.deepEqual(simulationClock(960),{hour:'00',minute:'00',day:2});
});
test('agujas precisas en extremos y centro; no desbordan',()=>{
 const [min,max]=consoleScale('temperatura');
 assert.deepEqual(dialReading(-300,min,max),{angle:-117,percent:0});
 assert.deepEqual(dialReading((min+max)/2,min,max),{angle:0,percent:50});
 assert.deepEqual(dialReading(max,min,max),{angle:117,percent:100});
 assert.deepEqual(dialReading(NaN,min,max),{angle:-117,percent:0});
 assert.equal(consoleScale('luz'),null);
});

import {clockFraction} from "./console-face.js";
test("los segundos visuales no adelantan el minuto confirmado",()=>{
 assert.equal(clockFraction(0),0);assert.equal(clockFraction(500),30);
 assert.equal(clockFraction(999),59);assert.equal(clockFraction(2000),59);
 assert.equal(clockFraction(-10),0);
});
