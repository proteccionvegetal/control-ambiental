import test from "node:test";
import assert from "node:assert/strict";
import {PROFILES,createState,step,toggleEvent} from "./engine.js";
const warning=state=>state.alerts.filter(item=>item.code==="door_open");
for(const area of Object.keys(PROFILES)){
  test("door transitions are immediate and unique in "+area,()=>{
    const first=createState(area), opened=toggleEvent(first,"puerta");
    assert.equal(opened.time,0);
    assert.equal(warning(opened).length,1);
    assert.equal(warning(opened)[0].doorOpenCount,1);
    assert.equal(warning(opened)[0].title,"Puerta abierta");
    const closed=toggleEvent(opened,"puerta");
    assert.deepEqual(warning(closed),warning(opened));
    assert.equal(closed.alerts.length,opened.alerts.length);
    const reopened=toggleEvent(closed,"puerta");
    assert.equal(reopened.time,0);
    assert.deepEqual(warning(reopened).map(e=>e.doorOpenCount),[2,1]);
    assert.deepEqual(warning(step(reopened)),warning(reopened));
    assert.equal(warning(first).length,0,"pure engine does not mutate initial state");
  });
}
