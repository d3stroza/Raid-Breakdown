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
      p.fights.push([boss, Math.round(c.rankPercent), f.fightID, role === 'healers' ? 'hps' : 'dps', c0, c.id, (f.encounter && f.encounter.id) || 0, c.class || '', c.spec || '']); } }
  }
  for (const p of Object.values(players)) p.avg = Math.round(p.fights.reduce((a, x) => a + x[1], 0) / p.fights.length);
  fs.writeFileSync(path.join(ROOT, 'data/wcl', file), JSON.stringify({ host: cfg.host, code, players, fetched: new Date().toISOString() }));
  console.log(file, code, Object.keys(players).length, 'Spieler');
}
fs.writeFileSync(CFG_F, JSON.stringify(cfg, null, 1) + '\n');

// best log per boss and spec: casts per minute of the #1 parse, plus the best parse with a build like ours (talent nodes from CombatantInfo),
// to compare our players with (data/wcl-top.json, refreshed after 3 days)
const TOP_F = path.join(ROOT, 'data/wcl-top.json'); let top = {}; try { top = JSON.parse(fs.readFileSync(TOP_F, 'utf8')); } catch (e) { /* first run */ }
const want = new Map(), builds = new Map();
// active talents (abilities you press, like Holy Shock or Mortal Strike): if one of them is used in the fight, the top log needs it too
let TAL = {}; try { TAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/talents.json'), 'utf8')).n; } catch (e) { /* no talent data */ }
const ACT = new Map(Object.entries(TAL).filter(([, v]) => v[7]).map(([id, v]) => [String(id), v[6]]));
const coreOfCpm = (nodes, cpm) => (nodes || []).filter(([id]) => ACT.has(String(id)) && (cpm[ACT.get(String(id))] || 0) >= 0.5).map(([id]) => String(id));
const coreOk = (cand, b) => { const cn = new Set((cand.nodes || []).map(([id]) => String(id))), bn = new Set(b.nodes.map(([id]) => String(id)));
  return b.core.every(id => cn.has(id)) && coreOfCpm(cand.nodes, cand.cpm || {}).every(id => bn.has(id)); };
for (const file of raids) { let w, R; try { w = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/wcl', file), 'utf8')); R = JSON.parse(fs.readFileSync(path.join(ROOT, 'raids', file), 'utf8')); } catch (e) { continue; }
  for (const [nm, p] of Object.entries(w.players || {})) for (const f of p.fights) if (f[6] && f[7] && f[8]) { const key = `${f[6]}|${f[7]}|${f[8]}|${f[3]}`; want.set(key, [f[6], f[7], f[8], f[3], f[0]]);
    const sets = (R.talents || {})[nm] || [], pl = (R.pulls || []).find(x => x.kind === 'boss' && x.kill && x.boss === f[0]), set = (pl && sets.find(x => x.pulls.includes(pl.pull))) || sets[0];
    if (set) { const l = builds.get(key) || []; if (!l.some(b => JSON.stringify(b.nodes) === JSON.stringify(set.nodes))) {
      const cr = pl && (R.casts || []).find(x => x.pull === pl.pull && x.player === nm), pr = pl && (R.perf || []).find(x => x.pull === pl.pull && x.player === nm), min = ((pr && pr.alive) || pl && pl.dur || 60) / 60, cpm = {};
      for (const [n, k] of (cr && cr.c) || []) cpm[n] = k / min;
      l.push({ nodes: set.nodes, core: coreOfCpm(set.nodes, cpm) }); } builds.set(key, l); } } }
const sim = (a, b) => { const m = new Map(a.map(([id, r]) => [String(id), r])); let s = 0, ta = 0, tb = 0; for (const [, r] of a) ta += r; for (const [id, r] of b) { tb += r; s += Math.min(r, m.get(String(id)) || 0); } return s / Math.max(ta, tb, 1); };
const actorsOf = new Map();
async function entryOf(best) {
  if (!actorsOf.has(best.report.code)) { const r = await gql('query($c:String){reportData{report(code:$c){masterData{actors(type:"Player"){id name}}}}}', { c: best.report.code }); actorsOf.set(best.report.code, r.reportData.report.masterData.actors); }
  const actor = actorsOf.get(best.report.code).find(a => a.name === best.name); if (!actor) return null;
  const r = await gql('query($c:String,$f:[Int],$s:Int){reportData{report(code:$c){fights(fightIDs:$f){id startTime endTime} events(dataType:CombatantInfo,fightIDs:$f,sourceID:$s){data}}}}', { c: best.report.code, f: [best.report.fightID], s: actor.id });
  const rep0 = r.reportData.report, fight = rep0.fights[0], ci = (rep0.events.data || [])[0] || {};
  return { name: best.name, amount: Math.round(best.amount || 0), code: best.report.code, fight: best.report.fightID, actor: actor.id, min: fight ? Math.round((fight.endTime - fight.startTime) / 6000) / 10 : 0, nodes: (ci.talentTree || []).map(t => [t.nodeID, t.rank]) };
}
async function cpmOf(e) {
  const t = await gql('query($c:String,$f:[Int],$s:Int){reportData{report(code:$c){table(dataType:Casts,fightIDs:$f,sourceID:$s)}}}', { c: e.code, f: [e.fight], s: e.actor });
  const tab = t.reportData.report.table, ents = (tab && (tab.data || tab).entries) || [], cpm = {};
  for (const x of ents) if (x.name && x.total) { const k = x.name.replace(/ \(Rank \d+\)$/, ''); cpm[k] = Math.round(100 * ((cpm[k] || 0) + x.total / (e.min || 1))) / 100; } // spell names without the rank, like in our logs
  e.cpm = cpm; return e;
}
let fetched = 0;
for (const [key, [enc, cls, spec, metric, boss]] of want) {
  const old = top[key]; if (old && old.v === 3 && Date.now() - Date.parse(old.fetched) < 3 * 864e5) continue;
  if (fetched >= 400) { console.log('Top-Logs: Limit für diesen Lauf erreicht, Rest beim nächsten Mal'); break; }
  try {
    const d = await gql('query($e:Int,$c:String,$s:String,$m:CharacterRankingMetricType){worldData{encounter(id:$e){characterRankings(className:$c,specName:$s,metric:$m,page:1)}}}', { e: enc, c: cls, s: spec, m: metric });
    const rk = ((d.worldData.encounter && d.worldData.encounter.characterRankings && d.worldData.encounter.characterRankings.rankings) || []).filter(x => x.report);
    if (!rk.length) { console.log('Top-Log', key, ': keins'); continue; }
    const first = await entryOf(rk[0]); if (!first) { console.log('Top-Log', key, ': Spieler nicht gefunden'); continue; }
    first.pos = 1; await cpmOf(first); const alts = [];
    // per build of ours: the best log with the same core talents (active talents used in the fight), preferring >= 85 % equal points; up to rank 40
    const ents = [first];
    for (const b of builds.get(key) || []) { if (alts.concat([first]).some(a => coreOk(a, b) && sim(a.nodes, b.nodes) >= 0.85)) continue;
      let pick = alts.concat([first]).find(a => coreOk(a, b)) || null;
      for (let i = 1; i < Math.min(rk.length, 40); i++) { let e = ents[i]; if (e === undefined) { e = await entryOf(rk[i]); if (e) e.pos = i + 1; ents[i] = e; } if (!e) continue;
        const bn = new Set(b.nodes.map(([id]) => String(id))); if (!b.core.every(id => (e.nodes || []).some(([x]) => String(x) === id))) continue;
        if (!e.cpm) await cpmOf(e); if (!coreOk(e, b)) continue;
        if (sim(e.nodes, b.nodes) >= 0.85) { pick = e; break; } if (!pick) pick = e; }
      if (pick && pick !== first && !alts.includes(pick)) alts.push(pick); }
    top[key] = { v: 3, boss, cls, spec, best: first, alts, fetched: new Date().toISOString() };
    fetched++; console.log('Top-Log', key, first.name, alts.length ? `+ ${alts.length} ähnliche Builds` : '');
  } catch (e) { console.log('Top-Log', key, 'Fehler:', e.message); }
}
fs.writeFileSync(TOP_F, JSON.stringify(top));
