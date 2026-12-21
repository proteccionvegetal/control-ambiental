import { test } from "node:test";
import assert from "node:assert/strict";
import { periodDates, periodMetrics } from "./tago-periods.js";
test("la semana anterior es de lunes a domingo incluso entre años",()=>{
  assert.deepEqual(periodDates("2027-01-04","week"),["2026-12-28","2027-01-03"]);
  assert.deepEqual(periodDates("2027-01-03","week"),["2026-12-21","2026-12-27"]);
  assert.deepEqual(periodDates("2027-07-15","month"),["2027-07-01","2027-07-15"]);
  assert.deepEqual(periodDates("2027-07-15","year"),["2027-01-01","2027-07-15"]);
});
test("agrega extremos y distingue días faltantes de cero",()=>{
 const got=periodMetrics({"2027-01-01":{t:{n:1,min:5,max:8}},"2027-01-05":{t:{n:10,min:3,max:7}}},"2027-01-01","2027-01-07",[{id:"t"},{id:"h"}]);
 assert.deepEqual(got,{result:{t:{min:3,max:8},h:null},covered:2,expected:7});
});
