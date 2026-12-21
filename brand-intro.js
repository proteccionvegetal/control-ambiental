(() => {
 const dialog=document.getElementById("lc-intro");
 const enter=document.getElementById("lc-enter");
 const replay=document.getElementById("lc-replay");
 const url=new URL(location.href);
 const key="lemar:control:intro:v4";
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 const phone=matchMedia("(pointer:coarse)").matches||/Android|iPhone/i.test(navigator.userAgent);
 const installed=matchMedia("(display-mode: standalone)").matches||
  (matchMedia("(display-mode: fullscreen)").matches&&!document.fullscreenElement)||
  matchMedia("(display-mode: minimal-ui)").matches||navigator.standalone;
 if(!dialog?.showModal || url.searchParams.has("panel"))return;
 let hideTimer,finishTimer;
 function finish(){if(dialog.open)dialog.close();}
 function start(auto){ 
   if(dialog.open)return;
   enter.hidden=auto;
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
 enter.addEventListener("click",()=>{
   if(phone&&document.fullscreenEnabled&&!document.fullscreenElement){
     document.documentElement.requestFullscreen({navigationUI:"hide"}).catch(()=>{});
   }
   finish();
 });
 if(replay){replay.hidden=false;replay.addEventListener("click",()=>start(Boolean(installed)));}
 if(url.searchParams.get("instalar")==="1"||url.searchParams.has("sin-intro"))return;
 if(url.searchParams.get("intro")==="1"){start(Boolean(installed));return;}
 if(!phone&&!installed&&url.hash)return;
 try {if(sessionStorage.getItem(key)==="seen")return;} catch {}
 if(!installed&&reduced.matches&&!phone)return;
 start(Boolean(installed));
})();
