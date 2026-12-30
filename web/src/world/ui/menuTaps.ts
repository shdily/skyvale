// Menus use ordinary buttons. On iOS and Android the second finger of a
// two-thumb gesture need not generate a click. Complete that tap on release
// and cancel only its compatibility click. Drag/hold controls own pointers
// themselves, so they must never pass through this bridge.
const guideFooter = '.dialog--scroll-body > .dialog__foot > button.btn';
const unavailable = ':disabled,[aria-disabled="true"]';
const icons = [
  '#world-travel-actions > button:not([data-fullscreen-trigger])',
  '#world-weather-actions button', '.world__mission-switch', '.route-fold',
  '.room-tools button', '.room-modes button', '.room-extra > button.btn',
  '.camp-record', '.world__detail-switch',
  '.world__cores-pill', '.city-open', '.world__sector-pill', '.world__objective-actions button',
  '.world__spark-comms-close', '.travel-chart__pin', '.sj-close', '.hall-trial header button', '.wind-lamp-close',
  '.field-party button', '.field-bearing', '.world__log-head button',
  '.world__preferences > .wp-tabs > button', '.world__preferences .wp-choices > button[aria-pressed]',
  '.travel-chart__tools button', '.travel-chart__dismiss', '.travel-chart__index header button',
  '.voyage-book button[aria-label^="关闭"]', '.rpg-close', '.dialog__head button[aria-label="关闭"]',
  '.traveller-picker button[aria-label^="关闭"]', '.companion-roster button[aria-label^="关闭"]',
  '.partner-gestures button', '.travel-chart__actions button', '.travel-chart__index button',
  '.world__citizen > button.city-service', '.world__hud-bottom .world__island-actions > button',
  '.wild-meet-hud__lock', '.wild-meet-hud__quiet',
  // Capture confirmation follows an output. Only the exit follows the title.
  '.world__capture-head > strong + button', '.visit > header > button',
  '.secret-crown > button.secret-icon', guideFooter,
  '.sbp__head-side > button[aria-label="返回伙伴选择"]', '.badge-wall__head > button', '.stv__collapse',
  '[data-quick-tap]',
].join(',');
const slop = 9;
type Press = {button:HTMLButtonElement;x:number;y:number;pointer?:number;drag?:boolean};
type Release = {x:number;y:number;time:number;pointer?:number;exactOnly?:boolean};
const nearby = (a:{x:number;y:number}, b:{clientX:number;clientY:number}) =>
  Math.hypot(b.clientX-a.x,b.clientY-a.y)<=slop;

// The optional diagnostics panel receives only the release clock, never
// the element, gesture coordinates or the player's selected destination.
let sample: ((releasedAt:number)=>void) | undefined;
export function observeMenuReleases(callback:(releasedAt:number)=>void) {
  sample=callback;
  return ()=>{ if(sample===callback)sample=undefined; };
}

export function bindMenuTaps(root: HTMLElement) {
  const presses = new Map<number,Press>();
  const pointers = new Map<number,Press>();
  const pending:Release[] = [];
  const clear = () => {presses.clear(); pointers.clear(); pending.length=0;};
  const menuButton = (target:EventTarget|null) => {
    const button=target instanceof Element ? target.closest(icons) : null;
    if (!(button instanceof HTMLButtonElement) || button.matches(unavailable)) return;
    // Spirit upgrades share the footer markup. Only guide dialogue opts in.
    if (button.matches(guideFooter) && !button.closest('[role="dialog"]')?.querySelector('.guide-visit')) return;
    if (root.contains(button) || button.closest('[role="dialog"],dialog')) return button;
  };
  // Pointer IDs and Touch identifiers are separate namespaces on WebKit.
  // Pair the two downs by button and origin, in either dispatch order.
  const findPress = (contacts:Map<number,Press>, button:HTMLButtonElement, e:Touch|PointerEvent) => {
    for (const [key,start] of contacts) {
      if (start.pointer==null && start.button===button && nearby(start,e)) return key;
    }
  };
  const forgetAt = (e:{clientX:number;clientY:number;pointerId?:number}) => {
    for (let i=pending.length-1;i>=0;i--) {
      const tap=pending[i];
      if (!nearby(tap,e)) continue;
      // A different finger can hit the canvas exposed by a closing sheet.
      // It owns any new untyped click, but not the old finger's delayed one.
      if (tap.pointer!=null && e.pointerId!==tap.pointer) tap.exactOnly=true;
      else pending.splice(i,1);
    }
  };
  const newPress = (e:PointerEvent) => {
    const button=e.pointerType==='touch' && menuButton(e.target);
    if (!button) {forgetAt(e);return;}
    const key=findPress(presses,button,e);
    if (key!=null) presses.get(key)!.pointer=e.pointerId;
    else pointers.set(e.pointerId,{button,x:e.clientX,y:e.clientY});
  };
  const pointerChange = (e:PointerEvent) => {
    // A pointer-only press never gets a synthetic tap. Its native click wins.
    if (e.type!=='pointermove' && pointers.delete(e.pointerId)) forgetAt(e);
    if (!presses.size) return;
    // A pointer sample can cross the drag threshold between two TouchEvents.
    for (const start of presses.values()) {
      if (start.pointer===e.pointerId && (e.type==='pointercancel' || !nearby(start,e))) start.drag=true;
    }
  };
  // Keep a separate, single-use receipt per release. A new joystick press or
  // a second simultaneous menu release must not erase the first one's receipt.
  const compatibility = (e:MouseEvent) => {
    if (!pending.length || !e.isTrusted || !e.detail) return;
    const pointer=e as Partial<PointerEvent>;
    if (pointer.pointerType && pointer.pointerType!=='touch') return;
    const id=pointer.pointerType==='touch' && (pointer.pointerId??0)>0 ? pointer.pointerId : undefined;
    const index=pending.findIndex(tap=>e.timeStamp>=tap.time && e.timeStamp-tap.time<=650 &&
      (id==null ? !tap.exactOnly : tap.pointer==null || id===tap.pointer) && nearby(tap,e));
    if (index<0) return;
    pending.splice(index,1);
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const begin = (e:TouchEvent) => {
    for (const t of e.changedTouches) {
      presses.delete(t.identifier);
      const button=menuButton(t.target);
      // A touch-only device has no pointerdown to supersede a late click.
      if (!button) {forgetAt(t);continue;}
      const pointer=findPress(pointers,button,t);
      if (pointer!=null) pointers.delete(pointer);
      presses.set(t.identifier,{button,x:t.clientX,y:t.clientY,pointer});
    }
  };
  const moving = (e:TouchEvent) => {
    if (!presses.size) return;
    for (const t of e.changedTouches) {
      const start=presses.get(t.identifier);
      if (start && !nearby(start,t)) start.drag=true;
    }
  };
  const cancel = (e:TouchEvent) => {
    for (const t of e.changedTouches) presses.delete(t.identifier);
  };
  const finish = (e:TouchEvent) => {
    if (!presses.size) return;
    moving(e);
    const prevented=e.defaultPrevented;
    let act:HTMLButtonElement|undefined;
    for (const t of e.changedTouches) {
      const key=t.identifier;
      const start=presses.get(key);
      presses.delete(key);
      if (!start || prevented) continue;
      if (e.cancelable) e.preventDefault();
      else {
        // Non-primary touches may never generate a click. Retain only scalar
        // coordinates and a bounded number of recent contacts, never DOM nodes.
        while (pending.length && (pending.length>=16 || e.timeStamp-pending[0].time>650)) pending.shift();
        pending.push({x:t.clientX,y:t.clientY,time:e.timeStamp,pointer:start.pointer});
      }
      if (start.drag || act) continue;
      const {button}=start;
      if (!button.isConnected || button.matches(unavailable)) continue;
      // Do not click through a sheet that opened under a stationary thumb.
      const top=document.elementFromPoint(t.clientX,t.clientY);
      if (top && button.contains(top)) act=button;
    }
    if (act) {
      sample?.(e.timeStamp);
      act.click();
    }
  };
  const passive={capture:true,passive:true};
  window.addEventListener('pointerdown',newPress,passive);
  window.addEventListener('pointermove',pointerChange,passive);
  window.addEventListener('pointerup',pointerChange,passive);
  window.addEventListener('pointercancel',pointerChange,passive);
  window.addEventListener('click',compatibility,true);
  document.addEventListener('touchstart',begin,passive);
  document.addEventListener('touchmove',moving,passive);
  document.addEventListener('touchend',finish,{capture:true,passive:false});
  document.addEventListener('touchcancel',cancel,passive);
  window.addEventListener('blur',clear);
  window.addEventListener('pagehide',clear);
  window.addEventListener('orientationchange',clear);
  document.addEventListener('visibilitychange',clear);
  return () => {
    clear();
    window.removeEventListener('pointerdown',newPress,true);
    window.removeEventListener('pointermove',pointerChange,true);
    window.removeEventListener('pointerup',pointerChange,true);
    window.removeEventListener('pointercancel',pointerChange,true);
    window.removeEventListener('click',compatibility,true);
    document.removeEventListener('touchstart',begin,true);
    document.removeEventListener('touchmove',moving,true);
    document.removeEventListener('touchend',finish,true);
    document.removeEventListener('touchcancel',cancel,true);
    window.removeEventListener('blur',clear);
    window.removeEventListener('pagehide',clear);
    window.removeEventListener('orientationchange',clear);
    document.removeEventListener('visibilitychange',clear);
  };
}
