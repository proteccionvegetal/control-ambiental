(() => {
 const link=document.getElementById("tago-manifest");
 if(link && /Android/i.test(navigator.userAgent))link.href="./manifest-mobile.webmanifest?v=1";
})();
