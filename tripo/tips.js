// Short explanations beside the mouse. Browsers show an element's title only after a long
// wait, and in their own colors. This shows it almost at once, in the game's. Nothing to call:
// set title as usual. Every game can use this file as is, with .hovertip in style.css.
const DELAY_MS = 80, GAP = 8; // ms, px
const tip = Object.assign(document.createElement('div'), { className: 'hovertip', popover: 'manual' }); // a popover also shows above dialogs
tip.setAttribute('aria-hidden', 'true'); // screen readers already have the label
let from = null, timer;

function hide() {
  clearTimeout(timer);
  watch.disconnect();
  if (tip.isConnected) tip.remove();
  from = null;
}
// The browser must not show its own as well, so the text moves out of title.
function take(e) {
  const text = e.getAttribute('title');
  if (text === null) return;
  e.dataset.tip = text;
  e.removeAttribute('title');
  if (!e.hasAttribute('aria-label')) e.setAttribute(e.textContent.trim() ? 'aria-description' : 'aria-label', text);
}
function show() {
  if (!from?.isConnected) return hide();
  const text = from.dataset.tip;
  if (!text || from.innerText?.trim() === text) return; // it already says so
  tip.textContent = text;
  if (!tip.isConnected) {
    document.body.append(tip);
    tip.showPopover?.();
  }
  const a = from.getBoundingClientRect(), b = tip.getBoundingClientRect(), below = a.bottom + GAP;
  tip.style.left = Math.max(GAP, Math.min(innerWidth - b.width - GAP, a.left + a.width / 2 - b.width / 2)) + 'px';
  tip.style.top = (below + b.height > innerHeight - GAP ? Math.max(GAP, a.top - b.height - GAP) : below) + 'px';
}
// The page can be redrawn, or the text can change, while the mouse rests.
const watch = new MutationObserver(() => {
  if (!from.isConnected) return hide();
  if (!from.hasAttribute('title')) return;
  take(from);
  if (tip.isConnected) show();
});

document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const at = e.target.closest?.('[title], [data-tip]') ?? null;
  if (at === from) return;
  hide();
  if (!at) return;
  take(at);
  from = at;
  watch.observe(document.body, { childList: true, subtree: true, attributeFilter: ['title'] });
  timer = setTimeout(show, DELAY_MS);
});
document.documentElement.addEventListener('pointerleave', hide);
for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, () => { clearTimeout(timer); tip.remove(); }, { capture: true, passive: true });
addEventListener('resize', hide);
