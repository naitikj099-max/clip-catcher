// Clip Feed (hosted version): stateless, zero dependencies. Keys come from environment variables.
const http = require('http'), fs = require('fs'), path = require('path');
const CID = process.env.TWITCH_CLIENT_ID, SEC = process.env.TWITCH_CLIENT_SECRET, PORT = process.env.PORT || 3000;
let token = null, tokenExp = 0;
async function helix(p) {
  if (!token || Date.now() > tokenExp) {
    const r = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${CID}&client_secret=${SEC}&grant_type=client_credentials`, { method: 'POST' });
    const j = await r.json(); if (!r.ok) throw new Error(j.message);
    token = j.access_token; tokenExp = Date.now() + (j.expires_in - 300) * 1000;
  }
  const r = await fetch('https://api.twitch.tv/helix' + p, { headers: { 'Client-Id': CID, Authorization: 'Bearer ' + token } });
  const j = await r.json(); if (!r.ok) throw new Error(j.message || r.status);
  return j.data;
}
const cache = new Map();
async function clipsFor(id) {
  const hit = cache.get(id); if (hit && Date.now() - hit.t < 60000) return hit.v;
  const out = {};
  for (const d of [7, 1]) { // last 7 days plus last 24h, so new low-view clips aren't crowded out
    const since = new Date(Date.now() - d * 864e5).toISOString();
    for (const c of await helix(`/clips?broadcaster_id=${id}&first=100&started_at=${since}`))
      out[c.id] = { id: c.id, title: c.title, url: c.url, thumb: c.thumbnail_url, views: c.view_count, duration: c.duration, created: c.created_at, lang: c.language, bid: c.broadcaster_id };
  }
  const v = Object.values(out); cache.set(id, { t: Date.now(), v }); return v;
}
const send = (res, b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p.startsWith('/api/')) {
      if (!CID || !SEC) return send(res, { error: 'Server is missing TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET' });
      const b = await body(req), ids = (b.ids || []).slice(0, 100).map(String);
      if (p === '/api/clips') {
        const lists = await Promise.all(ids.map(id => clipsFor(id).catch(() => [])));
        return send(res, { clips: lists.flat() });
      }
      if (p === '/api/live') {
        const live = {};
        if (ids.length) for (const s of await helix('/streams?first=100&' + ids.map(i => 'user_id=' + i).join('&')))
          live[s.user_id] = { title: s.title, game: s.game_name, viewers: s.viewer_count };
        return send(res, { live });
      }
      if (p === '/api/resolve') {
        const [u] = await helix('/users?login=' + encodeURIComponent(String(b.login || '').trim()));
        return send(res, u ? { id: u.id, login: u.login, name: u.display_name, avatar: u.profile_image_url } : { error: 'Streamer not found' });
      }
    }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
  } catch (e) { send(res, { error: e.message }); }
}).listen(PORT, () => console.log('Clip Feed running on port ' + PORT));
