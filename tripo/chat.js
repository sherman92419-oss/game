// Chat and danmaku: lines typed by players float across the screen from right to left,
// and the chat window keeps everything said in this room. The room sends
// { t: 'chat', m } for each new line and { t: 'chatlog', list } to whoever joins.
import { t, language } from './strings.js';

const MAX = 60; // the same limit as the room's CHAT_MAX
const store = {
  get(k) { try { return localStorage.getItem('trip-o:' + k) ?? ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem('trip-o:' + k, v); } catch {} },
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const phone = matchMedia('(max-width: 600px)');
const chat = { list: [], unread: 0, lanes: [], fly: store.get('danmaku') !== '0', send: null, you: () => null, toast: null };
const clean = s => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX);
const hue = id => [...String(id)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e) e[k] = v; else e.setAttribute(k, v);
  e.append(...kids.filter(k => k != null && k !== false));
  return e;
}
const svg = path => {
  const s = h('span', { className: 'icon', ariaHidden: 'true' });
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return s;
};
const BUBBLE = '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.500h8M8 12.500h5"/>';
const CROSS = '<path d="M6 6l12 12M18 6L6 18"/>';

// ---- The window --------------------------------------------------------------
let box, list, input, sky;
function build() {
  if (box?.dataset.lang === language()) return;
  if (box) { box.remove(); sky.remove(); } // the language changed

  list = h('ul', { className: 'chatlist', ariaLive: 'polite' });
  input = h('input', { className: 'field', maxLength: MAX, autocomplete: 'off', enterKeyHint: 'send', placeholder: t('chatSay'), ariaLabel: t('chatSay') });
  const form = h('form', { className: 'chatform', onsubmit: e => { e.preventDefault(); say(input.value); input.value = ''; input.focus(); } },
    input, h('button', { className: 'btn primary', type: 'submit' }, t('chatSend')));
  const fly = h('input', { type: 'checkbox', checked: chat.fly, onchange: e => {
    chat.fly = e.target.checked;
    store.set('danmaku', chat.fly ? '1' : '0');
    if (!chat.fly) sky.replaceChildren();
  } });
  box = h('dialog', { className: 'chatbox', ariaLabel: t('chat') },
    h('div', { className: 'chathead' }, h('h2', {}, t('chat')),
      h('button', { className: 'link iconbtn', type: 'button', title: t('close'), ariaLabel: t('close'), onclick: () => box.close() }, svg(CROSS))),
    list, form, h('label', { className: 'chatopt' }, fly, h('span', {}, t('chatDanmaku'))));
  box.dataset.lang = language();
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); box.close(); } });
  box.addEventListener('close', paintDots);
  sky = h('div', { className: 'danmaku', ariaHidden: 'true' });
  document.body.append(box, sky);
}

// At the table the window sits above your own hand, so you can still see your cards.
function place() {
  if (!box?.open) return;
  const hand = document.querySelector('.game .mine')?.getBoundingClientRect();
  const bottom = hand?.height ? Math.max(8, innerHeight - hand.top + 8) : null;
  box.style.bottom = bottom ? bottom + 'px' : '';
  box.style.maxHeight = bottom ? `min(460px, ${Math.max(220, innerHeight - bottom - 64)}px)` : '';
}
addEventListener('resize', place);

function openChat() {
  build();
  if (box.open) return box.close();
  chat.unread = 0;
  box.show();
  place();
  paint();
  paintDots();
  if (!phone.matches) input.focus();
}

function paint() {
  if (!box?.open) return;
  const me = chat.you();
  list.replaceChildren(...(chat.list.length ? chat.list.map(m => h('li', {},
    h('span', { className: 'chatface', style: `background:hsl(${hue(m.id)} 45% 45%)` }, [...m.name][0] ?? '?'),
    h('div', {}, h('b', {}, m.name, m.id === me ? h('span', { className: 'chatyou' }, t('chatYou')) : null), h('p', {}, m.text))))
    : [h('li', { className: 'chatempty' }, t('chatEmpty'))]));
  list.scrollTop = list.scrollHeight;
}

// Every chat button shows the same count of unread lines.
function paintDots() {
  for (const d of document.querySelectorAll('.chatdot')) {
    d.hidden = !chat.unread;
    d.textContent = chat.unread > 9 ? '9+' : chat.unread;
  }
}

export function chatButton() {
  const b = h('button', { className: 'link tool chatbtn', type: 'button', title: t('chat'), ariaLabel: t('chat'), onclick: openChat },
    svg(BUBBLE), h('span', { className: 'word' }, t('chat')), h('b', { className: 'chatdot', hidden: true }));
  queueMicrotask(paintDots);
  return b;
}

// ---- Danmaku -------------------------------------------------------------------
function float(m) {
  if (!chat.fly) return;
  build();
  if (calm.matches) return chat.toast?.(`${m.name}: ${m.text}`);
  const row = phone.matches ? 30 : 34, rows = Math.max(1, Math.floor(sky.clientHeight / row)), now = Date.now();
  let lane = 0;
  for (let i = 0; i < rows; i++) if ((chat.lanes[i] ?? 0) < (chat.lanes[lane] ?? 0)) lane = i;
  const line = h('span', { style: `top:${lane * row}px` }, h('i', { style: `color:hsl(${hue(m.id)} 80% 72%)` }, m.name), m.text);
  sky.append(line);
  const width = line.offsetWidth, far = innerWidth + width + 40, speed = phone.matches ? 90 : 160;
  const time = far / speed * 1000;
  chat.lanes[lane] = Math.max(now, chat.lanes[lane] ?? 0) + (width + 60) / speed * 1000; // the next line waits until this one has fully come in
  line.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-far}px)` }], { duration: time, easing: 'linear' }).onfinish = () => line.remove();
}

// ---- Messages ------------------------------------------------------------------
function add(m, fly = true) {
  const line = { id: String(m?.id ?? ''), name: clean(m?.name) || '?', text: clean(m?.text) };
  if (!line.text) return;
  chat.list.push(line);
  if (chat.list.length > 100) chat.list.shift();
  if (fly && !box?.open) chat.unread++;
  paint();
  paintDots();
  if (fly) float(line);
}

// Lines are sent one at a time, a little apart, because the room ignores lines that come too fast.
let nextAt = 0;
function say(text) {
  text = clean(text);
  if (!text || !chat.send) return;
  const wait = Math.max(0, nextAt - Date.now());
  nextAt = Date.now() + wait + 650;
  setTimeout(() => chat.send?.({ t: 'chat', text }), wait);
}

// Returns true when the message was for the chat.
export function chatMessage(msg) {
  if (msg.t === 'chat') { add(msg.m); return true; }
  if (msg.t === 'chatlog' && Array.isArray(msg.list)) {
    chat.list = [];
    for (const m of msg.list.slice(-100)) add(m, false);
    chat.unread = 0;
    paintDots();
    return true;
  }
  return false;
}

// send(message) goes to the room, you() is the player's own id, toast(text) shows a message.
export function chatSetup({ send, you, toast }) {
  chat.send = send;
  chat.you = you;
  chat.toast = toast;
}

// Leaving the room forgets what was said.
export function chatReset() {
  chat.list = [];
  chat.unread = 0;
  chat.lanes = [];
  chat.send = null;
  nextAt = 0;
  if (box) { box.close(); sky.replaceChildren(); paint(); }
}
