(() => {
  const node=document.querySelector('[data-gr-qr]');
  if(node&&typeof qrcode==='function'){
    const qr=qrcode(0,'M');qr.addData(new URL(node.dataset.verificationPath,location.origin).href);qr.make();node.innerHTML=qr.createSvgTag({cellSize:3,margin:4,scalable:true});
  }
  document.querySelector('[data-gr-print]')?.addEventListener('click',()=>window.print());
})();
