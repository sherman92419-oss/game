// Connection layer. Both backends give the UI the same thing:
//   connect(options) -> { send(message), close() }
// with onMessage(message) and onStatus('open' | 'lost') callbacks.
import { BACKEND, WORKER_URL, PEER_OPTIONS } from './config.js';
import { Room } from './room.js';

// Raise this whenever the messages between players change.
export const VERSION = 24;

// ---- Connection report -----------------------------------------------------
// A plain list of what happened while connecting. It never contains names, keys
// or network addresses, so it is safe to paste into a chat.
export const trace = { lines: [], stage: 0, tries: 0, onChange: null, began: Date.now() };
function note(text) {
  trace.lines.push(`${((Date.now() - trace.began) / 1000).toFixed(1)}s ${text}`);
  if (trace.lines.length > 120) trace.lines.shift();
  trace.onChange?.();
}
// How far this attempt got: 0 nothing, 1 matchmaking reached, 2 room answered,
// 3 connected to the room, 4 joined.
function stage(n) {
  trace.stage = n;
  trace.onChange?.();
}
const kinds = set => [...set].sort().join('+') || 'none';
// Follow one direct connection. Route kinds: host = same network, srflx = through
// a router, relay = through a relay server.
function watch(conn, who, onAnswer) {
  const pc = conn.peerConnection;
  if (!pc) return note(`${who}: no WebRTC connection object`);
  const local = new Set(), errors = new Set();
  pc.addEventListener('icecandidate', e => { if (e.candidate?.type) local.add(e.candidate.type); });
  pc.addEventListener('icecandidateerror', e => {
    const key = `${(e.url || '').split('?')[0]} code ${e.errorCode}`;
    if (!errors.has(key) && errors.size < 6) { errors.add(key); note(`${who}: route server problem ${key}`); }
  });
  pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && note(`${who}: own routes ${kinds(local)}`));
  pc.addEventListener('signalingstatechange', () => {
    if (pc.signalingState === 'stable' && pc.remoteDescription) { note(`${who}: other side answered`); onAnswer?.(); }
  });
  pc.addEventListener('iceconnectionstatechange', async () => {
    const s = pc.iceConnectionState;
    note(`${who}: route ${s}`);
    if (s !== 'connected' && s !== 'failed') return;
    try {
      const all = [...(await pc.getStats()).values()], remote = new Set(all.filter(x => x.type === 'remote-candidate').map(x => x.candidateType));
      const pair = all.find(x => x.type === 'candidate-pair' && x.state === 'succeeded' && (x.nominated || x.selected));
      const kind = id => all.find(x => x.id === id)?.candidateType;
      note(pair ? `${who}: using ${kind(pair.localCandidateId)} to ${kind(pair.remoteCandidateId)}` : `${who}: tried own ${kinds(local)} against their ${kinds(remote)}`);
    } catch {}
  });
  conn.on('error', e => note(`${who}: connection error ${e.type || e.message}`));
}

const PREFIX = 'fkly-tripo-room-v1-';
const PING_MS = 4000;
const DEAD_MS = 20000;
const RETRY_MS = 2000;
const snapshotKey = code => 'trip-o:host:' + code;

// Browsers slow down timers in background tabs, which would freeze the game
// whenever the host looks at another window. Timers inside a worker keep time.
const jobs = new Map();
let nextJob = 1;
const clock = new Worker(URL.createObjectURL(new Blob([`
  const ids = {};
  onmessage = ({ data: [id, ms, repeat] }) => {
    if (ms == null) { clearTimeout(ids[id]); clearInterval(ids[id]); delete ids[id]; }
    else ids[id] = (repeat ? setInterval : setTimeout)(() => postMessage(id), ms);
  };`], { type: 'text/javascript' })));
clock.onmessage = ({ data: id }) => jobs.get(id)?.();
function timer(fn, ms, repeat) {
  const id = nextJob++;
  const cancel = () => { if (jobs.delete(id)) clock.postMessage([id]); };
  jobs.set(id, repeat ? fn : () => { jobs.delete(id); fn(); });
  clock.postMessage([id, ms, repeat]);
  return cancel;
}
const later = (fn, ms) => timer(fn, ms, false);
const every = (fn, ms) => timer(fn, ms, true);

export const connect = opts => (BACKEND === 'cloudflare' ? viaWorker : opts.create || hostedHere(opts) ? asPeerHost : asPeerGuest)(opts);

// How many players are in a room right now, or null when that cannot be known.
export async function playersHere(code) {
  if (BACKEND !== 'cloudflare') return null;
  try {
    const { here } = await (await fetch(new URL('/room/' + code, WORKER_URL || location.href), { cache: 'no-store' })).json();
    return Number.isInteger(here) ? here : null;
  } catch { return null; }
}

function readSnapshot(code) {
  try { return JSON.parse(localStorage.getItem(snapshotKey(code))); } catch { return null; }
}
const hostedHere = ({ code, key }) => readSnapshot(code)?.players?.[0]?.key === key;

// ---- GitHub Pages: this browser is the referee -----------------------------
function asPeerHost({ code, key, profile, create, debug, onMessage, onStatus }) {
  const conns = new Map(); // player key -> connection
  let peer, room, closed = false, guests = 0;

  const room_ = () => {
    const saved = create ? null : readSnapshot(code);
    if (saved) for (const p of saved.players) p.online = !!p.bot;
    const deliver = (to, msg) => {
      if (to === key) queueMicrotask(() => closed || onMessage(structuredClone(msg)));
      else {
        const c = conns.get(to);
        if (c?.open) c.send(msg);
      }
    };
    const save = data => { try { localStorage.setItem(snapshotKey(code), JSON.stringify(data)); } catch {} };
    const r = new Room({ send: deliver, save, later }, saved);
    r.join(key, { ...profile(), create, debug });
    return r;
  };

  const drop = c => {
    if (c.playerKey && conns.get(c.playerKey) === c) {
      conns.delete(c.playerKey);
      room.offline(c.playerKey);
    }
  };

  const open = () => {
    peer = new window.Peer(PREFIX + code, PEER_OPTIONS);
    peer.on('open', () => {
      note('host: matchmaking reached, room open');
      room ??= room_();
      onStatus('open');
    });
    peer.on('connection', c => {
      c.seen = Date.now();
      const who = 'guest ' + ++guests;
      note(`${who}: trying to join`);
      watch(c, who);
      c.on('open', () => note(`${who}: connected`));
      c.on('close', () => note(`${who}: closed`));
      c.on('data', msg => {
        c.seen = Date.now();
        if (msg?.t === 'ping') return c.send({ t: 'pong' });
        if (msg?.t === 'hello') {
          const k = msg.key;
          if (k === key || typeof k !== 'string') return;
          if (msg.v !== undefined && msg.v !== VERSION) note(`${who}: different version ${msg.v}, mine is ${VERSION}`);
          const old = conns.get(k);
          conns.set(k, c);
          c.playerKey = k;
          const err = room.join(k, { ...msg, create: false });
          note(`${who}: ${err ? 'refused, ' + err : 'joined'}`);
          if (err) { conns.delete(k); c.playerKey = null; c.send({ t: 'error', code: err }); }
          if (old && old !== c) old.close();
        } else if (c.playerKey) room.message(c.playerKey, msg);
      });
      c.on('close', () => drop(c));
      c.on('error', () => drop(c));
    });
    peer.on('disconnected', () => closed || note('host: lost matchmaking, new players cannot join until it is back'));
    // Existing games keep running if only the matchmaking service drops.
    peer.on('disconnected', () => later(() => !closed && !peer.destroyed && peer.reconnect(), RETRY_MS));
    peer.on('error', e => {
      if (closed) return;
      note(`host: ${e.type}`);
      if (e.type === 'unavailable-id' && create && !room) return onMessage({ t: 'error', code: 'taken' });
      if (!room) { // after a reload the old id can take a moment to free up
        onStatus('lost');
        peer.destroy();
        later(() => closed || open(), RETRY_MS);
      }
    });
  };
  open();

  const stopBeat = every(() => {
    for (const c of conns.values()) if (Date.now() - c.seen > DEAD_MS) { drop(c); c.close(); }
  }, PING_MS);

  return {
    send: msg => room?.message(key, msg),
    close() {
      closed = true;
      stopBeat();
      room?.cancel?.();
      peer.destroy();
      try { localStorage.removeItem(snapshotKey(code)); } catch {}
    },
  };
}

function asPeerGuest({ code, key, profile, onMessage, onStatus }) {
  let peer, conn, seen, closed = false, retry, joined = false;

  const again = () => {
    if (closed) return;
    onStatus('lost');
    peer?.destroy();
    retry?.();
    retry = later(open, RETRY_MS);
  };
  const open = () => {
    if (closed) return;
    seen = Date.now();
    trace.tries++;
    stage(0);
    note(`attempt ${trace.tries}`);
    const mine = peer = new window.Peer(PEER_OPTIONS);
    const guard = fn => arg => { if (mine === peer) fn(arg); };
    peer.on('open', guard(() => {
      note('matchmaking reached');
      stage(1);
      conn = peer.connect(PREFIX + code, { reliable: true });
      watch(conn, 'room', guard(() => trace.stage < 2 && stage(2)));
      conn.on('open', guard(() => {
        note('room: connected');
        stage(3);
        conn.send({ t: 'hello', key, v: VERSION, ...profile() });
      }));
      conn.on('data', guard(msg => {
        seen = Date.now();
        if (msg.t === 'pong') return;
        if (msg.t === 'state') {
          if (trace.stage !== 4) { note('joined'); stage(4); }
          joined = true;
          onStatus('open');
        }
        onMessage(msg);
      }));
      conn.on('close', guard(() => { note('room: closed'); again(); }));
    }));
    peer.on('error', guard(e => {
      note(`problem: ${e.type}`);
      if (e.type === 'peer-unavailable' && !joined) return onMessage({ t: 'error', code: 'missing' });
      if (e.type !== 'disconnected' && !conn?.open) again();
    }));
  };
  open();

  const stopBeat = every(() => {
    if (conn?.open) conn.send({ t: 'ping' });
    if (Date.now() - seen > DEAD_MS) { note(`no reply for ${DEAD_MS / 1000}s, starting over`); again(); }
  }, PING_MS);

  return {
    send: msg => conn?.open && conn.send(msg),
    close() {
      closed = true;
      stopBeat();
      retry?.();
      peer?.destroy();
    },
  };
}

// ---- Cloudflare: the Durable Object is the referee -------------------------
function viaWorker({ code, key, profile, create, debug, onMessage, onStatus }) {
  const url = new URL('/room/' + code, WORKER_URL || location.href);
  url.protocol = url.protocol.replace('http', 'ws');
  let ws, seen, closed = false, retry;

  const again = () => {
    if (closed) return;
    onStatus('lost');
    retry?.();
    retry = later(open, RETRY_MS);
  };
  const open = () => {
    if (closed) return;
    seen = Date.now();
    trace.tries++;
    stage(0);
    note(`attempt ${trace.tries}`);
    const mine = ws = new WebSocket(url);
    ws.onopen = () => { note('server reached'); stage(3); mine.send(JSON.stringify({ t: 'hello', key, create, debug, v: VERSION, ...profile() })); };
    ws.onmessage = e => {
      if (mine !== ws) return;
      seen = Date.now();
      if (e.data === 'pong') return;
      const msg = JSON.parse(e.data);
      if (msg.t === 'state') {
        if (trace.stage !== 4) { note('joined'); stage(4); }
        create = false; onStatus('open'); }
      onMessage(msg);
    };
    ws.onclose = e => { if (mine === ws) { note(`server connection closed, code ${e.code}`); again(); } };
  };
  open();

  const stopBeat = every(() => {
    if (ws.readyState === 1) ws.send('ping');
    if (Date.now() - seen > DEAD_MS) { const old = ws; again(); ws = { close() {} }; old.close(); }
  }, PING_MS);

  return {
    send: msg => ws.readyState === 1 && ws.send(JSON.stringify(msg)),
    close() { closed = true; stopBeat(); retry?.(); ws.close(); },
  };
}
