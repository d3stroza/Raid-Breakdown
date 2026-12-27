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
// logs never change once uploaded: talents, casts and uptimes per log are kept in data/wcl-logcache.json and never fetched twice
const LC_F = path.join(ROOT, 'data/wcl-logcache.json'); let LC = {}; try { LC = JSON.parse(fs.readFileSync(LC_F, 'utf8')); } catch (e) { /* first run */ }
const lcKey = (rk) => `${rk.report.code}:${rk.report.fightID}:${rk.name}`, usedLC = new Set();
async function entryOf(rk, pos) {
  const ck = lcKey(rk); usedLC.add(ck); if (LC[ck]) return { ...LC[ck], seen: undefined, pos, amount: Math.round(rk.amount || 0) };
  if (!actorsOf.has(rk.report.code)) { const r = await gql('query($c:String){reportData{report(code:$c){masterData{actors(type:"Player"){id name}}}}}', { c: rk.report.code }); actorsOf.set(rk.report.code, r.reportData.report.masterData.actors); }
  const actor = actorsOf.get(rk.report.code).find(a => a.name === rk.name); if (!actor) return null;
  const r = await gql('query($c:String,$f:[Int],$s:Int){reportData{report(code:$c){fights(fightIDs:$f){id startTime endTime} events(dataType:CombatantInfo,fightIDs:$f,sourceID:$s){data}}}}', { c: rk.report.code, f: [rk.report.fightID], s: actor.id });
  const rep0 = r.reportData.report, fight = rep0.fights[0], ci = (rep0.events.data || [])[0] || {}, ms = fight ? fight.endTime - fight.startTime : 0;
  return { name: rk.name, pos, amount: Math.round(rk.amount || 0), code: rk.report.code, fight: rk.report.fightID, actor: actor.id, ms, min: Math.round(ms / 6000) / 10, nodes: (ci.talentTree || []).map(t => [t.nodeID, t.rank]) };
}
// casts per minute (spell names without the rank, like in our logs) and the spell ids, for the cooldown lookup
async function cpmOf(e) {
  const t = await gql('query($c:String,$f:[Int],$s:Int){reportData{report(code:$c){table(dataType:Casts,fightIDs:$f,sourceID:$s)}}}', { c: e.code, f: [e.fight], s: e.actor });
  const tab = t.reportData.report.table, ents = (tab && (tab.data || tab).entries) || [], cpm = {}, ids = {};
  for (const x of ents) if (x.name && x.total) { const k = x.name.replace(/ \(Rank \d+\)$/, ''); cpm[k] = Math.round(100 * ((cpm[k] || 0) + x.total / (e.min || 1))) / 100; if (x.guid) ids[k] = x.guid; }
  e.cpm = cpm; e.ids = ids; return e;
}
// debuffs the player kept on enemies: uptime in % of the fight
let upLogged = 0;
async function upOf(e) {
  const q = async (args) => { const t = await gql(`query($c:String,$f:[Int],$s:Int){reportData{report(code:$c){table(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f,${args})}}}`, { c: e.code, f: [e.fight], s: e.actor }); const tab = t.reportData.report.table; return (tab && (tab.data || tab)) || {}; };
  let d = await q('sourceID:$s');
  if (!(d.auras || []).length) { const d2 = await gql(`query($c:String,$f:[Int],$x:String){reportData{report(code:$c){table(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f,filterExpression:$x)}}}`, { c: e.code, f: [e.fight], x: `source.id = ${e.actor}` }); const tb = d2.reportData.report.table; d = (tb && (tb.data || tb)) || {}; }
  if (upLogged++ < 2) console.log('Debuff-Tabelle', e.name, JSON.stringify(d).slice(0, 400));
  const auras = d.auras || [], tot = d.totalTime || e.ms || 1, up = {};
  for (const a of auras) if (a.name && a.totalUptime) { const k = a.name.replace(/ \(Rank \d+\)$/, ''); up[k] = Math.min(100, Math.max(up[k] || 0, Math.round(100 * a.totalUptime / tot))); }
  e.up = up; return e;
}
const median = (l) => { const a = [...l].sort((x, y) => x - y), m = a.length >> 1; return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : 0; };
// stop before the hourly point limit of the API runs out; the rest follows in the next run
async function pointsLeft() { try { const r = await gql('query{rateLimitData{limitPerHour pointsSpentThisHour}}'); const x = r.rateLimitData; return x.limitPerHour - x.pointsSpentThisHour; } catch (e) { return 1e9; } }

// rotation benchmark per boss and spec: for each of our builds, the median of the 5 best logs (up to rank 40) with the same core talents
let fetched = 0, stop = false;
// one-time probe: which query gives the debuffs a player put on enemies
{ const t = Object.values(top).find(x => x.v === 4 && x.spec === 'Affliction' && x.bench && x.bench[0] && x.bench[0].logs.length), l = t && t.bench[0].logs[0];
  if (l) for (const [nm, q, v] of [
    ['enemies targetID', 'table(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f,targetID:$s)', 1],
    ['enemies viewBy source', 'table(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f,sourceID:$s,viewBy:Source)', 1],
    ['enemies no filter', 'table(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f)', 0],
    ['events', 'events(dataType:Debuffs,hostilityType:Enemies,fightIDs:$f,sourceID:$s,limit:5){data}', 1]]) {
    try { const r = await gql(`query($c:String,$f:[Int]${v ? ',$s:Int' : ''}){reportData{report(code:$c){${q}}}}`, v ? { c: l.code, f: [l.fight], s: l.actor } : { c: l.code, f: [l.fight] }); console.log('Probe', nm, JSON.stringify(r.reportData.report).slice(0, 700)); } catch (e) { console.log('Probe', nm, 'Fehler', e.message.slice(0, 200)); } } }
// benchmarks fetched before the debuff uptime worked: only fetch the uptimes of their logs
for (const [key, t] of Object.entries(top)) { if (t.v !== 4 || t.upOk) continue; if (fetched % 10 === 0 && await pointsLeft() < 300) { stop = true; break; }
  try { for (const b of t.bench) { const ups = []; for (const l of b.logs) { const e = { ...l, ms: l.min * 60000 }; await upOf(e); ups.push(e.up); }
      const un = new Set(ups.flatMap(u => Object.keys(u))); b.up = {}; for (const n of un) b.up[n] = Math.round(median(ups.map(u => u[n] || 0))); }
    t.upOk = true; fetched++; console.log('Uptime', key, t.bench.map(b => Object.keys(b.up).length + ' Debuffs').join(' / ')); } catch (e) { console.log('Uptime', key, 'Fehler:', e.message); } }
for (const [key, [enc, cls, spec, metric, boss]] of want) {
  if (stop) break; const old = top[key]; if (old && old.v === 4 && old.upOk && Date.now() - Date.parse(old.fetched) < 7 * 864e5) continue;
  if (fetched % 10 === 0 && await pointsLeft() < 300) { console.log('Top-Logs: Punkte-Limit der API für diese Stunde fast erreicht, Rest beim nächsten Lauf'); stop = true; break; }
  try {
    const d = await gql('query($e:Int,$c:String,$s:String,$m:CharacterRankingMetricType){worldData{encounter(id:$e){characterRankings(className:$c,specName:$s,metric:$m,page:1)}}}', { e: enc, c: cls, s: spec, m: metric });
    const rk = ((d.worldData.encounter && d.worldData.encounter.characterRankings && d.worldData.encounter.characterRankings.rankings) || []).filter(x => x.report);
    if (!rk.length) { console.log('Top-Log', key, ': keins'); continue; }
    const ents = []; const get = async (i) => { if (ents[i] === undefined) { const e = await entryOf(rk[i], i + 1); if (e && !e.cpm) await cpmOf(e); if (e) LC[lcKey(rk[i])] = strip(e); ents[i] = e; } return ents[i]; };
    const strip = ({ pos, amount, seen, ...x }) => x;
    const first = await get(0); if (!first) { console.log('Top-Log', key, ': Spieler nicht gefunden'); continue; }
    const bench = [];
    for (const b of builds.get(key) || [{ nodes: first.nodes, core: coreOfCpm(first.nodes, first.cpm) }]) {
      const sig = [...b.core].sort().join(','); if (bench.some(x => x.sig === sig && x.nodesOf === JSON.stringify(b.nodes))) continue;
      const logs = [];
      for (let i = 0; i < Math.min(rk.length, 40) && logs.length < 5; i++) { const e = await get(i); if (e && coreOk(e, b)) logs.push(e); }
      for (const e of logs) if (!e.up) { await upOf(e); LC[lcKey(rk[e.pos - 1])] = strip(e); }
      const names = new Set(logs.flatMap(e => Object.keys(e.cpm))), unames = new Set(logs.flatMap(e => Object.keys(e.up || {}))), cpm = {}, up = {}, ids = {};
      for (const n of names) { cpm[n] = Math.round(100 * median(logs.map(e => e.cpm[n] || 0))) / 100; const g = logs.map(e => e.ids[n]).find(Boolean); if (g) ids[n] = g; }
      for (const n of unames) up[n] = Math.round(median(logs.map(e => (e.up || {})[n] || 0)));
      bench.push({ sig, nodesOf: JSON.stringify(b.nodes), core: b.core, n: logs.length, cpm, up, ids, logs: logs.map(e => ({ name: e.name, pos: e.pos, amount: e.amount, code: e.code, fight: e.fight, actor: e.actor, min: e.min, nodes: e.nodes })) });
    }
    top[key] = { v: 4, upOk: true, boss, cls, spec, best: { name: first.name, pos: 1, amount: first.amount, code: first.code, fight: first.fight, actor: first.actor, min: first.min, nodes: first.nodes, cpm: first.cpm }, bench: bench.map(({ nodesOf, ...x }) => x), fetched: new Date().toISOString() };
    fetched++; console.log('Top-Log', key, bench.map(x => `${x.n} Logs`).join(' / '));
  } catch (e) { console.log('Top-Log', key, 'Fehler:', e.message); }
}
fs.writeFileSync(TOP_F, JSON.stringify(top));
// keep the logs of all current benchmarks (also those not looked at in this run)
// and every log looked at in the last 30 days (also those without the right core talents, so they are not checked again)
for (const t of Object.values(top)) for (const b of t.bench || []) for (const l of b.logs) usedLC.add(`${l.code}:${l.fight}:${l.name}`);
const today = new Date().toISOString().slice(0, 10); for (const k of usedLC) if (LC[k]) LC[k].seen = today;
fs.writeFileSync(LC_F, JSON.stringify(Object.fromEntries(Object.entries(LC).filter(([, v]) => v.seen && Date.now() - Date.parse(v.seen) < 30 * 864e5))));

// main spells per spec, picked automatically: spells with a cooldown of 4–60 s and active talents (casts per minute),
// debuffs the spec keeps up (uptime). Fillers without a cooldown (Heroic Strike, Lightning Bolt) and utility (Taunt, interrupts) stay out.
// data/mainspells-manual.json overrides a spec completely.
const MAIN_F = path.join(ROOT, 'data/mainspells.json');
const EXCL = new Set(['Restore Energy', 'Replenish Mana', 'Restore Mana', 'Totemic Call', 'Taunt', 'Mocking Blow', 'Growl', 'Challenging Shout', 'Challenging Roar', 'Shield Bash', 'Pummel', 'Kick', 'Counterspell', 'Wind Shear', 'Feral Charge', 'Feral Charge (Bear)', 'Intercept', 'Charge', 'Blink', 'Feint', 'Vanish', 'Fade', 'Psychic Scream', 'Intimidating Shout',
  'Hammer of Justice', 'Bash', 'Gouge', 'Kidney Shot', 'Silence', 'Earthbind Totem', 'Tremor Totem', 'Grounding Totem', 'Purge', 'Dispel Magic', 'Cleanse', 'Remove Curse', 'Abolish Poison', 'Cure Disease', 'Bloodrage', 'Berserker Rage', 'Disarm', 'Spell Reflection', 'Hamstring', 'Feign Death', 'Misdirection', 'Freezing Trap', 'Frost Nova', 'Cone of Cold', 'Shadow Ward', 'Death Coil']);
let cdOf = {};
try { const csv = await (await fetch('https://wago.tools/db2/SpellCooldowns/csv?build=1.60.2.71567')).text(); const L = csv.trim().split('\n'), H = L[0].split(','), iS = H.indexOf('SpellID'), iR = H.indexOf('RecoveryTime'), iC = H.indexOf('CategoryRecoveryTime');
  for (const l of L.slice(1)) { const c = l.split(','); const id = +c[iS], cd = Math.max(+c[iR] || 0, +c[iC] || 0) / 1000; if (id) cdOf[id] = Math.max(cdOf[id] || 0, cd); } } catch (e) { console.log('Cooldown-Tabelle nicht geladen:', e.message); }
const actNames = new Set(ACT.values()), main = {};
const bySpec = new Map(); for (const t of Object.values(top)) if (t.v === 4) { const k = `${t.cls}|${t.spec}`; const l = bySpec.get(k) || []; l.push(...t.bench); bySpec.set(k, l); }
for (const [k, l] of bySpec) {
  const avg = (f, n) => l.reduce((a, b) => a + ((b[f] || {})[n] || 0), 0) / l.length, names = new Set(l.flatMap(b => Object.keys(b.cpm))), idOf = (n) => l.map(b => b.ids && b.ids[n]).find(Boolean), cands = [];
  for (const n of names) { if (EXCL.has(n)) continue; const c = avg('cpm', n), u = avg('up', n), cd = cdOf[idOf(n)] || 0;
    if (c >= 0.1 && (u >= 50 || (u >= 30 && (cd >= 4 || actNames.has(n))))) cands.push({ n, m: 'up', w: c + 50 });
    else if (c >= 0.5 && ((cd >= 4 && cd <= 60) || actNames.has(n))) cands.push({ n, m: 'cpm', w: c }); }
  main[k] = cands.sort((a, b) => b.w - a.w).slice(0, 6).map(({ n, m }) => ({ n, m }));
}
let manual = {}; try { manual = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mainspells-manual.json'), 'utf8')); } catch (e) { /* none yet */ }
fs.writeFileSync(MAIN_F, JSON.stringify({ auto: main, manual }, null, 1));
