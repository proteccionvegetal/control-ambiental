import { dayIndex, dayLabel } from "./historial-model.js?v=1";
export function periodDates(date, period) {
 const at=dayIndex(date);
 if(at===null)throw new RangeError("Fecha no válida");
 if(period==="week"){
   const dow=new Date(at*86400000).getUTCDay();
   const monday=at-(dow+6)%7;
   return [dayLabel(monday-7),dayLabel(monday-1)];
 }
 if(period==="month")return [date.slice(0,7)+"-01",date];
 if(period==="year")return [date.slice(0,4)+"-01-01",date];
 return [date,date];
}
export function periodMetrics(days, from, to, metrics) {
 const covered=new Set();
 const result=Object.fromEntries(metrics.map(({id})=>[id,null]));
 for(const [date,readings] of Object.entries(days)){
   if(date<from||date>to)continue;
   for(const {id} of metrics){
     const stat=readings?.[id];
     if(!stat?.n || !Number.isFinite(stat.min) || !Number.isFinite(stat.max))continue;
     covered.add(date);
     const x=result[id] ||= {min:Infinity,max:-Infinity};
     x.min=Math.min(x.min,stat.min);x.max=Math.max(x.max,stat.max);
   }
 }
 return {result,covered:covered.size,expected:dayIndex(to)-dayIndex(from)+1};
}
