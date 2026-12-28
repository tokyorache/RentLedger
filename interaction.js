// The installed app suppresses page gestures only; browser tabs keep normal zoom.
export function installInteractionPolicy(doc=document, win=window) {
  const root=doc.documentElement;
  const mode=win.matchMedia('(display-mode: standalone)');
  const standalone=()=>mode.matches || win.navigator.standalone===true;
  const sync=()=>root.toggleAttribute('data-installed',standalone());
  sync();
  mode.addEventListener?.('change',sync);
  // Safari's proprietary gesture events complement touch-action where supported.
  // Never cancel touchstart/end, scrolling, wheel or keyboard shortcuts.
  const preventPageGesture=event=>{
    if(standalone() && event.cancelable) event.preventDefault();
  };
  for(const name of ['gesturestart','gesturechange'])
    doc.addEventListener(name,preventPageGesture,{passive:false});
  // Safari may treat programmatically focused content as focus-visible after touch.
  // Keep the focus destination for navigation/assistive technology.
  doc.addEventListener('pointerdown',()=>{root.dataset.input='pointer';},{capture:true,passive:true});
  doc.addEventListener('keydown',event=>{
    if(!event.metaKey&&!event.ctrlKey&&!event.altKey)root.dataset.input='keyboard';
  },true);
}
