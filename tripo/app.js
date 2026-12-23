import { links, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { connect, playersHere, trace, VERSION } from './net.js';
import { t, LANGUAGES, language, setLanguage } from './strings.js';
import { CHANGES } from './changes.js';
import { randomName } from './names.js';
import { BACKEND, LOG_REPO, LOG_BRANCH, GAMES_URL } from './config.js';
import { cleanName, NAME_MAX, MISS_MS, HIT_MS, COLLECT_MS, MESSAGE_MS, BETWEEN_MS } from './room.js';
import './tips.js';
import { entryName, logFile, githubLink } from './debuglog.js';
import { keepBarShrunk, barShowing } from './addressbar.js';
import { LEVELS, PRESETS, TRAITS, TRAIT_MAX, levelOf } from './bot.js';
import qrcode from './vendor/qrcode.js';
import { chatButton, chatMessage, chatSetup, chatReset } from './chat.js';

const BUILD = document.querySelector('meta[name=build]')?.content || 'unknown'; // changes with every update
const $app = document.getElementById('app');
const store = {
  get(k) { try { return localStorage.getItem('trip-o:' + k) ?? ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem('trip-o:' + k, v); } catch {} },
};

// el('button.btn', { onclick }, child, ...) builds DOM. Text is never parsed as HTML.
function el(spec, props = {}, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}

const toasts = []; // shown one after another, so none is lost
function toast(text, onShow, gap = 250) { // gap: the pause before the next message // onShow runs the moment the message appears
  if (toasts.some(x => x.text === text) || toasts.length > 5) return onShow?.();
  toasts.push({ text, onShow, gap });
  if (toasts.length === 1) nextToast();
}
// Looks like every other message, but stays until sticky(null). Others show below it.
let stuck;
function sticky(text) {
  const old = stuck;
  if (old) {
    old.classList.remove('show');
    setTimeout(() => old.remove(), 300);
  }
  stuck = text && el('.toast', { role: 'alert' }, text);
  if (stuck) {
    document.body.append(stuck);
    stuck.offsetWidth; // lets it slide in like the others
    stuck.classList.add('show');
  }
  document.getElementById('toast').style.top = stuck ? 14 + stuck.offsetHeight + 8 + 'px' : '';
}
function nextToast() {
  const e = document.getElementById('toast');
  if (!toasts.length) return;
  e.textContent = toasts[0].text;
  e.classList.add('show');
  toasts[0].onShow?.();
  setTimeout(() => {
    e.classList.remove('show');
    setTimeout(() => { toasts.shift(); nextToast(); }, 300 + toasts[0].gap);
  }, MESSAGE_MS);
}

// ---- Cards -----------------------------------------------------------------
const icon = path => {
  const s = el('span.icon', { ariaHidden: 'true' });
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  return s;
};
const BOOK = '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.300c-.7.4-1 .9-1 1.700M12 17v.01"/>';
const COPY = '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/>';
const SIGNAL = '<path d="M2.5 9a14 14 0 0 1 19 0M6 12.8a9 9 0 0 1 12 0M9.3 16.4a4.2 4.2 0 0 1 5.4 0M12 20v.01"/>';
const CROSS = '<path d="M6 6l12 12M18 6L6 18"/>';
const STOP = '<circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx=".5"/>';
const DICE = '<rect x="4" y="4" width="16" height="16" rx="3.500"/><path d="M9 9v.01M15 9v.01M12 12v.01M9 15v.01M15 15v.01"/>';
const HOUSE = '<path d="M3.500 11.500 12 4l8.500 7.500M6 9.500V20h12V9.500M10 20v-5.500h4V20"/>';
const ROBOT = '<path d="M12 8V4.500M9.500 13v1M14.500 13v1M2.500 12v3M21.500 12v3"/><rect x="5.500" y="8" width="13" height="11" rx="2.500"/>';
const HISTORY = '<path d="M3.500 12a8.500 8.500 0 1 0 2.800-6.300L3.500 8.200M3.500 3.500v4.700h4.700M12 7.500V12l3 2"/>';
const PEN = '<path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19z"/>', CROWN = '<path d="M4 18h16M4.5 14.5 3 6.5l5 3.5 4-6 4 6 5-3.5-1.5 8z"/>';
const SLIDERS = '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>';
const EXIT = '<path d="M14 4H6v16h8M11 12h10M17.5 8.5 21 12l-3.5 3.5"/>', BUG = '<path d="M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM4 8l4 2M20 8l-4 2M3.5 13H8M16 13h4.5M4 19l4-2M20 19l-4-2"/>';
// Words on wide screens, icons on phones.
const tool = (path, label, onclick, cls = '') => el('button.link.tool' + cls, { onclick, title: label, ariaLabel: label }, icon(path), el('span.word', {}, label));
const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>', MOON = '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.500z"/>';

const GLOBE = '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5.5 5.5 5.5 12.5 0 18M12 3c-5.5 5.5-5.5 12.5 0 18"/>';
// Opens a short list of languages. Choosing one redraws the page in place.
function languageButton() {
  const box = el('.language');
  const close = () => { box.querySelector('.menu')?.remove(); b.ariaExpanded = 'false'; removeEventListener('pointerdown', outside, true); removeEventListener('keydown', escape); };
  const outside = e => { if (!box.contains(e.target)) close(); };
  const escape = e => { if (e.key === 'Escape') { close(); b.focus(); } };
  const b = el('button.link.iconbtn', { type: 'button', title: t('language'), ariaLabel: t('language'), ariaHasPopup: 'true', ariaExpanded: 'false', onclick: () => {
    if (box.querySelector('.menu')) return close();
    box.append(el('.menu', {}, Object.entries(LANGUAGES).map(([tag, name]) => el('button', { type: 'button', lang: tag, ariaPressed: String(tag === language()), onclick: () => {
      close();
      setLanguage(tag);
      if (state) {
        table = null;
        render();
      } else home();
    } }, name))));
    b.ariaExpanded = 'true';
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', escape);
  } }, icon(GLOBE));
  box.append(b);
  return box;
}
const FULL = '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', UNFULL = '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>';
const page = document.documentElement;
const isFull = () => Boolean(document.fullscreenElement ?? document.webkitFullscreenElement);
// Not on iPhones: they only let videos go full screen, so swipeTip helps there instead.
const canFull = (document.fullscreenEnabled || document.webkitFullscreenEnabled) && !/iPhone|iPod/.test(navigator.userAgent);
function fullButton() {
  if (!canFull) return null;
  const b = el('button.link.iconbtn.fullbtn', { type: 'button', onclick: async () => {
    try {
      if (isFull()) await (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
      else await (page.requestFullscreen ?? page.webkitRequestFullscreen).call(page);
    } catch {} // refused by the browser: nothing changes
  } });
  paintFull(b);
  return b;
}
function paintFull(b) {
  b.replaceChildren(icon(isFull() ? UNFULL : FULL));
  b.title = b.ariaLabel = t(isFull() ? 'fullOff' : 'fullOn');
}
for (const e of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(e, () => document.querySelectorAll('.fullbtn').forEach(paintFull));
function themeButton() {
  const root = document.documentElement;
  const b = el('button.link.iconbtn', { type: 'button', onclick: () => {
    if (root.dataset.theme === 'light') delete root.dataset.theme; else root.dataset.theme = 'light';
    store.set('theme', root.dataset.theme ?? 'dark');
    paint();
  } });
  const paint = () => {
    const light = root.dataset.theme === 'light';
    b.replaceChildren(icon(light ? MOON : SUN));
    b.title = b.ariaLabel = t(light ? 'toDark' : 'toLight');
    document.querySelector('meta[name=theme-color]').content = light ? '#e9edf3' : '#36393f';
  };
  paint();
  return b;
}

function makeCard(tag = 'div') {
  const face = el('.side.face');
  const back = el('span.side.back');
  const c = el(tag + '.card', {}, el('span.inner', {}, back, face));
  c.back = back;
  c.face = face;
  return c;
}
function showCard(c, n) { // n = 0 turns it face down
  if (c.n === n) return;
  c.n = n;
  clearTimeout(c.wipe);
  c.classList.toggle('up', !!n);
  if (n) {
    c.style.setProperty('--c', `var(--n${n})`);
    const l = links(n);
    const foot = el('span.links');
    foot.append(...l.map(m => {
      const s = el('span', {}, String(m));
      s.style.color = `var(--n${m})`; // each link in its own number's color
      return s;
    }));
    c.face.replaceChildren(el('b', {}, String(n)), foot);
    c.setAttribute('aria-label', t('cardLabel', { n, links: n === 7 ? t('winsAlone') : t('linkedTo', { a: l.join(t('sep')) }) }));
    if (c.tagName !== 'BUTTON') c.setAttribute('role', 'img');
  } else {
    c.wipe = setTimeout(() => c.face.replaceChildren(), 450); // leave nothing behind to peek at
    c.removeAttribute('aria-label');
    c.removeAttribute('role');
  }
}
// A border that drains away while revealed cards wait to go back or be collected.
// While it is held, the whole border stays and does not drain yet.
function countdown(c, ms, held = false) {
  if (!ms) { c.ring?.remove(); c.ring = null; }
  else if (!c.ring) {
    c.ring = el('span.countdown', { ariaHidden: 'true' });
    c.ring.innerHTML = '<svg><rect pathLength="1"/></svg>';
    c.ring.style.setProperty('--ms', ms + 'ms');
    c.append(c.ring);
  }
  c.ring?.classList.toggle('held', held);
  c.classList.toggle('timed', !!ms);
}
const faceUp = n => { const c = makeCard(); showCard(c, n); return c; };

// ---- Profile ---------------------------------------------------------------
const me = { name: cleanName(store.get('name')), avatar: store.get('avatar') };
const HUES = ['#2f59d9', '#a8390f', '#0d7a58', '#7a3fa8', '#8a5a00', '#a32f68'];

function paintAvatar(node, name, src, seed = 0) {
  const sig = name + '|' + src;
  if (node.sig === sig) return node;
  node.sig = sig;
  node.style.backgroundImage = src ? `url("${src}")` : '';
  node.style.backgroundColor = HUES[seed % HUES.length];
  node.textContent = src ? '' : [...(name || '?')][0].toUpperCase();
  return node;
}

async function shrinkPicture(file) { // center crop to 128 px so it is quick to share
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(img.naturalWidth, img.naturalHeight), size = 128;
    const c = el('canvas', { width: size, height: size }), x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, size, size);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

function profileFields(draft) {
  const av = el('.avatar');
  const clear = el('button.link.muted', { type: 'button', onclick: () => { draft.avatar = ''; paint(); } }, t('removePicture'));
  const paint = () => { paintAvatar(av, draft.name, draft.avatar); clear.hidden = !draft.avatar; };
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
    if (!file.files[0]) return;
    try { draft.avatar = await shrinkPicture(file.files[0]); paint(); draft.changed?.(); } catch { toast(t('err_picture')); }
    file.value = '';
  } });
  const name = el('input.field', { id: 'name', value: draft.name, placeholder: t('namePlaceholder'), autocomplete: 'nickname', oninput: e => !e.isComposing && tidy(), oncompositionend: () => tidy() });
  name.setAttribute('aria-describedby', 'name-rule');
  const tidy = () => { // wait for Chinese and Japanese input to finish composing
    const ok = cleanName(name.value);
    rule.classList.toggle('hit', ok !== name.value);
    if (ok !== name.value) name.value = ok;
    draft.name = ok;
    paint();
    draft.changed?.();
  };
  const dice = el('button.iconbtn', { type: 'button', title: t('randomName'), ariaLabel: t('randomName'), onclick: () => { name.value = randomName(name.value); tidy(); } }, icon(DICE));
  const rule = el('small', { id: 'name-rule' }, t('nameRule', { n: NAME_MAX }));
  paint();
  return el('div', {}, el('.me', {},
    el('button.pic', { type: 'button', ariaLabel: t('changePicture'), title: t('changePicture'), onclick: () => file.click() }, av),
    el('.namebox', {}, el('label', { htmlFor: 'name' }, t('yourName')), el('.reroll', {}, name, dice), rule), file), clear);
}
const saveMe = d => { me.name = d.name.trim(); me.avatar = d.avatar; for (const s of ['', mySlot]) { store.set('name' + s, me.name); store.set('avatar' + s, me.avatar); } };
const needName = () => { if (!me.name) saveMe({ ...me, name: randomName() }); };
const profile = () => { needName(); return { name: me.name, avatar: me.avatar }; };

function dialog(...kids) {
  const d = el('dialog', { onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } }, el('div', {}, kids.map(k => typeof k === 'function' ? k(() => d.close()) : k)));
  d.tabIndex = -1;
  document.body.append(d);
  d.showModal();
  d.focus({ preventScroll: true }); // otherwise the browser jumps to the first button, often at the bottom
  d.scrollTop = 0;
  return d;
}
function editProfile() {
  const draft = { ...me };
  dialog(el('h2', {}, t('profile')), profileFields(draft), close => el('.row', {},
    el('button.btn.primary', { onclick: () => { saveMe(draft); net?.send({ t: 'profile', ...profile() }); close(); } }, t('save')),
    el('button.btn', { onclick: close }, t('cancel'))));
}
// Credit to the original game, with its name linking to the publisher's page.
function credit(key) {
  const [before, rest] = t(key, { game: '\u0000', maker: '\u0001', claude: '\u0002' }).split('\u0000'), [after, end] = rest.split('\u0001');
  return el('p.credit', {}, before, el('a', { href: 'https://www.cocktailgames.com/en/game/trio/', target: '_blank', rel: 'noopener' }, 'Trio'), after, end && el('strong', {}, 'Nvertd'), end?.split('\u0002')[0] ?? '',
    end && el('a', { href: 'https://claude.ai', target: '_blank', rel: 'noopener' }, 'Claude'), end?.split('\u0002')[1] ?? '', key === 'credit' ? ' ' + t('creditMore') : '');
}
function howTo() {
  dialog(el('h2', {}, t('howTo')), el('dl', {}, t('rules').map(([a, b]) => el('div', {}, el('dt', {}, a), el('dd', {}, b)))),
    el('.legend', {}, el('span', {}, el('b', {}, '\u2212'), t('symLow')), el('span', {}, el('b', {}, '+'), t('symHigh'))), credit('credit'),
    close => el('.row', {}, el('button.btn.primary', { onclick: close }, t('close'))));
}

// A timeline: the date is written once, beside the first change of its day.
// The build number, wherever it shows, with the change log beside it.
const buildLine = (text = `build ${BUILD}`) => el('.build', {}, el('small.muted', {}, text),
  el('button.logbtn', { type: 'button', title: t('changeLog'), ariaLabel: t('changeLog'), onclick: e => { e.currentTarget.closest('dialog')?.close(); changeLog(); } }, icon(HISTORY)));
function changeLog() {
  const day = new Intl.DateTimeFormat(language(), { year: 'numeric', month: language() === 'en' ? 'short' : 'numeric', day: 'numeric', timeZone: 'UTC' });
  let shown;
  dialog(el('h2', {}, t('changeLog')), el('ol.timeline', { tabIndex: 0 }, CHANGES.flatMap(c => c.items.map((x, i) => {
    const same = shown === (shown = x.build); // a build is named once, on its first entry
    return el('li', {}, el('.when', {}, !i && el('time', { dateTime: c.date }, day.format(new Date(c.date))), !same && el('small', {}, x.build || '\u2013')), el('span', {}, x[language()]));
  }))),
    close => el('.row', {}, el('button.btn.primary', { onclick: close }, t('close'))));
}

// ---- Identity: survives reloads, but separate tabs are separate players -----
let mySlot = 'x';
async function myKey() {
  const make = slot => {
    let k = store.get('key' + slot);
    if (!k) store.set('key' + slot, k = crypto.randomUUID());
    return k;
  };
  const claim = slot => { mySlot = slot; return make(slot); };
  if (!navigator.locks) return claim(0);
  let hint = '';
  try { hint = sessionStorage.getItem('trip-o:slot'); } catch {}
  for (const slot of [...new Set([hint || 0, 0, 1, 2, 3, 4, 5, 6, 7].map(Number))]) {
    const got = await new Promise(done => {
      navigator.locks.request('trip-o-slot-' + slot, { ifAvailable: true }, lock => {
        done(!!lock);
        if (lock) return new Promise(() => {}); // held until this tab closes
      });
    });
    if (got) { try { sessionStorage.setItem('trip-o:slot', slot); } catch {} return claim(slot); }
  }
  return crypto.randomUUID();
}
const keyReady = myKey();

// ---- Session ---------------------------------------------------------------
let net, state, avatars = {}, code = '', table;
const codeFromLink = () => (location.hash.slice(1).toUpperCase().match(/^[A-Z0-9]{5}$/) ?? [''])[0];
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');

async function enter(room, create, debug) {
  code = room;
  Object.assign(trace, { lines: [], stage: 0, tries: 0, began: Date.now(), onChange: null });
  connecting(create);
  const key = await keyReady;
  if (code !== room) return;
  net?.close();
  net = connect({ code, key, create, debug, profile, onMessage, onStatus: s => { if (s === 'lost' && state) toast(t('reconnecting')); } });
  chatSetup({ send: m => net?.send(m), you: () => state?.you, toast });
}
// ---- Connection status and report ------------------------------------------
const inApp = () => (navigator.userAgent.match(/\b(Line|FBAN|FBAV|Instagram|MicroMessenger|Discord|Telegram)\b/i) ?? [])[1] ?? (/; wv\)/.test(navigator.userAgent) ? 'app webview' : 'none');
const reportText = () => [
  `Trip-O connection report`,
  `version ${VERSION}, build ${BUILD}, ${BACKEND}, ${new Date().toISOString()}`,
  `room ${code}, ${state ? 'joined' : 'not joined, reached step ' + trace.stage + ' of 4'}, attempts ${trace.tries}`,
  `online ${navigator.onLine}, network ${navigator.connection?.type ?? navigator.connection?.effectiveType ?? 'unknown'}, in-app browser ${inApp()}, WebRTC ${'RTCPeerConnection' in window}`,
  navigator.userAgent, '', ...trace.lines].join('\n');
async function copyReport() {
  try { await navigator.clipboard.writeText(reportText()); toast(t('reportCopied')); } catch { prompt(t('copyReport'), reportText()); }
}
// Opens a new GitHub issue with the report filled in. The link is built when it is
// pressed, so it always holds the latest lines.
function issueUrl() {
  const role = !state ? 'joining' : state.you === state.host ? 'host' : 'player';
  const title = `Connection report: ${role}, room ${code}${state ? '' : `, stuck after step ${trace.stage} of 4`}`;
  const all = reportText().split('\n'), head = all.slice(0, 6);
  let log = all.slice(6);
  const build = () => `https://github.com/${LOG_REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent('```\n' + [...head, ...log].join('\n') + '\n```\n')}`;
  while (build().length > 7500 && log.length > 1) log = ['(older lines left out)', ...log.slice(log[0].startsWith('(older') ? 2 : 1)]; // GitHub refuses longer addresses
  return build();
}
const sendButton = cls => {
  const a = el('a.btn' + cls, { href: '#', target: '_blank', rel: 'noopener' }, t('sendReport'));
  const fresh = () => { a.href = issueUrl(); };
  a.addEventListener('click', fresh);
  a.addEventListener('auxclick', fresh);
  return a;
};
function connInfo() {
  dialog(el('h2', {}, t('connInfo')), el('p', {}, t('connIntro')), el('pre.log', { tabIndex: 0 }, reportText()), el('p.muted', {}, t('reportNote') + ' ' + t('sendNote')),
    close => el('.row', {}, sendButton('.primary'), el('button.btn', { onclick: copyReport }, t('copyReport')), el('button.btn', { onclick: close }, t('close'))));
}
function connecting(create) {
  const direct = BACKEND !== 'cloudflare', began = Date.now();
  const names = direct ? (create ? ['step1'] : ['step1', 'step2', 'step3', 'step4']) : ['stepServer', 'step4'];
  const steps = names.map(k => el('li', {}, t(k)));
  const why = el('p.why', { role: 'status', hidden: true }), tries = el('p.muted', { hidden: true });
  const log = el('pre.log', { tabIndex: 0 });
  const more = el('details', { hidden: true }, el('summary', {}, t('details')), log);
  const copy = el('button.btn', { onclick: copyReport, hidden: true }, t('copyReport')), send = sendButton('.primary');
  const sendNote = el('small.muted', {}, t('sendNote'));
  send.hidden = sendNote.hidden = true;
  screen(el('.home', {}, el('div.homebox', {}, el('h2', {}, t('connecting')), el('ol.steps', {}, steps), why, tries, more,
    el('.row', {}, send, copy, el('button.btn', { onclick: () => quit() }, t('cancel'))), sendNote, buildLine(`v${VERSION} \u00b7 ${BUILD}`))));
  let best = 0; // the furthest any attempt got says most about the cause
  const paint = () => {
    if (!log.isConnected) { clearInterval(tick); trace.onChange = null; return; }
    best = Math.max(best, trace.stage);
    const done = direct ? trace.stage : trace.stage >= 3 ? trace.stage - 2 : 0;
    steps.forEach((s, i) => { s.className = i < done ? 'done' : i === done ? 'now' : ''; });
    const slow = Date.now() - began > 8000 || trace.tries > 1;
    for (const e of [why, more, copy, send, sendNote, tries]) e.hidden = !slow;
    if (!slow) return;
    why.textContent = t('slow') + ' ' + t(direct ? 'why' + Math.min(best, 3) : best < 3 ? 'whyServer' : 'why3');
    tries.textContent = t('attempt', { n: Math.max(1, trace.tries) });
    if (log.textContent !== trace.lines.join('\n')) log.textContent = trace.lines.join('\n');
  };
  const tick = setInterval(paint, 1000);
  trace.onChange = () => queueMicrotask(paint);
  paint();
}
function onMessage(msg) {
  if (msg.t === 'error') {
    if (msg.code === 'taken') return enter(newCode(), true, wantDebug);
    if (['missing', 'removed'].includes(msg.code) && store.get('last' + mySlot) === code) store.set('last' + mySlot, '');
    return quit(t('err_' + msg.code));
  }
  if (chatMessage(msg)) return;
  if (msg.t === 'notice') return toast(t('notice_' + msg.code, { name: msg.name }));
  if (msg.t === 'log') return showLogs(msg.entries);
  if (msg.t === 'avatars') avatars = msg.avatars;
  if (msg.t === 'state') {
    if (!state) { history.replaceState(null, '', '#' + code); store.set('room' + mySlot, code); store.set('last' + mySlot, code); if (msg.debug) net.send({ t: 'note', text: device() }); }
    state = msg;
    keepWanted();
    store.set('lastAt' + mySlot, Date.now());
  }
  if (state) render();
}
// The way back to a room lasts this long after leaving it.
const BACK_MS = 10 * 60 * 1000;
addEventListener('pagehide', () => { if (state) store.set('lastAt' + mySlot, Date.now()); });
const alone = () => !state.players.some(p => p.online && !p.bot && p.id !== state.you);
function quit(error) {
  if (state) {
    store.set('lastAt' + mySlot, Date.now());
    if (alone()) store.set('last' + mySlot, ''); // nobody is left to go back to
    if (!error) net?.send({ t: 'leave' }); // so the room knows it wasn't a lost connection
  }
  net?.close();
  chatReset();
  net = state = table = null;
  avatars = {};
  code = '';
  store.set('room' + mySlot, '');
  history.replaceState(null, '', location.pathname + location.search);
  home(error);
}
// One place for everything in the room and at the table that isn't part of playing.
const option = (path, label, go, cls = '') => el('button.btn.option' + cls, { type: 'button', onclick: e => { e.currentTarget.closest('dialog').close(); go(); } }, icon(path), label);
const settingsButton = () => el('button.link.iconbtn', { type: 'button', title: t('settings'), ariaLabel: t('settings'), onclick: settings }, icon(SLIDERS));
const SETTINGS_MS = 3250; // the window closes by itself after this long
function settings() {
  const d = dialog(el('h2', {}, t('settings')), el('.options', {}, option(SIGNAL, t('connInfo'), connInfo), table?.end, option(EXIT, t('leave'), leave, '.danger')), buildLine(),
    close => el('.row', {}, el('button.btn.primary', { onclick: close }, t('close'))));
  d.classList.add('settings');
  countdown(d, SETTINGS_MS);
  setTimeout(() => d.close(), SETTINGS_MS);
}
const closeSettings = () => document.querySelector('dialog.settings')?.close(); // when the table goes away
function endGame() {
  dialog(el('h2', {}, t('endSure')), el('p', {}, t('endText')), close => el('.row', {},
    el('button.btn.primary.first', { onclick: close }, t('keepPlaying')), el('button.btn.danger', { onclick: () => { close(); net?.send({ t: 'lobby' }); } }, t('endGame'))))
    .querySelector('.first').focus({ preventScroll: true }); // Enter keeps playing
}
function leave() {
  dialog(el('h2', {}, t('leaveSure')), el('p', {}, t(BACKEND === 'peer' && state.host === state.you ? 'leaveHost' : alone() ? 'leaveLast' : 'leaveGuest')), close => el('.row', {},
    el('button.btn.primary.first', { onclick: close }, t('stay')), el('button.btn.danger', { onclick: () => { close(); quit(); } }, t('leave'))))
    .querySelector('.first').focus({ preventScroll: true }); // Enter stays
}
async function copyCode() {
  try { await navigator.clipboard.writeText(code); toast(t('codeCopied')); } catch { prompt(t('copyCode'), code); }
}
async function copyLink() {
  try { await navigator.clipboard.writeText(location.href); toast(t('copied')); } catch { prompt(t('copyLink'), location.href); }
}
// ---- Debug mode ------------------------------------------------------------
let wantDebug = false;
const device = () => `device ${innerWidth}x${innerHeight} ${navigator.userAgent}`;
const report = text => { if (state?.debug) net?.send({ t: 'note', text: 'error ' + text }); };
addEventListener('error', e => report(`${e.message} ${(e.filename || '').split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', e => report(String(e.reason)));

function debugSetting() {
  const info = el('p.info', { id: 'debug-info', hidden: true }, t('debugInfo'));
  const more = el('button.infobtn', { type: 'button', title: t('debugWhat'), ariaLabel: t('debugWhat'), ariaExpanded: 'false', onclick: () => {
    info.hidden = !info.hidden;
    more.ariaExpanded = String(!info.hidden);
  } }, 'i');
  more.setAttribute('aria-controls', 'debug-info');
  const box = el('input', { type: 'checkbox', checked: wantDebug, onchange: () => { wantDebug = box.checked; } });
  box.setAttribute('role', 'switch');
  return el('.setting', {}, el('.settingrow', {}, el('label', {}, box, el('span', {}, t('debug'))), more), info);
}
// The debug page: every entry, newest first. Those chosen are saved or downloaded as one file.
function showLogs(entries) {
  if (!entries?.length) return;
  const list = entries.toReversed(), chosen = new Set([list[0]]);
  const boxes = list.map(e => el('input', { type: 'checkbox', checked: chosen.has(e), onchange: ev => { if (ev.target.checked) chosen.add(e); else chosen.delete(e); paint(); } }));
  const all = el('input', { type: 'checkbox', onchange: () => { list.forEach((e, i) => { boxes[i].checked = all.checked; if (all.checked) chosen.add(e); else chosen.delete(e); }); paint(); } });
  const save = el('a.btn.primary', { target: '_blank', rel: 'noopener' }), get = el('a.btn', {}, t('logDownload')), long = el('p.muted', { hidden: true }, t('logLong'));
  const paint = () => {
    const picked = list.filter(e => chosen.has(e));
    all.checked = picked.length === list.length;
    all.indeterminate = picked.length > 0 && !all.checked;
    URL.revokeObjectURL(get.href);
    for (const a of [save, get]) { a.removeAttribute('href'); a.ariaDisabled = String(!picked.length); }
    long.hidden = true;
    save.textContent = t('logSave');
    if (!picked.length) return;
    const file = logFile(picked, { title: 'Trip-O', code, backend: BACKEND, build: BUILD, connections: trace.lines });
    const github = githubLink(file, LOG_REPO, LOG_BRANCH);
    save.href = github.href;
    save.textContent = t(github.fits ? 'logSave' : 'logUpload');
    long.hidden = github.fits;
    get.href = URL.createObjectURL(new Blob([file.text], { type: 'text/plain' }));
    get.download = file.name;
  };
  paint();
  dialog(el('h2', {}, t('getLog')), el('p.muted', {}, t('logIntro')),
    el('.logs', {}, el('.logpick', {}, list.length > 1 && el('label.all', {}, all, t('logAll')), el('.loglist', {}, list.map((e, i) => el('label', {}, boxes[i], entryName(e))))),
      el('.logview', {}, el('small.muted', {}, t('logLatest', { name: entryName(list[0]) })), el('pre.log', { tabIndex: 0 }, list[0].lines.join('\n')))),
    long, close => el('.row', {}, save, get, el('button.btn', { onclick: close }, t('close')))).classList.add('debugpage');
}
const debugTools = () => !state.debug ? null : state.you === state.host
  ? tool(BUG, t('getLog'), () => net.send({ t: 'log' }), '.debugtag')
  : el('span.debugtag', { title: t('debugInfo') }, t('debugOn'));

// White on the dark theme, black on the light one, with a quiet border around it.
function qr() {
  const q = qrcode(0, 'M');
  q.addData(location.href);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  const box = el('.qr', { role: 'img', ariaLabel: t('qrLabel', { code }) });
  box.innerHTML = `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  return box;
}

let closeTip; // the swipe prompt, while it shows
const screen = node => {
  // The room page is redrawn whenever someone joins or changes something. Settings stays open then.
  if (!(node.matches('.lobby') && $app.querySelector('.lobby'))) closeSettings();
  closeTip?.();
  table = null;
  sticky(null);
  $app.replaceChildren(node);
  keepBarShrunk(node.matches('.game'));
  closeTip = barShowing() ? swipeTip() : null;
};
// A hand that swipes up, leaving a trail.
const SWIPE = '<svg viewBox="0 0 96 120"><path class="trail" pathLength="1" d="M42 92V22"/><path class="tipend" d="M30 32 42 20l12 12"/><g class="hand"><path d="M36 78V50a6 6 0 0 1 12 0v18l17 4.500a8 8 0 0 1 5.800 9.300L67.500 97a10 10 0 0 1-9.800 8H45a12 12 0 0 1-9.600-4.800L24.500 86a5.500 5.500 0 0 1 8.200-7.300z"/></g></svg>';
// On iPhones only a finger can shrink the address bar. This asks for that swipe when the table opens
// with the bar showing. The swipe goes through to the page, and the window leaves as it starts.
const SWIPE_MS = 4000, SWIPED = 10; // ms, px
function swipeTip() {
  const ring = el('span.countdown', { ariaHidden: 'true' }), hand = el('.swipehand', { ariaHidden: 'true' });
  ring.innerHTML = '<svg><rect pathLength="1"/></svg>';
  ring.style.setProperty('--ms', SWIPE_MS + 'ms');
  hand.innerHTML = SWIPE;
  const tip = el('.swipetip', { role: 'status' }, el('.swipebox', {}, hand, el('h2', {}, t('swipeUp')), el('p.muted', {}, t('swipeWhy')), ring));
  const listening = new AbortController(), { signal } = listening, top = scrollY;
  let touching = false, startY = 0;
  const leave = () => { tip.style.pointerEvents = 'none'; setTimeout(() => tip.remove(), 200); };
  const close = () => {
    if (signal.aborted) return;
    listening.abort();
    clearTimeout(timer);
    tip.classList.add('gone');
    // It must stay under the finger until that lifts. Otherwise the page never hears that it did,
    // and the swipe can land on the table below instead of the page.
    if (!touching) leave();
  };
  const timer = setTimeout(close, SWIPE_MS);
  tip.addEventListener('touchstart', e => { touching = true; startY = e.touches[0].clientY; }, { passive: true });
  tip.addEventListener('touchmove', e => { if (startY - e.touches[0].clientY > SWIPED) close(); }, { passive: true });
  for (const type of ['touchend', 'touchcancel']) tip.addEventListener(type, e => {
    touching = e.touches.length > 0;
    if (signal.aborted && !touching) leave();
  }, { passive: true });
  addEventListener('scroll', () => { if (scrollY - top > SWIPED) close(); }, { signal, passive: true });
  addEventListener('resize', () => { if (!barShowing()) close(); }, { signal });
  document.body.append(tip);
  return close;
}

// ---- Home ------------------------------------------------------------------
// Takes the button away once its time is up or everyone has left the room.
function watchBack(button, room, until, gone) {
  let empty = 0;
  const check = async () => {
    if (!button.isConnected) return;
    const here = Date.now() < until && !document.hidden ? await playersHere(room) : null; // null: could not tell
    if (!button.isConnected) return;
    empty = here === 0 ? empty + 1 : 0;
    // Asked twice, because players who only lost their connection are back within seconds.
    if (Date.now() >= until || empty > 1) {
      if (store.get('last' + mySlot) === room) store.set('last' + mySlot, '');
      button.remove();
      return gone();
    }
    setTimeout(check, Math.min(empty ? 3000 : 5000, Math.max(0, until - Date.now())));
  };
  check();
}
// The three cards on the home page, only for fun. They lean toward the mouse, a tap turns one
// over to a new number, and three of a kind take a hop. Now and then one turns by itself.
const HERO_IDLE_MS = 5000, HERO_TURN_MS = 300, calm = matchMedia('(prefers-reduced-motion: reduce)');
function heroCards() {
  const nums = [2, 5, 9], cards = nums.map(faceUp), fan = el('.fan.dealing', { ariaHidden: 'true' }, cards);
  let touched = Date.now();
  const lean = e => cards.forEach(c => {
    const r = c.getBoundingClientRect(), part = d => Math.max(-1, Math.min(1, d / (r.width * 1.5)));
    c.style.setProperty('--ry', e ? part(e.clientX - r.left - r.width / 2) * 20 + 'deg' : '0deg');
    c.style.setProperty('--rx', e ? part(r.top + r.height / 2 - e.clientY) * 16 + 'deg' : '0deg');
  });
  const turn = i => {
    const c = cards[i], friend = nums[(i + 1 + Math.floor(Math.random() * 2)) % 3];
    if (c.turning) return;
    let n = friend; // half the time it matches another card, so a set comes up soon
    while (n === nums[i] || (n === friend && Math.random() < .5)) n = 1 + Math.floor(Math.random() * 12);
    nums[i] = n;
    c.turning = true;
    fan.classList.remove('set');
    showCard(c, 0);
    setTimeout(() => {
      showCard(c, n);
      c.turning = false;
      if (nums.every(m => m === n) && !cards.some(x => x.turning)) fan.classList.add('set');
    }, HERO_TURN_MS);
  };
  cards.forEach((c, i) => {
    c.style.setProperty('--i', i);
    c.onclick = () => { touched = Date.now(); turn(i); };
  });
  setTimeout(() => fan.classList.remove('dealing'), 1200);
  // Everything here stops by itself once the page has moved on.
  const over = new AbortController(), on = (type, f) => addEventListener(type, e => (fan.isConnected ? f(e) : over.abort()), { signal: over.signal });
  on('pointermove', e => { if (e.pointerType === 'mouse') lean(e); });
  on('pointerdown', e => { if (e.pointerType !== 'mouse' && fan.contains(e.target)) lean(e); });
  for (const type of ['pointerup', 'pointercancel']) on(type, e => { if (e.pointerType !== 'mouse') lean(); });
  document.documentElement.addEventListener('pointerleave', () => lean(), { signal: over.signal });
  const idle = setInterval(() => {
    if (!fan.isConnected) { clearInterval(idle); over.abort(); }
    else if (!document.hidden && !calm.matches && Date.now() - touched >= HERO_IDLE_MS) turn(Math.floor(Math.random() * 3));
  }, HERO_IDLE_MS);
  return fan;
}
function home(error) {
  const invited = codeFromLink(), until = Number(store.get('lastAt' + mySlot)) + BACK_MS;
  if (Date.now() >= until) store.set('last' + mySlot, '');
  const last = store.get('last' + mySlot);
  const back = last && !invited && el('button.btn.primary', { onclick: () => enter(last, false) }, t('backTo', { code: last }));
  const create = el('button.btn' + (back ? '' : '.primary'), { onclick: () => enter(newCode(), true, wantDebug) }, t('createRoom'));
  const err = el('p.error', { role: 'alert', hidden: !error }, error || '');
  const draft = { ...me, changed: () => saveMe(draft) };
  const field = el('input.field', { maxLength: 5, placeholder: t('roomCode'), ariaLabel: t('roomCode'), autocomplete: 'off', spellcheck: false });
  const join = e => {
    e.preventDefault();
    const c = field.value.trim().toUpperCase();
    if (/^[A-Z0-9]{5}$/.test(c)) return enter(c, false);
    err.textContent = t('err_code');
    err.hidden = false;
  };
  screen(el('.home', {}, el('.corner.left', {}, el('a.link.iconbtn', { href: GAMES_URL, title: t('allGames'), ariaLabel: t('allGames') }, icon(HOUSE))), el('.corner', {}, fullButton(), languageButton(), themeButton()), el('div.homebox.split', {},
    el('.brand', {}, document.querySelector('.fan') ?? heroCards(), el('h1', {}, 'Trip-O'), credit('tribute'), el('p', {}, t('tagline'))),
    el('.setup', {}, profileFields(draft), err,
    el('.actions', {},
      back,
      invited
        ? el('button.btn.primary', { onclick: () => enter(invited, false) }, t('joinRoom', { code: invited }))
        : [create, debugSetting(),
           el('form.joinrow', { onsubmit: join }, field, el('button.btn', {}, t('join')))],
      el('button.btn', { onclick: howTo }, t('howTo'))), buildLine()))));
  if (back) watchBack(back, last, until, () => create.classList.add('primary'));
}

// ---- Lobby -----------------------------------------------------------------
const nameOf = id => state.players.find(p => p.id === id)?.name ?? '';
const seedOf = id => Number(id.slice(1)) - 1;

const TEAMS = 'ABC';
const badge = team => el('span.badge.team' + team, { title: t('team', { a: TEAMS[team] }) }, TEAMS[team]);

// Bots are added by the host, and share one level from 1 to 5.
let advanced = false; // whether the traits are showing
let dragging = false; // the page is not rebuilt under a slider that is being moved
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => {
  if (dragging) setTimeout(() => { dragging = false; if (state) render(); });
});
// A change shows at once, here and in every slider it affects. The server's answers may
// still be on their way, so for a moment they do not overrule what the host just set.
let wanted = null;
function setBots(msg, level, traits) {
  wanted = { level, traits, until: Date.now() + 2000 };
  Object.assign(state, { level, traits });
  net.send(msg);
  paintBots();
}
const keepWanted = () => {
  if (wanted && Date.now() > wanted.until) wanted = null;
  if (wanted) Object.assign(state, { level: wanted.level, traits: wanted.traits });
};
let paintBots = () => {};
function slide(name, props, onMove) {
  const label = el('output');
  const input = el('input', { type: 'range', step: 1, ...props, onpointerdown: () => { dragging = !props.disabled; }, oninput: () => onMove(Number(input.value)) });
  input.dataset.name = name;
  const set = (value, text) => {
    if (Number(input.value) !== value) input.value = value;
    input.style.setProperty('--at', (value - props.min) / (props.max - props.min)); // colors the track up to the handle
    label.textContent = text;
  };
  return { input, label, set };
}
function botPicker(host) {
  const bots = state.players.some(p => p.bot);
  if (!host && !bots) return null;
  const add = host && state.players.length < MAX_PLAYERS && el('button.btn.addbot', { type: 'button', onclick: () => net.send({ t: 'bot' }) }, icon(ROBOT), t('addBot'));
  if (!bots) return add || null;
  const choose = level => setBots({ t: 'level', level }, level, { ...PRESETS[level] });
  const master = slide('level', { min: 1, max: LEVELS, disabled: !host, ariaLabel: t('botLevel') }, choose);
  // Tapping the same level again brings its preset back.
  master.input.onclick = () => { if (!levelOf(state.traits)) choose(Number(master.input.value)); };
  const traits = TRAITS.map(name => [name, slide(name, { min: 0, max: TRAIT_MAX, disabled: !host, ariaLabel: t('trait_' + name) }, value => {
    const next = { ...state.traits, [name]: value };
    setBots({ t: 'trait', name, value }, levelOf(next) ?? state.level, next);
  })]);
  paintBots = () => {
    const custom = !levelOf(state.traits);
    master.set(state.level, custom ? t('custom') : `${state.level} / ${LEVELS}`);
    master.input.classList.toggle('custom', custom);
    for (const [name, s] of traits) s.set(state.traits[name], String(state.traits[name]));
  };
  paintBots();
  const box = el('details.advanced', { open: advanced, ontoggle: () => { advanced = box.open; } }, el('summary', {}, t('advanced')),
    el('.traits', {}, traits.map(([name, s]) => el('.level', {}, el('.levelname', {}, el('span', {}, t('trait_' + name)), s.label), s.input, el('small.muted', {}, t('hint_' + name))))));
  return el('.bots' + (add ? '' : '.full'), {}, el('.level', {}, el('.levelname', {}, el('span', {}, t('botLevel')), master.label), master.input,
    el('.notches', { ariaHidden: 'true' }, Array.from({ length: LEVELS }, () => el('i')))), add, box);
}

function modePicker(host, online) {
  if (online !== 4 && online !== 6) return el('p.tip', {}, t('coopTip'));
  const option = (coop, label) => el('button', { type: 'button', ariaPressed: String(state.coop === coop), disabled: !host, onclick: () => net.send({ t: 'mode', coop }) }, label);
  const box = el('.modes', {}, el('.segment', { role: 'group', ariaLabel: t('mode') }, option(false, t('normal')), option(true, t('coop'))));
  if (!state.coop) return box;
  const at = i => state.players.filter(p => p.online && state.teams[p.id] === i);
  box.append(el('.teams.of' + online / 2, {}, Array.from({ length: online / 2 }, (_, i) => {
    const inIt = at(i), mine = state.teams[state.you] === i;
    return el('.teambox.team' + i, {}, el('.teamname', {}, badge(i), el('span.teamword', {}, t('team', { a: TEAMS[i] })),
        mine && !state.locked && el('button.link.leaveteam', { onclick: () => net.send({ t: 'team', team: null }) }, t('leaveTeam'))),
      inIt.map(p => el('.member', {}, paintAvatar(el('.avatar'), p.name, avatars[p.id], seedOf(p.id)), el('span', {}, p.name))),
      Array.from({ length: 2 - inIt.length }, (_, k) => k === 0 && !mine && !state.locked
        ? el('button.btn.slot', { onclick: () => net.send({ t: 'team', team: i }) }, t('joinTeam')) : el('.slot.open', {}, t('openSeat'))));
  })));
  if (host) box.append(el('button.btn', { onclick: () => net.send({ t: 'shuffle' }) }, t('randomTeams')));
  if (state.locked) box.append(el('p.muted', {}, t('teamsSet')));
  else if (!host && state.teams[state.you] === undefined) box.append(el('p.muted', {}, t('pickTeam')));
  return box;
}

function lobby() {
  const host = state.you === state.host, online = state.players.filter(p => p.online).length;
  const inTeam = p => state.coop && (online === 4 || online === 6) && state.teams[p.id] !== undefined ? '.team' + state.teams[p.id] : '';
  const act = (path, label, onclick) => el('button.act', { type: 'button', title: label, ariaLabel: label, onclick }, icon(path));
  const rows = state.players.map(p => el('li' + (p.online ? '' : '.gone'), {},
    paintAvatar(el('.avatar', p.bot ? { title: t('bot'), role: 'img', ariaLabel: t('bot') } : {}), p.name, avatars[p.id], seedOf(p.id)),
    el('span.who' + inTeam(p), {}, p.name),
    p.id === state.host && el('span.crown', { title: t('host'), role: 'img', ariaLabel: t('host') }, icon(CROWN)),
    !p.online && el('small.muted', {}, t('offline')),
    p.id === state.you ? act(PEN, t('editProfile'), editProfile)
      : host && act(CROSS, t('removePlayer', { name: p.name }), () => net.send({ t: 'kick', id: p.id }))));
  while (rows.length < MIN_PLAYERS) rows.push(el('li.empty', {}, el('.avatar'), el('span.who', {}, t('openSeat'))));
  const coop = state.coop && (online === 4 || online === 6);
  const ready = !coop || state.players.every(p => !p.online || p.bot || state.teams[p.id] !== undefined);
  const exit = el('button.link.iconbtn', { type: 'button', title: t('leave'), ariaLabel: t('leave'), onclick: leave }, icon(EXIT));
  const sliding = document.activeElement?.dataset?.name; // so the arrow keys keep working
  screen(el('.home.lobby', {}, el('.corner.left', {}, exit), el('.corner', {}, debugTools(),
    el('button.btn.howto', { type: 'button', onclick: howTo }, t('howTo')),
    chatButton(), settingsButton(), fullButton(), languageButton(), themeButton()), el('div.homebox', {},
    el('.share', {},
      el('button.qrbtn', { type: 'button', title: t('copyLink'), ariaLabel: t('copyLink'), onclick: copyLink }, qr(), el('small.muted', {}, t('clickCopy'))),
      el('div', {}, el('.coderow', {}, el('h1', {}, code), el('button.iconbtn', { type: 'button', title: t('copyCode'), ariaLabel: t('copyCode'), onclick: copyCode }, icon(COPY))), el('p.muted', {}, t('scanShort')))),
    el('ul.roster' + (rows.length > 3 ? '.two' : ''), {}, rows),
    botPicker(host),
    modePicker(host, online),
    host && el('button.btn.primary', { disabled: online < MIN_PLAYERS || !ready, onclick: () => net.send({ t: 'start' }) }, t('start')),
    el('p.muted', {}, online < MIN_PLAYERS ? t('needPlayers') : host && !ready ? t('needTeams') : host ? `${online} / ${MAX_PLAYERS}` : t('waitHost', { name: nameOf(state.host) })))));
  if (sliding) $app.querySelector(`input[data-name=${sliding}]`)?.focus({ preventScroll: true });
}

// ---- Table: built once per deal, then updated in place so cards can animate -
const small = matchMedia('(max-width: 860px)');
small.addEventListener('change', () => table?.place());
const tableSig = g => g.seats.map(s => s.id + (s.team ?? '')).join();
function buildTable(g) {
  const mineAt = g.seats.findIndex(s => s.id === state.you), n = g.seats.length;
  const T = { sig: tableSig(g), swapNo: g.swapNo, takenNo: g.taken?.no ?? 0, newsNo: null, seats: new Map(), cards: [] };
  const total = g.middle.length;

  T.middle = el('.middle');
  T.middle.style.setProperty('--cols', total === 8 ? 4 : 3);
  T.cards = g.middle.map((_, i) => {
    const c = makeCard('button');
    c.type = 'button';
    c.onclick = () => T.middle.classList.contains('live') && net.send({ t: 'flip', i });
    return c;
  });
  T.middle.append(...T.cards);
  T.board = g.coop ? el('.board') : null; // the score of each team, under your own name
  T.root = el('.table.n' + n + (g.coop ? '.coop' : '') + (n > 3 ? '.tight' : ''), {}, el('.break'), g.coop ? null : T.middle);

  g.seats.forEach((s, i) => {
    const mine = s.id === state.you, k = (i - mineAt + n) % n;
    const S = { mine, cards: [], avatar: el('.avatar'), name: el('.name'), sets: el('.sets'), hand: el('.hand', { role: 'group' }) };
    S.ask = end => net.send({ t: 'ask', id: s.id, end });
    const pfp = el('span.pfp', {}, S.avatar, g.coop && badge(s.team));
    if (mine) {
      T.status = el('.status', { role: 'status' });
      T.mine = el('.mine', {}, T.status, S.hand);
      S.root = T.self = el('.self', {}, el('button.selfbtn', { onclick: editProfile, title: t('profile') }, pfp, S.name), S.sets);
    } else {
      S.root = el('.seat.k' + k, {}, el('.pbox', {}, el('.plate', {}, pfp), el('.line', {}, S.name, S.sets), S.hand));
      // Clockwise around the middle, starting from you at the bottom.
      const a = Math.PI / 2 + k * 2 * Math.PI / n;
      S.root.style.setProperty('--x', `calc(50% + ${Math.cos(a).toFixed(4)} * (50% - 150px))`);
      S.root.style.setProperty('--y', `calc(50% + ${(Math.sin(a) * (n === 6 && k % 3 ? 1.25 : 1)).toFixed(4)} * (50% - var(--half, 84px)) + ${g.coop && n === 6 && k % 3 ? 40 : 0}px)`);
      S.root.style.order = k;
      T.root.append(S.root);
    }
    if (g.coop) S.root.classList.add('team' + s.team);
    T.seats.set(s.id, S);
  });
  T.slot = el('.selfslot'); // on phones with 5 or 6 players you sit among the others
  T.root.append(T.slot);

  T.end = option(STOP, t('endGame'), endGame); // shown in the settings, to the host only
  T.view = el('.game', {},
    el('header.top', {}, T.self, T.debug = el('span'),
      tool(BOOK, t('rulesShort'), howTo), chatButton(), settingsButton(), fullButton(), languageButton(), themeButton(), T.board),
    T.root, T.mine);
  T.place = () => (small.matches && n > 4 ? T.slot : T.view.firstChild).prepend(T.self);
  T.place();
  screen(T.view);
  return T;
}

const FLY_MS = 1300; // swapped cards crossing the table
function updateHand(S, s, can, wait, swap, T) {
  // Collected cards always leave from the ends that were showing.
  if (s.count < S.cards.length && S.cards.length - s.count === S.lo + S.hi) {
    const out = [...S.cards.splice(0, S.lo), ...S.cards.splice(S.cards.length - S.hi, S.hi)];
    out.forEach(c => { countdown(c, 0); c.classList.add('leave'); setTimeout(() => c.remove(), 350); });
  } else if (s.count !== S.cards.length) {
    S.cards = Array.from({ length: s.count }, () => makeCard('button'));
    S.hand.replaceChildren(...S.cards);
  }
  S.lo = s.low.length;
  S.hi = s.high.length;
  S.hand.style.setProperty('--count', Math.max(2, s.count));
  const hidden = s.count - S.lo - S.hi, ends = can ? Math.min(2, hidden) : 0;
  S.hand.style.setProperty('--up', S.lo + S.hi);
  S.hand.style.setProperty('--ends', ends);
  S.hand.dataset.up = S.lo + S.hi;
  S.hand.dataset.picks = ends;
  S.hand.style.setProperty('--gaps', Math.max(1, hidden - ends - 1));
  S.cards.forEach((c, i) => {
    const fromEnd = i - (s.count - S.hi), out = i < S.lo || fromEnd >= 0;
    showCard(c, s.hand ? s.hand[i] : i < S.lo ? s.low[i] : fromEnd >= 0 ? s.high[fromEnd] : 0);
    c.classList.toggle('out', out);
    const got = S.mine && T.got && i === s.hand.indexOf(T.got);
    countdown(c, (out && wait) || (got && FLY_MS), got && T.held);
    // The lowest and highest cards still hidden can be picked, in any hand.
    const low = i === S.lo, high = i === s.count - S.hi - 1, pick = !!(can && (low || high));
    c.classList.toggle('pick', pick);
    c.disabled = !pick;
    c.onclick = pick ? () => S.ask(low ? 'low' : 'high') : null;
    if (S.mine && swap) { // passing a card to your partner: any card will do
      const open = swap.mine === 'wait' && !swap.paused;
      c.classList.toggle('pick', open);
      c.classList.toggle('chosen', open ? T.choice === i : swap.mine === i);
      c.disabled = !open;
      c.onclick = open ? () => { T.choice = i; drawTable(); } : null; // sent only once confirmed
    } else c.classList.remove('chosen');
    if (S.mine || out) return;
    // The number of cards goes on the last hidden card that is in full view.
    const counts = i === s.count - S.hi - (can ? 2 : 1) && (!can || i > S.lo);
    c.classList.toggle('counts', counts);
    c.back.dataset.sign = counts ? s.count : !pick ? '' : low && high ? '\u00b1' : low ? '\u2212' : '+';
    if (pick) c.title = c.ariaLabel = t(low ? 'askLowest' : 'askHighest', { name: S.name.textContent });
    else { c.removeAttribute('title'); c.removeAttribute('aria-label'); }
  });
}

const chip = n => { const c = el('span', {}, String(n)); c.style.setProperty('--c', `var(--n${n})`); return c; };
// Collected sets, which open a small window listing what each one wins with.
function paintSets(node, sets, who) {
  const sig = who + '|' + sets.join() + '|' + language();
  if (node.sig === sig) return node;
  node.sig = sig;
  node.numbers = sets;
  node.replaceChildren(...sets.map(chip));
  node.classList.add('peek');
  node.tabIndex = sets.length ? 0 : -1;
  node.setAttribute('role', 'button');
  node.setAttribute('aria-label', who + t('sep') + sets.map(n => t('cardLabel', { n, links: t('linkedTo', { a: links(n).join(t('sep')) }) })).join('; '));
  return node;
}
let pairs = null, closing = false; // the open window: { node, from }
function hidePairs() { pairs?.node.remove(); pairs = null; }
function showPairs(from) {
  if (pairs?.from === from && pairs.sig === from.sig) return;
  hidePairs();
  if (!table || !from.numbers?.length) return;
  const node = el('.pairs', { role: 'tooltip' }, el('p', {}, t('winsWith')), from.numbers.map(n =>
    el('.pair', {}, chip(n), el('i', {}, '+'), links(n).flatMap((m, i) => i ? [el('i', {}, '/'), chip(m)] : [chip(m)]))));
  table.view.append(node);
  pairs = { node, from, sig: from.sig };
  const a = from.getBoundingClientRect(), b = node.getBoundingClientRect(), below = a.bottom + 10;
  node.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, a.left + a.width / 2 - b.width / 2)) + 'px';
  node.style.top = (below + b.height > innerHeight - 8 ? Math.max(8, a.top - b.height - 10) : below) + 'px';
}
const setsAt = e => e.target.closest?.('.sets.peek');
// A mouse opens it by hovering, a finger by tapping, a keyboard by moving to it.
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const at = setsAt(e);
  if (at) showPairs(at); else hidePairs();
});
document.documentElement.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hidePairs(); });
document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') return;
  const at = setsAt(e);
  closing = !!pairs && !at;
  if (!at || pairs?.from === at) hidePairs(); else showPairs(at);
});
// The tap that closes it must not also pick the card underneath.
document.addEventListener('click', e => { if (closing) { closing = false; e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('focusin', e => { const at = setsAt(e); if (at?.matches(':focus-visible')) showPairs(at); });
document.addEventListener('focusout', e => { if (pairs && setsAt(e) === pairs.from) hidePairs(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePairs(); });
addEventListener('resize', hidePairs);

function drawBoard(T, g) {
  const sig = JSON.stringify([language(), g.seats.map(s => [nameOf(s.id), s.sets])]);
  if (T.boardSig === sig) return;
  T.boardSig = sig;
  const own = g.seats.find(s => s.id === state.you).team;
  T.board.replaceChildren(...Array.from({ length: g.seats.length / 2 }, (_, i) => {
    const pair = g.seats.filter(s => s.team === i), sets = pair.flatMap(s => s.sets);
    return el('.boardrow.team' + i + (i === own ? '.own' : ''), {}, badge(i), el('span.names', {}, pair.map(s => nameOf(s.id)).join(' + ')), paintSets(el('.sets'), sets, t('team', { a: TEAMS[i] })));
  }));
}
const side = (g, group) => group.map(s => el('.person' + (g.coop ? '.team' + s.team : ''), {}, el('span.pfp', {}, paintAvatar(el('.avatar'), nameOf(s.id), avatars[s.id], seedOf(s.id)), g.coop && badge(s.team)), el('span.pname', {}, nameOf(s.id))));
// Two face-down cards cross between the partners of a team that swapped.
function flySwap(T, g, team) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const middle = id => { const r = T.seats.get(id).hand.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [a, b] = g.seats.filter(s => s.team === team).map(s => middle(s.id));
  for (const [from, to] of [[a, b], [b, a]]) {
    const card = el('.flying', { ariaHidden: 'true' }, el('span.side.back'));
    const dx = to[0] - from[0], dy = to[1] - from[1], far = Math.hypot(dx, dy) || 1, bow = Math.min(70, far * 0.16);
    // Each card bows to its own side, so the two pass without touching.
    const at = (x, y, turn, size) => `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${turn}deg) scale(${size})`;
    document.body.append(card);
    card.animate([
      { transform: at(...from, 0, .6), opacity: 0 },
      { transform: at(...from, 0, 1), opacity: 1, offset: .14 },
      { transform: at(from[0] + dx / 2 - dy / far * bow, from[1] + dy / 2 + dx / far * bow, 180, 1.15), opacity: 1, offset: .52 },
      { transform: at(...to, 360, 1), opacity: 1, offset: .88 },
      { transform: at(...to, 360, .6), opacity: 0 },
    ], { duration: FLY_MS, easing: 'ease-in-out', fill: 'both' }).finished.finally(() => card.remove());
  }
}
// Where each card of a set lies on the table, read before they are taken away.
function lift(T, at) {
  return at.map(({ m, id, p }) => {
    const c = id === undefined ? T.cards[m] : T.seats.get(id)?.cards[p];
    if (!c) return null;
    c.classList.add('lifted'); // the flying copy takes over from here
    return c.querySelector('.inner').getBoundingClientRect();
  }).filter(r => r?.width);
}
// The three cards fly, one just behind the other, and land on target.
function flySet(n, from, target, size, onLand) {
  const to = target.getBoundingClientRect(), gap = 80, x = to.left + to.width / 2, y = to.top + to.height / 2;
  const full = Math.max(46, size(to), ...from.map(r => r.width)); // drawn at the largest size, so the print stays in proportion
  const flights = from.map((r, i) => {
    const card = el('.flying.set', { ariaHidden: 'true' }, faceUp(n)), cx = r.left + r.width / 2, cy = r.top + r.height / 2, start = Math.max(.5, r.width / full), end = size(to) / full;
    card.style.setProperty('--w', full + 'px');
    const at = (x, y, scale) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`;
    document.body.append(card);
    return card.animate([
      { transform: at(cx, cy, start), easing: 'ease-out' },
      { transform: at(cx, cy - 10, start * 1.12), offset: .2, easing: 'cubic-bezier(.5, 0, .3, 1)' },
      { transform: at(x, y, end) },
    ], { duration: COLLECT_MS - 100 - 2 * gap, delay: i * gap, fill: 'both' }).finished.finally(() => card.remove());
  });
  Promise.allSettled(flights).then(onLand);
}
function swapStatus(g, sw, choice) {
  const partner = g.seats.find(s => s.id !== state.you && s.team === g.seats.find(x => x.id === state.you).team);
  const keep = el('button.btn.keep', { onclick: () => net.send({ t: 'swap', i: -1 }) }, icon(CROSS), t('keep')), name = nameOf(partner.id);
  if (sw.mine === 'wait' && choice != null) return [t('give', { n: g.seats.find(s => s.id === state.you).hand[choice], name }),
    el('span.choices', {}, el('button.btn.primary', { onclick: () => net.send({ t: 'swap', i: choice }) }, t('confirmSwap')), keep), el('small', {}, t('giveHint'))];
  if (sw.mine === 'wait') return [t('swapWith', { name }), el('span.choices', {}, keep), el('small', {}, t('swapHint'))];
  return [sw.mine === null ? t('swapOthers') : t('swapWait', { names: sw.waiting.map(nameOf).join(t('sep')) })];
}

// The host can end the wait. It cannot be closed: it goes away when everyone is back.
function askHost(T, missing) {
  clearTimeout(T.asking);
  if (!missing.length || state.you !== state.host) {
    T.ask?.remove();
    T.ask = null;
    return;
  }
  const show = () => {
    if (table !== T) return;
    T.ask?.remove();
    T.ask = el('.ask', { role: 'alertdialog', ariaLabel: t('waitPlayers') }, el('h2', {}, t('waitPlayers')),
      el('.missing', {}, missing.map(id => el('.member', {}, paintAvatar(el('.avatar'), nameOf(id), avatars[id], seedOf(id)), el('span', {}, nameOf(id))))), el('p.muted', {}, t('waitText')),
      el('button.btn.danger', { onclick: () => net.send({ t: 'lobby' }) }, t('backToRoom')));
    T.view.append(T.ask);
  };
  if (T.ask) show();
  else T.asking = setTimeout(show, 1500); // a quick reload should not flash it
}
function drawTable() {
  const g = state.game, sig = tableSig(g);
  const redeal = table && g.phase !== 'over' && table.over;
  if (!table || table.sig !== sig || redeal) table = buildTable(g);
  const missing = g.phase === 'over' ? [] : g.seats.filter(s => !state.players.find(p => p.id === s.id)?.online).map(s => s.id);
  const paused = missing.length > 0;
  const T = table, myTurn = !paused && g.phase === 'turn' && g.turn === state.you;
  const fresh = g.taken && g.taken.no !== T.takenNo ? g.taken : null;
  if (g.taken) T.takenNo = g.taken.no;
  const flight = fresh && !matchMedia('(prefers-reduced-motion: reduce)').matches ? lift(T, fresh.at) : [];
  if (flight.length) T.landing = fresh.no;
  const wait = g.phase === 'miss' ? MISS_MS : g.phase === 'hit' ? HIT_MS : 0;
  T.end.hidden = state.you !== state.host || g.phase === 'over';
  T.debug.replaceChildren(debugTools() ?? '');

  const swapping = g.phase === 'swap' ? { ...g.swap, paused } : null, ownTeam = g.seats.find(s => s.id === state.you).team;
  // Your partner said no: stays until every team is done and the results play.
  const why = g.news && t('noSwapKept', { name: nameOf(g.news.by) });
  const no = swapping && g.news ? g.news.at + ':' + g.news.by : null, waited = T.newsNo;
  if (T.newsNo !== no) {
    T.newsNo = no;
    sticky(no && why);
  }
  if (T.swapNo !== g.swapNo) { // a swap has just been settled
    T.swapNo = g.swapNo;
    // Team by team, in order: each message appears together with that team's cards.
    const got = T.inSwap && g.got;
    T.got = got; // marked right away, and the border drains while the cards fly
    T.held = true;
    const play = () => { for (const { team, ok } of g.results) {
      if (!ok && team === ownTeam && waited) continue; // you have been reading this one all along
      const mine = ok && got && team === ownTeam;
      toast(!ok && team === ownTeam && why ? why : t(!ok ? 'noSwap' : mine ? 'gotCard' : 'teamSwapped', { a: TEAMS[team], n: got }), () => {
        if (table !== T || !ok) return;
        flySwap(T, g, team);
        if (!mine) return;
        T.held = false;
        drawTable();
        setTimeout(() => { T.got = null; if (table === T) drawTable(); }, FLY_MS);
      }, BETWEEN_MS - 300);
    } };
    setTimeout(play, waited ? 350 : 0); // after the lasting message has slid away
  }
  T.inSwap = !!swapping && swapping.mine !== null;
  if (swapping?.mine !== 'wait') T.choice = null;
  if (T.board) drawBoard(T, g);
  T.middle.classList.toggle('live', myTurn);
  T.cards.forEach((c, i) => {
    const n = g.middle[i];
    c.classList.toggle('gone', n === null);
    if (n !== null) showCard(c, n);
    countdown(c, n > 0 && wait);
    c.classList.toggle('pick', myTurn && n === 0);
    c.disabled = !myTurn || n !== 0;
    if (n === 0) c.setAttribute('aria-label', t('middleCard', { i: i + 1 }));
  });
  for (const s of g.seats) {
    const S = T.seats.get(s.id), p = state.players.find(x => x.id === s.id);
    paintAvatar(S.avatar, p.name, avatars[s.id], seedOf(s.id));
    S.name.textContent = p.name;
    S.root.classList.toggle('turn', swapping ? swapping.waiting.includes(s.id) : g.phase !== 'over' && g.phase !== 'results' && (g.phase === 'collect' ? g.taken.by : g.turn) === s.id);
    S.root.classList.toggle('away', !p.online);
    const can = myTurn && s.low.length + s.high.length < s.count;
    if (!g.coop) paintSets(S.sets, s.sets, p.name);
    if (!S.mine) S.hand.setAttribute('aria-label', t('cardCount', { name: p.name, n: s.count }));
    updateHand(S, s, can, wait, swapping, T);
  }

  const name = nameOf(g.turn), n = g.shown[0];
  T.status.replaceChildren(...(
    g.phase === 'over' ? [] : paused ? [t('waitRejoin', { names: missing.map(nameOf).join(t('sep')) })] : g.phase === 'results' ? [t('swapResults')] : swapping ? swapStatus(g, swapping, T.choice) : g.phase === 'miss' ? [t('miss')] : g.phase === 'hit' ? [t('hit', { n })] : g.phase === 'collect' ? [t('hit', { n: g.taken.n })]
    : myTurn ? [n ? t('find', { n }) : t('yourTurn'), el('small', {}, t('pickAny'))]
    : [t('turnOf', { name })]));

  T.status.classList.toggle('swapping', !!swapping);

  askHost(T, missing);

  T.over = g.phase === 'over';
  if (pairs) { // keep an open window up to date
    if (T.over || !pairs.from.isConnected) hidePairs(); else showPairs(pairs.from);
  }
  const seen = !!T.result; // only the first showing is animated
  T.result?.remove();
  T.result = null;
  if (T.over) {
    const team = g.coop ? g.seats.find(s => s.id === g.winner).team : null, ours = g.coop && g.seats.find(s => s.id === state.you).team === team;
    const w = g.winSets, enough = state.players.filter(p => p.online).length >= MIN_PLAYERS;
    // One group per player, or per team in co-op.
    const groups = g.coop ? Array.from({ length: g.seats.length / 2 }, (_, i) => g.seats.filter(s => s.team === i)) : g.seats.map(s => [s]);
    const winners = groups.find(x => x.some(s => s.id === g.winner)), others = groups.filter(x => x !== winners);
    const spare = winners.flatMap(s => s.sets).filter(n => !w.includes(n));
    T.result = el('.veil' + (seen ? '.seen' : ''), {}, el('.result', { role: 'dialog' },
      el('.won', {}, el('.winners', {}, side(g, winners)), el('.wonsets', {}, el('.big', {}, w.map(faceUp)), spare.length > 0 && el('.sets', {}, spare.map(chip)))),
      el('div', {}, el('h2', {}, g.coop ? (ours ? t('yourTeamWins') : t('teamWins', { a: TEAMS[team] })) : g.winner === state.you ? t('youWin') : t('wins', { name: nameOf(g.winner) })),
        el('p.muted', {}, w[0] === 7 ? t('withSeven') : t('withPair', { a: w[0], b: w[1] }))),
      el('.others', {}, others.map(group => el('.other', {}, side(g, group), group.some(s => s.sets.length) ? el('.sets', {}, group.flatMap(s => s.sets).map(chip)) : el('span.muted', {}, t('noSets'))))),
      state.you === state.host
        ? el('.row', {}, el('button.btn.primary', { disabled: !enough, onclick: () => net.send({ t: 'start' }) }, t('again')), el('button.btn', { onclick: () => net.send({ t: 'lobby' }) }, t('backToRoom')),
          state.debug && el('button.btn.withicon', { onclick: () => net.send({ t: 'log' }) }, icon(BUG), t('getLog')))
        : el('.waiting', {}, el('p.muted', {}, t('waitAgain')), el('button.link', { onclick: leave }, t('leave')))));
    T.view.append(T.result);
  }
  // The set appears where it belongs once its cards have landed: in the win window, or
  // beside the player's name. In co-op the team's list is elsewhere, so they go to the player.
  const S = g.taken && T.seats.get(g.taken.by), big = T.over && T.result.querySelectorAll('.big .card')[g.winSets.indexOf(g.taken?.n)];
  const spot = T.landing ? big || [...(g.coop ? T.board.querySelector(`.boardrow.team${g.seats.find(s => s.id === g.taken.by).team} .sets`) : S.sets).children].find(x => x.textContent === String(g.taken.n)) : null;
  for (const x of T.view.querySelectorAll('.landing')) if (x !== spot) x.classList.remove('landing');
  spot?.classList.add('landing');
  if (!flight.length) return;
  const box = T.over && T.result.querySelector('.result');
  if (box) box.style.animation = 'none'; // measured where it will come to rest
  flySet(fresh.n, flight, big || (g.coop ? S.avatar : spot), r => (big ? r.width : Math.min(r.width, r.height)), () => {
    if (T.landing !== fresh.no) return;
    T.landing = null;
    for (const x of T.view.querySelectorAll('.landing')) { x.classList.remove('landing'); x.classList.add('landed'); }
  });
  if (box) box.style.animation = '';
}

function render() {
  if (state.game?.seats.some(s => s.id === state.you)) drawTable();
  else if (!dragging) lobby();
}

// Reloading mid-game drops you straight back into your seat.
keyReady.then(() => {
  if (store.get('name' + mySlot)) Object.assign(me, { name: cleanName(store.get('name' + mySlot)), avatar: store.get('avatar' + mySlot) });
  needName();
  const link = codeFromLink();
  if (link && store.get('room' + mySlot) === link) enter(link, false);
  else home();
});
addEventListener('hashchange', () => { const c = codeFromLink(); if (c && c !== code) { net?.close(); net = state = null; home(); } });
