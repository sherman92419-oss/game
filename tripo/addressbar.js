// Keeps the browser's address bar shrunk while playing on an iPhone.
// A page exactly as tall as the screen has nothing to scroll, and only a finger scrolling
// the page shrinks the bar. So here the page is much taller than the screen, with the game
// pinned on top. Once the bar is shrunk and the page is still, swipes no longer reach the page.
// The page must not be cut short or frozen while it glides: that broke taps in Vivaldi.
const agent = navigator.userAgent, html = document.documentElement;
const iPhone = /iPhone|iPod/.test(agent) && navigator.standalone !== true;
const safari = /Version\/\S+ Mobile\S* Safari/.test(agent);
const upright = matchMedia('(max-width: 860px) and (orientation: portrait)');
const REST = 600, STEP = 75, STILL_MS = 250; // px, px, ms. REST is a whole number of steps.

let wanted = false, on = false, down = false, from = null, block = null, timer, low = innerHeight, wide = innerWidth;

const typing = () => document.activeElement?.matches('input, textarea') ?? false;
// Screen heights with the bar showing and shrunk. Vivaldi reports the same number for both,
// so there the smallest height seen stands for "showing".
const probe = unit => {
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;top:0;width:0;visibility:hidden;pointer-events:none;height:100${unit}`;
  document.body.append(d);
  return d;
};
let small, large;
// How much the bar takes when it shows: 40px in Safari's Compact layout, 90 or more elsewhere.
const range = () => large.offsetHeight - small.offsetHeight;
const shrunk = () => innerHeight - (range() > 20 ? small.offsetHeight : low) > 25;

function measure() {
  if (innerWidth !== wide) { wide = innerWidth; low = innerHeight; } // the phone was turned
  else if (!typing()) low = Math.min(low, innerHeight);
  // Safari takes taps near the bottom edge for itself while its bar is shrunk, except in Compact.
  html.classList.toggle('barstrip', on && safari && range() > 45 && shrunk());
}
function settle() {
  clearTimeout(timer);
  timer = setTimeout(() => { if (on && !down && !typing() && Math.abs(scrollY - REST) > 1) scrollTo(0, REST); }, STILL_MS);
}
// Something under the finger, such as a long window, that can still scroll the way it moves.
function scrolls(node, dy) {
  for (let e = node; e && e !== document.body && e !== html; e = e.parentElement) {
    const room = e.scrollHeight - e.clientHeight;
    if (room > 1 && /auto|scroll/.test(getComputedStyle(e).overflowY) && (dy > 0 ? e.scrollTop > 0 : e.scrollTop < room - 1)) return true;
  }
  return false;
}
// Sliders, and things wider than their box, need sideways swipes.
function slides(node) {
  for (let e = node; e && e !== document.body && e !== html; e = e.parentElement) {
    if (e.matches('input') || (e.scrollWidth - e.clientWidth > 1 && /auto|scroll/.test(getComputedStyle(e).overflowX))) return true;
  }
  return false;
}
function update() {
  const now = wanted && upright.matches;
  if (now === on) return;
  on = now;
  html.classList.toggle('barroom', on);
  scrollTo(0, on ? REST : 0);
  measure();
}

// Call with true when the table opens and false when any other page does.
export function keepBarShrunk(yes) {
  if (!iPhone) return;
  wanted = yes;
  update();
}

// True when the bar is in the way and a swipe up would shrink it.
export const barShowing = () => on && !shrunk();

if (iPhone) {
  small = probe('svh');
  large = probe('lvh');
  // Places to stop, close together, so a swipe never glides far.
  for (let y = 0; y <= REST * 2.5; y += STEP) {
    const d = document.createElement('i');
    d.className = 'barstop';
    d.style.top = y + 'px';
    document.body.append(d);
  }
  upright.addEventListener('change', update);
  addEventListener('resize', measure);
  addEventListener('scroll', settle, { passive: true });
  let touched = null;
  // Listened to on the touched element itself too: if a redraw takes that off the page mid-swipe,
  // nothing else hears the rest of the touch.
  const follow = e => {
    if (e.target === touched) return;
    release();
    touched = e.target;
    touched.addEventListener('touchmove', move, { passive: false });
    for (const type of ['touchend', 'touchcancel']) touched.addEventListener(type, lift, { passive: true });
  };
  const release = () => {
    touched?.removeEventListener('touchmove', move);
    for (const type of ['touchend', 'touchcancel']) touched?.removeEventListener(type, lift);
    touched = null;
  };
  const lift = e => {
    down = e.touches.length > 0;
    if (!down) release();
    settle();
  };
  const move = e => {
    if (!on || !e.cancelable) return;
    if (e.touches.length > 1) { if (shrunk()) e.preventDefault(); return; }
    if (!from) return;
    const dx = e.touches[0].clientX - from.clientX, dy = e.touches[0].clientY - from.clientY;
    // Decided once, at the first movement. One that starts sideways can still turn up or down, so
    // those are stopped as well.
    if (block === null && (dx || dy)) block = (dy > 0 || shrunk()) && !(Math.abs(dy) >= Math.abs(dx) ? scrolls(e.target, dy) : slides(e.target));
    if (block) e.preventDefault();
  };
  addEventListener('touchstart', e => {
    down = true;
    block = null;
    from = e.touches.length === 1 ? e.touches[0] : null;
    follow(e);
  }, { passive: true });
  for (const type of ['touchend', 'touchcancel']) addEventListener(type, lift, { passive: true });
  addEventListener('touchmove', move, { passive: false });
}
