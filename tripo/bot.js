// Computer players. A bot decides from viewFor(), the same view a person in its seat
// gets, plus its own memory of the cards that have been turned over. It never sees a
// hidden card.
//
// How it thinks: it imagines many deals that fit everything it remembers, and looks
// for the cards most likely to complete a set of three. Lower levels think the same
// way with human weaknesses: they forget, mix things up, guess the odds roughly,
// overlook what a set is worth, and settle for a good move instead of the best one.
import { links, winningSets } from './game.js';

export const LEVELS = 5;
// Every trait goes from 0 to 10, and a level is just a preset of them.
//   memory   how long it remembers a card
//   room     how many cards it can hold in mind
//   mixups   how often a fading card drifts to the card or number next to it
//   odds     how well it judges its chances
//   focus    how often it picks its best move
//   plan     how much it goes for the sets that win, beyond simply getting one
//   mood     how much it sticks to its favorite place to look, and to unknown cards
//   speed    how fast it plays
export const TRAITS = ['memory', 'room', 'mixups', 'odds', 'focus', 'plan', 'mood', 'speed'];
export const TRAIT_MAX = 10;
const preset = (...values) => Object.fromEntries(TRAITS.map((name, i) => [name, values[i]]));
export const PRESETS = {
  1: preset(2, 2, 8, 2, 2, 0, 6, 5),
  2: preset(4, 4, 5, 4, 4, 3, 5, 5),
  3: preset(6, 5, 4, 6, 5, 6, 4, 5),
  4: preset(8, 7, 2, 8, 7, 9, 2, 5),
  5: preset(10, 10, 0, 10, 10, 10, 0, 5),
};
// The preset with exactly these traits, or null when they are the host's own mix.
export const levelOf = traits => Number(Object.keys(PRESETS).find(n => TRAITS.every(k => PRESETS[n][k] === traits[k]))) || null;

const SEE = [.4, .5, .6, .65, .7, .75, .8, .85, .9, .95, 1]; // how firmly a card sticks when someone else turns it over
const KEEP = [.6, .7, .8, .83, .86, .885, .91, .93, .95, .975, 1]; // what is left of a memory after each turn
const ROOM = [3, 4, 5, 6, 7, 8, 9, 10, 12, 16, 99];
const DEALS = [6, 10, 16, 22, 30, 45, 70, 100, 150, 250, 400]; // imagined deals: fewer means rougher odds
const SLOPPY = [.15, .11, .08, .067, .055, .045, .035, .027, .02, .01, 0]; // how far a choice may stray from the best
export const skillOf = t => ({
  see: SEE[t.memory], keep: KEEP[t.memory], room: ROOM[t.room], slip: t.mixups / 100, deals: DEALS[t.odds], sloppy: SLOPPY[t.focus],
  plan: t.plan / 10, guard: Math.max(0, t.plan - 7) / 60, // the best planners also avoid showing cards that help the next players
  mood: t.mood / 100, curious: t.mood / 100,
  pace: 2 ** ((5 - t.speed) / 4), // from about 2.4 times as long to 0.4
});
export const SKILL = Object.fromEntries(Object.entries(PRESETS).map(([n, t]) => [n, skillOf(t)]));

// ---- Memory ----------------------------------------------------------------
// A fact is a card and where it was seen: { m: place in the middle, v } or { id: player,
// p: place in the hand counted from the lowest, v }, with k from 0 to 1 for how well it
// is remembered. p is null for a card that is somewhere in the hand. Memory is plain
// data, so it is saved with the room.
const MOODS = ['middle', 'others', 'own']; // where it likes to look when nothing stands out
export const newMind = (rng = Math.random) => ({ facts: [], mood: MOODS[Math.floor(rng() * MOODS.length)] });
const samePlace = (a, b) => (a.id === undefined ? b.id === undefined && a.m === b.m : a.id === b.id && a.p === b.p);

// Someone turned over the card v at a place.
export function sawCard(mind, skill, place, v, own) {
  const old = mind.facts.find(f => samePlace(f, place) && f.v === v);
  // A card known to be somewhere in this hand has now been found.
  mind.facts = mind.facts.filter(f => !samePlace(f, place) && !(place.id !== undefined && f.id === place.id && f.p === null && f.v === v));
  const k = own ? 1 - (1 - skill.see) / 2 : skill.see;
  mind.facts.push({ ...place, v, k: old ? 1 - (1 - old.k) * (1 - k) : k, n: (old?.n ?? 0) + 1 });
}

// A turn has ended. taken is { v, low: { id: count } } when a set was collected; g is
// the table after it. Only what everyone can see is used from g.
export function turnPassed(mind, skill, g, taken, rng = Math.random) {
  const count = id => g.seats.find(s => s.id === id).hand.length;
  if (taken) {
    for (const f of mind.facts) if (f.id !== undefined && f.p !== null) f.p -= taken.low[f.id] ?? 0;
    mind.facts = mind.facts.filter(f => f.v !== taken.v && (f.id === undefined ? g.middle[f.m] != null : f.p === null || (f.p >= 0 && f.p < count(f.id))));
  }
  if (skill.keep === 1 && !skill.slip && skill.room > 36) return; // nothing is ever lost
  for (const f of mind.facts) f.k *= skill.keep ** (1 / f.n); // cards seen more often last longer
  // Too much to hold at once: the faintest go first.
  mind.facts.sort((a, b) => b.k - a.k).forEach((f, i) => { if (i >= skill.room) f.k *= .5; });
  mind.facts = mind.facts.filter(f => f.k > .06);
  for (const f of mind.facts) {
    if (rng() > skill.slip * (.1 + (1 - f.k) * 3.6)) continue;
    const step = rng() < .5 ? -1 : 1; // mixed up with the card or number next to it
    if (f.id !== undefined) f.v = Math.min(12, Math.max(1, f.v + step));
    else if (g.middle[f.m + step] != null && !mind.facts.some(x => x.id === undefined && x.m === f.m + step)) f.m += step;
  }
}

// Partners swapped cards, so places in those hands may have moved. mine is
// { partner, gave, got } for the bot's own swap.
export function handsSwapped(mind, ids, mine) {
  for (const f of mind.facts) if (ids.includes(f.id)) f.k *= .75;
  if (!mine) return;
  const i = mind.facts.findIndex(f => f.id === mine.partner && f.v === mine.got);
  if (i >= 0) mind.facts.splice(i, 1);
  mind.facts.push({ id: mine.partner, p: null, v: mine.gave, k: 1, n: 2 });
}

// ---- Imagining -------------------------------------------------------------
// One full table that fits the bot's own hand, the cards now face up, and whatever it
// recalls this time. Faint memories come to mind less often.
function imagine(view, me, facts, rng) {
  const left = Array(13).fill(3);
  left[0] = 0;
  const take = v => (left[v] > 0 ? (left[v]--, true) : false);
  for (const s of view.seats) for (const v of s.sets) left[v] = 0;
  const middle = view.middle.map(v => (v ? (take(v), v) : v)); // null gone, 0 face down
  const hands = view.seats.map(s => {
    if (s.id === me) { s.hand.forEach(take); return s.hand.slice(); }
    const h = Array(s.count).fill(0);
    s.low.forEach((v, i) => { h[i] = v; take(v); });
    s.high.forEach((v, i) => { h[s.count - s.high.length + i] = v; take(v); });
    return h;
  });
  const loose = [];
  for (const f of facts) { // strongest first, so a wrong faint one gives way
    if (rng() >= f.k) continue;
    if (f.id === undefined) { if (middle[f.m] === 0 && take(f.v)) middle[f.m] = f.v; continue; }
    const i = view.seats.findIndex(s => s.id === f.id), h = hands[i];
    if (view.seats[i].id === me) continue;
    if (f.p === null) { loose.push([h, f.v]); continue; }
    if (h[f.p] !== 0 || h.some((v, j) => v && (j < f.p ? v > f.v : v < f.v)) || !take(f.v)) continue;
    h[f.p] = f.v;
  }
  // Empty places: anything in the middle, and between its neighbors in a hand.
  const slots = [];
  middle.forEach((v, i) => { if (v === 0) slots.push({ at: middle, i, lo: 1, hi: 12, v: 0 }); });
  for (const h of hands) {
    let lo = 1;
    for (let i = 0; i < h.length; i++) {
      if (h[i]) { lo = h[i]; continue; }
      const next = h.slice(i).find(v => v);
      slots.push({ at: h, i, lo, hi: next ?? 12, v: 0 });
    }
  }
  for (const [h, v] of loose) {
    const fits = slots.filter(s => s.at === h && !s.v && s.lo <= v && v <= s.hi);
    if (fits.length && take(v)) { const s = fits[Math.floor(rng() * fits.length)]; s.v = v; s.fixed = true; }
  }
  // Lay out the unseen cards lowest first, each in the tightest place that takes it.
  const open = slots.filter(s => !s.fixed);
  for (let v = 1; v <= 12; v++) for (let c = left[v]; c > 0; c--) {
    let best = null;
    for (const s of open) if (!s.v && s.lo <= v && (!best || s.hi < best.hi)) best = s;
    if (!best || best.hi < v) return null; // the memories do not fit together
    best.v = v;
  }
  if (open.some(s => !s.v)) return null;
  // Then trade places at random, wherever the order in the hands allows it.
  for (let n = open.length * 6; n > 0; n--) {
    const a = open[Math.floor(rng() * open.length)], b = open[Math.floor(rng() * open.length)];
    if (a.lo <= b.v && b.v <= a.hi && b.lo <= a.v && a.v <= b.hi) [a.v, b.v] = [b.v, a.v];
  }
  for (const s of slots) s.at[s.i] = s.v;
  for (const h of hands) h.sort((x, y) => x - y);
  return { middle, hands };
}
function imagineMany(view, me, mind, skill, rng) {
  let facts = mind.facts.slice().sort((a, b) => b.k - a.k);
  const deals = [];
  for (let fails = 0; deals.length < skill.deals;) {
    const d = imagine(view, me, facts, rng);
    if (d) deals.push(d);
    else if (++fails % 12 === 0) facts = facts.slice(0, -1); // doubt the faintest memory
    if (fails > 600) break;
  }
  return deals;
}

// ---- Choosing --------------------------------------------------------------
// Moves are numbered: places in the middle first, then each hand's low and high end.
const moveOf = (view, a) => {
  const m = view.middle.length;
  return a < m ? { t: 'flip', i: a } : { t: 'ask', id: view.seats[(a - m) >> 1].id, end: (a - m) % 2 ? 'high' : 'low' };
};
function legalMoves(view) {
  const out = [];
  view.middle.forEach((v, i) => { if (v === 0) out.push(i); });
  view.seats.forEach((s, i) => { if (s.low.length + s.high.length < s.count) out.push(view.middle.length + 2 * i, view.middle.length + 2 * i + 1); });
  return out;
}
const cardAt = (view, deal, a) => {
  const m = view.middle.length;
  if (a < m) return deal.middle[a];
  const s = view.seats[(a - m) >> 1], h = deal.hands[(a - m) >> 1];
  return (a - m) % 2 ? h[h.length - 1 - s.high.length] : h[s.low.length];
};
// The moves that would show every remaining copy of n in this deal, or null.
function waysTo(view, deal, n, need) {
  const m = view.middle.length, out = [];
  for (let i = 0; i < m; i++) if (view.middle[i] === 0 && deal.middle[i] === n) out.push(i);
  for (let i = 0; i < deal.hands.length && out.length < need; i++) {
    const h = deal.hands[i];
    let a = view.seats[i].low.length, b = h.length - 1 - view.seats[i].high.length;
    while (a <= b && h[a] === n) { out.push(m + 2 * i); a++; }
    while (a <= b && h[b] === n) { out.push(m + 2 * i + 1); b--; }
  }
  return out.length === need ? out : null;
}
const without = (list, a) => { const i = list.indexOf(a); return list.filter((_, j) => j !== i); };

// What collecting n is worth to a side that already has these sets.
function worth(n, sets, rivals, gone, plan) {
  if (winningSets([...sets, n])) return 1;
  const open = links(n).filter(x => !gone.includes(x)).length;
  let w = .3 + .12 * open;
  if (rivals.some(r => winningSets([...r, n]))) w += .25; // keeps it from them
  return .45 + (w - .45) * plan;
}
const sidesOf = (view, me) => {
  const own = view.seats.find(s => s.id === me), side = s => (view.coop ? 't' + s.team : s.id), all = {};
  for (const s of view.seats) (all[side(s)] ??= []).push(...s.sets);
  const mine = all[side(own)];
  delete all[side(own)];
  return { mine, rivals: Object.values(all), gone: view.seats.flatMap(s => s.sets) };
};

// Chooses a move for the player whose turn it is. seen holds the facts everyone has
// been shown. Returns the move and how sure the bot is of it, from 0 to 1.
export function chooseMove(view, me, mind, skill, seen, rng = Math.random) {
  const moves = legalMoves(view), deals = imagineMany(view, me, mind, skill, rng);
  if (!deals.length) return { move: moveOf(view, moves[Math.floor(rng() * moves.length)]), sure: 0 };
  const { mine, rivals, gone } = sidesOf(view, me), shown = view.shown, value = Array(13).fill(0);
  for (let n = 1; n <= 12; n++) value[n] = worth(n, mine, rivals, gone, skill.plan);
  // Count, over all deals, how often each trio of moves completes a set.
  const chance = new Map(); // move -> number -> the other moves -> how many deals
  for (const d of deals) for (const n of shown.length ? [shown[0]] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    if (gone.includes(n)) continue;
    const ways = waysTo(view, d, n, 3 - shown.length);
    if (!ways) continue;
    for (const a of new Set(ways)) {
      const rest = without(ways, a).sort((x, y) => x - y).join(), byN = chance.get(a) ?? new Map(), t = byN.get(n) ?? new Map();
      t.set(rest, (t.get(rest) ?? 0) + 1);
      byN.set(n, t);
      chance.set(a, byN);
    }
  }
  const own = view.seats.findIndex(s => s.id === me), m = view.middle.length, threat = Array(13).fill(0);
  for (const f of seen) threat[f.v]++;
  let sure = 0;
  const scored = moves.map(a => {
    let gain = 0, odds = 0, help = 0;
    for (const [n, t] of chance.get(a) ?? []) {
      const p = Math.max(...t.values()) / deals.length;
      gain += p * value[n];
      odds += p;
    }
    const counts = new Map();
    for (const d of deals) { const v = cardAt(view, d, a); counts.set(v, (counts.get(v) ?? 0) + 1); }
    const top = Math.max(...counts.values()) / deals.length; // 1 when it already knows the card
    const s = view.seats[(a - m) >> 1], at = a < m ? { m: a } : { id: s.id, p: (a - m) % 2 ? s.count - 1 - s.high.length : s.low.length };
    if (skill.guard && !seen.some(f => samePlace(f, at))) for (const [v, c] of counts) {
      const best = rivals.some(r => winningSets([...r, v])) ? 1 : .45;
      help += c / deals.length * best * [.15, .5, 1, 1][threat[v]];
    }
    const sameN = shown.length ? (counts.get(shown[0]) ?? 0) / deals.length : 0;
    const mood = mind.mood === (a < m ? 'middle' : (a - m) >> 1 === own ? 'own' : 'others') ? skill.mood : 0;
    sure = Math.max(sure, odds);
    // A match that cannot be finished is still worth a little: it is new information.
    return { a, score: gain + .02 * sameN - skill.guard * (1 - odds) * help + skill.curious * (1 - top) + mood - skill.sloppy * Math.log(-Math.log(rng() || .5)) };
  });
  return { move: moveOf(view, scored.reduce((x, y) => (y.score > x.score ? y : x)).a), sure };
}

// Co-op: the place of the card to pass to the partner, or -1 to keep them all.
export function chooseSwap(view, me, mind, skill, rng = Math.random) {
  const own = view.seats.findIndex(s => s.id === me), mate = view.seats.findIndex(s => s.id !== me && s.team === view.seats[own].team);
  const deals = imagineMany(view, me, mind, { ...skill, deals: Math.min(skill.deals, 120) }, rng);
  if (!deals.length) return Math.floor(rng() * view.seats[own].count);
  const { mine, rivals, gone } = sidesOf(view, me);
  // How good the best plan for a set would be, if these were the hands.
  const outlook = tables => {
    const tally = new Map();
    for (const d of tables) for (let n = 1; n <= 12; n++) {
      if (gone.includes(n)) continue;
      const ways = waysTo(view, d, n, 3);
      if (ways) { const key = n + ':' + ways.join(); tally.set(key, (tally.get(key) ?? 0) + 1); }
    }
    let best = 0;
    for (const [key, c] of tally) best = Math.max(best, c / tables.length * worth(parseInt(key), mine, rivals, gone, skill.plan));
    return best;
  };
  const hand = view.seats[own].hand, options = [];
  for (let i = 0; i < hand.length; i++) {
    if (i && hand[i] === hand[i - 1]) continue;
    const after = deals.map(d => {
      const hands = d.hands.slice(), a = hands[own].slice(), b = hands[mate].slice(), j = Math.floor(rng() * b.length);
      [a[i], b[j]] = [b[j], a[i]];
      hands[own] = a.sort((x, y) => x - y);
      hands[mate] = b.sort((x, y) => x - y);
      return { middle: d.middle, hands };
    });
    options.push({ i, score: outlook(after) - skill.sloppy * Math.log(-Math.log(rng() || .5)) });
  }
  const best = options.reduce((x, y) => (y.score > x.score ? y : x));
  return outlook(deals) > best.score + .25 ? -1 : best.i; // a sure thing is worth keeping
}
