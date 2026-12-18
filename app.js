// app.js – the page: reads the log in a worker, then draws every tab. Tooltips and icons come from Wowhead.
'use strict';
const $ = (id) => document.getElementById(id);
const CLS = { WARRIOR: '#C69B6D', PALADIN: '#F48CBA', HUNTER: '#AAD372', ROGUE: '#FFF468', PRIEST: '#FFFFFF', SHAMAN: '#0070DD', MAGE: '#3FC7EB', WARLOCK: '#8788EE', DRUID: '#FF7C0A' };
const PRETTY_BACK = { 'Mana Potion': 'Restore Mana', 'Thistle Tea': 'Restore Energy', 'Limited Invulnerability Potion': 'Invulnerability',
  'Greater Stoneshield Potion': 'Greater Stoneshield', 'Mighty Rage Potion': 'Mighty Rage', 'Great Rage Potion': 'Great Rage' };
const NIGHT = 'night';
const S = { D: null, pull: NIGHT, sort: {}, cdp: null, cds: null, ccp: null, dp: '', open: new Set(), gp: null, gear: null, data: {} };
const fmt = (n) => (n == null || n === '') ? '' : Number(n).toLocaleString('de-DE');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fetchJson = (u) => fetch(u).then(r => r.json());

// ---------- loading ----------
async function loadData() {
  const [ench, pawn, cons] = await Promise.all(['data/enchants.json', 'data/pawn.json', 'data/consumables.json'].map(fetchJson));
  S.data = { ench, pawn, cons };
}
const tipCache = new Map();
async function wh(kind, id) {
  const k = kind + id; if (tipCache.has(k)) return tipCache.get(k);
  const p = fetch(`https://nether.wowhead.com/forever/tooltip/${kind}/${id}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  tipCache.set(k, p); return p;
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

function run(file) {
  $('err').hidden = true; $('progress').hidden = false;
  const w = new Worker('parser.js');
  const status = (t, p) => { $('ptext').textContent = t; $('bar').style.width = Math.round(100 * p) + '%'; };
  w.onmessage = async (m) => {
    const d = m.data;
    if (d.type === 'status') status(d.text, d.p);
    else if (d.type === 'error') { $('err').textContent = 'Fehler beim Lesen: ' + d.text; $('err').hidden = false; $('progress').hidden = true; }
    else if (d.type === 'needTrinkets') {
      status('Lade Trinket-Daten von Wowhead …', 1);
      const tips = await pool(d.itemIds, 8, (id) => wh('item', id));
      const spellIds = []; for (const t of tips) for (const m2 of String(t.tooltip || '').matchAll(/Use: <!--useEffect:[^>]*--><a href="\/forever\/spell=(\d+)/g)) spellIds.push(+m2[1]);
      w.postMessage({ type: 'trinkets', spellIds });
    } else if (d.type === 'done') { w.terminate(); S.D = d.out; S.D.meta = { file: file.name, built: new Date().toISOString() }; S.own = true; $('progress').hidden = true; start(); }
  };
  w.postMessage({ type: 'file', file, cons: S.data.cons });
}

// ---------- saved raids (from the repo's raids/ folder) ----------
const REPO = 'd3stroza/Raid-Breakdown';
async function listRaids() {
  const label = (n) => { const m = n.match(/^raid-(\d{4})-(\d\d)-(\d\d)-?(.*)\.json$/); return m ? `${m[3]}.${m[2]}.${m[1]} · ${m[4].replace(/-/g, ' ')}` : n.replace(/\.json$/, ''); };
  try {
    let raids;
    try { const l = await fetchJson(`https://api.github.com/repos/${REPO}/contents/raids`); if (!Array.isArray(l)) throw 0; raids = l.map(f => f.name); }
    catch (e) { raids = await fetchJson('raids/index.json'); }
    raids = raids.filter(n => /^raid-.*\.json$/.test(n)).sort().reverse();
    $('raidlist').innerHTML = raids.length ? raids.map(n => `<li><button class="link" data-raid="${esc(n)}">${esc(label(n))}</button></li>`).join('') : '<li class="muted">Noch keine Raids gespeichert.</li>';
  } catch (e) { $('raidlist').innerHTML = '<li class="muted">Die Raid-Liste konnte gerade nicht geladen werden.</li>'; }
}
async function openRaid(name) {
  $('raidlist').classList.add('busy');
  try { S.D = await fetchJson('raids/' + encodeURIComponent(name)); S.own = false; S.gear = null; start(); }
  catch (e) { $('err').textContent = 'Der Raid konnte nicht geladen werden.'; $('err').hidden = false; }
  $('raidlist').classList.remove('busy');
}
function saveRaid() {
  const bp = S.D.pulls.filter(r => r.kind === 'boss'); const zone = [...new Set(bp.map(r => r.zone).filter(Boolean))][0] || 'Raid';
  const m = (S.D.meta.file || '').match(/WoWCombatLog-(\d\d)(\d\d)(\d\d)/); const date = m ? `20${m[3]}-${m[1]}-${m[2]}` : new Date().toISOString().slice(0, 10);
  const name = `raid-${date}-${zone.replace(/[^A-Za-z0-9]+/g, '-')}.json`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S.D)], { type: 'application/json' })); a.download = name; a.click();
}

// ---------- helpers ----------
function idOf(name) {
  const n = String(name || '').replace(/ \(\d+\)$/, '');
  return S.D.nameId[n] || S.D.nameId[PRETTY_BACK[n]] || null;
}
function link(name, kind = 'spell', id = null) {
  const n = String(name || ''), i = id || (kind === 'spell' ? idOf(n) : null);
  if (!i) return `<span class="it">${esc(n)}</span>`;
  return `<a class="it" href="https://www.wowhead.com/forever/${kind}=${i}" target="_blank" rel="noopener">${esc(n)}</a>`;
}
const links = (txt) => String(txt || '').split(', ').filter(Boolean).map(p => link(p)).join(' ');
function clsOf(player) { const r = S.D.perf.find(x => x.player === player); return r ? CLS[r.cls] : null; }
function prow(player, cls = '', extra = '') { const c = clsOf(player); return `<tr class="prow ${cls}" ${c ? `style="--cls:${c}"` : ''} ${extra}>`; }
const inPull = (r) => r.pull === S.pull;
function bossIds() { return new Set(S.D.pulls.filter(r => r.kind === 'boss').map(r => r.pull)); }
const inPullEv = (r) => S.pull === NIGHT ? bossIds().has(r.pull) : r.pull === S.pull;
const pullLabel = (id) => (S.D.pulls.find(r => r.pull === id) || {}).label || id;
function flags(player, area) { return S.D.flags.filter(f => f.player === player && f.area === area); }
const flagMark = (l) => l.length ? `<span class="flag">⚠<span class="tip">${esc(l.map(f => f.text).join('\n'))}</span></span>` : '';
const ex = (kind, text) => `<span class="ex ${kind}" title="${esc(text)}">!</span>`;
function sorted(name, rows, dflt) {
  const st = S.sort[name]; if (!st) return dflt ? rows.sort(dflt) : rows;
  const f = st.field, k = st.dir === 'asc' ? 1 : -1;
  return rows.sort((a, b) => { const x = a[f], y = b[f];
    if (typeof x === 'number' || typeof y === 'number') return k * ((x ?? -1e15) - (y ?? -1e15));
    return k * String(x ?? '').localeCompare(String(y ?? '')); });
}
function head(name, cols) { // cols: [label, field|null, numeric]
  const st = S.sort[name] || {};
  return '<thead><tr>' + cols.map(([l, f, n]) => `<th class="${n ? 'n' : ''}${f ? '' : ' nosort'}${f && st.field === f ? ' sorted' : ''}" ${f ? `data-sort="${name}" data-field="${f}" data-num="${n ? 1 : 0}"` : ''} ${f && st.field === f ? `aria-sort="${st.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>${l}</th>`).join('') + '</tr></thead>';
}
function cost(player, grp) { return S.D.costs.find(x => x.pull === S.pull && x.player === player && x.grp === grp) || { gold: 0, detail: '' }; }
const goldCell = (c, cls = '') => c.gold ? `<td class="n gold ${cls}" title="${esc(c.detail.split(' · ').join('\n'))}"><span class="coin"></span>${fmt(Math.round(c.gold))} g</td>` : `<td class="n muted ${cls}">·</td>`;
const sec = (t) => t < 0 ? `<span class="pre">Pre-Pull ${fmt(t)} s</span>` : fmt(t);
function refreshTips() { try { window.$WowheadPower && window.$WowheadPower.refreshLinks(); } catch (e) { /* tooltips are optional */ } }

// ---------- tabs ----------
const DRAW = {};
DRAW.overview = () => {
  const order = { Tank: 0, DPS: 1, Healer: 2 };
  const rows = sorted('ov', S.D.perf.filter(inPull), (a, b) => order[a.role] - order[b.role] || (b.dps + b.hps) - (a.dps + a.hps));
  const maxd = Math.max(1, ...rows.map(r => r.dps)), maxh = Math.max(1, ...rows.map(r => r.hps));
  const bar = (v, m, c) => `<td class="n barcell"><div class="barfill" style="width:${100 * v / m}%;background:${c}"></div><span>${fmt(v)}</span></td>`;
  $('t_overview').innerHTML = head('ov', [['Spieler', 'player'], ['Klasse', 'cls'], ['Spec', 'spec'], ['Rolle', 'role'], ['DPS', 'dps', 1], ['HPS', 'hps', 1], ['Taken', 'taken', 1], ['Activity', 'act', 1], ['Tode', 'deaths', 1], ['Potions', 'pots', 1], ['CDs', 'cds', 1], ['Interrupts & Stuns', 'cc', 1], ['Dispels', 'disp', 1]]) + '<tbody>' +
    rows.map(r => prow(r.player) + `<td>${esc(r.player)}${flagMark([...flags(r.player, 'cd'), ...flags(r.player, 'cons')])}</td><td class="muted">${r.cls ? r.cls[0] + r.cls.slice(1).toLowerCase() : ''}</td><td class="muted">${esc(r.spec)}</td><td>${r.role}</td>` +
      bar(r.dps, maxd, '#c9a25d') + bar(r.hps, maxh, '#5fbf6a') + `<td class="n">${fmt(r.taken)}</td><td class="n ${r.act < 60 ? 'bad' : r.act < 75 ? 'warn' : ''}">${r.act} %</td>` +
      `<td class="n">${r.deaths ? `<button class="cnt bad" data-go="deaths" data-dp="${esc(r.player)}">${r.deaths}</button>` : '0'}</td><td class="n ${r.pots ? '' : 'muted'}">${r.pots}</td><td class="n ${r.cds ? '' : 'muted'}">${r.cds}</td>` +
      `<td class="n">${r.cc ? `<button class="cnt" data-go="cc" data-ccp="${esc(r.player)}">${r.cc}</button>` : '<span class="muted">0</span>'}</td><td class="n">${r.disp}</td></tr>`).join('') + '</tbody>';
};
DRAW.consumables = () => {
  const rows = sorted('cons', S.D.perf.filter(inPull).map(r => ({ ...r, cost: cost(r.player, 'cons').gold })), (a, b) => a.flaskpct - b.flaskpct || a.player.localeCompare(b.player));
  const cell = (text, pct, none, noneCls) => `<td><span class="pct ${pct < 95 ? (pct < 50 ? 'bad' : 'warn') : 'ok'}">${pct ?? 0} %</span>${text ? links(text) : `<span class="${noneCls}">${none}</span>`}</td>`;
  $('t_cons').innerHTML = head('cons', [['Spieler', 'player'], ['Flask', 'flaskpct', 1], ['Elixirs', 'elixpct', 1], ['Food', 'foodpct', 1], ['Alkohol', 'alcpct', 1], ['Weapon Buff', 'wbpct', 1], ['Jujus & Co.', 'world'], ['Scrolls', 'scroll'], ['<span class="coin"></span>Kosten', 'cost', 1], ['Auffällig (ganzer Abend)', null]]) + '<tbody>' +
    rows.map(r => { const fl = flags(r.player, 'cons'); return prow(r.player) + `<td>${esc(r.player)}${flagMark(fl)}</td>` + cell(r.flask, r.flaskpct, 'keine', 'bad') + cell(r.elixirs, r.elixpct, 'keine', 'bad') +
      cell(r.food, r.foodpct, 'keins', 'warn') + cell(r.alcohol, r.alcpct, 'keiner', 'muted') + cell(r.weapon, r.wbpct, 'keiner', 'bad') + `<td>${links(r.world)}</td><td>${links(r.scroll)}</td>` +
      goldCell(cost(r.player, 'cons')) + `<td class="warn">${esc(fl.map(f => f.text).join(' · '))}</td></tr>`; }).join('') + '</tbody>';
};
const TOTALS = { 'Σ Potions': 'Potion', 'Σ Runes & Healthstone': 'Rune' };
DRAW.cooldowns = () => {
  const ev = S.D.events.filter(inPullEv), kindOf = new Map(S.D.events.map(e => [e.spell, e.kind])); for (const [k, v] of Object.entries(TOTALS)) kindOf.set(k, v);
  const by = new Map();
  for (const e of ev) { const r = by.get(e.player) || { player: e.player }; r[e.spell] = (r[e.spell] || 0) + 1;
    if (e.kind === 'Potion') r['Σ Potions'] = (r['Σ Potions'] || 0) + 1; if (e.kind === 'Rune') r['Σ Runes & Healthstone'] = (r['Σ Runes & Healthstone'] || 0) + 1; by.set(e.player, r); }
  const tot = new Map(); for (const r of by.values()) for (const k of Object.keys(r)) if (k !== 'player') tot.set(k, (tot.get(k) || 0) + r[k]);
  const order = { Potion: 0, Rune: 1, Other: 2, Engineering: 3, Racial: 4, Trinket: 5, Cooldown: 6 };
  const cols = [...tot.keys()].sort((a, b) => (order[kindOf.get(a)] ?? 9) - (order[kindOf.get(b)] ?? 9) || (TOTALS[a] ? 1 : 0) - (TOTALS[b] ? 1 : 0) || tot.get(b) - tot.get(a));
  const names = { Potion: 'Potions (geteilter CD)', Rune: 'Runes & Healthstone (geteilter CD)', Other: 'Other', Engineering: 'Engineering', Racial: 'Racials', Trinket: 'Trinkets', Cooldown: 'Cooldowns' };
  const rows = sorted('cd', [...by.values()].map(r => { const o = { ...r, cost: cost(r.player, 'pot').gold }; for (const c of cols) { o[c] = o[c] || 0; if (!TOTALS[c]) { const g = '__g:' + kindOf.get(c); o[g] = (o[g] || 0) + o[c]; } } return o; }), (a, b) => a.player.localeCompare(b.player));
  for (const p of S.D.perf.filter(r => r.pull === NIGHT)) if (!by.has(p.player) && S.pull === NIGHT) { /* nobody without uses is listed */ }
  const st = S.sort.cd || {}, sf = st.field;
  const edge = (i) => (i === 0 || kindOf.get(cols[i - 1]) !== kindOf.get(cols[i]) ? ' gs' : '') + (i === cols.length - 1 || kindOf.get(cols[i + 1]) !== kindOf.get(cols[i]) ? ' ge' : '');
  let top = `<tr><th rowspan="2" data-sort="cd" data-field="player" class="${sf === 'player' ? 'sorted' : ''}">Spieler</th>`, sub = '<tr>';
  for (let i = 0; i < cols.length;) { const k = kindOf.get(cols[i]); let n = 0; while (i + n < cols.length && kindOf.get(cols[i + n]) === k) n++;
    const gf = Object.keys(TOTALS).find(t => TOTALS[t] === k) || '__g:' + k;
    top += `<th colspan="${n}" class="group ${sf === gf ? 'sorted' : ''}" data-sort="cd" data-field="${esc(gf)}" data-num="1">${names[k] || k}</th>`;
    for (let j = 0; j < n; j++) { const c = cols[i + j];
      sub += `<th class="n vert${edge(i + j)}${TOTALS[c] ? ' total' : ''}${sf === c ? ' sorted' : ''}" data-sort="cd" data-field="${esc(c)}" data-num="1">${TOTALS[c] ? 'Σ gesamt' : link(c)}</th>`; }
    i += n; }
  top += `<th rowspan="2" class="n gs${sf === 'cost' ? ' sorted' : ''}" data-sort="cd" data-field="cost" data-num="1"><span class="coin"></span>Kosten</th></tr>`;
  const body = rows.map(r => { const fl = flags(r.player, 'cd');
    return prow(r.player) + `<td class="${sf === 'player' ? 'sorted' : ''}">${esc(r.player)}${flagMark(fl)}</td>` + cols.map((c, i) => {
      const n = r[c] || 0, k = TOTALS[c], cf = fl.filter(f => f.item === c || (k && f.item === k));
      const cls = 'n' + edge(i) + (TOTALS[c] ? ' total' : '') + (sf === c || sf === '__g:' + kindOf.get(c) ? ' sorted' : '');
      if (!n && !cf.length) return `<td class="${cls} muted">·</td>`;
      if (TOTALS[c] || !n) return `<td class="${cls}"><span class="${cf.length ? 'warn' : ''}">${n}</span>${flagMark(cf)}</td>`;
      const on = S.cdp === r.player && S.cds === c;
      return `<td class="${cls}"><button class="cnt${cf.length ? ' warn' : ''}" aria-pressed="${on}" data-cdp="${esc(r.player)}" data-cds="${esc(c)}">${n}</button>${flagMark(cf)}</td>`; }).join('') + goldCell(cost(r.player, 'pot'), sf === 'cost' ? 'sorted' : '') + '</tr>'; }).join('');
  $('t_cd').innerHTML = `<thead>${top}${sub}</tr></thead><tbody>${body || '<tr><td class="muted">Nichts benutzt.</td></tr>'}</tbody>`;
  $('cd_title').textContent = S.cdp ? S.cds + ' – ' + S.cdp : 'Klick oben auf eine Zahl, um die Zeitpunkte zu sehen';
  const evs = S.cdp ? S.D.events.filter(e => inPullEv(e) && e.player === S.cdp && e.spell === S.cds).sort((a, b) => +a.pull - +b.pull || a.t - b.t) : [];
  $('t_cdevents').innerHTML = S.cdp ? '<thead><tr><th class="nosort">Spieler</th><th class="nosort">Spell / Item</th><th class="n nosort">Sekunde</th><th class="nosort">Pull</th></tr></thead><tbody>' +
    evs.map(e => prow(e.player) + `<td>${esc(e.player)}</td><td>${link(e.spell)}</td><td class="n">${sec(e.t)}</td><td class="muted">${esc(pullLabel(e.pull))}</td></tr>`).join('') + '</tbody>' : '';
};
DRAW.cc = () => {
  const by = new Map();
  const able = (r) => ['WARRIOR', 'ROGUE', 'MAGE', 'SHAMAN', 'PALADIN'].includes(r.cls) || (r.cls === 'DRUID' && r.spec === 'Feral') || (r.cls === 'HUNTER' && r.spec === 'Beast Mastery');
  for (const r of S.D.perf) if (r.pull === S.pull && able(r)) by.set(r.player, { player: r.player, interrupts: 0, stuns: 0, t: new Set() });
  for (const c of S.D.cc.filter(inPullEv)) { const r = by.get(c.player) || { player: c.player, interrupts: 0, stuns: 0, t: new Set() }; if (c.kind === 'Interrupt') r.interrupts++; else r.stuns++; r.t.add(c.target); by.set(c.player, r); }
  const rows = [...by.values()].sort((a, b) => b.interrupts + b.stuns - a.interrupts - a.stuns);
  $('t_ccsum').innerHTML = '<thead><tr><th class="nosort">Spieler</th><th class="n nosort">Interrupts</th><th class="n nosort">Stuns</th><th class="nosort">Ziele</th></tr></thead><tbody>' +
    (rows.map(r => prow(r.player, 'click' + (S.ccp === r.player ? ' sel' : ''), `data-ccp="${esc(r.player)}" tabindex="0"`) + `<td>${esc(r.player)}</td><td class="n ${r.interrupts ? '' : 'muted'}">${r.interrupts}</td><td class="n ${r.stuns ? '' : 'muted'}">${r.stuns}</td><td class="muted">${esc([...r.t].slice(0, 6).join(', '))}</td></tr>`).join('') || '<tr><td class="muted" colspan="4">Keine Interrupts oder Stuns.</td></tr>') + '</tbody>';
  $('cc_title').textContent = S.ccp ? 'Einzeln: ' + S.ccp : 'Einzeln: alle Spieler';
  const det = S.D.cc.filter(c => inPullEv(c) && (!S.ccp || c.player === S.ccp)).sort((a, b) => +a.pull - +b.pull || a.t - b.t);
  $('t_ccdetail').innerHTML = '<thead><tr><th class="n nosort">Sekunde</th><th class="nosort">Spieler</th><th class="nosort">Art</th><th class="nosort">Spell</th><th class="nosort">Ziel</th><th class="nosort">Unterbrochen</th><th class="nosort">Pull</th></tr></thead><tbody>' +
    det.map(c => prow(c.player) + `<td class="n">${fmt(c.t)}</td><td>${esc(c.player)}</td><td class="muted">${c.kind}</td><td>${link(c.spell)}</td><td>${esc(c.target)}</td><td class="muted">${c.interrupted ? link(c.interrupted) : ''}</td><td class="muted">${esc(pullLabel(c.pull))}</td></tr>`).join('') + '</tbody>';
};
function isAvoid(player, ability) { const a = avList()[ability]; if (!a) return false; if (a !== 'nontank') return true; const p = S.D.perf.find(x => x.pull === NIGHT && x.player === player); return !(p && p.role === 'Tank'); }
DRAW.deaths = () => {
  const names = [...new Set(S.D.perf.filter(r => r.pull === NIGHT).map(r => r.player))].sort();
  $('deathplayer').innerHTML = '<option value="">Alle Spieler</option>' + names.map(n => `<option ${n === S.dp ? 'selected' : ''}>${esc(n)}</option>`).join('');
  const rows = sorted('de', S.D.deaths.filter(r => inPullEv(r) && (!S.dp || r.player === S.dp)), (a, b) => +a.pull - +b.pull || a.t - b.t);
  let html = head('de', [['Sekunde', 't', 1], ['% des Pulls', 'pct', 1], ['Spieler', 'player'], ['Letzter Treffer', 'killer'], ['Quelle', 'source'], ['Schaden 10 s', 'dmg10', 1], ['Größte Anteile', null], ['Pull', 'pull']]) + '<tbody>';
  for (const r of rows) { const k = r.pull + '|' + r.player + '|' + r.t, open = S.open.has(k) || (S.dp && rows.length <= 6);
    html += prow(r.player, 'click', `data-death="${esc(k)}" tabindex="0" aria-expanded="${open}"`) + `<td class="n">${fmt(r.t)}</td><td class="n ${r.kill ? 'bad' : r.pct < 80 ? 'warn' : 'muted'}">${r.pct} %</td><td>${esc(r.player)}</td><td>${link(r.killer.replace(/^Melee \(.*\)$/, 'Melee'))}${(() => { const hs = S.D.deathhits.filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t); const tot = hs.reduce((a, h) => a + h.amount, 0);
      const share = tot ? Math.round(100 * hs.filter(h => isAvoid(r.player, h.ability)).reduce((a, h) => a + h.amount, 0) / tot) : 0;
      return isAvoid(r.player, r.killer) ? ex('bad', `Letzter Treffer war vermeidbar. ${share} % des Schadens der letzten 10 s kamen aus vermeidbaren Fähigkeiten.`) : share >= 50 ? ex('sub', `${share} % des Schadens der letzten 10 s kamen aus vermeidbaren Fähigkeiten.`) : ''; })()}</td><td class="muted">${esc(r.source)}</td><td class="n">${fmt(r.dmg10)}</td><td class="muted">${esc(r.top10)}</td><td class="muted">${esc(pullLabel(r.pull))}</td></tr>`;
    if (open) { const hits = S.D.deathhits.filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t); const mx = Math.max(1, ...hits.map(h => h.amount));
      html += `<tr class="detail"><td colspan="8"><div class="hits">` + hits.map(h => `<span>${link(h.ability.replace(/^Melee \(.*\)$/, 'Melee'))} <span class="muted">${esc(h.source)} · ${h.dt} s</span></span><div class="hbar" style="width:${100 * h.amount / mx}%"></div><span class="n">${fmt(h.amount)}${h.hp != null ? ` <span class="chip">${h.hp} % HP</span>` : ''}</span>`).join('') + '</div></td></tr>'; } }
  $('t_deaths').innerHTML = html + (rows.length ? '' : `<tr><td class="muted" colspan="8">${S.dp ? esc(S.dp) + ' ist hier nicht gestorben.' : 'Keine Tode.'}</td></tr>`) + '</tbody>';
};
// avoidable list in localStorage
const AV_KEY = 'rb-avoidable';
function avList() { try { return JSON.parse(localStorage.getItem(AV_KEY) || '{}'); } catch (e) { return {}; } }
function avSet(o) { try { localStorage.setItem(AV_KEY, JSON.stringify(o)); } catch (e) { /* private mode */ } }
DRAW.damage = () => {
  const av = avList(), rows = S.D.taken.filter(inPull);
  const by = new Map(); for (const r of rows) { const o = by.get(r.ability) || { ability: r.ability, source: r.source, boss: r.boss, amount: 0, players: new Set() }; o.amount += r.amount; o.players.add(r.player); by.set(r.ability, o); }
  const ab = sorted('ab', [...by.values()].map(o => ({ ...o, n: o.players.size })), (a, b) => b.amount - a.amount);
  $('t_abilities').innerHTML = head('ab', [['Fähigkeit', 'ability'], ['Quelle', 'source'], ['Boss', 'boss'], ['Schaden', 'amount', 1], ['Spieler', 'n', 1], ['Vermeidbar', null]]) + '<tbody>' +
    ab.map(o => `<tr><td>${link(o.ability.replace(/^Melee \(.*\)$/, 'Melee'))}${o.ability.startsWith('Melee (') ? ' <span class="muted">' + esc(o.ability.slice(6)) + '</span>' : ''}</td><td class="muted">${esc(o.source)}</td><td class="muted">${esc(o.boss)}</td><td class="n">${fmt(o.amount)}</td><td class="n">${o.n}</td><td><select class="small" data-av="${esc(o.ability)}"><option value="">—</option><option value="all" ${av[o.ability] === 'all' ? 'selected' : ''}>Alle</option><option value="nontank" ${av[o.ability] === 'nontank' ? 'selected' : ''}>Nicht für Tanks</option></select></td></tr>`).join('') + '</tbody>';
  const role = new Map(S.D.perf.filter(r => r.pull === NIGHT).map(r => [r.player, r.role]));
  const per = new Map();
  for (const r of rows) { const a = av[r.ability]; if (!a || (a === 'nontank' && role.get(r.player) === 'Tank')) continue; const o = per.get(r.player) || { player: r.player, amount: 0, top: new Map() }; o.amount += r.amount; o.top.set(r.ability, (o.top.get(r.ability) || 0) + r.amount); per.set(r.player, o); }
  $('avoidnote').textContent = Object.keys(av).length ? 'Summe der als vermeidbar markierten Fähigkeiten.' : 'Markiere links Fähigkeiten als vermeidbar, dann erscheint hier, wer davon wie viel abbekommen hat.';
  $('t_avoid').innerHTML = '<thead><tr><th class="nosort">Spieler</th><th class="n nosort">Vermeidbarer Schaden</th><th class="nosort">Davon am meisten</th></tr></thead><tbody>' +
    [...per.values()].sort((a, b) => b.amount - a.amount).map(o => prow(o.player) + `<td>${esc(o.player)}</td><td class="n">${fmt(o.amount)}</td><td class="muted">${[...o.top].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => esc(k) + ' ' + fmt(v)).join(', ')}</td></tr>`).join('') + '</tbody>';
};
DRAW.tanks = () => {
  const rows = sorted('tk', S.D.tank.filter(r => inPull(r) && (S.pull !== NIGHT || r.role === 'Tank')), (a, b) => b.swings - a.swings);
  $('t_tank').innerHTML = head('tk', [['Tank', 'player'], ['Schläge', 'swings', 1], ['Avoid %', 'avoid', 1], ['Avoid+Block %', 'mitig', 1], ['Dodge', 'dodge', 1], ['Parry', 'parry', 1], ['Miss', 'miss', 1], ['Blocks', 'block', 1], ['Crushing', 'crush', 1], ['Melee Taken', 'melee', 1], ['Total Taken', 'taken', 1]]) + '<tbody>' +
    rows.map(r => prow(r.player) + `<td>${esc(r.player)}</td><td class="n">${fmt(r.swings)}</td><td class="n">${r.avoid} %</td><td class="n">${r.mitig} %</td><td class="n">${fmt(r.dodge)}</td><td class="n">${fmt(r.parry)}</td><td class="n">${fmt(r.miss)}</td><td class="n">${fmt(r.block)}</td><td class="n ${r.crush ? 'bad' : ''}">${fmt(r.crush)}</td><td class="n">${fmt(r.melee)}</td><td class="n">${fmt(r.taken)}</td></tr>`).join('') + '</tbody>';
  // death risk
  const de = (n, d) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d });
  const rk = sorted('rk', S.D.tankrisk.filter(inPull), (x, y) => y.per10 - x.per10);
  $('t_tankrisk').innerHTML = head('rk', [['Tank', 'tank'], ['Max HP', 'maxhp', 1], ['Crushing %', 'crushpct', 1], ['Crit %', 'critpct', 1], ['Block %', 'blockpct', 1], ['Ø Treffer', 'avghit', 1], ['Größter Treffer', 'maxhitpct', 1], ['Größter 3-s-Spike', 'max3', 1], ['Fenster ≥ 75 % HP', 'w75', 1], ['Modell: tödlich je 3 s', 'm100', 1], ['Modell: pro 10 min', 'per10', 1], ['Tode', 'deaths', 1]]) + '<tbody>' +
    (rk.map(r => prow(r.tank) + `<td>${esc(r.tank)}</td><td class="n">${fmt(r.maxhp)}</td><td class="n ${r.crushpct >= 5 ? 'bad' : r.crushpct >= 2 ? 'warn' : ''}">${de(r.crushpct, 1)} %</td><td class="n">${de(r.critpct, 1)} %</td><td class="n">${de(r.blockpct, 0)} %</td><td class="n">${fmt(r.avghit)}</td>` +
      `<td class="n" title="${fmt(r.maxhit)} Schaden">${r.maxhitpct} % HP</td><td class="n ${r.max3 >= 100 ? 'bad' : r.max3 >= 75 ? 'warn' : ''}">${r.max3} % HP</td><td class="n" title="${esc(`≥ 50 % HP: ${de(r.w50, 2)} % · ≥ 100 % HP: ${de(r.w100, 2)} % von ${fmt(r.windows)} Fenstern`)}">${de(r.w75, 2)} %</td>` +
      `<td class="n" title="Modell ≥ 75 % HP in 3 s: ${de(r.m75, 2)} %">${de(r.m100, 2)} %</td><td class="n ${r.per10 >= 50 ? 'bad' : r.per10 >= 20 ? 'warn' : 'ok'}">${de(r.per10, 0)} %</td><td class="n ${r.deaths ? '' : 'muted'}">${r.deaths}</td></tr>`).join('') || '<tr><td class="muted" colspan="12">In diesem Pull hat kein Tank Melee abbekommen.</td></tr>') + '</tbody>';
  // comparison on the same hits
  const tc = S.D.tankcmp.filter(inPull), tot = new Map(); for (const r of tc) tot.set(r.tank, (tot.get(r.tank) || 0) + r.attempts);
  const tanks = [...tot.keys()].sort((a, b) => tot.get(b) - tot.get(a)).slice(0, 2);
  const by = new Map(); for (const r of tc) { const k = r.ability + '|' + r.source; const o = by.get(k) || { ability: r.ability, source: r.source }; o[r.tank] = r; by.set(k, o); }
  const [a, b] = tanks;
  const pairs = tanks.length < 2 ? [] : [...by.values()].filter(o => o[a] && o[b] && o[a].attempts >= 5 && o[b].attempts >= 5 && o[a].peratt > 0 && o[b].peratt > 0)
    .map(o => ({ ...o, diff: Math.round(100 * (o[a].peratt / o[b].peratt - 1)), w: Math.min(o[a].attempts, o[b].attempts) })).sort((x, y) => y.w - x.w);
  const wavg = (l, f) => { let lw = 0, sw = 0; for (const p of l) { const x = f(p); if (x > 0 && isFinite(x)) { lw += p.w * Math.log(x); sw += p.w; } } return sw ? Math.exp(lw / sw) : 1; };
  if (!pairs.length) { $('tc_sum').textContent = 'Keine Treffer, die beide Tanks oft genug bekommen haben.'; $('t_tankcmp').innerHTML = ''; }
  else {
    const att = wavg(pairs, p => p[a].peratt / p[b].peratt), hit = wavg(pairs.filter(p => p[a].perhit && p[b].perhit), p => p[a].perhit / p[b].perhit);
    const avo = (t) => Math.round(100 * pairs.reduce((s, p) => s + p[t].attempts - p[t].hits, 0) / pairs.reduce((s, p) => s + p[t].attempts, 0));
    const word = (x) => x > 1.005 ? Math.round(100 * (x - 1)) + ' % mehr' : x < 0.995 ? Math.round(100 * (1 - x)) + ' % weniger' : 'gleich viel';
    $('tc_sum').innerHTML = `<b>${esc(a)}</b> nimmt auf denselben Treffern <b class="${att > 1.005 ? 'bad' : att < 0.995 ? 'ok' : ''}">${word(att)}</b> Schaden pro Angriff als <b>${esc(b)}</b> (${pairs.length} gemeinsame Quellen). Pro gelandetem Treffer: ${word(hit)}. Ausgewichen: ${esc(a)} ${avo(a)} %, ${esc(b)} ${avo(b)} %.`;
    $('t_tankcmp').innerHTML = `<thead><tr><th class="nosort">Fähigkeit</th><th class="nosort">Quelle</th><th class="n nosort">${esc(a)} Ø pro Angriff</th><th class="n nosort">${esc(b)} Ø pro Angriff</th><th class="n nosort">Unterschied</th></tr></thead><tbody>` +
      pairs.map(p => `<tr><td>${link(p.ability)}</td><td class="muted">${esc(p.source)}</td>` + [a, b].map(t => `<td class="n" title="${esc(`${t}: ${p[t].attempts} Angriffe, ${p[t].hits} getroffen (${p[t].avoid} % ausgewichen), Ø ${fmt(p[t].perhit)} pro Treffer`)}">${fmt(p[t].peratt)} <span class="muted">(${p[t].attempts}×)</span></td>`).join('') +
        `<td class="n ${p.diff >= 10 ? 'bad' : p.diff <= -10 ? 'ok' : 'muted'}">${p.diff > 0 ? '+' : ''}${p.diff} %</td></tr>`).join('') + '</tbody>';
  }
  const db = S.D.debuffs.filter(inPull).sort((x, y) => y.up - x.up);
  $('t_debuffs').innerHTML = '<thead><tr><th class="nosort">Debuff</th><th class="n nosort">Uptime</th><th class="n nosort">5 Stacks</th><th class="n nosort">Erstes Mal (s)</th></tr></thead><tbody>' +
    db.map(r => `<tr><td>${link(r.debuff)}</td><td class="n ${r.up < 50 ? 'bad' : r.up < 80 ? 'warn' : 'ok'}">${r.up} %</td><td class="n">${r.full != null ? r.full + ' %' : ''}</td><td class="n">${r.first != null ? fmt(r.first) : ''}</td></tr>`).join('') + '</tbody>';
};

// ---------- gear ----------
const WORD = { Head: 1, Neck: 2, Shoulder: 3, Chest: 5, Waist: 6, Legs: 7, Feet: 8, Wrist: 9, Hands: 10, Finger: 11, Trinket: 12, 'One-Hand': 13, 'Off Hand': 22, Ranged: 15, Back: 16, 'Two-Hand': 17, 'Main Hand': 21, 'Held In Off-hand': 23, Thrown: 15, Relic: 28 };
const SLOTS = { 0: 'Head', 1: 'Neck', 4: 'Chest', 7: 'Feet', 8: 'Wrist', 9: 'Hands', 14: 'Back', 15: 'Main Hand', 16: 'Off Hand' };
const SLOTWORD = { 1: ['Necklace'], 4: ['Chest'], 7: ['Boots'], 8: ['Bracer'], 9: ['Gloves'], 14: ['Cloak'], 15: ['Weapon', '2H Weapon'], 16: ['Shield', 'Off-Hand', 'Weapon'] };
const STATKEY = { str: 'Strength', agi: 'Agility', sta: 'Stamina', int: 'Intellect', spi: 'Spirit', def: 'DefenseRating', armor: 'Armor', heal: 'Healing', spell: 'SpellDamage', crit: 'CritRating', scrit: 'SpellCritRating',
  haste: 'HasteRating', dodge: 'DodgeRating', block: 'BlockRating', fire: 'FireSpellDamage', frost: 'FrostSpellDamage', shadow: 'ShadowSpellDamage', nature: 'NatureSpellDamage', arcane: 'ArcaneSpellDamage', holy: 'HolySpellDamage', mp5: 'Mp5' };
const STATNAME = { str: 'Strength', agi: 'Agility', sta: 'Stamina', int: 'Intellect', spi: 'Spirit', def: 'Defense', armor: 'Armor', heal: 'Healing', spell: 'Spell Damage', crit: '% Crit', scrit: '% Spell Crit', haste: '% Haste',
  dodge: '% Dodge', block: '% Block', dmg: 'Weapon Damage', fire: 'Fire Damage', frost: 'Frost Damage', shadow: 'Shadow Damage', nature: 'Nature Damage', arcane: 'Arcane Damage', holy: 'Holy Damage', mp5: 'MP5', threat: '% Threat' };
const SPIKES = { 1704: 'Thorium Shield Spike', 43: 'Iron Shield Spike', 463: 'Mithril Shield Spike' };
const KITS = { 8719: 'Armor Kit (neu, ID 8719)', 8737: 'Armor Kit (neu, ID 8737)', 8491: 'vermutlich Armor Kit (ID 8491)', 8492: 'vermutlich Armor Kit (ID 8492)' };
const ARCANA = { 2543: 'Arcanum of Rapidity (+1% Haste)', 2544: 'Arcanum of Focus (+8 Spell Damage/Healing)', 2545: 'Arcanum of Protection (+1% Dodge)', 1503: 'Lesser Arcanum of Constitution (+150 HP)',
  1504: 'Lesser Arcanum of Tenacity (+125 Armor)', 1505: 'Lesser Arcanum of Resilience (+20 Fire Resistance)', 1506: 'Lesser Arcanum of Voracity (+8 Strength)', 1507: 'Lesser Arcanum of Voracity (+8 Stamina)',
  1508: 'Lesser Arcanum of Voracity (+8 Agility)', 1509: 'Lesser Arcanum of Voracity (+8 Intellect)', 1510: 'Lesser Arcanum of Voracity (+8 Spirit)', 1483: 'Lesser Arcanum of Rumination (+150 Mana)' };
const HEAD = { Tank: ['Arcanum of Protection', 18334, '+1% Dodge', [[1, 'Pristine Black Diamond', 18335], [2, 'Large Brilliant Shard', 14344], [1, 'Frayed Abomination Stitching', 12735]]],
  Caster: ['Arcanum of Focus', 18333, '+8 Spell Damage/Healing', [[1, 'Pristine Black Diamond', 18335], [4, 'Large Brilliant Shard', 14344], [2, 'Skin of Shadow', 12753]]],
  Melee: ['Arcanum of Rapidity', 18332, '+1% Haste', [[1, 'Pristine Black Diamond', 18335], [2, 'Large Brilliant Shard', 14344], [1, 'Blood of Heroes', 19726]]] };
const CASTER_SPECS = new Set(['SHAMAN Elemental', 'SHAMAN Restoration', 'DRUID Balance', 'DRUID Restoration', 'PALADIN Holy']);
const FORCE = { '14 PALADIN Protection': 1219587, '14 WARRIOR Protection': 1219587, '16 PALADIN Protection': 1219581, '16 WARRIOR Protection': 1219581, '16': 1220623 };
const PROC = /Crusader|Fiery|Revelation|Insight|Lifestealing|Icy|Unholy|Demonslaying|Beastslaying|Mongoose|Executioner/;
const UTIL = /Minor Speed|Minor Haste|Riding|Mining|Herbalism|Skinning|Fishing|Minor Mount/;
const TANKSTAT = new Set(['agi', 'sta', 'def', 'armor', 'dodge', 'block', 'parry']);
const stext = (st) => Object.entries(st).map(([k, v]) => `+${v} ${STATNAME[k] || k}`).join(', ');
function iteminfo(d) {
  const tt = d.tooltip || ''; const m = tt.match(/<table width="100%"><tr><td>([^<]+)<\/td>/); const slotw = m ? m[1] : null;
  const m3 = tt.match(/scstart(\d+):(\d+)/); let cls = m3 ? +m3[1] : null, sub = m3 ? +m3[2] : null;
  if (cls == null && slotw === 'Back') { cls = 4; sub = 1; }
  if (cls == null && ['Neck', 'Finger', 'Trinket', 'Held In Off-hand'].includes(slotw)) { cls = 4; sub = 0; }
  let inv = WORD[slotw]; if (cls === 4 && sub === 6) inv = 14; if (slotw === 'Chest' && /Robe/.test(tt)) inv = 20;
  return { name: d.name, q: d.quality, inv, cls, sub };
}
async function buildGear() {
  const E = S.data.ench, ENCH = E.ench, RN = E.recipeNames, PRICE = E.price, REAG = E.reag, pawn = S.data.pawn;
  const byEnch = new Map(); for (const [sid, e] of Object.entries(ENCH)) { const l = byEnch.get(e.enchant) || []; l.push(sid); byEnch.set(e.enchant, l); }
  const night = new Map(S.D.perf.filter(r => r.pull === NIGHT).map(r => [r.player, r]));
  const gear = S.D.gearRaw, players = S.D.playersRaw;
  const ids = [...new Set(Object.values(gear).flatMap(gl => gl.filter((x, i) => SLOTS[i] && x[0] !== '0').map(x => x[0])))];
  $('gearnote2').textContent = 'Lade Item-Daten von Wowhead …';
  const infos = new Map(); await pool(ids, 8, async (id) => infos.set(id, iteminfo(await wh('item', id))));
  $('gearnote2').textContent = '';
  const W = (p, k) => +(p[k + 'Level60'] ?? p[k] ?? 0) || 0;
  const value = (p, st, two) => { let v = 0; for (const [k, x] of Object.entries(st)) { if (k === 'dmg') v += (W(p, 'MeleeDps') + W(p, two ? 'TwoHandDps' : 'MainHandDps')) * x / (two ? 3.3 : 2.4); else if (STATKEY[k]) v += W(p, STATKEY[k]) * x; } return v; };
  const fits = (e, it) => { const { inv, cls, sub } = it; if (inv == null) return false;
    if (e.class === 2) return cls === 2 && sub != null && !!((e.sub >> sub) & 1);
    if (e.inv && !((e.inv >> inv) & 1)) return false;
    if (!e.inv) return cls === 4 && sub != null && !!((e.sub >> sub) & 1);
    if (e.sub && cls === 4 && sub != null && !((e.sub >> sub) & 1)) return false; return true; };
  const costOf = (sid) => { const r = REAG[sid] || []; let t = 0; for (let k = 0; k + 1 < r.length; k += 2) t += (PRICE[r[k]] || 0) * r[k + 1]; return t; };
  const rname = (eid, idx, sid) => { for (const s of byEnch.get(eid) || []) { const n = RN[s] || ''; if ((SLOTWORD[idx] || []).some(w => n.startsWith('Enchant ' + w + ' -'))) return n; } return 'Enchant ' + ((SLOTWORD[idx] || ['Item'])[0]) + ' - ' + ((RN[sid] || 'Enchant').split(' - ').pop()); };
  const gp = (i) => (PRICE[i] || 0) / 10000;
  const slots = [], sum = [], gflags = [];
  for (const [g, gl] of Object.entries(gear)) {
    const pl = players[g]; if (!pl) continue; const r = night.get(pl.name); if (!r) continue;
    const prof = pawn[r.cls.charAt(0) + r.cls.slice(1).toLowerCase() + ' ' + (r.cls === 'DRUID' && r.role === 'Tank' ? 'Bear' : r.spec)] || pawn[r.cls.charAt(0) + r.cls.slice(1).toLowerCase() + ' ' + r.spec] || null;
    const caster = ['MAGE', 'WARLOCK', 'PRIEST'].includes(r.cls) || CASTER_SPECS.has(r.cls + ' ' + r.spec);
    const miss = [], missSt = {}; let missGold = 0, headTxt = '', extra = false;
    gl.forEach(([iid, , ench], idx) => {
      if (!SLOTS[idx] || iid === '0') return; const it = infos.get(iid) || {};
      if (idx === 16 && ![13, 14, 22, 23].includes(it.inv)) return;
      const eid = +((ench || '').split(',')[0] || 0);
      const cands = (byEnch.get(eid) || []).filter(s => fits(ENCH[s], it)); const all = cands.length ? cands : (byEnch.get(eid) || []);
      const cur = all.length ? ENCH[all[0]] : null;
      const curtext = cur ? rname(eid, idx, all[0]) : (SPIKES[eid] || KITS[eid] || ARCANA[eid] || (eid ? `unbekanntes Enchant (ID ${eid})` : ''));
      const row = { player: pl.name, slot: SLOTS[idx], idx, item: it.name || 'Item ' + iid, iid, q: it.q, enchant: curtext, missing: !eid, enchanter: true, best: '', beststats: '', bestgold: null, note: '', extra: '', nobuy: '' };
      if (idx === 0) {
        const kind = r.role === 'Tank' ? 'Tank' : (caster || r.role === 'Healer' ? 'Caster' : 'Melee'); const [arc, lib, st, mats] = HEAD[kind];
        const parts = [[1, arc.replace('Arcanum', 'Libram'), lib], ...mats]; const buy = parts.filter(p => gp(p[2])), nob = parts.filter(p => !gp(p[2]));
        const tot = buy.reduce((s, p) => s + p[0] * gp(p[2]), 0);
        Object.assign(row, { enchant: ARCANA[eid] || curtext, best: arc, beststats: st, bestgold: Math.round(tot * 10) / 10,
          extra: 'Kosten = alles, was es im Auktionshaus gibt:\n' + buy.map(p => `  ${p[0]}× ${p[1]}: ${(p[0] * gp(p[2])).toFixed(1)} g`).join('\n') + (nob.length ? '\nNicht im Auktionshaus (selbst farmen, nicht eingerechnet):\n' + nob.map(p => `  ${p[0]}× ${p[1]}`).join('\n') : '') + '\nTurn-in bei Lorekeeper Lydros (Dire Maul).',
          nobuy: nob.map(p => `${p[0]}× ${p[1]}`).join(', ') });
        if (!eid) { headTxt = st + ' (Head)'; missGold += tot; miss.push('Head'); extra = true; }
        slots.push(row); return;
      }
      if (idx === 14 && caster) { Object.assign(row, { enchanter: false, missing: false, best: 'kein relevantes Enchant für Caster' }); slots.push(row); return; }
      const two = it.inv === 17; let best = null, bv = 0;
      const forced = FORCE[`${idx} ${r.cls} ${r.spec}`] || FORCE[String(idx)];
      if (forced && ENCH[forced] && fits(ENCH[forced], it)) { best = String(forced); bv = 1e9; }
      if (!bv) for (const [sid, e] of Object.entries(ENCH)) { if (e.special || !Object.keys(e.stats || {}).length || !fits(e, it)) continue; const v = prof ? value(prof, e.stats, two) : Object.values(e.stats).reduce((a, b) => a + b, 0); if (v > bv) { best = sid; bv = v; } }
      if (best) { const e = ENCH[best], c = costOf(best);
        Object.assign(row, { best: rname(e.enchant, idx, best), beststats: stext(e.stats), bestgold: c ? Math.round(c / 1000) / 10 : null });
        if (!eid) { for (const [k, v] of Object.entries(e.stats)) missSt[k] = (missSt[k] || 0) + v; missGold += c / 10000; miss.push(SLOTS[idx]); }
        else if (cur && Object.keys(cur.stats || {}).length && prof) {
          const gain = value(prof, e.stats, two) - value(prof, cur.stats, two);
          const ok = cur.enchant === e.enchant || PROC.test(curtext) || UTIL.test(curtext) || (idx === 16 && r.spec === 'Protection' && (SPIKES[eid] || 'sta' in cur.stats)) || (r.role === 'Tank' && Object.keys(cur.stats).every(k => TANKSTAT.has(k)));
          if (!ok && gain >= 3) { row.note = `${SLOTS[idx]}: ${curtext} (${stext(cur.stats)}) statt ${row.best} (${row.beststats})`; gflags.push({ player: pl.name, area: 'gear', item: SLOTS[idx], text: row.note }); } } }
      else if (!eid) row.missing = false;
      slots.push(row);
    });
    sum.push({ player: pl.name, cls: r.cls, spec: r.spec, missing: miss.length, slots: miss.join(', '), stats: [headTxt, stext(missSt)].filter(Boolean).join(', '), gold: Math.round(missGold * 10) / 10, extra, subopt: slots.filter(x => x.player === pl.name && x.note).length });
  }
  S.D.flags = S.D.flags.filter(f => f.area !== 'gear').concat(gflags);
  S.gear = { slots, sum };
}
DRAW.gear = async () => {
  if (!S.gear) { await buildGear(); }
  const { slots, sum } = S.gear, Q = { 2: '#1eff00', 3: '#0070dd', 4: '#a335ee', 5: '#ff8000' };
  const rows = sorted('gs', sum.slice(), (a, b) => b.missing - a.missing || b.gold - a.gold || a.player.localeCompare(b.player));
  $('t_gearsum').innerHTML = head('gs', [['Spieler', 'player'], ['Spec', 'spec'], ['Fehlend', 'missing', 1], ['Slots', 'slots'], ['Fehlende Stats mit bestem Enchant', 'stats'], ['Kosten (Gold)', 'gold', 1], ['Suboptimal', 'subopt', 1]]) + '<tbody>' +
    rows.map(r => prow(r.player, 'click' + (S.gp === r.player ? ' sel' : ''), `data-gp="${esc(r.player)}" tabindex="0"`) + `<td>${esc(r.player)}${r.missing ? ex('bad', 'Fehlende Enchants: ' + r.slots) : ''}${r.subopt ? ex('sub', flags(r.player, 'gear').map(f => f.text).join('\n')) : ''}</td><td class="muted">${esc(r.spec)}</td>` +
      `<td class="n ${r.missing ? 'bad' : 'muted'}">${r.missing || '·'}</td><td class="muted">${esc(r.slots)}</td><td>${esc(r.stats)}</td><td class="n" ${r.extra ? 'title="Head: Libram und Materialien aus dem Auktionshaus eingerechnet. + = dazu kommen Materialien, die man selbst farmen muss."' : ''}>${r.gold ? fmt(r.gold) + (r.extra ? ' +' : '') : ''}</td><td class="n ${r.subopt ? '' : 'muted'}">${r.subopt || '·'}</td></tr>`).join('') + '</tbody>';
  $('gear_title').textContent = S.gp ? 'Alle Slots: ' + S.gp : 'Klick oben auf einen Spieler, um alle Slots zu sehen';
  $('t_gearslots').innerHTML = S.gp ? '<thead><tr><th class="nosort">Slot</th><th class="nosort">Item</th><th class="nosort">Enchant</th><th class="nosort">Bestes Enchant</th><th class="nosort">Stats</th><th class="n nosort">Kosten (Gold)</th><th class="nosort">Hinweis</th></tr></thead><tbody>' +
    slots.filter(x => x.player === S.gp).sort((a, b) => a.idx - b.idx).map(r => `<tr><td>${r.slot}</td><td><a href="https://www.wowhead.com/forever/item=${r.iid}" target="_blank" rel="noopener" style="color:${Q[r.q] || 'inherit'}">${esc(r.item)}</a></td>` +
      `<td>${r.missing ? (r.enchanter ? '<span class="bad">fehlt</span>' : '<span class="muted">—</span>') : esc(r.enchant)}</td><td class="${r.missing ? '' : 'muted'}">${esc(r.best)}</td><td class="muted">${esc(r.beststats)}</td>` +
      `<td class="n" ${r.extra ? `title="${esc(r.extra)}"` : ''}>${(r.missing || r.note) && r.bestgold ? fmt(r.bestgold) + (r.nobuy ? ' +' : '') : ''}</td>` +
      `<td>${r.missing && r.enchanter ? ex('bad', 'Enchant fehlt') + ' fehlt' + (r.nobuy ? ` <span class="muted" title="${esc(r.extra)}">· dazu selbst farmen: ${esc(r.nobuy)}</span>` : '') : r.note ? ex('sub', r.note) + ' <span class="muted">suboptimal</span>' : ''}</td></tr>`).join('') + '</tbody>' : '';
};

// ---------- page ----------
let tab = 'overview';
async function draw() {
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const s of document.querySelectorAll('main section')) s.hidden = s.id !== tab;
  const p = S.D.pulls.find(r => r.pull === S.pull);
  if (p) { const m = Math.floor(p.dur / 60), s = Math.round(p.dur % 60); $('pullinfo').textContent = (p.kind === 'night' ? 'Boss-Kampfzeit ' : 'Dauer ') + m + ':' + String(s).padStart(2, '0') + ' min · ' + p.deaths + ' Tode' + (p.boss ? ' · Haupt-Gegner: ' + p.boss : ''); }
  await DRAW[tab]();
  refreshTips();
}
function start() {
  const bp = S.D.pulls.filter(r => r.kind === 'boss');
  const zones = [...new Set(bp.map(r => r.zone).filter(Boolean))].join(', ');
  const nf = S.D.perf.filter(r => r.pull === NIGHT);
  $('summary').textContent = `${zones || 'Raid'}: ${bp.length} Boss-Pulls, ${bp.filter(r => r.kill).length} Kills, ${bp.filter(r => !r.kill).length} Wipes, ${bp.reduce((a, r) => a + r.deaths, 0)} Tode. Mit Flask auf allen Boss-Pulls: ${nf.filter(r => r.flaskpct === 100).length} von ${nf.length} Spielern.`;
  $('pullsel').innerHTML = S.D.pulls.map(r => `<option value="${r.pull}">${esc((r.kind === 'trash' ? 'Trash: ' : '') + r.label + (r.kind === 'night' ? '' : '  ·  ' + r.start))}</option>`).join('');
  $('start').hidden = true; $('app').hidden = false; $('savebar').hidden = !S.own; tab = 'overview'; S.pull = NIGHT; draw();
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-sort],[data-go],[data-cdp],[data-ccp],[data-death],[data-gp],[data-raid],.tab'); if (!t) return;
  if (t.dataset.raid) return openRaid(t.dataset.raid);
  if (t.classList.contains('tab')) { tab = t.dataset.tab; return draw(); }
  if (t.dataset.sort) { const n = t.dataset.sort, f = t.dataset.field, cur = S.sort[n]; S.sort[n] = { field: f, dir: cur && cur.field === f ? (cur.dir === 'desc' ? 'asc' : 'desc') : (t.dataset.num === '1' ? 'desc' : 'asc') }; return draw(); }
  if (t.dataset.go === 'deaths') { S.dp = t.dataset.dp; S.open.clear(); tab = 'deaths'; return draw(); }
  if (t.dataset.go === 'cc') { S.ccp = t.dataset.ccp; tab = 'cc'; return draw(); }
  if (t.dataset.cdp) { const on = S.cdp === t.dataset.cdp && S.cds === t.dataset.cds; S.cdp = on ? null : t.dataset.cdp; S.cds = on ? null : t.dataset.cds; return draw(); }
  if (t.dataset.ccp) { S.ccp = S.ccp === t.dataset.ccp ? null : t.dataset.ccp; return draw(); }
  if (t.dataset.death) { const k = t.dataset.death; S.open.has(k) ? S.open.delete(k) : S.open.add(k); return draw(); }
  if (t.dataset.gp) { S.gp = S.gp === t.dataset.gp ? null : t.dataset.gp; return draw(); }
});
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[tabindex],th[data-sort]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('change', (e) => {
  if (e.target.id === 'pullsel') { S.pull = e.target.value; S.open.clear(); draw(); }
  if (e.target.id === 'deathplayer') { S.dp = e.target.value; S.open.clear(); draw(); }
  if (e.target.dataset.av != null) { const o = avList(); if (e.target.value) o[e.target.dataset.av] = e.target.value; else delete o[e.target.dataset.av]; avSet(o); draw(); }
  if (e.target.id === 'file' && e.target.files[0]) run(e.target.files[0]);
  if (e.target.id === 'avfile' && e.target.files[0]) e.target.files[0].text().then(t => { try { avSet({ ...avList(), ...JSON.parse(t) }); draw(); } catch (err) { alert('Die Datei ist keine gültige Auswahl.'); } });
});
$('pick').onclick = () => $('file').click();
$('saveraid').onclick = saveRaid;
$('back').onclick = () => { $('app').hidden = true; $('start').hidden = false; };
listRaids();
$('avexport').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(avList(), null, 1)], { type: 'application/json' })); a.download = 'vermeidbar.json'; a.click(); };
$('avimport').onclick = () => $('avfile').click();
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) run(f); });
loadData().catch(() => { $('err').textContent = 'Die Daten der Seite konnten nicht geladen werden.'; $('err').hidden = false; });
