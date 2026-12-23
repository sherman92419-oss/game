// Pure rules. No networking, timers or DOM.
export const DEAL = { 3: 9, 4: 7, 5: 6, 6: 5 };
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 6;

// Two numbers are linked when they add up to 7 or differ by 7.
export const links = n =>
  Array.from({ length: 12 }, (_, i) => i + 1).filter(m => m + n === 7 || Math.abs(m - n) === 7);

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// teams: one team number per player, or null when everyone plays alone.
export function newGame(ids, first = 0, teams = null) {
  const deck = shuffle(Array.from({ length: 36 }, (_, i) => (i % 12) + 1));
  const size = teams ? 36 / ids.length : DEAL[ids.length]; // co-op deals every card
  // lo / hi: how many cards are currently face up at each end of the sorted hand.
  const seats = ids.map((id, i) => ({
    id, team: teams ? teams[i] : null, got: null, hand: deck.splice(0, size).sort((a, b) => a - b), lo: 0, hi: 0, sets: [],
  }));
  const g = { seats, middle: deck, up: [], at: [], taken: null, turn: first, shown: [], phase: 'turn', winner: null, winSets: null, coop: !!teams, swap: null, swapNo: 0, swapped: [], results: [] };
  if (teams) openSwap(g, null);
  return g;
}

// Co-op: partners may each pass one card, before play and whenever another team
// collects a set. swap maps a player to 'wait', a card position, or -1 for no.
const partnerOf = (g, s) => g.seats.find(x => x !== s && x.team === s.team);
function openSwap(g, exceptTeam) {
  g.swap = {};
  for (const s of g.seats) {
    s.got = s.no = null;
    if (s.team !== exceptTeam && s.hand.length && partnerOf(g, s).hand.length) g.swap[s.id] = 'wait';
  }
  if (Object.keys(g.swap).length) g.phase = 'swap';
  else g.swap = null;
}
export function pickSwap(g, id, i) {
  if (g.phase !== 'swap' || g.swap[id] !== 'wait') return false;
  const own = g.seats.find(s => s.id === id);
  if (!Number.isInteger(i) || i < -1 || i >= own.hand.length) return false;
  g.swap[id] = i;
  if (i < 0) { // one no settles it for both partners
    g.swap[partnerOf(g, own).id] = -1;
    partnerOf(g, own).no = { by: id, at: g.swapNo };
  }
  if (Object.values(g.swap).includes('wait')) return true;
  const teams = [...new Set(Object.keys(g.swap).map(k => g.seats.find(s => s.id === k).team))].sort();
  g.swapped = [];
  for (const s of g.seats) {
    const p = partnerOf(g, s), a = g.swap[s.id], b = g.swap[p.id];
    if (g.seats.indexOf(s) > g.seats.indexOf(p) || !(a >= 0 && b >= 0)) continue; // both must agree
    [s.hand[a], p.hand[b]] = [p.hand[b], s.hand[a]];
    s.got = s.hand[a];
    p.got = p.hand[b];
    g.swapped.push(s.team);
  }
  for (const s of g.seats) s.hand.sort((x, y) => x - y);
  g.results = teams.map(team => ({ team, ok: g.swapped.includes(team) }));
  g.swap = null;
  g.swapNo++;
  g.phase = 'results'; // play waits while the results are shown
  return true;
}
// Play also waits while a collected set flies to its new owner.
export function hold(g) {
  g.next = g.phase;
  g.phase = 'collect';
}
export function resume(g) {
  if (g.phase === 'collect') g.phase = g.next;
  else if (g.phase === 'results') g.phase = 'turn';
}
const setsOf = (g, s) => (g.coop ? g.seats.filter(x => x.team === s.team).flatMap(x => x.sets) : s.sets);

// Returns true if the move was legal and has been applied.
export function reveal(g, playerId, move) {
  if (g.phase !== 'turn' || g.seats[g.turn].id !== playerId) return false;
  let n, at; // at: the place of the card, counted as the cards lie now
  if (move.t === 'flip') {
    const i = move.i;
    if (!Number.isInteger(i) || g.middle[i] == null || g.up.includes(i)) return false;
    g.up.push(i);
    n = g.middle[i];
    at = { m: i };
  } else if (move.t === 'ask') {
    const s = g.seats.find(x => x.id === move.id);
    if (!s || s.lo + s.hi >= s.hand.length) return false;
    if (move.end === 'low') at = { id: s.id, p: s.lo++ };
    else if (move.end === 'high') at = { id: s.id, p: s.hand.length - 1 - s.hi++ };
    else return false;
    n = s.hand[at.p];
  } else return false;
  g.shown.push(n);
  (g.at ??= []).push(at);
  if (n !== g.shown[0]) g.phase = 'miss';
  else if (g.shown.length === 3) g.phase = 'hit';
  return true;
}

export function winningSets(sets) {
  if (sets.includes(7)) return [7];
  for (const a of sets) for (const b of links(a)) if (sets.includes(b)) return [a, b].sort((x, y) => x - y);
  return null;
}

// True when the set just revealed decides the game.
export const winsNow = g => g.phase === 'hit' && !!winningSets([...setsOf(g, g.seats[g.turn]), g.shown[0]]);

// Ends the turn: collect a full set or put everything back, then pass play on.
export function settle(g) {
  if (g.phase === 'over') return;
  const hit = g.phase === 'hit';
  if (hit) {
    g.middle = g.middle.map((n, i) => (g.up.includes(i) ? null : n));
    for (const s of g.seats) s.hand = s.hand.slice(s.lo, s.hand.length - s.hi);
    g.seats[g.turn].sets.push(g.shown[0]);
    g.taken = { no: (g.taken?.no ?? 0) + 1, n: g.shown[0], by: g.seats[g.turn].id, at: g.at }; // so everyone can watch them go
  }
  for (const s of g.seats) s.lo = s.hi = 0;
  g.up = [];
  g.at = [];
  g.shown = [];
  const by = g.seats[g.turn], won = hit && winningSets(setsOf(g, by));
  if (won) {
    g.phase = 'over';
    g.winner = g.seats[g.turn].id;
    g.winSets = won;
  } else {
    g.phase = 'turn';
    g.turn = (g.turn + 1) % g.seats.length;
    if (hit && g.coop) openSwap(g, by.team);
  }
}

// What one player is allowed to know. Hidden cards are never included.
export function viewFor(g, id) {
  const me = g.seats.find(s => s.id === id);
  return {
    phase: g.phase, turn: g.seats[g.turn].id, winner: g.winner, winSets: g.winSets, shown: g.shown, taken: g.taken ?? null,
    coop: g.coop, swapNo: g.swapNo, swapped: g.swapped ?? [], // which teams swapped, never which cards
    got: me?.got ?? null,
    results: g.results ?? [], // every team that could swap, in order, once all are done
    // A refusal is told at once, but only to the partner.
    news: me?.no ?? null,
    swap: g.swap && { mine: g.swap[id] ?? null, waiting: Object.keys(g.swap).filter(k => g.swap[k] === 'wait') },
    middle: g.middle.map((n, i) => (n == null ? null : g.up.includes(i) ? n : 0)), // 0 = face down
    seats: g.seats.map(s => ({
      id: s.id, team: s.team, sets: s.sets, count: s.hand.length,
      low: s.hand.slice(0, s.lo), high: s.hand.slice(s.hand.length - s.hi),
      hand: s.id === id ? s.hand : undefined,
    })),
  };
}
