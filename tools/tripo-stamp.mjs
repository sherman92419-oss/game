// Gives every file address a tag made from the files' contents, so browsers fetch
// the new version after each update instead of reusing a saved copy.
// Run with `npm run stamp` after changing anything in docs/. It also writes the build into
// the change log's new entries. The change log therefore has a tag of its own.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const root = new URL('../tripo/', import.meta.url);
const modules = ['game.js', 'net.js', 'strings.js', 'config.js', 'room.js', 'names.js', 'bot.js', 'addressbar.js', 'debuglog.js', 'tips.js', 'chat.js', 'vendor/qrcode.js'];
const files = ['app.js', 'style.css', 'vendor/peerjs.min.js', ...modules];

const tagOf = names => {
  const hash = createHash('sha256');
  for (const f of names) hash.update(f).update(readFileSync(new URL(f, root)));
  return hash.digest('hex').slice(0, 7);
};
const buildIn = html => html.match(/name="build" content="(\w+)/)?.[1];

export function stamped() {
  const tag = tagOf(files);
  const map = JSON.stringify({ imports: Object.fromEntries([...modules.map(f => [f, tag]), ['changes.js', tagOf(['changes.js'])]].map(([f, v]) => [`./${f}`, `./${f}?v=${v}`])) });
  return readFileSync(new URL('index.html', root), 'utf8')
    .replace(/(<meta name="build" content=")[^"]*/, `$1${tag}`)
    .replace(/(<script type="importmap">).*?(<\/script>)/s, `$1${map}$2`)
    .replace(/(href="style\.css|src="app\.js|src="vendor\/peerjs\.min\.js)(\?v=\w+)?"/g, `$1?v=${tag}"`);
}
// Entries marked 'new', or given a build that was never committed, get the current one.
function nameBuild() {
  const file = new URL('changes.js', root), last = buildIn(readFileSync(new URL('index.html', root), 'utf8'));
  let committed;
  try { committed = buildIn(execSync('git show HEAD:tripo/index.html', { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch {}
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace(/build: '(\w+)'/g, (all, b) => (b === 'new' || (b === last && b !== committed) ? `build: '${tagOf(files)}'` : all)));
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  nameBuild();
  const html = stamped();
  writeFileSync(new URL('index.html', root), html);
  console.log('build', buildIn(html));
}
