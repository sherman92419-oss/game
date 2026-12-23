// The one switch between the two ways of hosting a room.
//   'peer'        the room creator's browser referees (works on GitHub Pages)
//   'cloudflare'  a Cloudflare Durable Object referees (needs worker/ deployed)
export const BACKEND = 'peer';

// Where debug logs are saved. The host confirms each save on GitHub, signed in
// as someone who can write to this repository. No access key is stored here.
export const LOG_REPO = 'sherman92419-oss/game';
export const LOG_BRANCH = 'debug-logs'; // separate branch, so saving never redeploys the site

// Only for 'cloudflare'. Leave empty when the Worker also serves this page.
// To keep the page on GitHub Pages, put the Worker address here,
// for example 'https://trip-o.your-name.workers.dev'.
export const WORKER_URL = 'https://trip-o.nvertd.workers.dev';

// Only for 'peer'. Options passed to PeerJS. Add your own TURN server under
// config.iceServers if friends on strict networks cannot connect.
export const PEER_OPTIONS = {};

// The page that lists all the games. The house on the home page goes there.
export const GAMES_URL = '../';
