// Fetches Warcraft Logs parses for every raid in raids/index.json and writes data/wcl/<raid file>.
// Needs the GitHub secrets WCL_CLIENT_ID and WCL_CLIENT_SECRET (never stored in the repo).
// data/wcl-config.json: host, guild, known report codes per raid file. Missing codes are searched in the guild's reports by date and zone.
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CFG_F = path.join(ROOT, 'data/wcl-config.json');
const cfg = JSON.parse(fs.readFileSync(CFG_F, 'utf8'));
const { WCL_CLIENT_ID: ID, WCL_CLIENT_SECRET: SECRET } = process.env;
if (!ID || !SECRET) { console.log('WCL_CLIENT_ID / WCL_CLIENT_SECRET fehlen, nichts zu tun.'); process.exit(0); }

const tok = await (await fetch('https://www.warcraftlogs.com/oauth/token', { method: 'POST',
  headers: { Authorization: 'Basic ' + Buffer.from(ID + ':' + SECRET).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
  body: 'grant_type=client_credentials' })).json();
if (!tok.access_token) { console.error('Kein Token von Warcraft Logs:', JSON.stringify(tok).slice(0, 200)); process.exit(1); }
// the API endpoint for Forever is not documented: try the Forever host first, then the others
const ENDPOINTS = [cfg.api, cfg.host + '/api/v2/client', 'https://www.warcraftlogs.com/api/v2/client', 'https://classic.warcraftlogs.com/api/v2/client', 'https://fresh.warcraftlogs.com/api/v2/client'].filter(Boolean);
let api = null;
const call = async (url, query, variables) => { const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + tok.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { status: r.status, j, t }; };
const gql = async (query, variables = {}) => {
  for (const url of api ? [api] : ENDPOINTS) { const { status, j, t } = await call(url, query, variables);
    if (j && j.data && !j.errors) { if (!api) { api = url; console.log('API:', url); } return j.data; }
    console.log('Antwort von', url, status, (t || '').slice(0, 300)); if (api) throw new Error('API-Fehler'); }
  throw new Error('Keine API-Adresse hat geantwortet.');
};

// learn the guild's server slug and region from a known report
if (!cfg.server) for (const code of [...(cfg.seed || []), ...Object.values(cfg.reports || {})]) {
  let d; try { d = await gql('query($c:String){reportData{report(code:$c){guild{id name server{slug region{slug}}}}}}', { c: code }); } catch (e) { console.log(e.message); continue; }
  const g = d.reportData.report && d.reportData.report.guild; if (g) { cfg.guildId = g.id; cfg.server = g.server.slug; cfg.region = g.server.region.slug; break; }
}

const raids = JSON.parse(fs.readFileSync(path.join(ROOT, 'raids/index.json'), 'utf8'));
const berlinDay = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
fs.mkdirSync(path.join(ROOT, 'data/wcl'), { recursive: true });
for (const file of raids) {
  const m = file.match(/^raid-(\d{4}-\d\d-\d\d)-(.*)\.json$/); if (!m) continue;
  const [, day, zone] = m; const word = zone.split('-')[0].toLowerCase();
  // a raid can span several evenings (cfg.extraDays[file]); every evening has its own report
  const days = [day, ...((cfg.extraDays || {})[file] || [])];
  let have = (cfg.reports || {})[file]; have = have ? [].concat(have) : [];
  const codes = [...have];
  if (codes.length < days.length && cfg.guildId) for (const dd of days.slice(codes.length)) { // search the guild's reports of that day (evening raids can run past midnight)
    const t0 = Date.parse(dd + 'T00:00:00Z') - 864e5, t1 = t0 + 3 * 864e5;
    const d = await gql('query($g:Int,$s:Float,$e:Float){reportData{reports(guildID:$g,startTime:$s,endTime:$e,limit:50){data{code title startTime zone{name}}}}}', { g: cfg.guildId, s: t0, e: t1 });
    const hit = d.reportData.reports.data.filter(r => berlinDay(r.startTime) === dd && !codes.includes(r.code) && ((r.zone && r.zone.name.toLowerCase().includes(word)) || r.title.toLowerCase().includes(word)))[0];
    if (hit) codes.push(hit.code); else { console.log(file, dd, ': kein Report gefunden'); break; }
  }
  if (codes.length) (cfg.reports = cfg.reports || {})[file] = codes.length === 1 ? codes[0] : codes;
  if (!codes.length) { console.log(file, ': kein Report gefunden'); continue; }
  const code = codes[0], players = {};
  for (const c0 of codes) {
  const d = await gql('query($c:String){reportData{report(code:$c){startTime fights(killType:Encounters){id name kill} rankings(compare:Parses)}}}', { c: c0 });
  const rep = d.reportData.report; const rk = (rep.rankings && rep.rankings.data) || [];
  for (const f of rk) { const boss = (f.encounter && f.encounter.name) || '';
    for (const role of ['tanks', 'healers', 'dps']) for (const c of ((f.roles || {})[role] || {}).characters || []) {
      if (c.rankPercent == null) continue; const nm = String(c.name).split(/[ -]/)[0]; // WCL names carry the realm ("Dy La"), the site uses the bare name
      const p = players[nm] || (players[nm] = { id: c.id, fights: [] });
      p.fights.push([boss, Math.round(c.rankPercent), f.fightID, role === 'healers' ? 'hps' : 'dps', c0, c.id]); } }
  }
  for (const p of Object.values(players)) p.avg = Math.round(p.fights.reduce((a, x) => a + x[1], 0) / p.fights.length);
  fs.writeFileSync(path.join(ROOT, 'data/wcl', file), JSON.stringify({ host: cfg.host, code, players, fetched: new Date().toISOString() }));
  console.log(file, code, Object.keys(players).length, 'Spieler');
}
fs.writeFileSync(CFG_F, JSON.stringify(cfg, null, 1) + '\n');
