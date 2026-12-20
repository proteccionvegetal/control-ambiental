(() => {
  const dialog = document.getElementById("lc-intro"), skip = document.getElementById("lc-skip");
  const url = new URL(location.href), key = "lemar:control:intro:v1";
  if (!dialog?.showModal || url.hash || url.searchParams.has("panel") ||
      url.searchParams.get("instalar")==="1" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try { if (sessionStorage.getItem(key)==="seen") return; } catch {}
  let hideTimer, finishTimer;
  function finish() { if (dialog.open) dialog.close(); }
  skip.addEventListener("click",finish);
  dialog.addEventListener("close",()=>{clearTimeout(hideTimer);clearTimeout(finishTimer);},{once:true});
  dialog.showModal();
  try { sessionStorage.setItem(key,"seen"); } catch {}
  hideTimer=setTimeout(()=>dialog.classList.add("lcb-leaving"),2900);
  finishTimer=setTimeout(finish,3260);
})();
