const DAY_MS = 86400000;
const KEEP_DAYS = 1827;
export function dayLabel(day) { return new Date(day * DAY_MS).toISOString().slice(0,10); }
export function dayIndex(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return null;
  const day = Date.parse(date+'T00:00:00Z')/DAY_MS;
  return Number.isInteger(day) && dayLabel(day) === date ? day : null;
}
export function argentinaToday(now = new Date()) {
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:'America/Argentina/Cordoba',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  return dayIndex(fields.year+'-'+fields.month+'-'+fields.day);
}
const simDay = minute => Math.floor((minute + 480)/1440);
export function emptyArchive() { return {origin:null,last:null,days:{}}; }
export function record(archive, points, metrics, today) {
  if (!points.length) return archive;
  if (archive.origin === null) archive.origin = today - simDay(points.at(-1).time);
  for (const point of points) {
    if (!Number.isSafeInteger(point.time) || (archive.last !== null && point.time <= archive.last)) continue;
    const key = dayLabel(archive.origin + simDay(point.time));
    const day = archive.days[key] ||= {};
    for (const {id,min,max} of metrics) {
      const v = point.values?.[id];
      if (!Number.isFinite(v) || v < min || v > max) continue;
      const s=day[id] ||= {n:0,sum:0,min:v,max:v};
      s.n++; s.sum+=v; s.min=Math.min(s.min,v); s.max=Math.max(s.max,v);
    }
    archive.last=point.time;
  }
  const limit = dayLabel(archive.origin + simDay(archive.last) - KEEP_DAYS + 1);
  for (const key of Object.keys(archive.days)) if (key < limit) delete archive.days[key];
  return archive;
}
export function resetClock(archive, today) {
  const latest=Object.keys(archive.days).sort().at(-1);
  archive.origin=Math.max(today, latest ? dayIndex(latest)+1 : today);
  archive.last=null;
}
function merge(target,s) {
  target.n+=s.n; target.sum+=s.sum;
  target.min=Math.min(target.min,s.min); target.max=Math.max(target.max,s.max);
}
const blank=()=>({n:0,sum:0,min:Infinity,max:-Infinity,days:0});
const pack=s=>s.n ? {count:s.n, min:s.min, max:s.max, mean:s.sum/s.n, days:s.days} : {count:0,min:null,max:null,mean:null,days:0};
export function summarize(days, id, from, to, group, limits={}) {
  const lo=dayIndex(from),hi=dayIndex(to);
  if (lo===null||hi===null||lo>hi||!['day','month','year','cycle'].includes(group)) throw new RangeError('Elegí un rango de fechas válido.');
  const buckets=new Map(), total=blank();
  let below=0,above=0,outside=0;
  for (const day of Object.keys(days).sort()) {
    if (day<from||day>to) continue;
    const s=days[day]?.[id];
    if(!s||!Number.isInteger(s.n)||s.n<1||![s.min,s.max,s.sum].every(Number.isFinite)) continue;
    const key=group==='day'?day:group==='month'?day.slice(0,7):group==='year'?day.slice(0,4):from+' a '+to;
    const target=buckets.get(key)||blank(); merge(target,s); target.days++; buckets.set(key,target);
    merge(total,s); total.days++;
    const low=Number.isFinite(limits.min)&&s.min<limits.min;
    const high=Number.isFinite(limits.max)&&s.max>limits.max;
    below+=Number(low); above+=Number(high); outside+=Number(low||high);
  }
  return {rows:[...buckets].map(([label,s])=>({label,...pack(s)})), total:pack(total), below,above,outside, requestedDays:hi-lo+1};
}
