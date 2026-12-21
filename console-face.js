const limits={temperatura:[-20,65],humedad:[0,100]};
export const consoleScale=id=>limits[id]??null;
export function dialReading(value, min, max) {
  const p=Number.isFinite(value)&&Number.isFinite(min)&&Number.isFinite(max)&&max>min
    ? Math.min(1,Math.max(0,(value-min)/(max-min))) : 0;
  return { angle:-117 + p*234, percent:p*100 };
}
export function simulationClock(minute) {
  const t=Number.isSafeInteger(minute)&&minute>=0?minute+480:480;
  return { hour:String(Math.floor(t/60)%24).padStart(2,"0"),
    minute:String(t%60).padStart(2,"0"), day:1+Math.floor(t/1440) };
}
const NS="http://www.w3.org/2000/svg";
export function makeReadingDial(m,doc=document){
  const make=(tag,attrs,parent)=>{
    const node=doc.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    parent?.append(node);
    return node;
  };
  const [min,max]=consoleScale(m.id)||[m.min,m.max];
  const root=make("svg",{viewBox:"0 0 160 160",class:"lc-analog",focusable:"false","aria-hidden":"true"});
  const xy=(a,r)=>[80+Math.sin(a*Math.PI/180)*r,83-Math.cos(a*Math.PI/180)*r];
  make("circle",{cx:80,cy:83,r:71,class:"lc-analog-rim"},root);
  make("circle",{cx:80,cy:83,r:64,class:"lc-analog-face"},root);
  const A=xy(-117,52),B=xy(117,52),path="M"+A.join(" ")+" A52 52 0 1 1 "+B.join(" ");
  make("path",{d:path,class:"lc-tick-track"},root);
  const fill=make("path",{d:path,pathLength:100,class:"lc-tick-value"},root);
  for(let i=0;i<=20;i++){
    const major=i%5===0,ang=-117+i*234/20;
    const p=xy(ang,major?45:49),q=xy(ang,56);
    make("line",{x1:p[0],y1:p[1],x2:q[0],y2:q[1],class:major?"lc-tick-major":"lc-tick-minor"},root);
    if(major){
      const [x,y]=xy(ang,36);
      const label=make("text",{x,y:y+2.7,"text-anchor":"middle",class:"lc-analog-label"},root);
      label.textContent=Math.round(min+i*(max-min)/20);
    }
  }
  const needle=make("path",{d:"M79 92 L79 38 L80 34 L81 38 L81 92 Z",class:"lc-needle"},root);
  make("circle",{cx:80,cy:83,r:6.5,class:"lc-needle-pin"},root);
  const update=value=>{
    const {angle,percent}=dialReading(value,min,max);
    needle.setAttribute("transform","rotate("+angle+" 80 83)");
    fill.setAttribute("stroke-dasharray",percent+" 100");
  };
  return {element:root,update};
}

// Presentation-only fraction between confirmed simulator minutes, never additional samples.
export function clockFraction(elapsedMs){
  return Math.min(59,Math.max(0,Math.floor((Number.isFinite(elapsedMs)?elapsedMs:0)*.06)));
}
