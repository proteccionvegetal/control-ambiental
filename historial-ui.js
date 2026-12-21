import { periodDates, periodMetrics } from "./tago-periods.js?v=1";
import {argentinaToday,dayLabel,dayIndex,emptyArchive,record,resetClock,summarize} from './historial-model.js?v=1';
const NS='http://www.w3.org/2000/svg';
const number=new Intl.NumberFormat('es-AR',{maximumFractionDigits:2});
const fmt=v=>number.format(v);
const safeGet=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
function tag(name,text){const n=document.createElement(name);if(text!==undefined)n.textContent=text;return n;}
function svg(name,attrs,text){const n=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(text!==undefined)n.textContent=text;return n;}
const archiveKey=id=>'lemar:control:historial:v1:'+id;
const cyclesKey='lemar:control:ciclos:v1';
export function initHistory({root,ids,profiles,isViewer}) {
  const by=id=>root.querySelector('#lc-h-'+id);
  const mem=new Map();
  let unavailable=false;
  const zone=by('zone'), metric=by('metric'), group=by('group'), from=by('from'), to=by('to'), cycle=by('cycle');
  const name=by('name'), stage=by('stage'), lower=by('low'), upper=by('high'), status=by('status');
  for(const id of ids) zone.add(new Option(profiles[id].name,id));
  let cycles=safeGet(cyclesKey,[]);
  if(!Array.isArray(cycles)) cycles=[];
  cycles=cycles.filter(c=>c&&typeof c.id==='string'&&ids.includes(c.zone)&&typeof c.name==='string'&&typeof c.stage==='string'&&dayIndex(c.from)!==null&&dayIndex(c.to)!==null&&c.from<=c.to);
  const ranges=new Map();
  const viewerEmpty=()=>Object.create(null);
  function load(id) {
    try {
      const prev=mem.get(id), raw=localStorage.getItem(archiveKey(id));
      if(prev?.raw===raw) return prev.archive;
      const a=JSON.parse(raw);
      const archive=a?.days && typeof a.days==='object' && !Array.isArray(a.days) && (a.origin===null||Number.isInteger(a.origin)) && (a.last===null||Number.isInteger(a.last)) ? a : emptyArchive();
      mem.set(id,{raw,archive});return archive;
    } catch {unavailable=true;return mem.get(id)?.archive||emptyArchive();}
  }
  function store(id,archive) {
    const raw=JSON.stringify(archive);
    try{localStorage.setItem(archiveKey(id),raw);}
    catch{unavailable=true;}
    let cacheRaw=raw;
    if(unavailable){try{cacheRaw=localStorage.getItem(archiveKey(id));}catch{}}
    mem.set(id,{raw:cacheRaw,archive});
  }
  function capture(id,points) {
    if(isViewer())return;
    const archive=load(id);
    if(!points.length || points.at(-1).time<= (archive.last??-1))return;
    record(archive,points,profiles[id].metrics,argentinaToday());store(id,archive);
  }
  function reset(id,point){if(isViewer())return;const a=load(id);resetClock(a,argentinaToday());record(a,[point],profiles[id].metrics,argentinaToday());store(id,a);}
  function refreshDays(change=false){
    if(isViewer())return;
    const last=Object.keys(load(zone.value).days).sort().at(-1)||dayLabel(argentinaToday());
    if(change||!to.value)to.value=last;
    if(change||!from.value)from.value=dayLabel(dayIndex(last)-29);
  }
  function fillCycles(){const selected=cycle.value;cycle.replaceChildren(new Option('Sin ciclo guardado',''));const choices=cycles.filter(c=>c.zone===zone.value);for(const c of choices) cycle.add(new Option(c.name+(c.stage?' · '+c.stage:'')+' ('+c.from+' a '+c.to+')',c.id));if(choices.some(c=>c.id===selected))cycle.value=selected;}
  function fillMetrics(){metric.replaceChildren(...profiles[zone.value].metrics.map(m=>new Option(m.label,m.id)));}
  function validFrames(){
    if(dayIndex(from.value)===null||dayIndex(to.value)===null||from.value>to.value)throw new RangeError('Revisá las fechas: Desde debe ser anterior o igual a Hasta.');
  }
  function bounds(){
    const min=lower.value===''?null:lower.valueAsNumber,max=upper.value===''?null:upper.valueAsNumber;
    if((min!==null&&!Number.isFinite(min))||(max!==null&&!Number.isFinite(max))||(min!==null&&max!==null&&min>max))throw new RangeError('Revisá que el mínimo no supere al máximo.');
    return {min,max};
  }
  function limitKey(){return zone.value+':'+metric.value;}
  function readLimits(){const r=ranges.get(limitKey())||{};lower.value=r.min??'';upper.value=r.max??'';}
  function rememberLimits(){const r=bounds();if(r.min===null&&r.max===null)ranges.delete(limitKey());else ranges.set(limitKey(),r);return r;}
  function draw(rows,m){
    const chart=by('plot');chart.replaceChildren();
    if(!rows.length)return;
    const w=820,h=265,L=60,R=w-34,T=22,B=217;
    const lo=Math.min(...rows.map(x=>x.min)),hi=Math.max(...rows.map(x=>x.max));
    const pad=Math.max((hi-lo)*.09,.15);const ymin=lo-pad,ymax=hi+pad;
    const y=v=>B-(v-ymin)/(ymax-ymin)*(B-T);
    const bucketIndex=x=>group.value==='day'?dayIndex(x.label):group.value==='month'?Number(x.label.slice(0,4))*12+Number(x.label.slice(5)):group.value==='year'?Number(x.label):0;
    const a=bucketIndex(rows[0]),b=bucketIndex(rows.at(-1));
    const x=r=>a===b?(L+R)/2:L+(bucketIndex(r)-a)/(b-a)*(R-L);
    const s=svg('svg',{viewBox:'0 0 '+w+' '+h,role:'img','aria-label':m.label+'; los valores exactos están en la tabla'});
    for(let i=0;i<=4;i++){
      const v=ymin+(ymax-ymin)*i/4; s.append(svg('line',{x1:L,x2:R,y1:y(v),y2:y(v),class:'lc-h-grid'}),svg('text',{x:L-9,y:y(v)+4,'text-anchor':'end'},fmt(v)));
    }
    for(const [key,color] of [['min','#75caff'],['mean','#76e1b0'],['max','#ffab63']]){
      let prev=null;
      for(const row of rows){
        if(prev && bucketIndex(row)-bucketIndex(prev)===1)s.append(svg('line',{x1:x(prev),x2:x(row),y1:y(prev[key]),y2:y(row[key]),stroke:color,'stroke-width':2}));
        const dot=svg('circle',{cx:x(row),cy:y(row[key]),r:rows.length>65?2:4,fill:color});
        dot.append(svg('title',{},row.label+' · '+({min:'Mínima',mean:'Media',max:'Máxima'})[key]+': '+fmt(row[key])+' '+m.unit));s.append(dot);prev=row;
      }
    }
    const indices=new Set([0, Math.floor((rows.length-1)/2), rows.length-1]);
    for(const i of indices){
      const row=rows[i], label=group.value==='cycle'?'Ciclo completo':row.label;
      s.append(svg('text',{x:x(row),y:h-18,'text-anchor':a===b?'middle':i===0?'start':i===rows.length-1?'end':'middle'},label));
    }
    chart.append(s);
  }
  function render(){
    by('error').textContent='';
    const controls=by('form');controls.hidden=isViewer();
    by('data').replaceChildren();by('plot').replaceChildren();by('table').hidden=true;by('legend').hidden=true;by('analysis').textContent='';
    if(isViewer()){status.textContent='El historial todavía no se sincroniza por vínculo. Consultalo en el dispositivo que genera la simulación.';return;}
    try{
      const m=profiles[zone.value].metrics.find(m=>m.id===metric.value);
      by('unit').textContent=m.unit||'sin unidad';
      const l=rememberLimits();validFrames();
      const {rows,total,below,above,outside,requestedDays}=summarize(load(zone.value).days??viewerEmpty(),m.id,from.value,to.value,group.value,l);
      const note=unavailable?' El navegador no pudo confirmar el guardado local.':'';
      status.textContent=rows.length?total.days+' de '+requestedDays+' días con datos · '+total.count+' lecturas simuladas.'+note:'No hay lecturas guardadas para esas fechas. Avanzá la simulación o elegí otro rango.'+note;
      if(!rows.length)return;
      by('legend').hidden=false;draw(rows,m);
      const withUnit=v=>fmt(v)+(m.unit?' '+m.unit:'');
      for(const [label,val] of [['Mínima',total.min],['Media',total.mean],['Máxima',total.max]]){
        const card=tag('div');card.append(tag('small',label),tag('strong',withUnit(val)));by('data').append(card);
      }
      const body=by('rows');body.replaceChildren();
      for(const r of rows){const tr=tag('tr');for(const v of [r.label,withUnit(r.min),withUnit(r.mean),withUnit(r.max),r.count,r.days])tr.append(tag('td',String(v)));body.append(tr);}
      by('table').hidden=false;
      const who=name.value.trim()+(stage.value.trim()?' · '+stage.value.trim():'');
      const parts=[];
      if(l.min!==null)parts.push(below+' por debajo de '+withUnit(l.min));
      if(l.max!==null)parts.push(above+' por encima de '+withUnit(l.max));
      by('analysis').textContent=parts.length?(who?who+': ':'')+outside+' de '+total.days+' días con datos fuera del rango definido ('+parts.join('; ')+'). Un día puede superar ambos límites.':(who?who+': ':'')+'Agregá límites para comparar tus lecturas con el rango del cultivo.';
    }catch(e){by('error').textContent=e.message;status.textContent='';}
  }
  fillMetrics();fillCycles();refreshDays();
  zone.addEventListener('change',()=>{name.value='';stage.value='';cycle.value='';fillMetrics();fillCycles();refreshDays(true);readLimits();render();});
  for(const input of [lower,upper]) input.addEventListener('input',()=>{try{rememberLimits();}catch{}});
  metric.addEventListener('change',()=>{readLimits();render();});
  group.addEventListener('change',render);
  cycle.addEventListener('change',()=>{
    const c=cycles.find(x=>x.id===cycle.value);
    ranges.clear(); name.value=c?.name??'';stage.value=c?.stage??'';
    if(c){
      from.value=c.from;to.value=c.to;group.value='cycle';
      for(const m of profiles[zone.value].metrics){const l=c.limits?.[m.id]; if(l)ranges.set(zone.value+':'+m.id,l);}
    }
    readLimits();render();
  });
  by('form').addEventListener('submit',e=>{e.preventDefault();render();});
  by('save').addEventListener('click',()=>{
    try {
      validFrames();rememberLimits();
      const crop=name.value.trim().slice(0,80);
      if(!crop)throw new RangeError('Escribí el nombre del cultivo antes de guardar.');
      const limits=Object.fromEntries(profiles[zone.value].metrics.map(m=>[m.id,ranges.get(zone.value+':'+m.id)]).filter(([,v])=>v));
      const item={id:cycle.value||crypto.randomUUID(),zone:zone.value,name:crop,stage:stage.value.trim().slice(0,80),from:from.value,to:to.value,limits};
      const next=[...cycles.filter(c=>c.id!==item.id),item];
      if(next.length>100)throw new RangeError('Llegaste al máximo de 100 ciclos guardados.');
      if(!save(cyclesKey,next))throw new Error('No se pudo guardar en este navegador.');
      cycles=next;fillCycles();cycle.value=item.id;render();by('error').textContent='Ciclo guardado en este navegador.';
    }catch(e){by('error').textContent=e.message;}
  });
  by('today').addEventListener('click',()=>{refreshDays(true);render();});
  addEventListener('hashchange',()=>{if(location.hash==='#historial')render();});
  document.addEventListener('tago-section-change',()=>{if(location.hash==='#historial')render();});
  render();
  function dateAt(id,minute){
    const day=Math.floor((minute+480)/1440);
    const origin=load(id).origin;
    return dayLabel(isViewer()?argentinaToday():(origin ?? argentinaToday()-day)+day);
  }
  function readPeriod(id,minute,period){
    if(isViewer())return null;
    const [from,to]=periodDates(dateAt(id,minute),period);
    return {from,to,...periodMetrics(load(id).days,from,to,profiles[id].metrics)};
  }
  return {capture,reset,render,dateAt,readPeriod};
}
