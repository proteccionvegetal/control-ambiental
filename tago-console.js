export function initCompactConsole() {
  const $ = id => document.getElementById(id);
  const make = (tag, css = "") => Object.assign(document.createElement(tag), {className: css});
  const main = $("contenido"), rail = document.querySelector(".rail");
  const labels = {invernadero:"Invernadero", camara:"Cámara", oficina:"Oficina"};
  const views = new Map();
  let prop = 0;
  const stage = make("div","tago-stage");
  const routes = [
    ["resumen","Inicio",[$("resumen"), document.querySelector(".lc-clock-module"), document.querySelector(".quick-grid")]],
    ["ambientes","Ambientes",[$("ambientes")]], ["curvas","Curvas",[$("curvas")]], ["camaras","Cámaras",[$("camaras")]],
    ["historial","Historial",[$("historial")]], ["circuito","Circuito",[$("circuito")]],
    ["bandeja","Alertas",[$("bandeja")]], ["windows","Monitores",[$("windows"), $("remote-sync")]]
  ];
  for (const [key,label,nodes] of routes) {
    const view = make("div","tago-view");
    view.setAttribute("role","region");
    view.setAttribute("aria-label",label);
    view.tabIndex = 0;
    view.append(...nodes);
    stage.append(view);
    views.set(key,view);
  }
  const badge=make("div","tago-status");
  badge.textContent="SIMULACIÓN · NO CONTROLA EQUIPOS REALES";
  main.prepend(badge,document.querySelector(".toolbar"),$("feedback"),stage);
  document.querySelector(".notice").remove();
  document.querySelector(".layout").remove();
  const actions=make("div","tago-system-actions");
  actions.append($("install"),$("lc-replay"),document.querySelector('.top-actions a[href="./documentacion.html"]'));
  views.get("windows").append(actions);
  function tabs(parent, label, entries, onchange) {
    const list=make("div","tago-tabs"), body=make("div","tago-tabpanels"), prefix="tago-tab-"+(++prop);
    list.setAttribute("role","tablist");list.setAttribute("aria-label",label);
    function select(i) {
      buttons.forEach((b,j)=>{
        b.tabIndex=i===j?0:-1;
        b.setAttribute("aria-selected",String(i===j));
        entries[j][1].hidden=i!==j;
      });
      onchange?.(i);
    }
    const buttons=entries.map(([name,panel],i)=>{
      const b=make("button"); b.textContent=name;b.type="button";b.id=prefix+"-"+i;
      panel.id ||= b.id+"-panel";
      b.setAttribute("role","tab"); b.setAttribute("aria-controls",panel.id);
      panel.setAttribute("role","tabpanel");panel.setAttribute("aria-labelledby",b.id);
      b.addEventListener("click",()=>{select(i);stage.scrollTop=0;});
      b.addEventListener("keydown",e=>{
        const next={ArrowRight:(i+1)%entries.length,ArrowLeft:(i+entries.length-1)%entries.length,Home:0,End:entries.length-1}[e.key];
        if(next!==undefined){e.preventDefault();select(next);buttons[next].focus();}
      });
      list.append(b);body.append(panel);return b;
    });
    parent.append(list,body);
    select(0);
    return {select,buttons};
  }
  const home=views.get("resumen");
  $("resumen").hidden=true;
  const homeNow=make("div","home-now");
  homeNow.append($("tago-home-readings"),document.querySelector(".quick-grid"));
  tabs(home,"Resumen ambiental",[["Resumen",homeNow],["Mín. y máx.",$("tago-home-period")]],i=>home.classList.toggle("home-period-active",i===1));
  const env=$("environment-grid");
  const envEntries=[...env.children].map(card=>{
    const blocks=[["Lecturas",[card.querySelector(".metrics")]],
      ...[...card.querySelectorAll(".environment-controls")].map((block,i)=>[["Objetivos","Equipos","Escenarios"][i],[block]])];
    blocks.at(-1)[1].push(card.querySelector(".reset-env"));
    const inner=make("div","tago-environment-tabs");card.append(inner);
    tabs(inner,"Vista del ambiente",blocks.map(([title,nodes])=>{
      const panel=make("div","tago-inner");panel.append(...nodes);return [title,panel];
    }));
    return [labels[card.dataset.env],card];
  });
  const envTabs=tabs(env,"Ambiente",envEntries);
  const cameras=$("camera-grid");
  tabs(cameras,"Ubicación de la cámara",[...cameras.children].map(card=>[labels[card.dataset.env],card]));
  const chart=$("chart"), groups=[...chart.children];
  const all=make("div","tago-all-curves");
  // Keep one live chart DOM per sensor, moving it only when the grouping changes.
  const cards=groups.map(group=>[...group.querySelectorAll(".curve-card")]);
  cards.forEach((set,i)=>set.forEach(card=>{card.dataset.tagoZone=labels[groups[i].dataset.env];}));
  tabs(chart,"Curvas por ambiente",[["Todas",all],...groups.map(g=>[labels[g.dataset.env],g])],i=>{
    if(i===0) all.append(...cards.flat());
    else groups.forEach((g,j)=>g.querySelector(".curve-grid").append(...cards[j]));
  });
  const hist=$("historial"), filters=$("lc-h-form"), filterPane=make("div"), plot=make("div"), table=make("div"), status=make("div");
  filterPane.append(filters);
  plot.append(...["lc-h-data","lc-h-legend","lc-h-plot","lc-h-analysis"].map($));
  table.append($("lc-h-table"),hist.querySelector(".lc-h-method"));
  status.append($("lc-h-error"),$("lc-h-status"));hist.append(status);
  filters.querySelector(".lc-h-cycle").open=false;
  const historyTabs=tabs(hist,"Historial",[["Filtros",filterPane],["Gráfico",plot],["Tabla",table]]);
  filters.addEventListener("submit",()=>{
    if(!$("lc-h-error").textContent){historyTabs.select(1);historyTabs.buttons[1].focus();stage.scrollTop=0;}
  });
  $("windows").open=true;
  function dispatch(){
    const hash=location.hash.slice(1);
    const view=views.has(hash)?hash:hash.startsWith("ambiente-")?"ambientes":"resumen";
    if(hash.startsWith("ambiente-")){
      const index=envEntries.findIndex(([,card])=>card.id===hash);if(index>=0)envTabs.select(index);
    }
    for(const [key,node] of views)node.hidden=key!==view;
    for(const a of rail.querySelectorAll("a")){
      if(a.hash==="#"+view)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");
    }
    stage.scrollTop=0;
    document.dispatchEvent(new Event("tago-section-change"));
  }
  document.addEventListener("click",e=>{
    const a=e.target.closest("a[href^='#']");
    if(!a || e.defaultPrevented || !views.has(a.hash.slice(1)) || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
    e.preventDefault();
    if(location.hash!==a.hash) window.history.pushState(null,"",a.hash);
    dispatch();
  });
  addEventListener("popstate",dispatch);
  addEventListener("hashchange",dispatch);
  document.body.classList.add("tago-compact");
  dispatch();
}
