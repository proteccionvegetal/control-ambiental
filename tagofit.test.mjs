import { test } from "node:test";
import assert from "node:assert/strict";
import { pageCount, chartSize } from "./tagofit.js";
test("conserva doce curvas en desktop y pagina en celular sin perder variables",()=>{
 const pc=chartSize(1120,446);assert.equal(pc.perPage,12);
 const mobile=chartSize(348,386);assert.equal(mobile.cols,1);assert.equal(mobile.perPage,2);
 assert.equal(pageCount(12,mobile.perPage),6);
 assert.equal(pageCount(5,2),3);
});
test("reserva por lo menos un gráfico aun en horizontal muy bajo",()=>{
 assert.ok(chartSize(460,55).perPage>=1);
 assert.equal(pageCount(0,0),1);
});
