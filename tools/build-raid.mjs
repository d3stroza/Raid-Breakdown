// Builds one raid file from a combat log (used by the "Raid einreichen" GitHub Action and locally).
// node tools/build-raid.mjs <combatlog.txt> [output name]
// Without an output name the file is named raid-YYYY-MM-DD-<Zone>.json from the log's first line and its bosses.
// If that raid is already there from another log it is kept (exit code 3); REPLACE=1 overwrites it. Another group on the same day gets -2, -3 ...
// LOGNAME = original file name of the log, if <combatlog.txt> is a temporary copy.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { analyse, build, rowsOut, rowsOutAll, trinketUses } = require(path.join(ROOT, 'parser.js'));

const LOG = process.argv[2];
if (!LOG) { console.error('usage: build-raid.mjs <log> [out]'); process.exit(1); }
const text = fs.readFileSync(LOG, 'utf8');
const CONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/consumables.json')));
CONS.castTimes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/casttimes.json')));
CONS.avoid = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/avoidable.json')));
CONS.talents = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/talents.json')));
const A = analyse(text, () => {}, CONS);

// trinkets: item tooltips from Wowhead Forever tell which "Use:" spell belongs to which item
const CACHE = process.env.ITEM_CACHE || '/tmp/itemcache'; fs.mkdirSync(CACHE, { recursive: true });
const ids = new Set(); for (const s of A.segs) if (s.kind === 'boss') for (const gl of s.gear.values()) for (const i of [12, 13]) if (gl[i] && gl[i][0] !== '0') ids.add(gl[i][0]);
const pairs = [], spellIds = [];
for (const id of ids) {
  const f = path.join(CACHE, id + '.json');
  if (!fs.existsSync(f)) { try { const r = await fetch(`https://nether.wowhead.com/forever/tooltip/item/${id}`); fs.writeFileSync(f, await r.text()); } catch (e) { continue; } }
  let t = ''; try { t = JSON.parse(fs.readFileSync(f, 'utf8')).tooltip || ''; } catch (e) {}
  for (const [sid, cd] of trinketUses(t)) { pairs.push([id, sid, cd]); spellIds.push(sid); }
}
A.trinkets = new Set(spellIds.map(id => A.names.get(String(id))).filter(Boolean));
A.trinketCd = new Map(); A.trinketItem = new Map(); for (const [iid, sid, cd] of pairs) { const n = A.names.get(String(sid)); if (!n) continue; if (cd) A.trinketCd.set(n, cd); let x = A.trinketItem.get(n); if (!x) { x = new Set(); A.trinketItem.set(n, x); } x.add(String(iid)); }

const out = rowsOutAll(A, build(A));
const gear = {}; for (const s of A.segs) if (s.kind === 'boss') for (const [g, gl] of s.gear) gear[g] = gl; for (const [g, gl] of A.lastGear) if (!gear[g]) gear[g] = gl;
out.gearRaw = gear; out.playersRaw = Object.fromEntries([...A.players].map(([g, v]) => [g, { name: v.name, cls: v.cls }]));
const nid = Object.fromEntries(A.nameId); for (const [id, n] of A.names) if (!(n in nid) && /^\d+$/.test(id)) nid[n] = id; out.nameId = nid;
out.meta = { file: path.basename(process.env.LOGNAME || LOG).replace(/\.gz$/, ''), built: new Date().toISOString() };
if (!out.pulls.some(p => p.kind === 'boss')) { console.error('Kein Boss-Pull im Log gefunden.'); process.exit(2); }

// name: date of the first boss pull's log line, zone from the bosses
const ZONES = {
  'Hyjal-Summit': ['Bandalar, Summit Guardian', 'Old Gloomlurker', 'Gharalis the Abyssal', 'Kathris the Haunted', 'Ancient of Decay', 'Elder Minderel', 'Time-Lost Battalion', 'Sylvestris and Stormwraith', 'Priestess of the Eclipse', "The Restoration of Ala'ro", 'Tracker Stillwind'],
  'Barrow-Deeps': ['Chillhowl', 'Amethrax', 'Elder Tangleclaw', 'Khalith the Dreadspinner', 'Well of Sorrow', "Del'lynar Songwood", 'Torment of the Sayaad', 'Sonya Darkhallow', 'Umbrinoth'],
  'Onyxia': ['Onyxia'],
};
const bosses = new Set(out.pulls.filter(p => p.kind === 'boss').map(p => p.label.replace(/ #\d+.*$/, '')));
let zone = 'Raid', best = 0; for (const [z, l] of Object.entries(ZONES)) { const n = l.filter(b => bosses.has(b)).length; if (n > best) { best = n; zone = z; } }
const enc = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}) [^\n]*ENCOUNTER_START/m) || text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/m);
const date = enc ? `${enc[3]}-${enc[1].padStart(2, '0')}-${enc[2].padStart(2, '0')}` : new Date().toISOString().slice(0, 10);
// same raid = the logs overlap in time and at least half of the smaller group is the same
const span = (o) => { const l = o.pulls.filter(p => p.kind === 'boss').map(p => { const [h, m, s] = p.start.split(':').map(Number); return [h * 3600 + m * 60 + s, p.dur]; });
  const t0 = l[0][0]; const at = l.map(([t, d]) => [t < t0 ? t + 86400 : t, d]); return [t0, Math.max(...at.map(([t, d]) => t + d))]; }; // past midnight counts on
const crew = (o) => new Set(o.perf.filter(r => r.pull === 'night').map(r => r.player));
const sameRaid = (a, b) => { const [a0, a1] = span(a), [b0, b1] = span(b), A2 = crew(a), B2 = crew(b); return a0 <= b1 && b0 <= a1 && [...A2].filter(x => B2.has(x)).length >= Math.min(A2.size, B2.size) / 2; };
function freeName() {
  for (let i = 1; ; i++) {
    const n = `raid-${date}-${zone}${i > 1 ? '-' + i : ''}.json`, f = path.join(ROOT, 'raids', n); if (!fs.existsSync(f)) return n;
    const old = JSON.parse(fs.readFileSync(f, 'utf8')); if (!sameRaid(old, out)) continue;
    const oldLog = (old.meta || {}).file || '';
    const stamp = (x) => (x.match(/\d{6}_\d{6}/) || [])[0]; // downloads get renamed ("….1.txt"), the time stamp in the name stays
    if (process.env.REPLACE === '1' || (stamp(oldLog) && stamp(oldLog) === stamp(out.meta.file))) return n; // the same log again is an update
    console.error(`Dieser Raid ist schon online (${n}, aus ${oldLog || 'einem anderen Log'}) und wurde nicht überschrieben. Soll dieser Log ihn ersetzen, kann ein Offi das Label "ersetzen" setzen.`); process.exit(3);
  }
}
const name = process.argv[3] || freeName();
fs.writeFileSync(path.join(ROOT, 'raids', name), JSON.stringify(out));
const idxF = path.join(ROOT, 'raids/index.json'), idx = JSON.parse(fs.readFileSync(idxF, 'utf8'));
if (!idx.includes(name)) { idx.push(name); idx.sort(); fs.writeFileSync(idxF, JSON.stringify(idx)); }
// roster per raid for the hover on the raid list (small file, so the start page does not load every raid)
const rosF = path.join(ROOT, 'raids/roster.json'); let ros = {}; try { ros = JSON.parse(fs.readFileSync(rosF, 'utf8')); } catch (e) { /* first raid */ }
ros[name] = out.perf.filter(r => r.pull === 'night').map(r => [r.player, r.cls, r.role]); fs.writeFileSync(rosF, JSON.stringify(ros));
console.log(JSON.stringify({ name, zone, date, bosses: [...bosses], pulls: out.pulls.filter(p => p.kind === 'boss').length }));
