// agg.js – sums up several boss pulls in the browser, e.g. all wipes on one boss. The parser only stores the sums for the whole night.
// The rows get a pull id of their own ("@<encounter>~a", "~k" kills, "~w" wipes) and are then used like the stored ones.
'use strict';
const aggEnc = (p) => p.label.replace(/ #\d+.*$/, '');
function aggParse(id) { const m = /^@(.+)~([akw])$/.exec(id || ''); return m ? { enc: m[1], mode: m[2] } : null; }
function aggPulls(D, enc, mode) { return D.pulls.filter(p => p.kind === 'boss' && !p.agg && aggEnc(p) === enc && (mode === 'a' || !!p.kill === (mode === 'k'))); }
// tank on a pull: tank of the whole night, or on at least one try of this boss (someone who only tanks a boss with a swap is a DPS over the night)
const TANK_AT = new WeakMap();
function tankIn(D, player, pull) { let c = TANK_AT.get(D);
  if (!c) { const key = new Map(D.pulls.filter(p => p.kind === 'boss' && !p.agg).map(p => [p.pull, aggEnc(p)])), t = D.perf.filter(r => r.role === 'Tank' && String(r.pull)[0] !== '@');
    c = { key, night: new Set(t.filter(r => r.pull === 'night').map(r => r.player)), at: new Set(t.map(r => r.player + '|' + (key.get(r.pull) || r.pull))) }; TANK_AT.set(D, c); }
  return c.night.has(player) || c.at.has(player + '|' + (c.key.get(pull) || pull)); }
// avoidable damage that no longer matters (data/harmless.json: ability -> first raid day it counts as harmless); no day = own log = current state
const harmlessOn = (list, ability, day) => !!list[ability] && (!day || day >= list[ability]);
// harmless damage only counts on a death if it made up at least this share of the last 10 s
const HARM_SHARE = 0.25;
// all rows of the given pulls as one row each per player, debuff ...; returns { perf: [...], taken: [...], ... }
function aggRows(D, id, pulls) {
  const ids = new Set(pulls.map(p => p.pull)), dur = new Map(pulls.map(p => [p.pull, p.dur])), out = {};
  const of = (k) => (D[k] || []).filter(r => ids.has(r.pull));
  const group = (l, key) => { const m = new Map(); for (const r of l) { const k = key(r); if (m.has(k)) m.get(k).push(r); else m.set(k, [r]); } return [...m.values()]; };
  const sum = (l, f) => l.reduce((a, r) => a + (typeof f === 'string' ? r[f] || 0 : f(r)), 0), pct = (a, b) => b ? Math.round(100 * a / b) : 0, sumDur = (l) => sum(l, r => dur.get(r.pull)) || 1;
  // names with a count if not on every pull, like the parser does: "Wizard Oil (3)"
  const names = (l, f) => { const c = new Map(); for (const r of l) for (const x of String(r[f] || '').split(', ').filter(Boolean)) c.set(x, (c.get(x) || 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([x, n]) => n < l.length ? `${x} (${n})` : x).join(', '); };
  const most = (l, f) => { const c = new Map(); for (const r of l) c.set(r[f], (c.get(r[f]) || 0) + 1); return c; };
  const night = new Map((D.perf || []).filter(r => r.pull === 'night').map(r => [r.player, r]));
  out.perf = group(of('perf'), r => r.player).map(l => { const d = sumDur(l), al = sum(l, r => r.alive ?? dur.get(r.pull)), o = { pull: id, player: l[0].player, cls: l[0].cls, spec: l[0].spec, role: '' }, rc = most(l, 'role'), nr = (night.get(o.player) || {}).role;
    o.role = [...rc].sort((a, b) => b[1] - a[1] || (b[0] === nr) - (a[0] === nr))[0][0]; // a draw goes to the role of the night
    for (const k of ['dmg', 'heal', 'taken', 'deaths', 'pots', 'engi', 'cds', 'int', 'disp', 'cc']) o[k] = sum(l, k);
    for (const k of ['flask', 'elixirs', 'food', 'alcohol', 'scroll', 'world', 'weapon']) o[k] = names(l, k);
    for (const k of ['flaskpct', 'elixpct', 'foodpct', 'alcpct', 'wbpct']) o[k] = Math.round(sum(l, k) / l.length);
    const n = night.get(o.player) || {};
    return Object.assign(o, { dps: Math.round(o.dmg / d), hps: Math.round(o.heal / d), act: al ? Math.round(sum(l, r => r.act * (r.alive ?? dur.get(r.pull))) / al) : 0, npulls: l.length, tal: n.tal, talN: n.talN }); });
  out.taken = group(of('taken'), r => r.player + '|' + r.ability).map(l => ({ pull: id, player: l[0].player, ability: l[0].ability, amount: sum(l, 'amount'), prim: Math.round(sum(l, 'prim')), source: l[0].source, boss: l[0].boss }));
  out.tank = group(of('tank').filter(r => r.role === 'Tank'), r => r.player).map(l => { const o = { pull: id, player: l[0].player, role: 'Tank' }; for (const k of ['swings', 'hits', 'dodge', 'parry', 'miss', 'block', 'crush', 'melee', 'blocked', 'taken']) o[k] = sum(l, k);
    const av = o.dodge + o.parry + o.miss; o.avoid = pct(av, o.swings); o.mitig = pct(av + o.block, o.swings); return o; });
  // debuffs: weighted by the time the boss could be attacked (Thunder Clap and Demoralizing: by the time a tank class had it)
  const TANK_ONLY = new Set(['Thunder Clap', 'Demoralizing Shout', 'Demoralizing Roar', 'Demoralizing Shout / Roar']), act = new Map(pulls.map(p => [p.pull, p.act ?? p.dur])), tt = new Map(pulls.map(p => [p.pull, p.tt ?? p.act ?? p.dur])), all = (m) => [...m.values()].reduce((a, b) => a + b, 0) || 1;
  const byOf = (l) => { const m = {}; for (const r of l) for (const [p, c] of r.by || []) m[p] = (m[p] || 0) + c; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  out.debuffs = group(of('debuffs'), r => r.debuff).map(l => { const n = l[0].debuff, w = TANK_ONLY.has(n) ? tt : act;
    return { pull: id, debuff: n, up: Math.round(sum(l, r => r.up * w.get(r.pull)) / all(w)), full: n === 'Sunder Armor' || n === 'Sundered Armor' ? Math.round(sum(l, r => (r.full || 0) * act.get(r.pull)) / all(act)) : null, first: null, by: byOf(l) }; });
  out.heal = group(of('heal'), r => r.player).map(l => { const sp = new Map(); for (const r of l) for (const [n, ...v] of r.spells || []) { const a = sp.get(n) || [0, 0, 0, 0]; v.forEach((x, i) => { a[i] += x; }); sp.set(n, a); }
    const o = { pull: id, player: l[0].player, eff: sum(l, 'eff'), over: sum(l, 'over'), absorb: sum(l, 'absorb'), total: sum(l, 'total') }, d = sumDur(l);
    return { ...o, dur: Math.round(d), hps: Math.round(o.total / d), overpct: pct(o.over, o.eff + o.over), spells: [...sp].sort((a, b) => (b[1][0] + b[1][2]) - (a[1][0] + a[1][2])).slice(0, 12).map(([n, v]) => [n, ...v]) }; });
  out.ff = group(of('ff'), r => r.culprit + '|' + r.victim + '|' + r.spell).map(l => ({ pull: id, culprit: l[0].culprit, victim: l[0].victim, spell: l[0].spell, amount: Math.round(sum(l, 'amount')), hits: sum(l, 'hits') }));
  out.tankcmp = group(of('tankcmp'), r => r.ability + '|' + r.source + '|' + r.tank).map(l => { const a = sum(l, 'attempts'), h = sum(l, 'hits'), d = sum(l, 'dmg'); return { pull: id, ability: l[0].ability, source: l[0].source, tank: l[0].tank, attempts: a, hits: h, dmg: d, peratt: a ? Math.round(d / a) : 0, perhit: h ? Math.round(d / h) : 0, avoid: pct(a - h, a) }; });
  // death risk: shares by number of 3-second windows; the model and the average hit cannot be added up and stay empty
  out.tankrisk = group(of('tankrisk'), r => r.tank).map(l => { const W = sum(l, 'windows') || 1, A = sum(l, 'attempts') || 1, hits = (r) => r.attempts, wa = (k, d) => Math.round(d * sum(l, r => r[k] * r.windows) / W) / d, aa = (k, d) => Math.round(d * sum(l, r => r[k] * hits(r)) / A) / d, mx = (k) => Math.max(...l.map(r => r[k]));
    return { pull: id, tank: l[0].tank, deaths: sum(l, 'deaths'), maxhp: mx('maxhp'), attempts: A, critpct: aa('critpct', 100), crushpct: aa('crushpct', 100), blockpct: aa('blockpct', 10), avghit: l.length === 1 ? l[0].avghit : null, maxhit: mx('maxhit'), maxhitpct: mx('maxhitpct'), max3: mx('max3'), w50: wa('w50', 100), w75: wa('w75', 100), w100: wa('w100', 100), m75: null, m100: null, per10: null, windows: W }; });
  // gold: the texts "2× Item (3.1 g) · ..." of the pulls added up
  out.costs = group(of('costs'), r => r.player + '|' + r.grp).map(l => { const m = new Map(); for (const r of l) for (const t of String(r.detail || '').split(' · ')) { const x = /^(\d+)× (.*) \(([\d.]+) g\)$/.exec(t); if (!x) continue; const a = m.get(x[2]) || [0, 0]; a[0] += +x[1]; a[1] += +x[3]; m.set(x[2], a); }
    return { pull: id, player: l[0].player, grp: l[0].grp, gold: Math.round(10 * sum(l, 'gold')) / 10, detail: [...m].sort((a, b) => b[1][1] - a[1][1]).map(([n, [c, g]]) => `${c}× ${n} (${g.toFixed(1)} g)`).join(' · ') }; });
  return out;
}
// adds the rows for an id once; false if there is no such selection in this raid
function aggAdd(D, id) {
  if (D.pulls.some(p => p.pull === id)) return true;
  const a = aggParse(id), l = a ? aggPulls(D, a.enc, a.mode) : []; if (!l.length) return false;
  for (const [k, rows] of Object.entries(aggRows(D, id, l))) if (D[k]) D[k].push(...rows);
  D.pulls.push({ pull: id, agg: true, label: `${a.enc} – ${a.mode === 'a' ? 'alle Versuche' : a.mode === 'k' ? 'nur Kills' : 'nur Wipes'}`, kind: 'night', kill: null, start: l[0].start, dur: Math.round(10 * l.reduce((x, p) => x + p.dur, 0)) / 10, boss: '', deaths: l.reduce((x, p) => x + p.deaths, 0) });
  return true;
}
// a raid without the added rows (for saving it as a file)
function aggStrip(D) { const o = { ...D }; for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) o[k] = v.filter(r => !(r && typeof r.pull === 'string' && r.pull[0] === '@')); return o; }
if (typeof module !== 'undefined') module.exports = { tankIn, harmlessOn, HARM_SHARE, aggRows, aggAdd, aggStrip, aggParse, aggPulls };
