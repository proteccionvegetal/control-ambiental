(() => {
 const dialog=document.getElementById("lc-intro");
 const enter=document.getElementById("lc-enter");
 const replay=document.getElementById("lc-replay");
 const url=new URL(location.href);
 const key="lemar:control:intro:v5";
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 const phone=matchMedia("(pointer:coarse)").matches||/Android|iPhone/i.test(navigator.userAgent);
 const android=/Android/i.test(navigator.userAgent);
 const hasFullDisplay=matchMedia("(display-mode: fullscreen)").matches;
 const installed=matchMedia("(display-mode: standalone)").matches||
  (matchMedia("(display-mode: fullscreen)").matches&&!document.fullscreenElement)||
  matchMedia("(display-mode: minimal-ui)").matches||navigator.standalone;
 if(!dialog?.showModal || url.searchParams.has("panel"))return;
 let hideTimer,finishTimer,allowWithoutFull=false;
 const note=document.getElementById("lc-entry-note");
 const needsGesture=()=>phone&&!document.fullscreenElement&&!hasFullDisplay&&(android||!installed);
 const needsAuto=()=>Boolean(installed&&!needsGesture());
 function finish(){if(dialog.open)dialog.close();}
 function start(auto){ 
   if(dialog.open)return;
   enter.hidden=auto;
   allowWithoutFull=false;note.hidden=true;
   enter.textContent=installed?"Entrar":"Entrar en navegador";
   dialog.classList.remove("lcb-leaving");
   dialog.showModal();
   try {sessionStorage.setItem(key,"seen");} catch {}
   if(auto){
     if(!reduced.matches)hideTimer=setTimeout(()=>dialog.classList.add("lcb-leaving"),2550);
     finishTimer=setTimeout(finish,reduced.matches?220:2900);
   }
 }
 dialog.addEventListener("close",()=>{
   clearTimeout(hideTimer);clearTimeout(finishTimer);
   dialog.classList.remove("lcb-leaving");
 });
 enter.addEventListener("click",async()=>{
   if(needsGesture()&&!allowWithoutFull){
     try{
       if(!document.fullscreenEnabled||!document.documentElement.requestFullscreen)throw new Error("Modo no disponible");
       await document.documentElement.requestFullscreen({navigationUI:"hide"});
     }catch{
       note.textContent="Este visor no permite pantalla completa. Podés abrir el enlace en Chrome o seguir sin ocultar las barras.";
       note.hidden=false;
       enter.textContent="Seguir sin pantalla completa";allowWithoutFull=true;
       return;
     }
   }
   finish();
 });
 if(replay){replay.hidden=false;replay.addEventListener("click",()=>start(needsAuto()));}
 if(url.searchParams.get("instalar")==="1"||url.searchParams.has("sin-intro"))return;
 if(url.searchParams.get("intro")==="1"){start(needsAuto());return;}
 if(!phone&&!installed&&url.hash)return;
 try {if(!needsGesture()&&sessionStorage.getItem(key)==="seen")return;} catch {}
 if(!installed&&reduced.matches&&!phone)return;
 start(needsAuto());
})();
