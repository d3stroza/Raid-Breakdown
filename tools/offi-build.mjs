// Builds the encrypted raid comparison for the officer corner (offi/trends.enc.json).
// Password comes from the env var OFFI_PASSWORD (GitHub secret), never from the repo.
import fs from 'node:fs';
import path from 'node:path';
import agg from '../agg.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const pw = process.env.OFFI_PASSWORD;
if (!pw) { console.log('OFFI_PASSWORD not set, skipping'); process.exit(0); }

const allAvoid = JSON.parse(fs.readFileSync(path.join(root, 'data/avoidable.json'), 'utf8'));
const from = JSON.parse(fs.readFileSync(path.join(root, 'data/avoidable-from.json'), 'utf8')); // entries added later count from this day on
const harmless = JSON.parse(fs.readFileSync(path.join(root, 'data/harmless.json'), 'utf8'));
const files = fs.readdirSync(path.join(root, 'raids')).filter(f => /^raid-.*\.json$/.test(f)).sort();
const out = { built: new Date().toISOString(), raids: [], players: {} };

for (const file of files) {
  const D = JSON.parse(fs.readFileSync(path.join(root, 'raids', file), 'utf8'));
  const bp = D.pulls.filter(p => p.kind === 'boss'), boss = new Set(bp.map(p => p.pull));
  const mins = bp.reduce((a, p) => a + p.dur, 0) / 60 || 1;
  const m = file.match(/^raid-(\d{4})-(\d\d)-(\d\d)-?(.*)\.json$/);
  out.raids.push({ file, date: m ? `${m[3]}.${m[2]}.${m[1]}` : '', name: m ? m[4].replace(/-/g, ' ') : file,
    zones: [...new Set(bp.map(p => p.zone).filter(Boolean))].join(', '), kills: bp.filter(p => p.kill).length, wipes: bp.filter(p => !p.kill).length, mins: Math.round(mins) });
  const day = m ? `${m[1]}-${m[2]}-${m[3]}` : '', avoid = Object.fromEntries(Object.entries(allAvoid).filter(([k]) => !from[k] || !day || day >= from[k]));
  const night = D.perf.filter(r => r.pull === 'night');
  const isAv = (pl, ab, pull) => { const a = avoid[ab]; return a === 'all' || a === 'nonprimary' || (a === 'nontank' && !agg.tankIn(D, pl, pull)); };
  // harmless abilities: no avoidable damage; a death counts only if avoidable harmless hits did a good part of the last 10 s
  const harm = (ab) => agg.harmlessOn(harmless, ab, day);
  const harmDeath = (d) => { const hs = (D.deathhits || []).filter(h => h.pull === d.pull && h.player === d.player && h.death === d.t), tot = hs.reduce((a, h) => a + h.amount, 0);
    return tot > 0 && hs.filter(h => harm(h.ability) && isAv(h.player, h.ability, h.pull) && !(avoid[h.ability] === 'nonprimary' && h.prim)).reduce((a, h) => a + h.amount, 0) / tot >= agg.HARM_SHARE; };
  const avDmg = new Map(); for (const t of D.taken) if (boss.has(t.pull) && !harm(t.ability) && isAv(t.player, t.ability, t.pull)) avDmg.set(t.player, (avDmg.get(t.player) || 0) + (avoid[t.ability] === 'nonprimary' ? Math.max(0, t.amount - (t.prim || 0)) : t.amount));
  const avDeaths = new Map(); for (const d of D.deaths) if (boss.has(d.pull) && isAv(d.player, d.killer, d.pull) && !(avoid[d.killer] === 'nonprimary' && d.prim) && (!harm(d.killer) || harmDeath(d))) avDeaths.set(d.player, (avDeaths.get(d.player) || 0) + 1);
  const gold = new Map(); for (const c of D.costs || []) if (c.pull === 'night') gold.set(c.player, (gold.get(c.player) || 0) + c.gold);
  for (const r of night) {
    const p = out.players[r.player] || (out.players[r.player] = { cls: r.cls, spec: r.spec, role: r.role, r: {} });
    p.cls = r.cls; p.spec = r.spec; p.role = r.role;
    p.r[file] = { flask: r.flaskpct, food: r.foodpct, wb: r.wbpct, elix: r.elixpct, alc: r.alcpct, pots: r.pots, cds: r.cds, int: r.int, cc: r.cc,
      deaths: r.deaths, avDeaths: avDeaths.get(r.player) || 0, avDmg: Math.round((avDmg.get(r.player) || 0) / mins), dps: r.dps, hps: r.hps, act: r.act,
      gold: Math.round(gold.get(r.player) || 0), pulls: r.npulls, of: bp.length };
  }
}

const enc = new TextEncoder(), subtle = globalThis.crypto.subtle;
const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
const base = await subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
const key = await subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(out))));
const b64 = (u) => Buffer.from(u).toString('base64');
fs.mkdirSync(path.join(root, 'offi'), { recursive: true });
fs.writeFileSync(path.join(root, 'offi/trends.enc.json'), JSON.stringify({ v: 1, iter: 250000, salt: b64(salt), iv: b64(iv), data: b64(data) }));
console.log(`encrypted ${out.raids.length} raids, ${Object.keys(out.players).length} players`);
