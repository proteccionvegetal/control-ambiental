(() => {
  const dialog=document.getElementById("lc-intro");
  const skip=document.getElementById("lc-skip");
  const replay=document.getElementById("lc-replay");
  const url=new URL(location.href);
  const key="lemar:control:intro:v3";
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  if(!dialog?.showModal || url.searchParams.has("panel"))return;
  let hideTimer,finishTimer;
  function finish(){if(dialog.open)dialog.close();}
  function start() {
    if(dialog.open)return;
    dialog.classList.remove("lcb-leaving");
    dialog.showModal();
    try {sessionStorage.setItem(key,"seen");} catch {}
    if(!reduced.matches){
      hideTimer=setTimeout(()=>dialog.classList.add("lcb-leaving"),2900);
      finishTimer=setTimeout(finish,3260);
    }
  }
  dialog.addEventListener("close",()=>{
    clearTimeout(hideTimer);clearTimeout(finishTimer);
    dialog.classList.remove("lcb-leaving");
  });
  skip.addEventListener("click",finish);
  if(replay){replay.hidden=false;replay.addEventListener("click",start);}
  if(url.searchParams.get("instalar")==="1")return;
  if(url.searchParams.get("intro")==="1"){start();return;}
  if(url.hash||reduced.matches)return;
  try {if(sessionStorage.getItem(key)==="seen")return;} catch {}
  start();
})();
