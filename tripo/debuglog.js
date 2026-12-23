// Debug mode's log, split into entries. An entry begins when the room is created and
// ends when a game ends or a player leaves the room. The next one begins with the next thing
// that happens. Nothing here is about one game in particular: every game uses this file as is.
const MOST_ENTRIES = 40, MOST_LINES = 2500; // the oldest entries make room
const ENTRY_LINES = 500;

// ---- In the referee --------------------------------------------------------
export class DebugLog {
  // opening() returns one line that says who is here and what is going on, so that an entry
  // makes sense by itself. saved is what toJSON gave.
  constructor(opening, saved) {
    this.opening = opening;
    this.entries = saved?.entries ?? []; // oldest first: { at, lines }
    this.ended = saved?.ended ?? true;
  }
  toJSON() { return { entries: this.entries, ended: this.ended }; }

  add(text) {
    if (this.ended) {
      this.entries.push({ at: Date.now(), lines: ['0.0 ' + this.opening()] });
      this.ended = false;
    }
    const e = this.entries.at(-1);
    e.lines.push(`${((Date.now() - e.at) / 1000).toFixed(1)} ${text}`);
    if (e.lines.length > ENTRY_LINES) e.lines.splice(1, 1); // the opening stays
    while (this.entries.length > MOST_ENTRIES || (this.entries.length > 1 && this.entries.reduce((n, x) => n + x.lines.length, 0) > MOST_LINES)) this.entries.shift();
  }
  end() { this.ended = true; }
}

// ---- On the debug page -----------------------------------------------------
const two = n => String(n).padStart(2, '0');
// The entry's name: when it began, on this device's clock.
export const entryName = ({ at }) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
};
// One file for everything chosen, newest first.
export function logFile(entries, { title, code, backend, build, connections }) {
  const name = entryName(entries[0]).replace(/[ :]/g, '-') + '-' + code + (entries.length > 1 ? `-${entries.length}-logs` : '') + '.txt';
  const text = [`${title} debug log`, `room ${code}, ${backend}, build ${build}, saved ${new Date().toISOString()}`,
    ...entries.flatMap(e => ['', `=== ${entryName(e)} (${new Date(e.at).toISOString()})`, ...e.lines]), '', '=== connections', ...connections, ''].join('\n');
  return { name, text };
}
// Opens GitHub with the file filled in, or its upload page when the text is too long for that.
export function githubLink({ name, text }, repo, branch) {
  const direct = `https://github.com/${repo}/new/${branch}?filename=${encodeURIComponent('logs/' + name)}&value=${encodeURIComponent(text)}`;
  const fits = direct.length < 7500; // GitHub refuses longer addresses
  return { fits, href: fits ? direct : `https://github.com/${repo}/upload/${branch}/logs` };
}
