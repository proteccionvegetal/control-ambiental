/* Fit interactive panels in the viewport without wheel or finger scrolling. */
export function pageCount(items, perPage) {return Math.max(1, Math.ceil(items / Math.max(1,perPage)));}
export function chartSize(width,height){
 const cols=width>=1070?4:width>=770?3:width>=570?2:1;
 const min=cols===1?146:cols===2?140:132;
 const rows=Math.max(1,Math.min(3,Math.floor((height+6)/(min+6))));
 return {cols,rows,perPage:cols*rows};
}
export function fitStops(depth, capacity, units) {
 const stops=[0];
 const usable=Math.max(1,capacity-5);
 while(depth-stops.at(-1)>capacity){
   const start=stops.at(-1), limit=start+usable;
   let cut=limit;
   for(let i=0;i<units.length;i++){
     const over=units.filter(({top,bottom})=>top>=start+10&&top<cut&&bottom>cut+1);
     if(over.length===0)break;
     cut=Math.min(...over.map(x=>x.top));
   }
   stops.push(Math.max(start+Math.min(24,usable),Math.floor(cut)));
 }
 return stops;
}
function fitUnits(view,capacity) {
 const selectors="h1,h2,h3,h4,p,li,tr,summary,label,button,[role=img],svg,.metric,.quick-card,.camera-card,.setpoint-dial,.lc-clock-module,.tago-tabs,.tago-system-actions,.environment-head,.lc-h-data";
 const origin=view.getBoundingClientRect().top;
 const raw=[...view.querySelectorAll(selectors)].flatMap(node=>{
   if(!node.getClientRects().length||node.closest(".visually-hidden"))return [];
   const {top,bottom,height}=node.getBoundingClientRect();
   return height>=8&&height<=capacity-8?[{top:top-origin,bottom:bottom-origin}]:[];
 }).filter(x=>x.top>=0);
 return raw;
}
function fitPanels(){
 if(document.body.dataset.panel)return;
 const stage=document.querySelector(".tago-stage");
 if(!stage)return;
 const bar=document.createElement("nav");
 bar.className="fit-navigation";bar.hidden=true;bar.setAttribute("aria-label","Páginas de la sección");
 const previous=document.createElement("button"), next=document.createElement("button"), label=document.createElement("output");
 previous.type=next.type="button";previous.textContent="‹ Anterior";next.textContent="Siguiente ›";
 label.setAttribute("aria-live","polite");
 bar.append(previous,label,next);stage.after(bar);
 const tail=document.createElement("div");tail.className="fit-page-tail";tail.setAttribute("aria-hidden","true");stage.append(tail);
 const install=document.getElementById("install");
 if (install) {
   const dock=document.createElement("div");dock.className="tago-install-dock";
   dock.append(install);document.querySelector("header.top").append(dock);
 }
 document.body.classList.add("tago-fit");
 initMobileFullscreen();
 let page=0, pending=0, pages=1, stops=[0], chartMode=false, observedView=null;
 const observer=new ResizeObserver(()=>schedule());
 observer.observe(stage);
 const contentObserver=new ResizeObserver(()=>schedule());
 function barState(){
    label.textContent="Página "+(page+1)+" de "+pages;
    previous.disabled=page===0;
    next.disabled=page>=pages-1;
 }
 function refresh() {
   pending=0;
   const view=stage.querySelector(".tago-view:not([hidden])");
   if(!view)return;
   if(observedView!==view){
     if(observedView)clearMasked(observedView);
     contentObserver.disconnect();contentObserver.observe(view);observedView=view;
   }
   chartMode=view.getAttribute("aria-label")==="Curvas";
   if(chartMode){
     tail.style.height="0";
     let panel=view.querySelector("#chart > .tago-tabpanels > :not([hidden])");
     const grid=panel?.matches(".tago-all-curves")?panel:panel?.querySelector(".curve-grid");
     if(!grid)return;
     const cards=[...grid.querySelectorAll(".curve-card")];
     const heading=view.querySelector("#curvas");
     // Calculate after restoring the height reserved by the pager.
     const maxHeight=stage.clientHeight+(bar.hidden?0:bar.offsetHeight+4);
     const headerHeight=grid.getBoundingClientRect().top-heading.getBoundingClientRect().top;
     const style=getComputedStyle(heading), edge=(parseFloat(style.paddingBottom)||0)+10;
     const heightWithoutBar=Math.max(90,maxHeight-headerHeight-edge);
     let slots=chartSize(grid.clientWidth,heightWithoutBar);
     if(cards.length>slots.perPage){slots=chartSize(grid.clientWidth,heightWithoutBar-38);}
     pages=pageCount(cards.length,slots.perPage);
     bar.hidden=pages<2;
     page=Math.min(page,pages-1);
     const start=page*slots.perPage,end=start+slots.perPage;
     const rows=Math.max(1,Math.ceil(Math.min(cards.length-start,slots.perPage)/slots.cols));
     const height=heightWithoutBar-(pages>1?38:0);
     grid.style.setProperty("--fit-cols",slots.cols);
     grid.style.setProperty("--fit-height",Math.max(72,Math.min(305,Math.floor((height-6*(rows-1))/rows)))+"px");
     grid.classList.add("fit-curve-grid");
     cards.forEach((c,i)=>{c.hidden=i<start||i>=end;});
     stage.scrollTop=0;
   } else {
     const full=stage.clientHeight+(bar.hidden?0:bar.offsetHeight+4);
     const depth=view.offsetHeight+2;
     const needs=depth>full+1;
     bar.hidden=!needs;
     const capacity=Math.max(25,stage.clientHeight);
     stops=needs?fitStops(depth,capacity,fitUnits(view,capacity)):[0];
     pages=stops.length;
     page=Math.min(page,pages-1);
     const start=stops[page], end=stops[page+1]??depth;
     tail.style.height=Math.max(0,start+capacity-depth+4)+"px";
     if(pages>1){
       view.style.clipPath="inset("+start+"px 0 "+Math.max(0,depth-end-2)+"px 0)";
       // Hide focus targets that belong to another page, without touching tab state.
       const top=view.getBoundingClientRect().top;
       for(const node of view.querySelectorAll("a,button,input,select,textarea,summary,[tabindex]")){
         const rect=node.getBoundingClientRect(), off=rect.height>0&&(rect.top-top<start-2||rect.bottom-top>end+2);
         node.toggleAttribute("data-fit-offpage",off);
       }
     }else clearMasked(view);
     if(Math.abs(stage.scrollTop-start)>1)stage.scrollTop=start;
   }
   barState();
 }
 function clearMasked(view){
   view.style.clipPath="";
   view.querySelectorAll("[data-fit-offpage]").forEach(x=>x.removeAttribute("data-fit-offpage"));
 }
 function schedule(reset=false){
   if(reset){page=0;stage.scrollTop=0;}
   if(!pending)pending=requestAnimationFrame(refresh);
 }
 previous.addEventListener("click",()=>{page=Math.max(0,page-1);schedule();});
 next.addEventListener("click",()=>{page=Math.min(pages-1,page+1);schedule();});
 document.addEventListener("tago-section-change",()=>schedule(true));
 stage.addEventListener("click",e=>{
   if(e.target.closest('[role="tab"]'))schedule(true);
   else if(e.target.closest('summary'))schedule();
 });
 stage.addEventListener("keydown",e=>{
   if(e.target.closest('[role="tab"]'))schedule(true);
   if(!pages||pages===1||!["PageUp","PageDown"].includes(e.key)||e.target.matches("input,textarea,select"))return;
   e.preventDefault();page=Math.min(pages-1,Math.max(0,page+(e.key==="PageDown"?1:-1)));schedule();
 });
 addEventListener("resize",()=>schedule(true),{passive:true});
 refresh();
}
function initMobileFullscreen(){
 const area=document.querySelector(".top-actions");
 if(!area||!document.fullscreenEnabled||!document.documentElement.requestFullscreen)return;
 const button=document.createElement("button");button.type="button";button.className="fit-fullscreen";
 const enter='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
 const leave='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5"/></svg>';
 function paint(){
   const active=Boolean(document.fullscreenElement), message=active?"Salir de pantalla completa":"Pantalla completa";
   button.setAttribute("aria-label",message);button.title=message;button.setAttribute("aria-pressed",String(active));
   button.innerHTML=active?leave:enter;
 }
 paint();area.insertBefore(button,area.querySelector(".top-profile"));
 document.addEventListener("fullscreenchange",paint);
 button.addEventListener("click",async()=>{
   try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({navigationUI:"hide"});
   }catch{
      const feedback=document.getElementById("feedback");
      if(feedback)feedback.textContent="El navegador no dejó activar la pantalla completa.";
   }
 });
}
if(typeof window!=="undefined"){
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",fitPanels,{once:true});
 else fitPanels();
}
