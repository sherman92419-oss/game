// The referee: one Room per game code. It runs unchanged in the host's browser
// ('peer') or inside a Durable Object ('cloudflare').
import { newGame, reveal, settle, viewFor, pickSwap, hold, resume, shuffle, winsNow, MIN_PLAYERS, MAX_PLAYERS } from './game.js';
import { SKILL, LEVELS, PRESETS, TRAITS, TRAIT_MAX, skillOf, levelOf, newMind, sawCard, turnPassed, handsSwapped, chooseMove, chooseSwap } from './bot.js';
import { randomName } from './names.js';
import { DebugLog } from './debuglog.js';

export const MISS_MS = 2400; // how long a mismatch stays visible
export const HIT_MS = 1700;
export const COLLECT_MS = 1000; // a collected set flying to its new owner
export const MESSAGE_MS = 2400; // one swap result on screen
export const BETWEEN_MS = 200; // and the pause before the next
const resultsMs = n => n * MESSAGE_MS + (n - 1) * BETWEEN_MS + 400;

export const NAME_MAX = 12;
// English letters and digits only. Accents are dropped, so José becomes Jose.
export const cleanName = s =>
  (typeof s === 'string' ? s.normalize('NFKD').replace(/[^A-Za-z0-9]/g, '').slice(0, NAME_MAX) : '');
// A robot for bots, drawn on the same colored circle as everyone's first letter.
const BOT_FACE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="9" width="12" height="9" rx="2.5"/><path d="M12 9V6M9.700 13v.6M14.300 13v.6M4 12.500v2M20 12.500v2"/></svg>');
const cleanAvatar = s =>
  typeof s === 'string' && s.length < 40000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';

export const CHAT_MAX = 60; // characters in one chat line
const CHAT_KEEP = 60, CHAT_GAP_MS = 600; // lines kept; the shortest pause between one player's lines

export class Room {
  // send(key, message) delivers to one player; save(data) persists the room.
  // later(fn, ms) is an optional timer that returns a cancel function.
  constructor({ send, save, later }, data) {
    this.send = send;
    this.save = save;
    this.later = later ?? ((fn, ms) => { const id = setTimeout(fn, ms); return () => clearTimeout(id); });
    this.players = data?.players ?? []; // key is private to its owner; id is public
    this.owner = data?.owner ?? this.players[0]?.key ?? null; // who created the room
    this.game = data?.game ?? null;
    this.nextId = data?.nextId ?? 1;
    this.first = data?.first ?? null;
    this.coop = data?.coop ?? false;
    this.teams = data?.teams ?? {}; // player id -> team number
    this.locked = data?.locked ?? false; // the host drew the teams at random, so they stay
    this.traits = data?.traits ?? { ...PRESETS[data?.level ?? 3] }; // how the bots play
    this.level = data?.level ?? 3; // the preset last chosen, 1 to 5
    this.minds = data?.minds ?? {}; // what each bot remembers of this game; seen is what everyone was shown
    this.debug = data?.debug ?? false;
    this.chats = Array.isArray(data?.chats) ? data.chats.slice(-CHAT_KEEP) : []; // the latest chat lines, for whoever joins or comes back
    this.chatAt = {}; // player id -> when they last spoke
    this.logs = new DebugLog(() => this.summary(), data?.logs);
    this.schedule(); // finish a reveal that was interrupted by a restart
    this.wakeBots();
  }

  toJSON() {
    const { players, owner, game, nextId, first, coop, teams, locked, level, traits, minds, debug, chats } = this;
    return { players, owner, game, nextId, first, coop, teams, locked, level, traits, minds, debug, chats, logs: this.logs.toJSON() };
  }

  // Debug mode only. Players appear as p1, p2... and never by name.
  log(text) {
    if (this.debug) this.logs.add(text);
  }
  // The first line of every log entry.
  summary() {
    const g = this.game, who = this.players.map(p => p.id + (p.bot ? ' bot' : p.online ? '' : ' offline')).join(', ');
    return `here: ${who}${g ? `; game ${g.phase}, turn ${g.seats[g.turn].id}, sets ${g.seats.map(s => `${s.id}=${s.sets.join('+') || '-'}`).join(' ')}` : '; no game'}`;
  }

  // Returns an error code, or null when the player is in.
  join(key, msg) {
    if (typeof key !== 'string' || key.length < 16 || key.length > 64) return 'bad';
    let p = this.players.find(x => x.key === key);
    if (!p) {
      if (msg.create ? this.players.length : !this.players.length) return msg.create ? 'taken' : 'missing';
      if (this.game) return 'playing';
      if (this.players.length >= MAX_PLAYERS) { // a bot makes room, or else whoever has been away longest
        const away = this.players.findLast(x => x.bot) ?? this.players.filter(x => !x.online).sort((a, b) => (a.leftAt ?? 0) - (b.leftAt ?? 0))[0];
        if (!away) return 'full';
        this.players = this.players.filter(x => x !== away);
        this.log(away.id + ' replaced');
      }
      p = { key, id: 'p' + this.nextId++ };
      if (msg.create) {
        this.debug = msg.debug === true;
        this.owner = key;
      }
      this.players.push(p);
      this.log(p.id + ' join');
    } else this.log(p.id + ' rejoin');
    p.online = true;
    delete p.leftAt;
    this.setProfile(p, msg);
    this.push();
    this.sendAvatars();
    if (this.chats.length) this.send(key, { t: 'chatlog', list: this.chats });
    return null;
  }

  setProfile(p, msg) {
    p.name = cleanName(msg.name) || 'Player';
    p.avatar = cleanAvatar(msg.avatar);
  }

  offline(key) {
    const p = this.players.find(x => x.key === key);
    if (!p || !p.online) return;
    p.online = false;
    p.leftAt = Date.now();
    this.log(p.id + ' offline');
    this.push();
  }

  // Left on purpose, which ends the log entry. Losing the connection or reloading doesn't.
  left(p) {
    p.online = false;
    p.leftAt = Date.now();
    this.log(p.id + ' left');
    this.logs.end();
  }

  // Everyone here who isn't a bot.
  get people() {
    return this.players.filter(p => p.online && !p.bot);
  }

  // The owner while they are here. Otherwise whoever has been in the room longest:
  // players are kept in the order they joined.
  get host() {
    return this.people.find(p => p.key === this.owner) ?? this.people[0];
  }

  // Someone at the table has left, so nobody can move until they are back.
  get paused() {
    return !!this.game && this.game.phase !== 'over' && this.game.seats.some(s => !this.players.find(p => p.id === s.id)?.online);
  }

  // Co-op needs pairs: 2 teams for 4 players, 3 teams for 6, otherwise none.
  get teamCount() {
    const n = this.players.filter(p => p.online).length;
    return n === 4 || n === 6 ? n / 2 : 0;
  }
  members(team) {
    return this.players.filter(p => p.online && this.teams[p.id] === team);
  }
  // Bots take whatever places are left when the game starts, so only people choose.
  get teamsReady() {
    return this.teamCount > 0 && this.people.every(p => this.teams[p.id] < this.teamCount)
      && Array.from({ length: this.teamCount }, (_, i) => this.members(i).length).every(n => n <= 2);
  }
  seatBots() {
    for (const p of this.players) if (p.bot && !(this.teams[p.id] < this.teamCount)) {
      this.teams[p.id] = Array.from({ length: this.teamCount }, (_, i) => i).find(i => this.members(i).length < 2);
    }
  }

  // Someone who reloads or drops out keeps their team. Places are only cleared
  // when they stop making sense for the players who are here.
  tidyTeams() {
    if (this.game) return;
    for (const id of Object.keys(this.teams)) if (!this.players.some(p => p.id === id)) delete this.teams[id];
    if (!this.teamCount) return;
    const away = this.players.some(p => !p.online && this.teams[p.id] !== undefined);
    const newcomer = this.people.some(p => this.teams[p.id] === undefined);
    if (this.locked && !this.teamsReady && (newcomer || !away)) this.locked = false; // the group has changed
    if (this.locked) return;
    for (const p of this.players) if (p.bot) delete this.teams[p.id];
    for (const p of this.players) if (p.online && this.teams[p.id] >= this.teamCount) delete this.teams[p.id];
    for (let i = 0; i < this.teamCount; i++) for (const p of this.members(i).slice(2)) delete this.teams[p.id];
  }

  message(key, msg) {
    const p = this.players.find(x => x.key === key);
    if (!p || !msg) return;
    const isHost = p === this.host;
    const g = this.game;
    switch (msg.t) {
      case 'flip':
      case 'ask':
        if (!this.turnOver(p, msg)) return;
        break;
      case 'profile':
        this.setProfile(p, msg);
        this.sendAvatars();
        break;
      case 'start': {
        if (!isHost || (g && g.phase !== 'over')) return;
        const here = this.players.filter(x => x.online);
        if (here.length < MIN_PLAYERS) return;
        const coop = this.coop && this.teamCount > 0;
        if (coop ? !this.teamsReady : g?.coop) { // the group changed since the last co-op game
          if (!g) return;
          this.game = null;
          break;
        }
        this.players = here;
        if (coop) this.seatBots();
        // Partners sit across from each other: A B A B, or A B C A B C.
        const pairs = coop && Array.from({ length: this.teamCount }, (_, i) => this.members(i));
        const seated = coop ? [...pairs.map(p => p[0]), ...pairs.map(p => p[1])] : here;
        // Random first player, then whoever sits after the last starter.
        const last = seated.findIndex(x => x.id === this.first);
        const start = last < 0 ? crypto.getRandomValues(new Uint8Array(1))[0] % here.length : (last + 1) % here.length;
        this.first = seated[start].id;
        this.game = newGame(seated.map(x => x.id), start, coop ? seated.map(x => this.teams[x.id]) : null);
        this.minds = { seen: { facts: [] } };
        for (const x of here) if (x.bot) this.minds[x.id] = newMind();
        this.log(`deal ${coop ? 'co-op ' : ''}${seated.map(x => x.id).join(' ')} first=${this.first}`);
        break;
      }
      case 'mode':
        if (!isHost || g || !this.teamCount) return;
        this.coop = msg.coop === true;
        if (this.locked) { // switching modes lets everyone choose again
          this.locked = false;
          this.teams = {};
        }
        break;
      case 'team':
        if (g || !this.coop || this.locked) return;
        if (msg.team === null) {
          delete this.teams[p.id];
          break;
        }
        if (!Number.isInteger(msg.team) || msg.team < 0 || msg.team >= this.teamCount) return;
        if (this.members(msg.team).filter(x => x !== p).length >= 2) return;
        this.teams[p.id] = msg.team;
        // The new pair is complete, so anyone who left loses their claim to it.
        if (this.members(msg.team).length === 2) for (const x of this.players) if (!x.online && this.teams[x.id] === msg.team) delete this.teams[x.id];
        break;
      case 'shuffle':
        if (!isHost || g || !this.coop || !this.teamCount) return;
        this.teams = {};
        this.locked = true;
        shuffle(this.players.filter(x => x.online)).forEach((x, i) => { this.teams[x.id] = Math.floor(i / 2); });
        break;
      case 'swap':
        if (!this.swapCard(p, msg.i)) return;
        break;
      case 'bot': // add one
        if (!isHost || g || this.players.length >= MAX_PLAYERS) return;
        this.addBot();
        break;
      case 'level':
        if (!isHost || g || !Number.isInteger(msg.level) || msg.level < 1 || msg.level > LEVELS) return;
        this.level = msg.level;
        this.traits = { ...PRESETS[msg.level] };
        break;
      case 'trait':
        if (!isHost || g || !TRAITS.includes(msg.name) || !Number.isInteger(msg.value) || msg.value < 0 || msg.value > TRAIT_MAX) return;
        this.traits[msg.name] = msg.value;
        this.level = levelOf(this.traits) ?? this.level;
        break;
      case 'lobby':
        if (!isHost || !g) return;
        this.log(g.phase === 'over' ? 'back to room' : 'game ended by host');
        if (g.phase !== 'over') this.logs.end(); // a finished game has already ended its entry
        this.game = null;
        this.schedule(); // drops any countdown still running
        for (const x of this.people) if (x !== p) this.send(x.key, { t: 'notice', code: g.phase === 'over' ? 'back' : 'ended', name: p.name });
        break;
      case 'kick': {
        const who = this.players.find(x => x.id === msg.id);
        if (!isHost || g || !who || who === p) return;
        this.players = this.players.filter(x => x !== who);
        if (who.key === this.owner) this.owner = p.key; // removed for good, so the room changes hands
        if (!who.bot) this.send(who.key, { t: 'error', code: 'removed' });
        this.log('removed ' + who.id);
        if (!who.bot && who.online) this.logs.end();
        break;
      }
      case 'leave':
        this.left(p);
        break;
      case 'chat': { // a line of chat, sent to everyone here
        const text = typeof msg.text === 'string' ? msg.text.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX) : '';
        const now = Date.now();
        if (!text || now - (this.chatAt[p.id] ?? 0) < CHAT_GAP_MS) return;
        this.chatAt[p.id] = now;
        const m = { id: p.id, name: p.name, text, at: now };
        this.chats.push(m);
        if (this.chats.length > CHAT_KEEP) this.chats.shift();
        for (const x of this.people) this.send(x.key, { t: 'chat', m });
        this.save(this);
        return;
      }
      case 'note': // device details and errors reported by a player's browser
        if (typeof msg.text === 'string') this.log(`${p.id} ${msg.text.replace(/\s+/g, ' ').slice(0, 180)}`);
        return;
      case 'log':
        if (isHost && this.debug) this.send(key, { t: 'log', entries: this.logs.entries });
        return;
      default:
        return;
    }
    this.push();
  }

  addBot() {
    const taken = this.players.map(p => p.name), id = 'p' + this.nextId++;
    let name = randomName();
    while (taken.includes(name)) name = randomName();
    this.players.push({ key: 'bot-' + id, id, name, avatar: BOT_FACE, online: true, bot: true }); // too short to join with
    this.log(id + ' bot added');
    this.sendAvatars();
  }

  // ---- Moves: the same steps for people and bots ----
  turnOver(p, msg) {
    const g = this.game;
    if (!g || this.paused) return false;
    const s = g.seats.find(x => x.id === msg.id);
    const place = msg.t === 'flip' ? { m: msg.i } : { id: msg.id, p: msg.end === 'low' ? s?.lo : s?.hand.length - 1 - s?.hi };
    if (!reveal(g, p.id, msg)) return false;
    const n = g.shown.at(-1);
    this.log(`${p.id} ${msg.t === 'flip' ? 'mid' + (msg.i + 1) : msg.id + '.' + msg.end}=${n}${g.phase === 'turn' ? '' : ' ' + g.phase}`);
    // Every bot saw that card, except in its own hand, which it can always see.
    this.eachMind((mind, skill, id) => { if (id !== place.id) sawCard(mind, skill, place, n, id === p.id); });
    if (winsNow(g)) this.finish(); // a win needs no countdown
    else this.schedule();
    return true;
  }
  swapCard(p, i) {
    const g = this.game;
    if (!g || this.paused) return false;
    const picks = g.swap, before = Object.fromEntries(g.seats.map(s => [s.id, s.hand.slice()]));
    if (!pickSwap(g, p.id, i)) return false;
    this.log(`${p.id} ${i < 0 ? 'keeps cards' : 'offers a card'}`);
    if (g.phase === 'results') { // each bot learns that hands changed, and its own two cards
      const moved = g.seats.filter(s => g.swapped.includes(s.team)).map(s => s.id);
      this.eachMind((mind, skill, id) => {
        const s = g.seats.find(x => x.id === id);
        handsSwapped(mind, moved, moved.includes(id) && { partner: g.seats.find(x => x !== s && x.team === s.team).id, gave: before[id][picks[id]], got: s.got });
      });
    }
    this.schedule();
    return true;
  }
  eachMind(fn) {
    for (const [id, mind] of Object.entries(this.minds)) fn(mind, id === 'seen' ? SKILL[LEVELS] : skillOf(this.traits), id);
  }

  // Sets a timer for the next move a bot has to make. A bot is given only its own
  // view of the table and its memory.
  wakeBots() {
    const g = this.game, bot = id => this.players.find(p => p.id === id && p.bot);
    const next = !g || this.paused ? null
      : g.phase === 'turn' ? bot(g.seats[g.turn].id)
      : g.phase === 'swap' ? Object.keys(g.swap).filter(id => g.swap[id] === 'wait').map(bot).find(Boolean) : null;
    const step = next && [next.id, g.phase, g.swapNo, g.turn, g.shown.length].join();
    if (step === this.step) return; // already thinking about it
    this.stopBot?.();
    this.step = step;
    if (!next) return;
    const view = viewFor(g, next.id), mind = this.minds[next.id] ??= newMind(), skill = skillOf(this.traits);
    let act, wait;
    if (g.phase === 'swap') {
      const i = chooseSwap(view, next.id, mind, skill);
      act = () => this.swapCard(next, i);
      wait = 1800 + Math.random() * 1800;
    } else {
      const { move, sure } = chooseMove(view, next.id, mind, skill, this.minds.seen?.facts ?? []);
      act = () => this.turnOver(next, move);
      wait = (g.shown.length ? 900 : 1300) + (1 - Math.min(1, sure)) * (500 + Math.random() * 900); // quick when sure
    }
    wait *= skill.pace;
    this.stopBot = this.later(() => {
      this.step = null;
      if (act()) this.push();
    }, wait);
  }

  finish() {
    const g = this.game, taken = g.phase === 'hit' && { v: g.shown[0], low: Object.fromEntries(g.seats.map(s => [s.id, s.lo])) };
    settle(g);
    this.eachMind((mind, skill) => turnPassed(mind, skill, g, taken));
    if (this.game.phase === 'over') {
      this.log(`win ${this.game.winner} ${this.game.winSets.join('+')}`);
      this.logs.end();
    }
  }

  schedule() {
    this.cancel?.();
    const phase = this.game?.phase;
    if (phase === 'results' || phase === 'collect') {
      this.cancel = this.later(() => {
        resume(this.game);
        this.push();
      }, phase === 'collect' ? COLLECT_MS : resultsMs(this.game.results.length));
      return;
    }
    if (phase !== 'miss' && phase !== 'hit') return;
    this.cancel = this.later(() => {
      this.finish();
      if (phase === 'hit' && this.game.phase !== 'over') {
        hold(this.game);
        this.schedule();
      }
      this.push();
    }, phase === 'hit' ? HIT_MS : MISS_MS);
  }

  push() {
    this.tidyTeams();
    this.wakeBots();
    this.save(this.toJSON());
    for (const p of this.people) {
      this.send(p.key, {
        t: 'state', you: p.id, debug: this.debug, coop: this.coop, level: this.level, traits: this.traits, teams: this.teams, locked: this.locked, host: this.host?.id,
        players: this.players.map(({ id, name, online, bot }) => ({ id, name, online, bot })),
        game: this.game && viewFor(this.game, p.id),
      });
    }
  }

  // Pictures are bulky, so they travel only when someone joins or changes one.
  sendAvatars() {
    const avatars = Object.fromEntries(this.players.map(p => [p.id, p.avatar]));
    for (const p of this.people) this.send(p.key, { t: 'avatars', avatars });
  }
}
