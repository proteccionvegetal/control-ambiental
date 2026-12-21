import test from 'node:test';
import assert from 'node:assert/strict';
import {argentinaToday, dayIndex, dayLabel, emptyArchive, record, resetClock, summarize} from './historial-model.js';
const fields=[{id:'temp',min:-20,max:60},{id:'air',min:0,max:100}];
const p=(time,temp,air)=>({time,values:{temp,air}});
test('fecha argentina, medianoche virtual y validación de calendario',()=>{
  assert.equal(dayLabel(argentinaToday(new Date('2026-12-21T02:58:00Z'))),'2026-12-20');
  assert.equal(dayIndex('2026-02-29'),null);
  assert.equal(dayLabel(dayIndex('2028-02-29')),'2028-02-29');
  const a=record(emptyArchive(),[p(959,25,70),p(960,30,80)],fields,dayIndex('2026-12-21'));
  assert.deepEqual(Object.keys(a.days),['2026-12-20','2026-12-21']);
});
test('evita duplicados y conserva extremos y media ponderada por muestras',()=>{
  const a=record(emptyArchive(),[p(0,10,0),p(1,20,50)],fields,dayIndex('2026-12-31'));
  record(a,[p(1,20,50),p(960,33,100),p(961,NaN,200)],fields,dayIndex('2026-12-31'));
  const actual=summarize(a.days,'temp','2026-12-31','2027-01-03','cycle',{min:11,max:32});
  assert.deepEqual(actual.total,{count:3,min:10,max:33,mean:21,days:2});
  assert.equal(actual.requestedDays,4);assert.equal(actual.outside,2);assert.equal(actual.below,1);assert.equal(actual.above,1);
  for(const [group,labels] of [['day',['2026-12-31','2027-01-01']],['month',['2026-12','2027-01']],['year',['2026','2027']]]) assert.deepEqual(summarize(a.days,'air','2026-12-31','2027-01-03',group).rows.map(x=>x.label),labels);
  assert.equal(summarize(a.days,'temp','2027-01-02','2027-01-03','day').total.mean,null);
  assert.throws(()=>summarize(a.days,'temp','2027-01-03','2027-01-02','day'));
});
test('reiniciar no sobrescribe el registro y un día puede rebasar ambos límites',()=>{
  const now=dayIndex('2026-12-20'),a=record(emptyArchive(),[p(0,5,10),p(1,40,20)],fields,now);
  resetClock(a,now);record(a,[p(0,21,30)],fields,now);
  const s=summarize(a.days,'temp','2026-12-20','2026-12-21','day',{min:10,max:30});
  assert.deepEqual(s.rows.map(x=>x.count),[2,1]);
  assert.equal(s.outside,1); assert.equal(s.below,1); assert.equal(s.above,1);
});
