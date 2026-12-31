// app.js – the page: reads the log in a worker, then draws every tab. Tooltips and icons come from Wowhead.
'use strict';
const $ = (id) => document.getElementById(id);
const CLS = { WARRIOR: '#C69B6D', PALADIN: '#F48CBA', HUNTER: '#AAD372', ROGUE: '#FFF468', PRIEST: '#FFFFFF', SHAMAN: '#0070DD', MAGE: '#3FC7EB', WARLOCK: '#8788EE', DRUID: '#FF7C0A' };
const PRETTY_BACK = { 'Mana Potion': 'Restore Mana', 'Thistle Tea': 'Restore Energy', 'Limited Invulnerability Potion': 'Invulnerability',
  'Greater Stoneshield Potion': 'Greater Stoneshield', 'Mighty Rage Potion': 'Mighty Rage', 'Great Rage Potion': 'Great Rage' };
const NIGHT = 'night', KILLS = 'kills', WIPES = 'wipes', TRASH = 'trash';
const S = { D: null, pull: NIGHT, sort: {}, cdp: null, cds: null, ccp: null, dp: '', open: new Set(), gp: null, gear: null, data: {}, nav: 0 };
const fmt = (n) => (n == null || n === '') ? '' : Number(n).toLocaleString('de-DE');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fetchJson = (u) => fetch(u).then(r => r.json());
// always asks the server whether the file changed, but only downloads it again if it did
const freshJson = (u) => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u + ': ' + r.status); return r.json(); });

// ---------- loading ----------
async function loadData() {
  const [ench, pawn, cons, avoid, items, cast, talents, tips, harmless, ep, avoidFrom] = await Promise.all(['data/enchants.json', 'data/pawn.json', 'data/consumables.json', 'data/avoidable.json', 'data/itemids.json', 'data/casttimes.json', 'data/talents.json', 'data/tips.json', 'data/harmless.json', 'data/enchant-ep.json', 'data/avoidable-from.json'].map(fetchJson));
  S.data = { ench, pawn, cons, avoid, items, cast, talents, tips, harmless, ep, avoidFrom };
}
const tipCache = new Map();
async function wh(kind, id) {
  const k = kind + id; if (tipCache.has(k)) return tipCache.get(k);
  const p = fetch(`https://nether.wowhead.com/forever/tooltip/${kind}/${id}`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  tipCache.set(k, p); return p;
}
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

// a log with several raids or dungeons asks first which one to read
let scanW = null, loadW = null, runNo = 0;
// always the current parser.js: browsers may keep an old copy for a while even after Ctrl+F5, and that one does not know the newer messages
const parserUrl = () => fetch('parser.js', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.text(); }).then(t => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }))).catch(() => 'parser.js');
async function run(file) {
  if (scanW) scanW.terminate(); if (loadW) loadW.terminate(); scanW = loadW = null; $('parts').hidden = true; const no = ++runNo;
  $('err').hidden = true; $('progress').hidden = false; $('ptext').textContent = 'Lese Datei …'; $('bar').style.width = '0%';
  const url = await parserUrl(); if (no !== runNo) return; // another file was picked meanwhile
  const w = scanW = new Worker(url), whole = () => { w.terminate(); scanW = null; load(file); };
  w.onerror = whole;
  w.onmessage = (m) => { if (m.data.type !== 'parts') return whole(); const r = m.data.res; if (r.parts.length < 2) return whole(); w.terminate(); scanW = null; $('progress').hidden = true; showParts(file, r); };
  w.postMessage({ type: 'scan', file });
}
function showParts(file, r) {
  const day = (t) => { const [a, b] = t.split(' ')[0].split('/'); return `${b.padStart(2, '0')}.${a.padStart(2, '0')}.`; }, hm = (t) => t.split(' ')[1].slice(0, 5), P = r.parts;
  const best = P.reduce((a, b) => (b.raid - a.raid || b.kills + b.wipes - a.kills - a.wipes) > 0 ? b : a), n = (k, one, many) => k ? `${k} ${k === 1 ? one : many}` : '';
  $('parts').innerHTML = `<p>In diesem Log steckt mehr als ein Raid oder Dungeon. Was soll ausgewertet werden?</p><div class="plist">${P.map((p, i) => `<button class="btn part${p === best ? ' best' : ''}" data-part="${i}"><b>${esc(p.name)}</b><span>${p.bosses ? (p.raid ? 'Raid' : 'Dungeon') + ' · ' : ''}${day(p.t0)} ${hm(p.t0)}–${hm(p.t1)}</span><span>${p.bosses ? [n(p.bosses, 'Boss', 'Bosse'), n(p.kills, 'Kill', 'Kills'), n(p.wipes, 'Wipe', 'Wipes')].filter(Boolean).join(' · ') : 'keine Bosse'}</span></button>`).join('')}</div><p class="muted">Beim Einreichen für die Gilde wird nur der gewählte Teil verschickt. <button class="link" data-part="all">Alles zusammen auswerten</button></p>`;
  $('parts').hidden = false;
  $('parts').onclick = (e) => { const b = e.target.closest('[data-part]'); if (!b) return; load(b.dataset.part === 'all' ? file : cutPart(file, r.head, P[+b.dataset.part])); };
}
// the part as a file of its own; the name keeps the time stamp of the log and says which part it is
function cutPart(file, head, p) {
  const same = [p.name, p.t0.replace(/\D+/g, '').slice(8, 12)].join('-').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return new File([`${p.t0}  COMBAT_LOG_VERSION,${head}\r\n`, ...p.cut.map(([a, b]) => file.slice(a, b))], file.name.replace(/(\.[a-z]+)?$/i, `-${same}$1`), { type: 'text/plain' });
}
async function load(file) {
  if (loadW) loadW.terminate(); loadW = null; const no = ++runNo;
  S.file = file; S.wcl = null;
  $('err').hidden = true; $('progress').hidden = false;
  const url = await parserUrl(); if (no !== runNo) return;
  const w = loadW = new Worker(url);
  const status = (t, p) => { $('ptext').textContent = t; $('bar').style.width = Math.round(100 * p) + '%'; };
  w.onmessage = async (m) => {
    const d = m.data;
    if (d.type === 'status') status(d.text, d.p);
    else if (d.type === 'error') { $('err').textContent = 'Fehler beim Lesen: ' + d.text; $('err').hidden = false; $('progress').hidden = true; }
    else if (d.type === 'needTrinkets') {
      status('Lade Trinket-Daten von Wowhead …', 1);
      const tips = await pool(d.itemIds, 8, (id) => wh('item', id));
      w.postMessage({ type: 'trinkets', items: d.itemIds.map((id, i) => [id, tips[i].tooltip || '']) });
    } else if (d.type === 'done') { w.terminate(); S.D = d.out; S.D.meta = { file: file.name, built: new Date().toISOString() }; S.own = true; S.nav++; $('raidlist').classList.remove('busy'); $('submitbtn').hidden = false; $('progress').hidden = true; start(); }
  };
  w.postMessage({ type: 'file', file, cons: { ...S.data.cons, castTimes: S.data.cast, avoid: avList(''), talents: S.data.talents } });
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
    let ros = {}; try { ros = await fetchJson('raids/roster.json'); } catch (e) { /* no roster: plain list */ }
    // hover: who was there, by role, in class colours
    const rosTip = (n) => { const l = ros[n]; if (!l || !l.length) return '';
      const ord = { Tank: 0, Healer: 1, DPS: 2 }, ps = [...l].sort((a, b) => (ord[a[2]] ?? 3) - (ord[b[2]] ?? 3) || a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
      return `<span class="tip"><b>${esc(label(n))}</b> <span class="muted">· ${ps.length} Spieler</span><span class="rgrid">${ps.map(([pl, c, ro]) => `<span style="color:${CLS[c] || 'inherit'}">${ROLE_IMG[ro] ? `<img src="${ROLE_IMG[ro]}" alt="">` : ''}${esc(pl)}</span>`).join('')}</span></span>`; };
    $('raidlist').innerHTML = raids.length ? raids.map(n => { const tp = rosTip(n); return `<li><button class="link${tp ? ' hastip' : ''}" data-raid="${esc(n)}">${esc(label(n))}${tp}</button></li>`; }).join('') : '<li class="muted">Noch keine Raids gespeichert.</li>';
  } catch (e) { $('raidlist').innerHTML = '<li class="muted">Die Raid-Liste konnte gerade nicht geladen werden.</li>'; }
}
async function openRaid(name, st) {
  if (!st) S.fromUrl = false;
  const nav = ++S.nav; // going somewhere else while this loads cancels it
  $('err').hidden = true; $('raidlist').classList.add('busy');
  try {
    const [D, wcl, main] = await Promise.all([freshJson('raids/' + encodeURIComponent(name)), freshJson('data/wcl/' + encodeURIComponent(name)).catch(() => null),
      S.main || freshJson('data/mainspells.json').catch(() => ({})), S.ready]);
    if (nav !== S.nav) return;
    $('submitbtn').hidden = true; S.file = null;
    S.D = D; S.wcl = wcl; S.main = main; S.own = false; S.raid = name; start(st);
  } catch (e) { if (nav !== S.nav) return; console.error(e); showStart(); $('err').textContent = 'Der Raid konnte nicht geladen werden.'; $('err').hidden = false; }
  finally { if (nav === S.nav) $('raidlist').classList.remove('busy'); }
}
// the top logs are big and only needed for the grade of a single player, so they load on first use
function loadTop() {
  if (!S.topP) S.topP = freshJson('data/wcl-top.json').catch(() => ({})).then(t => { S.top = t; if (S.D && !$('app').hidden) draw(); });
}
function saveRaid() {
  const bp = S.D.pulls.filter(r => r.kind === 'boss'); const zone = [...new Set(bp.map(r => r.zone).filter(Boolean))][0] || 'Raid';
  const m = (S.D.meta.file || '').match(/WoWCombatLog-(\d\d)(\d\d)(\d\d)/); const date = m ? `20${m[3]}-${m[1]}-${m[2]}` : new Date().toISOString().slice(0, 10);
  const name = `raid-${date}-${zone.replace(/[^A-Za-z0-9]+/g, '-')}.json`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(aggStrip(S.D))], { type: 'application/json' })); a.download = name; a.click();
}

// ---------- helpers ----------
function idOf(name) {
  const n = String(name || '').replace(/ \(\d+\)$/, '');
  return S.D.nameId[n] || S.D.nameId[PRETTY_BACK[n]] || null;
}
function link(name, kind = 'spell', id = null) {
  const n = String(name || ''); let i = id || (kind === 'spell' ? idOf(n) : null);
  // consumable buffs link to the item, so the icon is the item's and not the buff's
  if (kind === 'spell' && !id) { const base = n.replace(/ \(\d+\)$/, ''), c = i && S.data.cons && S.data.cons.cons[i], iid = itemIdOf(base) || (c && itemIdOf(c[0][0]));
    if (iid) { kind = 'item'; i = iid; } }
  if (!i) return `<span class="it">${esc(n)}</span>`;
  return `<a class="it" href="https://www.wowhead.com/forever/${kind}=${i}" target="_blank" rel="noopener">${esc(n)}</a>`;
}
const links = (txt) => String(txt || '').split(', ').filter(Boolean).map(p => link(p)).join(' ');
function clsOf(player) { const r = S.D.perf.find(x => x.player === player); return r ? CLS[r.cls] : null; }
function clsKey(player) { const r = S.D.perf.find(x => x.player === player); return r ? r.cls : null; }
function prow(player, cls = '', extra = '') { const c = clsOf(player), k = clsKey(player);
  return `<tr class="prow ${cls}${player === S.hl ? ' hl' : ''}" data-hl="${esc(player)}" ${c ? `style="--cls:${c};--clsimg:url(https://wow.zamimg.com/images/wow/icons/small/classicon_${k.toLowerCase()}.jpg)"` : ''} ${extra}>`; }
const inPull = (r) => r.pull === S.pull;
function bossIds() { return new Set(S.D.pulls.filter(r => r.kind === 'boss').map(r => r.pull)); }
// whole night or "kills only" selected; selBoss = the boss pulls of that selection
const allSel = () => S.pull === NIGHT || S.pull === KILLS || S.pull === WIPES || S.pull === TRASH || !!aggParse(S.pull);
function selBoss() { const a = aggParse(S.pull); if (a) return new Set(aggPulls(S.D, a.enc, a.mode).map(r => r.pull));
  if (S.pull === TRASH) return new Set(S.D.pulls.filter(r => r.kind === 'trash').map(r => r.pull)); return new Set(S.D.pulls.filter(r => r.kind === 'boss' && (S.pull === KILLS ? r.kill : S.pull === WIPES ? !r.kill : true)).map(r => r.pull)); }
// the encounter that is selected (one try or several), '' for the whole night, TRASH for trash
function selEnc() { const a = aggParse(S.pull); if (a) return a.enc; const p = S.D.pulls.find(r => r.pull === S.pull); return S.pull === TRASH || (p && p.kind === 'trash') ? TRASH : p && p.kind === 'boss' ? aggEnc(p) : ''; }
function selMode() { const a = aggParse(S.pull); if (a) return a.mode; if (S.pull === KILLS || S.pull === WIPES) return S.pull === KILLS ? 'k' : 'w'; const p = S.D.pulls.find(r => r.pull === S.pull);
  if (!p || p.kind !== 'boss') return 'a'; const m = p.kill ? 'k' : 'w'; return aggPulls(S.D, aggEnc(p), m).length === 1 ? m : ''; }
// pull id for boss + result; a single try is that pull itself, an empty choice falls back to all tries
function pickPull(enc, mode) {
  const has = (id) => S.D.pulls.some(p => p.pull === id); if (enc === TRASH) return TRASH;
  if (!enc) return mode === 'k' && has(KILLS) ? KILLS : mode === 'w' && has(WIPES) ? WIPES : NIGHT;
  const all = aggPulls(S.D, enc, 'a'), l = aggPulls(S.D, enc, mode), use = l.length ? l : all; if (use.length === 1) return use[0].pull;
  const id = `@${enc}~${use.length === all.length ? 'a' : mode}`; aggAdd(S.D, id); return id;
}
// phone: the rows scroll sideways, so bring the selected button into view
function showSel() { for (const q of ['#p_boss [aria-pressed=true]', '#p_try [aria-pressed=true]', '.tab[aria-selected=true]']) { const b = document.querySelector(q), row = b && b.closest('.opts,.tabs'); if (row && row.scrollWidth > row.clientWidth) { const x = b.getBoundingClientRect(), y = row.getBoundingClientRect(); if (x.left < y.left || x.right > y.right) row.scrollLeft += x.left - y.left - 40; } } }
function setPull(id) { S.pull = id; S.open.clear(); drawPulls(); draw(); }
// the one selection for all tabs: boss, then result, then single tries
function drawPulls() {
  const bp = S.D.pulls.filter(p => p.kind === 'boss'), encs = [...new Set(bp.map(aggEnc))], enc = selEnc(), mode = selMode(), trash = S.D.pulls.filter(p => p.kind === 'trash' && !p.agg), sel = allSel() ? selBoss() : new Set([S.pull]);
  const tag = (l) => { const k = l.filter(p => p.kill).length, w = l.length - k; return (k ? ' <span class="ok" title="Kill">✓</span>' : '') + (w ? ` <span class="bad" title="${w} Wipe${w > 1 ? 's' : ''}">${w} ✗</span>` : ''); };
  const b = (at, on, h, cl = '') => `<button class="opt${cl}" ${at} aria-pressed="${!!on}">${h}</button>`;
  $('p_boss').innerHTML = b('data-pboss=""', !enc, 'Alle Bosse') + encs.map(e => b(`data-pboss="${esc(e)}"`, e === enc, esc(e) + tag(bp.filter(p => aggEnc(p) === e)))).join('') + (S.D.pulls.some(p => p.pull === TRASH) ? b(`data-pboss="${TRASH}"`, enc === TRASH, 'Trash') : '');
  const l = enc === TRASH ? [] : enc ? bp.filter(p => aggEnc(p) === enc) : bp, k = l.filter(p => p.kill).length, w = l.length - k;
  $('p_mode').innerHTML = k && w ? [['a', `Alle Versuche ${l.length}`], ['k', `${k === 1 ? 'Kill' : 'Kills'} ${k}`], ['w', `${w === 1 ? 'Wipe' : 'Wipes'} ${w}`]].map(([m, t]) => b(`data-pmode="${m}"`, m === mode, t)).join('') : `<span class="muted">${enc === TRASH ? `${trash.length} Trash-Kämpfe` : k ? `${k} ${k === 1 ? 'Kill' : 'Kills'}, keine Wipes` : `${w} ${w === 1 ? 'Wipe' : 'Wipes'}, kein Kill`}</span>`;
  $('p_tryrow').hidden = !enc;
  $('p_try').innerHTML = enc === TRASH ? `<select id="trashsel" aria-label="Trash-Kampf"><option value="${TRASH}">Alle Trash-Kämpfe</option>${trash.map(p => `<option value="${p.pull}"${p.pull === S.pull ? ' selected' : ''}>${esc(p.label)} · ${esc(p.start)}</option>`).join('')}</select>`
    : enc ? l.map(p => { const hp = p.bossHp; return `<button class="try ${p.kill ? 'k' : 'w'}${sel.has(p.pull) ? ' in' : ''}" data-ptry="${p.pull}" aria-pressed="${S.pull === p.pull}" title="${esc(`${p.label} · ${p.start}`)}"><b>${p.kill ? 'Kill' : hp != null ? fmt(hp) + ' % HP' : 'Wipe'}</b><small>#${tryNo(p)} · ${mmss(p.dur)}</small><i style="width:${p.kill ? 100 : hp != null ? Math.max(3, 100 - hp) : 0}%"></i></button>`; }).join('') : '';
}
document.addEventListener('click', (e) => { const t = e.target.closest('[data-pboss],[data-pmode],[data-ptry]'); if (!t) return;
  if (t.dataset.ptry) { if (t.dataset.ptry === S.pull) setPull(pickPull(selEnc(), 'a')); else setPull(t.dataset.ptry); } // a second click takes the single try back
  else if (t.dataset.pmode) { S.pmode = t.dataset.pmode; setPull(pickPull(selEnc(), S.pmode)); }
  else setPull(pickPull(t.dataset.pboss, S.pmode || 'k')); });
const inPullEv = (r) => allSel() ? selBoss().has(r.pull) : r.pull === S.pull;
const pullLabel = (id) => (S.D.pulls.find(r => r.pull === id) || {}).label || id;
function flags(player, area) { return S.D.flags.filter(f => f.player === player && f.area === area); }
const ftxt = (f) => f.text + (f.list && f.list.length ? `\n${f.listLabel || ''}:\n` + f.list.map(x => '• ' + x).join('\n') : '');
const flagMark = (l) => l.length ? `<span class="flag">⚠<span class="tip">${esc(l.map(ftxt).join('\n'))}</span></span>` : '';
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
// class cooldowns in the Potions & Cooldowns table: offensive, defensive, utility (everything else counts as offensive)
const CD_CAT = Object.fromEntries([
  ...['Shield Wall', 'Last Stand', "Templar's Bulwark", 'Divine Shield', 'Divine Protection', 'Ice Block', 'Evasion', 'Frenzied Regeneration', 'Retaliation'].map(x => [x, 'CdDef']),
  ...['Innervate', 'Mana Tide Totem', 'Evocation', 'Blessing of Protection', 'Rebirth', 'Power Infusion', 'Divine Favor', "Nature's Swiftness", 'Inner Focus', 'Tranquility',
    'Death Coil', 'Lay on Hands', 'Insight', 'Reincarnation'].map(x => [x, 'CdUtil'])]);
function cost(player, grp) { return S.D.costs.find(x => x.pull === S.pull && x.player === player && x.grp === grp) || { gold: 0, detail: '' }; }
const goldCell = (c, cls = '') => c.gold ? `<td class="n gold ${cls}" title="${esc(c.detail.split(' · ').join('\n'))}"><span class="coin"></span>${fmt(Math.round(c.gold))} g</td>` : `<td class="n muted ${cls}">·</td>`;
const sec = (t) => t < 0 ? `<span class="pre">Pre-Pull ${fmt(t)} s</span>` : fmt(t);
function markSorted() {
  for (const tb of document.querySelectorAll('main section:not([hidden]) table')) {
    if (tb.id === 't_cd' || !tb.tHead) continue; const hr = tb.tHead.rows[tb.tHead.rows.length - 1]; const idx = [...hr.cells].findIndex(c => c.classList.contains('sorted')); if (idx < 0) continue;
    for (const r of tb.tBodies[0] ? tb.tBodies[0].rows : []) if (r.cells.length === hr.cells.length) r.cells[idx].classList.add('sorted');
  }
}
function refreshTips() { try { window.$WowheadPower && window.$WowheadPower.refreshLinks(); } catch (e) { /* tooltips are optional */ } }

// big icon above the name for column heads; hover shows the Wowhead tooltip, a click sorts
const ICONS = new Map(); let iconWait = null;
function consId(name) { if (!S.consRev) { S.consRev = new Map(); for (const [sid, l] of Object.entries(S.data.cons.cons)) for (const [n] of l) if (!S.consRev.has(n)) S.consRev.set(n, sid); } return S.consRev.get(name); }
const ELIX_ITEM = { 'R.O.I.D.S.': 8410, 'Lung Juice Cocktail': 8411, 'Ground Scorpok Assay': 8412, 'Cerebral Cortex Compound': 8423, 'Gizzard Gum': 8424, 'Dragonbreath Chili': 12217, 'Holy Power': 21546, 'Luffa': 19141, 'Demonic Rune': 12662, 'Juju Power': 12451, 'Juju Might': 12460, 'Juju Flurry': 12450, 'Juju Ember': 12455, 'Juju Chill': 12457, 'Juju Escape': 12459, 'Juju Guile': 12458 };
const ICON_ITEM = { 'Mana Potion': 13444, 'Healing Potion': 13446, 'Thistle Tea': 7676, 'Major Healthstone': 9421, 'Whipper Root Tuber': 11951, "Night Dragon's Breath": 11952 };
// consumables and other items: item icon and item page (the spell would show the buff icon)
const itemIdOf = (name) => ICON_ITEM[name] || ELIX_ITEM[name] || (S.data.items || {})[name] || (S.D && S.D.trinketItems || {})[name] || null;
// school elixir column: the icons of every school the players in this table need, side by side
function schoolHead(ps) { const ks = []; for (const o of ps) { const r = S.D.perf.find(x => x.pull === NIGHT && x.player === o.player); for (const k of [...((r && specSchools(r)) || []), ...((r && SPEC_SCHOOLS_OPT[r.cls + ' ' + r.spec]) || [])]) if (!ks.includes(k)) ks.push(k); }
  const order = ['shadow', 'fire', 'frost', 'nature']; ks.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (!ks.length) return iconHead(ELIX.school.best, ELIX.school.name);
  return `<span class="hlink"><span class="hmulti">${ks.map(k => iconHead(SCHOOL_ELIX[k].ok[SCHOOL_ELIX[k].ok.length - 1]).replace(/<span class="hname">.*?<\/span>/, '')).join('')}</span><span class="hname">${esc(ELIX.school.name)}</span></span>`; }
function iconHead(name, label, opt) {
  const iid = itemIdOf(name), id = iid || idOf(name) || consId(name), kind = iid ? 'item' : 'spell', key = id ? kind + id : null;
  if (key && !ICONS.has(key)) { ICONS.set(key, null);
    wh(kind, id).then(d => { ICONS.set(key, d.icon || ''); clearTimeout(iconWait); iconWait = setTimeout(draw, 150); }); }
  const ic = key && ICONS.get(key);
  const img = ic ? `<img class="hico" src="https://wow.zamimg.com/images/wow/icons/large/${ic}.jpg" alt="">` : '<span class="hico ph"></span>';
  const pic = id ? `<a class="hpic" href="https://www.wowhead.com/forever/${kind}=${id}" data-wh-icon-added="true" data-wh-rename-link="false">${img}</a>` : img;
  return `<span class="hlink">${pic}<span class="hname">${esc(label || name)}${opt === true ? '<span class="opth">(optional)</span>' : ''}</span></span>`;
}
// small icon only, for one-line table rows: the name is in the Wowhead tooltip (or in ours when there is no page for it)
function icoOnly(name) {
  if (/^Well Fed/.test(name)) return `<span class="ico1" data-tip="${esc(name)}"><img src="https://wow.zamimg.com/images/wow/icons/medium/spell_misc_food.jpg" alt="${esc(name)}"></span>`;
  const iid = itemIdOf(name), sid = iid ? null : idOf(name), c = sid && S.data.cons.cons[sid], ii = iid || (c && itemIdOf(c[0][0])), id = ii || sid, kind = ii ? 'item' : 'spell', key = id ? kind + id : null;
  if (!key) return `<span class="it">${esc(name)}</span>`;
  if (!ICONS.has(key)) { ICONS.set(key, null); wh(kind, id).then(d => { ICONS.set(key, d.icon || ''); clearTimeout(iconWait); iconWait = setTimeout(draw, 150); }); }
  const ic = ICONS.get(key); if (ic === '') return link(name);
  return `<a class="ico1" href="https://www.wowhead.com/forever/${kind}=${id}" target="_blank" rel="noopener" data-wh-icon-added="true" data-wh-rename-link="false">${ic ? `<img src="https://wow.zamimg.com/images/wow/icons/medium/${ic}.jpg" alt="${esc(name)}">` : '<span class="ph"></span>'}</a>`;
}
// ---------- tabs ----------
const DRAW = {};
const AREAS = [['cons', 'Consumables'], ['elix', 'Elixiere'], ['cd', 'Potions & CDs'], ['gear', 'Gear'], ['cc', 'Interrupts'], ['dmg', 'Schaden'], ['target', 'Falsches Ziel'], ['death', 'Tode'], ['act', 'Activity'], ['tank', 'Tanking'], ['debuff', 'Buffs & Debuffs'], ['heal', 'Heilung']];
const AREA_GO = { cons: 'consumables', elix: 'consumables', cd: 'cooldowns', gear: 'gear', cc: 'cc', dmg: 'damage', target: 'dd', death: 'deaths', act: 'overview', tank: 'debuffs', debuff: 'debuffs', heal: 'healers' };
const median = (l) => { const s = [...l].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
// remarks compared with the rest of the raid, over all boss pulls of the night
// good sundering: 15 s with one player who can sunder, 1.5 s less for each further one, at least 9 s (rogues count once Expose Armor applies Sundered Armor)
function sunderLimit(pull) { const rog = S.D.debuffs.some(r => r.debuff === 'Sundered Armor'), n = S.D.perf.filter(r => r.pull === pull && (r.cls === 'WARRIOR' || (rog && r.cls === 'ROGUE'))).length;
  return Math.max(9, 15 - 1.5 * Math.max(0, n - 1)); }
// Sunder Armor of one warrior: how often he used it and on how many boss pulls (from 20 s on) he was there
const SUNDER_DAY = '2026-12-28', sunderNew = () => { const d = raidDay(); return !d || d >= SUNDER_DAY; };
function sunderUse(player, ids = bossIds()) {
  const long = new Set(S.D.pulls.filter(p => ids.has(p.pull) && p.kind === 'boss' && p.dur >= 20 && p.act !== 0).map(p => p.pull)), pulls = S.D.perf.filter(x => x.player === player && long.has(x.pull)).length; let cast = 0, hit = 0;
  for (const x of S.D.casts || []) if (x.player === player && ids.has(x.pull)) for (const [n, c] of x.c || []) if (n === 'Sunder Armor') cast += c;
  for (const x of S.D.debuffs) if (ids.has(x.pull) && x.debuff === 'Sunder Armor') for (const [p, c] of x.by || []) if (p === player) hit += c;
  return { n: Math.max(cast, hit), pulls };
}
// Sunder Armor over the whole raid, trash included (raids saved before Dec 30 only have what was put on the main enemy of each trash pull).
// Measured against the other warriors of the same role, else against all others, per boss pull he was there; an outlier has less than a quarter of their average.
// Alone in the raid: at least once per boss pull
const SUNDER_SHARE = 0.25, SUNDER_SHARE_OTHER = 0.1; // a tank presses it far more often than a DPS, so across roles only a tenth
function sunderNight() {
  const hasT = S.D.pulls.some(p => p.kind === 'trash'), T = !hasT ? null : S.D.sunderTrash || S.D.debuffs.filter(x => x.pull === 'trash' && x.debuff === 'Sunder Armor').flatMap(x => (x.by || []).map(([player, n]) => ({ player, n }))), l = S.D.perf.filter(r => r.pull === NIGHT && r.cls === 'WARRIOR').map(r => { const u = sunderUse(r.player), trash = T ? T.filter(x => x.player === r.player).reduce((a, x) => a + x.n, 0) : null; return { p: r.player, role: r.role, boss: u.n, trash, n: u.n + (trash || 0), pulls: u.pulls }; }).filter(x => x.pulls);
  for (const x of l) { const o = l.filter(y => y !== x), same = o.filter(y => y.role === x.role), sr = same.some(y => y.n), ref = sr ? same : o; x.rate = x.n / x.pulls;
    x.ref = ref.length ? ref.reduce((a, y) => a + y.n / y.pulls, 0) / ref.length : 0; x.share = x.ref ? x.rate / x.ref : null; x.slack = x.ref ? x.share < (sr ? SUNDER_SHARE : SUNDER_SHARE_OTHER) : x.n < x.pulls; }
  return l.sort((a, b) => b.n - a.n);
}
const sunderSlacker = (player) => sunderNew() && (S.D.casts || []).length > 0 && sunderNight().find(x => x.p === player && x.slack);
function playFlags() {
  const out = [], bp = bossIds(), night = S.D.perf.filter(r => r.pull === NIGHT);
  // interrupts and stuns: only classes that have them (no ferals)
  const able = night.filter(r => ['WARRIOR', 'ROGUE', 'MAGE', 'SHAMAN', 'PALADIN'].includes(r.cls) || (r.cls === 'HUNTER' && r.spec === 'Beast Mastery'));
  const cc = new Map(able.filter(r => r.role !== 'Healer').map(r => [r.player, 0])); for (const c of S.D.cc) if (bp.has(c.pull)) { if (cc.has(c.player)) cc.set(c.player, cc.get(c.player) + 1); for (const [pl] of c.late || []) if (cc.has(pl)) cc.set(pl, cc.get(pl) + 1); }
  // healers are left out; threshold: a quarter of the best value, at least 2
  const best = [...cc].sort((x, y) => y[1] - x[1])[0], thr = best ? Math.max(2, best[1] * 0.25) : 0;
  if (best && best[1] >= 6) for (const [p, n] of cc) if (n <= thr) out.push({ player: p, area: 'cc', sub: n > 0, text: `${n ? 'Wenig' : 'Keine'} Interrupts/Stuns auf Boss-Pulls: ${n} (am meisten: ${best[0]} mit ${best[1]})` });
  // avoidable damage and total damage taken, compared within tanks / everyone else
  const av = avList(), bpAv = bossIds(), avd = new Map(night.map(r => [r.player, 0])), everTank = (p) => [...bpAv].some(id => tankIn(S.D, p, id));
  for (const t of S.D.taken) { if (!bpAv.has(t.pull) || !avd.has(t.player)) continue; avd.set(t.player, avd.get(t.player) + avRow(t, av)); }
  const nt = night.filter(r => r.role !== 'Tank'), ma = median(nt.map(r => avd.get(r.player)));
  for (const r of nt) { const v = avd.get(r.player); if (ma > 0 && v >= ma * 1.6 && v - ma >= 15000) out.push({ player: r.player, area: 'dmg', sub: v < ma * 2.2, text: `Viel vermeidbarer Schaden: ${fmt(v)} (Median ${fmt(Math.round(ma))})` }); }
  const mt = median(nt.map(r => r.taken));
  for (const r of nt) if (mt > 0 && r.taken >= mt * 1.4 && !everTank(r.player)) out.push({ player: r.player, area: 'dmg', sub: true, text: `Viel Schaden genommen: ${fmt(r.taken)} (Median ohne Tanks ${fmt(Math.round(mt))})` });
  // damage aimed at a shielded boss: pulls with at least 2000 and 10 % of the player's damage in that phase
  { const wp = S.D.pulls.filter(p => p.kind === 'boss' && p.shield), m = new Map(); for (const x of S.D.waste || []) if (wasteBad(x)) { const p = wp.find(y => y.pull === x.pull); if (!p) continue; const k = x.player + '|' + aggEnc(p), o = m.get(k) || { player: x.player, enc: aggEnc(p), n: 0, w: 0, list: [] }; o.n++; o.w += x.w; o.list.push(`#${tryNo(p)} (${p.kill ? 'Kill' : 'Wipe'}): ${fmt(x.w)} Schaden, ${Math.round(100 * x.w / (x.w + x.a))} % in der Phase`); m.set(k, o); }
    for (const o of m.values()) out.push({ player: o.player, area: 'target', sub: o.n < 2, text: `${fmt(o.w)} Schaden auf ${o.enc.split(' ')[0]} verschwendet, während der ${SHIELD_ADD[o.enc] || 'Add'} lebte`, list: o.list, listLabel: 'Pulls' }); }
  // friendly fire caused
  const ffd = new Map(); for (const r of (S.D.ff || [])) if (r.pull === NIGHT) ffd.set(r.culprit, (ffd.get(r.culprit) || 0) + r.amount);
  const mf = median([...ffd.values()]);
  for (const [p, v] of ffd) if (v >= 5000 && v >= mf * 2) out.push({ player: p, area: 'dmg', sub: true, text: `Viel Friendly Fire verursacht: ${fmt(v)} (Median der Verursacher ${fmt(Math.round(mf))})` });
  // early deaths on wipes: among the first three
  const wipes = S.D.pulls.filter(p => p.kind === 'boss' && !p.kill), early = new Map();
  for (const p of wipes) for (const d of S.D.deaths.filter(x => x.pull === p.pull).sort((x, y) => x.t - y.t).slice(0, 3)) early.set(d.player, (early.get(d.player) || 0) + 1);
  const et = Math.max(3, Math.ceil(wipes.length * 0.25));
  for (const [p, n] of early) if (n >= et) out.push({ player: p, area: 'death', sub: n < et * 1.5, text: `Oft früh gestorben: ${n} von ${wipes.length} Wipes unter den ersten 3 Toten` });
  // activity: compared with the same role
  for (const role of ['DPS', 'Healer']) { const l = night.filter(r => r.role === role), m = median(l.map(r => r.act));
    for (const r of l) if (r.act <= m - 15) out.push({ player: r.player, area: 'act', sub: r.act > m - 25, text: `Niedrige Activity: ${r.act} % (Median ${role === 'DPS' ? 'DPS' : 'Heiler'} ${Math.round(m)} %)` }); }
  // Sunder Armor is a group effort: if it regularly takes longer than 10 s to 5 stacks, or the 5 stacks are up less than 85 %,
  // every warrior gets a small note (rogues too once Expose Armor applies "Sundered Armor")
  const sp = S.D.pulls.filter(p => p.kind === 'boss' && p.act !== 0 && p.dur >= 20), sundRows = sp.map(p => S.D.debuffs.find(x => x.pull === p.pull && (x.debuff === 'Sunder Armor' || x.debuff === 'Sundered Armor'))).filter(Boolean);
  if (sundRows.length) {
    const slowL = sundRows.filter(r => r.five == null || r.five > sunderLimit(r.pull)), night5 = Math.max(0, ...S.D.debuffs.filter(r => r.pull === NIGHT && (r.debuff === 'Sunder Armor' || r.debuff === 'Sundered Armor')).map(r => r.full ?? 0));
    const rogues = S.D.debuffs.some(r => r.debuff === 'Sundered Armor'), cls = rogues ? ['WARRIOR', 'ROGUE'] : ['WARRIOR'], who = night.filter(r => cls.includes(r.cls)).map(r => r.player);
    const parts = []; if (slowL.length * 3 >= sundRows.length) parts.push(`auf ${slowL.length} von ${sundRows.length} Boss-Pulls langsamer als erlaubt bis 5 Stacks (Grenze je nach Anzahl Warrior 9–15 s)`); if (night5 < lim('debHint')[0]) parts.push(`5 Stacks nur ${night5} % der Zeit`);
    const slack = new Map(sunderNew() && (S.D.casts || []).length ? sunderNight().filter(x => x.slack).map(x => [x.p, x]) : []);
    for (const [p, u] of slack) out.push({ player: p, area: 'debuff', item: 'Sunder Armor', text: `Sunder Armor ${u.n ? `nur ${u.n}×` : 'kein einziges Mal'} benutzt ${u.trash == null ? `auf ${u.pulls} Boss-Pulls` : 'im ganzen Raid'}${u.ref ? ` (andere Warrior im Schnitt ${fmt(Math.round(u.ref * u.pulls))}×)` : ' (mindestens 1× pro Boss-Pull)'}` });
    if (parts.length) for (const p of who) if (!slack.has(p)) out.push({ player: p, area: 'debuff', sub: true, text: `Sunder Armor (Gruppenaufgabe): ${parts.join(', ')}` });
  }
  // required debuffs below 85 % uptime: on the main debuffer of the night (groups count together)
  const REQ = [['Curse of the Elements', ['Curse of the Elements']], ['Minor Armor Reduction (Faerie Fire / Curse of Recklessness)', ['Minor Armor Reduction']], ["Hunter's Mark", ["Hunter's Mark"]],
    ['Demoralizing Shout / Roar', ['Demoralizing Shout / Roar']], ['Thunder Clap', ['Thunder Clap']], ['Judgement of Wisdom', ['Judgement of Wisdom']], ['Judgement of Light', ['Judgement of Light']], ['Judgement of the Crusader', ['Judgement of the Crusader']],
    ['Insect Swarm', ['Insect Swarm']]];
  const [dg, dy] = lim('debHint'), [bg, by0] = lim('buff');
  for (const [lab, names, five] of REQ) {
    const rows = S.D.debuffs.filter(r => r.pull === NIGHT && names.includes(r.debuff)); if (!rows.length) continue;
    const up = Math.max(...rows.map(r => five ? (r.full ?? 0) : r.up)); if (up >= dg) continue;
    const by = new Map(); for (const r of rows) for (const [p, c] of r.by || []) by.set(p, (by.get(p) || 0) + c);
    const main = [...by].sort((x, y) => y[1] - x[1])[0]; if (!main) continue;
    out.push({ player: main[0], area: 'debuff', sub: up >= dy, text: `${lab}: nur ${up} % Uptime auf Bossen (Haupt-Debuffer, Ziel ${dg} %)` });
  }
  // raid buffs below 85 % uptime: on the main buffer of the night
  for (const r of (S.D.buffs || []).filter(x => x.pull === NIGHT)) { if (r.up >= bg || !r.by || !r.by[0]) continue;
    out.push({ player: r.by[0][0], area: 'debuff', sub: r.up >= by0, text: `${r.buff}: nur ${r.up} % Uptime im Raid (Haupt-Buffer, Ziel ${bg} %)` }); }
  // overheal per healing spell, limit by kind of spell (at least 10 heals, shields not counted)
  const OH_HOT = ['Rejuvenation', 'Renew', 'Regrowth', 'Riptide', 'Chain Heal', 'Prayer of Healing', 'Tranquility', 'Lifebloom', 'Circle of Healing'];
  const OH_BIG = ['Greater Heal', 'Heal', 'Holy Light', 'Healing Wave', 'Healing Touch'], OH_FAST = ['Flash Heal', 'Flash of Light', 'Lesser Healing Wave', 'Holy Shock'];
  for (const h of (S.D.heal || []).filter(x => x.pull === NIGHT)) for (const [sp, eff, over, abs, hits] of h.spells || []) {
    if (hits < 10 || eff + over <= 0 || !(OH_BIG.includes(sp) || OH_FAST.includes(sp) || OH_HOT.includes(sp))) continue; // only spells the healer casts, no procs
    const lim = OH_BIG.includes(sp) ? 40 : OH_FAST.includes(sp) ? 50 : 65, pct = Math.round(100 * over / (eff + over));
    if (pct >= lim) out.push({ player: h.player, area: 'heal', sub: pct < lim + 10, text: `Viel Overheal bei ${sp}: ${pct} % (Grenze für diese Art Spell ${lim} %)` });
  }
  return out;
}
function allFlags(player) { if (!S.elixFl) S.elixFl = elixirFlags(); if (!S.playFl) S.playFl = playFlags(); return [...S.D.flags.filter(f => f.player === player && f.area !== 'cons'), ...consFlags(player), ...S.elixFl.filter(f => f.player === player), ...S.playFl.filter(f => f.player === player)]; }
// interrupts and stuns as spell icons with count; tooltip lists them
function ccLate(player) { const bp = bossIds(); let n = 0; for (const c of S.D.cc) if ((allSel() ? selBoss().has(c.pull) : c.pull === S.pull)) for (const [pl] of c.late || []) if (pl === player) n++; return n; }
function ccIcons(r) {
  const bp = bossIds(), l = S.D.cc.filter(c => c.player === r.player && (allSel() ? selBoss().has(c.pull) : c.pull === S.pull)), m = new Map(), late = ccLate(r.player);
  for (const c of l) { const o = m.get(c.spell) || { n: 0, kind: c.kind }; o.n++; m.set(c.spell, o); }
  const tip = [...m].map(([s, o]) => `${s}: ${o.n}× (${o.kind === 'Interrupt' ? 'Interrupt' : 'Stun'})`).join('\n') + (late ? `${m.size ? '\n' : ''}(+${late}) Interrupts, die noch gesessen hätten, aber jemand anderes war schneller` : '') + `\nKlick: Details unter Interrupts & Stuns`;
  return `<button class="cnt ccb" data-go="cc" data-ccp="${esc(r.player)}" data-tip="${esc(tip)}">` + [...m].sort((x, y) => y[1].n - x[1].n).map(([s, o]) => { const ic = abInfo(s).ic;
    return `<span class="cci">${ic ? `<img src="https://wow.zamimg.com/images/wow/icons/small/${ic}.jpg" alt="${esc(s)}">` : esc(s)}<b>${o.n}</b></span>`; }).join('') + (late ? `<span class="muted">(+${late})</span>` : '') + '</button>';
}
// "Meine Baustellen": the three biggest points for one player, neutral wording, for everyone
const ME_ORDER = ['cons', 'gear', 'elix', 'cd', 'death', 'dmg', 'target', 'act', 'cc', 'debuff', 'tank', 'heal'];
// strengths for one player (whole night, boss pulls): top values in the raid, full preparation, cooldowns used
function strengths(me) {
  const night = S.D.perf.filter(r => r.pull === NIGHT), r = night.find(x => x.player === me); if (!r) return [];
  const out = [], fl = allFlags(me), has = (a) => fl.some(f => f.area === a), same = night.filter(x => x.role === r.role);
  const rank = (list, key, dir = -1) => { const k = list.slice().sort((a, b) => dir * (key(a) - key(b))).findIndex(x => x.player === me) + 1; return list.length > 1 && k >= 1 && k <= Math.max(1, Math.floor(list.length / 3)) ? k : 0; };
  const RN = { DPS: 'DPS', Healer: 'Heilern', Tank: 'Tanks' };
  if (r.role === 'DPS' && r.dps > 0) { const k = rank(same, x => x.dps); if (k && k <= 3) out.push({ area: 'top', go: 'overview', text: `Platz ${k} beim DPS im Raid (${fmt(r.dps)})` }); }
  if (r.role === 'Healer' && r.hps > 0) { const k = rank(same, x => x.hps); if (k && k <= 2) out.push({ area: 'top', go: 'healers', text: `Platz ${k} bei der Heilung (${fmt(r.hps)} HPS)` }); }
  { const k = rank(same, x => x.act); if (k === 1 && same.length > 1) out.push({ area: 'top', go: 'overview', text: `Höchste Activity unter den ${RN[r.role]} (${r.act} %)` }); }
  // interrupts incl. late attempts that would still have landed
  const bp = bossIds(), ccn = new Map(); for (const c of S.D.cc) if (bp.has(c.pull) && c.kind === 'Interrupt') { ccn.set(c.player, (ccn.get(c.player) || 0) + 1); for (const [pl] of c.late || []) ccn.set(pl, (ccn.get(pl) || 0) + 1); }
  const best = Math.max(0, ...ccn.values()), mine = ccn.get(me) || 0;
  if (mine >= 3 && mine === best) out.push({ area: 'top', go: 'cc', text: `Meiste Interrupts im Raid (${mine})` });
  // least avoidable damage (not for tanks), among players with at least half the boss pulls
  if (r.role !== 'Tank') { const av = new Map(), A = avList(); for (const t of S.D.taken) if (bp.has(t.pull)) { const p = night.find(x => x.player === t.player); if (p && p.role !== 'Tank') av.set(t.player, (av.get(t.player) || 0) + avRow(t, A)); }
    const nb = bp.size, pool = night.filter(x => x.role !== 'Tank' && (x.npulls || nb) >= nb / 2);
    const k = rank(pool, x => av.get(x.player) || 0, 1); if (k && k <= 3 && pool.length > 5) out.push({ area: 'top', go: 'damage', text: `Platz ${k} beim wenigsten vermeidbaren Schaden (${fmt(Math.round(av.get(me) || 0))})` }); }
  if (r.role === 'Tank') { try { const sw = tankSwaps().filter(x => x.dt != null && x.st !== 'both'), med = (p) => { const l = sw.filter(x => x.by === p).map(x => x.dt).sort((a, b) => a - b); return l.length >= 3 ? l[l.length >> 1] : null; };
    const tk = same.map(x => [x.player, med(x.player)]).filter(x => x[1] != null).sort((a, b) => a[1] - b[1]);
    if (tk.length > 1 && tk[0][0] === me) out.push({ area: 'top', go: 'tanks', text: `Schnellste Tankswaps (Median ${fmt(tk[0][1])} s)` }); } catch (e) {} }
  // deaths: none on any kill
  const kills = new Set(S.D.pulls.filter(p => p.kind === 'boss' && p.kill).map(p => p.pull));
  const dOn = (pl, set) => S.D.deaths.filter(d => d.player === pl && set.has(d.pull)).length;
  if (kills.size >= 2 && dOn(me, kills) === 0) out.push({ area: 'top', go: 'deaths', text: `Auf keinem Kill gestorben (${kills.size} Kills)` });
  // debuffs as main debuffer with at least 95 % uptime, most dispels
  const DEB = [['Curse of the Elements', ['Curse of the Elements']], ['Faerie Fire / Curse of Recklessness', ['Minor Armor Reduction']], ["Hunter's Mark", ["Hunter's Mark"]], ['Demoralizing Shout / Roar', ['Demoralizing Shout / Roar']], ['Insect Swarm', ['Insect Swarm']],
    ['Thunder Clap', ['Thunder Clap']], ['Judgement of Wisdom', ['Judgement of Wisdom']], ['Judgement of Light', ['Judgement of Light']], ['Judgement of the Crusader', ['Judgement of the Crusader']], ['Curse of Shadow', ['Curse of Shadow']]];
  for (const [lab, names] of DEB) { const rows = S.D.debuffs.filter(x => x.pull === NIGHT && names.includes(x.debuff)); if (!rows.length) continue;
    const by = new Map(); for (const x of rows) for (const [p, c] of x.by || []) by.set(p, (by.get(p) || 0) + c); const main = [...by].sort((x, y) => y[1] - x[1])[0];
    const up = Math.max(...rows.map(x => x.up)); if (main && main[0] === me && up >= lim('praise')[0]) out.push({ area: 'debuff', go: 'debuffs', text: `${lab}: ${up} % Uptime auf Bossen als Haupt-Debuffer` }); }
  for (const r of (S.D.buffs || []).filter(x => x.pull === NIGHT)) if (r.by && r.by[0] && r.by[0][0] === me && r.up >= lim('praise')[0]) out.push({ area: 'buff', go: 'debuffs', text: `${r.buff}: ${r.up} % Uptime im Raid als Haupt-Buffer` });
  { const sun = S.D.debuffs.filter(x => x.pull === NIGHT && (x.debuff === 'Sunder Armor' || x.debuff === 'Sundered Armor')), full = Math.max(0, ...sun.map(x => x.full ?? 0));
    if (sun.length && full >= lim('praise')[0] && !(r.cls === 'WARRIOR' && sunderSlacker(me)) && (r.cls === 'WARRIOR' || (r.cls === 'ROGUE' && sun.some(x => x.debuff === 'Sundered Armor')))) out.push({ area: 'debuff', go: 'debuffs', text: `Sunder Armor als Team: 5 Stacks ${full} % der Zeit` }); }
  { const mx = Math.max(0, ...night.map(x => x.disp || 0)), md = Math.max(0, ...night.filter(x => x.role === 'DPS').map(x => x.disp || 0));
    if (r.disp >= 5 && r.disp === mx) out.push({ area: 'top', go: 'overview', text: `Meiste Dispels im Raid (${r.disp})` });
    else if (r.role === 'DPS' && r.disp >= 3 && r.disp === md) out.push({ area: 'top', go: 'overview', text: `Meiste Dispels unter den DPS (${r.disp})` }); }
  // high activity regardless of the place
  if (r.act >= 92 && !out.some(x => x.text.startsWith('Höchste Activity'))) out.push({ area: 'top', go: 'overview', text: `Sehr hohe Activity (${r.act} %)` });
  // single cooldowns and trinkets used on at least 85 % of the possible uses (estimate), Luffa is situational (at least 3 possible)
  for (const c of S.D.cdUse || []) if (c.player === me && c.possible >= 3 && c.n / c.possible >= 0.85 && c.spell !== 'Luffa') out.push({ area: 'cd', go: 'cooldowns', text: `${c.spell}: ${c.n} von möglichen ${c.possible} Nutzungen` });
  // healers: least overheal; tanks get the swaps above and deaths
  if (r.role === 'Healer') { const oh = (pl) => { let e = 0, o = 0; for (const h of (S.D.heal || []).filter(x => x.pull === NIGHT && x.player === pl)) for (const [, eff, over] of h.spells || []) { e += eff; o += over; } return e + o > 0 ? o / (e + o) : null; };
    const hs = same.map(x => [x.player, oh(x.player)]).filter(x => x[1] != null).sort((a, b) => a[1] - b[1]);
    if (hs.length > 1 && hs[0][0] === me) out.push({ area: 'top', go: 'healers', text: `Wenigster Overheal unter den Heilern (${Math.round(100 * hs[0][1])} %)` }); }
  // Warcraft Logs: parses from 95 (orange) on single bosses, average of the night from 90
  { const w = S.wcl && S.wcl.players[me];
    if (w && w.fights.length) { const top = w.fights.filter(f => f[1] >= 95).sort((a, b) => b[1] - a[1]);
      if (top.length === 1) out.push({ area: 'wcl', go: 'overview', text: `Sehr guter Parse: ${top[0][0]} ${top[0][1]}` });
      else if (top.length > 1) out.push({ area: 'wcl', go: 'overview', text: `Sehr gute Parses auf ${top.length} Bossen (ab 95)`, list: top.map(f => `${f[0]}: ${f[1]}`), ll: 'Bosse' });
      if (w.avg >= 90) out.push({ area: 'wcl', go: 'overview', text: `Starker Abend bei Warcraft Logs: Ø ${w.avg} über ${w.fights.length} Boss-Kills` }); } }
  // rotation grades S and A against the top logs; weaker grades are deliberately not listed as a problem
  { const top = topCompare(me, bossIds()).filter(c => c.score >= 85).sort((a, b) => b.score - a.score), t = (c) => `${aggEnc(c.pull)}: ${gradeOf(c.score)[1]} (${c.score}/100)`;
    if (top.length === 1) out.push({ area: 'rot', go: 'dd', text: `Starke Rotation auf ${t(top[0])}` });
    else if (top.length > 1) out.push({ area: 'rot', go: 'dd', text: `Starke Rotation auf ${top.length} Bossen (Note S oder A)`, list: top.map(t), ll: 'Bosse' }); }
  // healers: kept mana up with runes and potions when it was low
  { const m = (S.D.mana || []).find(x => x.player === me); if (m && m.used >= 5 && m.missed <= m.used * 0.25) out.push({ area: 'cd', go: 'cooldowns', text: `Bei wenig Mana konsequent nachgelegt (${m.used} Runes/Mana Potions unter 50 % Mana)` }); }
  // preparation
  if (r.flaskpct === 100 && r.foodpct === 100 && (r.wbpct === 100 || !has('cons')) && !has('cons') && !has('elix')) out.push({ area: 'prep', go: 'consumables', text: 'Consumables komplett: Flask, Food und alle wichtigen Elixiere auf jedem Boss-Pull' });
  else if (r.flaskpct === 100) out.push({ area: 'prep', go: 'consumables', text: 'Flask auf jedem Boss-Pull' });
  if (!fl.some(f => f.item === 'Potion') && r.pots > 0 && !(!has('cd') && (r.pots > 0 || r.cds > 0))) out.push({ area: 'cd', go: 'cooldowns', text: 'Potion auf jedem Boss-Pull' });
  if (S.gear && !has('gear')) out.push({ area: 'prep', go: 'gear', text: 'Gear vorbereitet: alle Enchants drauf, Caps erreicht, keine nutzlosen Trinkets' });
  if (!has('cd') && (r.pots > 0 || r.cds > 0)) out.push({ area: 'cd', go: 'cooldowns', text: `Potions und Cooldowns gut genutzt (${r.pots} Potions, ${r.cds} CDs)` });
  return out;
}
function drawMe() {
  const names = S.D.perf.filter(r => r.pull === NIGHT).map(r => r.player).sort((a, b) => a.localeCompare(b));
  let me = S.me || '';
  if (!names.includes(me)) me = ''; S.me = me;
  $('mesel').innerHTML = meTiles(me);
  if (!me) { $('melist').innerHTML = ''; return; }
  const lab = Object.fromEntries(AREAS);
  const fl = allFlags(me).slice().sort((a, b) => (!!a.sub - !!b.sub) || ME_ORDER.indexOf(a.area) - ME_ORDER.indexOf(b.area));
  const good = strengths(me), GL = { top: 'Top im Raid', prep: 'Vorbereitung', cd: 'Cooldowns', debuff: 'Debuffs', buff: 'Buffs', wcl: 'Warcraft Logs', rot: 'Rotation' };
  const li = (go, label, text, area, list, ll) => `<li><button class="melink" data-go="${go}" data-player="${esc(me)}" data-ccp="${area === 'cc' ? esc(me) : ''}" data-dp="${area === 'death' ? esc(me) : ''}"><b>${esc(label)}</b> ${esc(text)}</button>${list && list.length ? `<div class="mesub">${esc(ll || '')}:</div><ul class="mesub">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</li>`;
  $('melist').innerHTML = meFacts(me) + '<div class="mecols"><div><h4 class="megood">Das lief gut</h4>' + (good.length ? '<ul class="melist">' + good.map(g => li(g.go, GL[g.area], g.text, g.area, g.list, g.ll)).join('') + '</ul>' : '<span class="muted">Diesmal nichts Herausragendes.</span>') + '</div>' +
    '<div><h4>Baustellen</h4>' + (fl.length ? '<ul class="melist">' + fl.map(f => li(AREA_GO[f.area], lab[f.area] || '', f.text, f.area, f.list, f.listLabel)).join('') + '</ul>' : '<span class="muted">Nichts gefunden. Sauber gespielt!</span>') + '</div></div>' +
    (S.gear ? '' : '<span class="muted small">Gear wird noch ausgewertet …</span>') + meFights(me);
}
// always open: one button per player, grouped by role; a second click takes the choice back
function meTiles(me) {
  const rows = S.D.perf.filter(r => r.pull === NIGHT).sort((a, b) => a.player.localeCompare(b.player));
  return [['DPS', 'DPS'], ['Healer', 'Healer'], ['Tank', 'Tanks']].map(([k, label]) => { const l = rows.filter(r => r.role === k); if (!l.length) return '';
    return `<h4>${label}</h4><div class="mtiles">${l.map(r => { const w = wclOf(r.player), fl = isOffi() ? allFlags(r.player) : [], bad = fl.filter(f => !f.sub).length, sub = fl.length - bad, c = clsKey(r.player);
      return `<button class="mtile" data-me="${r.player === me ? '' : esc(r.player)}" aria-pressed="${r.player === me}" style="--cls:${clsOf(r.player) || 'var(--fg)'}">${c ? `<img src="https://wow.zamimg.com/images/wow/icons/small/classicon_${c.toLowerCase()}.jpg" alt="">` : ''}<span><b>${esc(r.player)}</b><small>${esc(r.spec)}</small></span>` +
        `<em>${w ? `<b style="color:${WCL_COL(w.v)}" title="Warcraft Logs Parse${w.fights.length > 1 ? `, Ø über ${w.fights.length} Kills` : ''}">${w.v}</b>` : ''}${fl.length ? `<small title="Auffälligkeiten am ganzen Abend: ${bad} rot, ${sub} gelb"><span class="bad">${bad}</span> · <span class="warn">${sub}</span></small>` : ''}</em></button>`; }).join('')}</div>`; }).join('');
}
// breakdowns of the chosen player for the current selection; each card leads to its tab
function meBreak(me, r) {
  const ids = allSel() ? selBoss() : new Set([S.pull]), of = (k) => (S.D[k] || []).filter(x => ids.has(x.pull) && x.player === me), sum = (l, f) => l.reduce((a, x) => a + (x[f] || 0), 0), pc = (a, b) => b ? Math.round(100 * a / b) : 0;
  const card = (t, go, body, sub = '') => `<div class="mbk"><div class="mbkh"><b>${t}</b>${sub ? ` <span class="muted">${sub}</span>` : ''}${go ? `<button class="melink" data-player="${esc(me)}" ${go}>Details</button>` : ''}</div>${body}</div>`;
  // rows with a bar: [html name, value, right text, colour]
  const bars = (l, n = 6) => { const mx = Math.max(1, ...l.map(x => x[1])), rest = l.length - n; return `<div class="mbars">${l.slice(0, n).map(([nm, v, txt, col]) => `<div><span>${nm}</span><span class="n">${txt}</span><i><u style="width:${100 * v / mx}%;background:${col || clsOf(me) || 'var(--acc)'}"></u></i></div>`).join('')}</div>${rest > 0 ? `<small class="muted">+ ${rest} weitere</small>` : ''}`; };
  const lines = (l) => `<dl class="mlines">${l.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`, nm = (n) => { const m = n.match(/^(.*) \[(.*)\]$/); return m ? `${abLink0(m[1])} <span class="muted">(${esc(m[2])})</span>` : abLink0(n) + (n.startsWith('Melee (') ? ` <span class="muted">${esc(n.slice(7, -1))}</span>` : ''); };
  const out = [];
  // healing
  { const m = new Map(); let eff = 0, over = 0; for (const h of of('heal')) for (const [n, e, o, a] of h.spells || []) { const x = m.get(n) || [0, 0]; x[0] += e + (a || 0); x[1] += o; eff += e; over += o; m.set(n, x); }
    const l = [...m].filter(([, x]) => x[0] > 0).sort((a, b) => b[1][0] - a[1][0]), t = l.reduce((a, [, x]) => a + x[0], 0);
    if (r.role === 'Healer' && l.length) out.push(card('Heilung', 'data-go="healers"', bars(l.map(([n, x]) => [nm(n), x[0], `${fmt(Math.round(x[0]))} <span class="muted">${pc(x[0], t)} %</span>`])), `${pc(over, eff + over)} % Overheal`)); }
  // damage by ability and target
  { const m = new Map(), tg = new Map(); for (const d of of('dd')) { for (const [n, v, , , , sch] of d.ab) { const x = m.get(n) || [0, sch]; x[0] += v; m.set(n, x); } for (const [n, v] of d.tg) tg.set(n, (tg.get(n) || 0) + v); }
    const l = [...m].sort((a, b) => b[1][0] - a[1][0]), t = l.reduce((a, [, x]) => a + x[0], 0), tl = [...tg].sort((a, b) => b[1] - a[1]), tt = tl.reduce((a, x) => a + x[1], 0);
    if (l.length) out.push(card('Schaden', 'data-go="dd"', bars(l.map(([n, x]) => [nm(n), x[0], `${fmt(Math.round(x[0]))} <span class="muted">${pc(x[0], t)} %</span>`, schoolOf(x[1])[1]])), fmt(Math.round(t))));
    if (r.role !== 'Healer' && tl.length > 1) out.push(card('Ziele', 'data-go="dd"', bars(tl.map(([n, v]) => [esc(n), v, `${fmt(Math.round(v))} <span class="muted">${pc(v, tt)} %</span>`])))); }
  // uptimes of own debuffs and buffs
  { const m = new Map(), al = S.D.perf.filter(x => x.player === me && ids.has(x.pull)).reduce((a, x) => a + (x.alive || (S.D.pulls.find(p => p.pull === x.pull) || {}).dur || 0), 0); for (const u of of('up')) for (const [n, s] of u.u) m.set(n, (m.get(n) || 0) + s);
    const l = [...m].map(([n, s]) => [n, Math.min(100, pc(s, al))]).filter(x => x[1] >= 1).sort((a, b) => b[1] - a[1]); if (l.length) out.push(card('Eigene Uptimes', 'data-go="dd"', bars([...l.map(([n, v]) => [nm(n), v, v + ' %'])]), 'Anteil der Lebenszeit')); }
  // tanking
  { const l = of('tank').filter(x => x.role === 'Tank'), sw = sum(l, 'swings'), av = sum(l, 'dodge') + sum(l, 'parry') + sum(l, 'miss'), cr = sum(l, 'crush');
    if (sw) out.push(card('Als Tank', 'data-go="tanks"', lines([['Schläge', fmt(sw)], ['Ausgewichen', pc(av, sw) + ' %'], ['Geblockt', pc(sum(l, 'block'), sw) + ' %'], ['Crushing Blows', `<span class="${cr ? 'warn' : 'ok'}">${cr}</span>`], ['Melee-Schaden', fmt(Math.round(sum(l, 'melee')))]]))); }
  // damage taken, avoidable part marked
  { const A = avList(), m = new Map(); for (const t of of('taken')) { const x = m.get(t.ability) || [0, 0, 0]; x[0] += t.amount; x[1] += avRow(t, A); x[2] += A[HARM].has(t.ability) ? avAny(t, A) : 0; m.set(t.ability, x); }
    const l = [...m].sort((a, b) => b[1][0] - a[1][0]), t = l.reduce((a, [, x]) => a + x[0], 0);
    if (l.length) out.push(card('Damage Taken', 'data-go="damage"', bars(l.map(([n, x]) => [nm(n) + (x[1] > 0 ? ex('bad pub', x[1] >= x[0] * 0.99 ? 'Vermeidbar' : `${fmt(Math.round(x[1]))} davon vermeidbar`) : x[2] > 0 ? ' <span class="muted small" title="Vermeidbar, zählt aber nicht gegen dich">harmlos</span>' : ''), x[0], `${fmt(Math.round(x[0]))} <span class="muted">${pc(x[0], t)} %</span>`, x[1] > 0 ? 'var(--bad)' : 'var(--muted)'])), fmt(Math.round(t)))); }
  // potions and cooldowns
  { const m = new Map(); for (const e of of('events')) m.set(e.spell, (m.get(e.spell) || 0) + 1);
    const l = [...m].sort((a, b) => b[1] - a[1]); out.push(card('Potions &amp; Cooldowns', 'data-go="cooldowns"', l.length ? `<div class="mchips">${l.map(([n, k]) => `<span>${nm(PRETTY_BACK[n] || n)} <b>${k}×</b></span>`).join('')}</div>` : '<span class="muted">Nichts benutzt.</span>')); }
  // consumables
  { const no = '<span class="bad">fehlt</span>', v = (n, p) => n ? `${esc(n)}${p != null && allSel() ? ` <span class="muted">${p} %</span>` : ''}` : no, opt = [['Weapon Buff', r.weapon], ['Scroll', r.scroll], ['World Buffs', r.world], ['Alkohol', r.alcohol]].filter(x => x[1]).map(([a, n]) => [a, esc(n)]);
    out.push(card('Consumables', 'data-go="consumables"', lines([['Flask', v(r.flask, r.flaskpct)], ['Food', v(r.food, r.foodpct)], ...(r.elixirs ? [['Elixiere', esc(r.elixirs)]] : []), ...opt]))); }
  // deaths
  { const l = of('deaths').sort((a, b) => +a.pull - +b.pull); if (l.length) out.push(card('Tode', `data-go="deaths" data-dp="${esc(me)}"`, lines(l.slice(0, 6).map(d => [`${esc(pullLabel(d.pull))} · <b>${mmss(d.t)}</b>`, (() => { const c = deathCause(S.D, d); return c ? nm(c) : 'unbekannt'; })()])) + (l.length > 6 ? `<small class="muted">+ ${l.length - 6} weitere</small>` : ''), String(l.length))); }
  // for the raid
  { const ff = Math.round(ffOf(me)), l = []; if (r.cc || ccLate(me)) l.push(['Interrupts &amp; Stuns', ccIcons(r)]); if (r.disp) l.push(['Dispels', r.disp]); if (ff) l.push(['Friendly Fire', `<span class="warn">${fmt(ff)}</span>`]); if (l.length) out.push(card('Für den Raid', '', lines(l))); }
  return `<div class="mbreak">${out.join('')}</div>`;
}
// key figures of the chosen player for the current selection, each leads to its tab
function meFacts(me) {
  const rows = S.D.perf.filter(inPull), r = rows.find(x => x.player === me); if (!r) return '<p class="muted">In dieser Auswahl war der Spieler nicht dabei.</p>';
  const same = rows.filter(x => x.role === r.role), RN = { DPS: 'DPS', Healer: 'Heiler', Tank: 'Tanks' }[r.role] || r.role, med = (f) => same.length > 1 ? `Median ${RN}: ${fmt(Math.round(median(same.map(f))))}` : '', place = (f) => same.length > 1 ? `Platz ${same.filter(x => f(x) > f(r)).length + 1} von ${same.length} · Median ${fmt(Math.round(median(same.map(f))))}` : '';
  const heal = r.role === 'Healer', w = wclOf(me), sc = topCompare(me, allSel() ? selBoss() : new Set([S.pull])).filter(c => c.score != null), ga = sc.length ? Math.round(sc.reduce((a, c) => a + c.score, 0) / sc.length) : null, gg = ga != null && gradeOf(ga);
  const gs = S.gear && S.gear.sum.find(x => x.player === me), av = Math.round(avOf(me));
  const f = (label, val, sub, at, cl = '') => `<button class="fact" ${at} data-player="${esc(me)}"><span>${label}</span><b class="${cl}">${val}</b><small>${sub || '&nbsp;'}</small></button>`;
  return `<div class="mehd"><b style="color:${clsOf(me) || 'inherit'}">${esc(me)}</b> <span class="muted">${esc(r.spec)}</span> ${roleIcon(r.role)} ${r.tal ? talCell(r) : ''}<button class="btn small" data-me="">Auswahl aufheben</button></div><div class="facts">` +
    (heal ? f('HPS', fmt(r.hps), place(x => x.hps), 'data-go="healers"') : f('DPS', fmt(r.dps), place(x => x.dps), 'data-go="dd"')) +
    (w ? f('WCL', `<span style="color:${WCL_COL(w.v)}">${w.v}</span>`, w.fights.length > 1 ? `Ø über ${w.fights.length} Kills` : 'Parse', 'data-go="dd"') : '') +
    (gg ? f('Rotation', `<span style="color:${gg[2]}">${gg[1]}</span>`, `${sc.length > 1 ? 'Ø ' : ''}${ga}/100`, 'data-go="dd"') : '') +
    f('Activity', r.act + ' %', med(x => x.act) && med(x => x.act) + ' %', `data-tl="${esc(me)}"`, r.act < 60 ? 'bad' : r.act < 75 ? 'warn' : '') +
    f('Tode', r.deaths, allSel() && r.npulls ? `in ${r.npulls} Kämpfen` : '', `data-go="deaths" data-dp="${esc(me)}"`, r.deaths ? 'bad' : 'ok') +
    f('Vermeidbarer Schaden', fmt(av), med(x => avOf(x.player)), 'data-go="damage"') +
    f('Flask / Food', `${r.flaskpct} / ${r.foodpct} %`, 'der Kämpfe', 'data-go="consumables"') +
    f('Potions', r.pots, r.npulls ? `in ${r.npulls} Kämpfen` : '', 'data-go="cooldowns" data-cdg="__pot"') +
    (gs ? f('Fehlende Enchants', gs.missing, 'ganzer Abend', 'data-go="gear"', gs.missing ? 'bad' : 'ok') : '') + '</div>' + meBreak(me, r) + '<h4>Ganzer Abend</h4>';
}
// one row per boss fight of the selection: how it went for this player
function meFights(me) {
  const ids = allSel() ? selBoss() : new Set([S.pull]), bp = S.D.pulls.filter(p => p.kind === 'boss' && ids.has(p.pull)), P = new Map(S.D.perf.filter(r => r.player === me).map(r => [r.pull, r])), l = bp.filter(p => P.has(p.pull)); if (!l.length) return '';
  const heal = (S.D.perf.find(r => r.pull === NIGHT && r.player === me) || {}).role === 'Healer', A = avList(), W = S.wcl && S.wcl.players[me], G = new Map(topCompare(me, ids).filter(c => c.score != null).map(c => [c.pull.pull, c.score])), multi = (p) => bp.filter(x => aggEnc(x) === aggEnc(p)).length > 1;
  const yes = (v) => v ? `<span class="ok" title="${esc(v)}">✓</span>` : '<span class="bad">fehlt</span>', mx = Math.max(1, ...l.map(p => heal ? P.get(p.pull).hps : P.get(p.pull).dps));
  return `<h4>Kampf für Kampf</h4><div class="wrap"><table id="t_mefights"><thead><tr>${[['Boss'], [heal ? 'HPS' : 'DPS', 1], ...(W ? [['WCL', 1]] : []), ...(G.size ? [['Rotation', 1]] : []), ['Activity', 1], ['Vermeidbar', 1], ['Potions', 1], ['Flask'], ['Food'], ['Tod']].map(([t, n]) => `<th class="nosort${n ? ' n' : ''}">${t}</th>`).join('')}</tr></thead><tbody>` +
    l.map(p => { const r = P.get(p.pull), v = heal ? r.hps : r.dps, f = W && p.kill && fightOf(W, p), g = G.get(p.pull), gg = g != null && gradeOf(g), d = S.D.deaths.find(x => x.pull === p.pull && x.player === me), av = Math.round(S.D.taken.filter(t => t.pull === p.pull && t.player === me).reduce((a, t) => a + avRow(t, A), 0));
      return `<tr><td><button class="cnt" data-ptry="${p.pull}" title="Nur diesen Kampf auswerten">${esc(aggEnc(p))}${multi(p) ? ' #' + tryNo(p) : ''}</button> <span class="small ${p.kill ? 'ok' : 'bad'}">${p.kill ? 'Kill' : 'Wipe' + (p.bossHp != null ? ` ${fmt(p.bossHp)} %` : '')}</span></td><td class="n barcell"><span>${fmt(v)}</span><div class="bartrack"><div class="barfill" style="width:${100 * v / mx}%;background:${clsOf(me) || 'var(--acc)'}"></div></div></td>` +
        (W ? `<td class="n">${f ? `<b style="color:${WCL_COL(f[1])}">${f[1]}</b>` : '<span class="muted">–</span>'}</td>` : '') + (G.size ? `<td class="n">${gg ? `<b style="color:${gg[2]}">${gg[1]}</b> <span class="muted">${g}</span>` : '<span class="muted">–</span>'}</td>` : '') +
        `<td class="n ${r.act < 60 ? 'bad' : r.act < 75 ? 'warn' : ''}">${r.act} %</td><td class="n ${av ? '' : 'muted'}">${fmt(av)}</td><td class="n ${r.pots ? '' : 'muted'}">${r.pots}</td><td>${yes(r.flask)}</td><td>${yes(r.food)}</td><td>${d ? `<button class="cnt bad" data-go="deaths" data-dp="${esc(me)}">${mmss(d.t)}</button> <span class="muted">${esc(deathCause(S.D, d) || 'unbekannt')}</span>` : '<span class="muted">–</span>'}</td></tr>`; }).join('') + '</tbody></table></div>';
}
// Mein Abend: the biggest gaps to the best log of the spec (casts per minute), up to 4
function meTop(me) {
  const gaps = []; for (const { pull, rows } of topCompare(me, allSel() ? selBoss() : new Set([S.pull]))) for (const r of rows) if (r.adv === 'öfter benutzen' || r.adv === 'nicht benutzt') gaps.push({ ...r, boss: pull.boss });
  if (!gaps.length) return '';
  gaps.sort((a, b) => b.gap - a.gap);
  return `<div class="metop"><h4>Im Vergleich mit dem besten Log deiner Spec</h4><ul class="melist">${gaps.slice(0, 4).map(g => `<li><button class="melink" data-go="dd" data-player="${esc(me)}"><b>${esc(g.n)}</b> ${esc(g.adv)}: Top ${cpmF(g.t)} CPM, du ${cpmF(g.m)} CPM (${esc(g.boss)})</button></li>`).join('')}</ul></div>`;
}
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-me]'); if (!o) return;
  S.me = o.dataset.me; S.hl = S.me || null;
  // the grid stays open above the details: on small screens bring the details into view
  draw().then(() => { const m = $('melist'); if (S.me && m.getBoundingClientRect().top > innerHeight - 120) m.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
});
// Warcraft Logs parses (data/wcl/<raid>, filled by a GitHub Action): average over the boss kills, or the parse of the chosen pull
const WCL_COL = (v) => v >= 100 ? '#e5cc80' : v >= 99 ? '#e268a8' : v >= 95 ? '#ff8000' : v >= 75 ? '#a335ee' : v >= 50 ? '#0070ff' : v >= 25 ? '#1eff00' : '#666666';
// Warcraft Logs names a fight after the encounter, the log sometimes after one of its bosses
const fightOf = (w, p) => w.fights.find(x => x[0] === aggEnc(p)) || w.fights.find(x => x[0] === p.boss);
function wclOf(player) {
  const p = S.wcl && S.wcl.players[player]; if (!p || !p.fights.length) return null;
  const enc = selEnc(); if (enc) { const pl = S.D.pulls.find(x => x.kind === 'boss' && x.kill && aggEnc(x) === enc && (allSel() ? selBoss().has(x.pull) : x.pull === S.pull)), f = pl && fightOf(p, pl);
    return f ? { v: f[1], fights: [f], id: p.id } : null; }
  return { v: p.avg, fights: p.fights, id: p.id };
}
// Blizzard role icons (Warcraft Wiki), text if they cannot be loaded
const ROLE_IMG = { Tank: 'https://warcraft.wiki.gg/images/thumb/Tank-icon-MN.png/20px-Tank-icon-MN.png', Healer: 'https://warcraft.wiki.gg/images/thumb/Healer-icon-MN.png/20px-Healer-icon-MN.png', DPS: 'https://warcraft.wiki.gg/images/thumb/Dps-icon-MN.png/20px-Dps-icon-MN.png' };
const roleIcon = (r) => ROLE_IMG[r] ? `<img class="roleic" src="${ROLE_IMG[r]}" alt="${r}" title="${r}" onerror="this.replaceWith(document.createTextNode('${r}'))">` : esc(r || '');
// friendly fire done and avoidable damage taken per player in the selected pull(s)
function ffOf(player) { return (S.D.ff || []).filter(x => x.culprit === player && (allSel() ? x.pull === S.pull : x.pull === S.pull)).reduce((a, x) => a + (x.amount || 0), 0); }
function avOf(player) { const A = avList();
  return S.D.taken.filter(t => t.player === player && (allSel() ? selBoss().has(t.pull) : t.pull === S.pull)).reduce((a, t) => a + avRow(t, A), 0); }
// talents: points per tree in the overview, click opens the full tree as an overlay
function talCell(r) { if (!r.tal) return '<span class="muted">–</span>';
  const sets = (S.D.talents || {})[r.player] || [], multi = sets.length > 1 && allSel();
  return `<button class="talbtn" data-tal="${esc(r.player)}" data-tali="${r.talI || 0}" data-tip="${multi ? `${sets.length} Skillungen an diesem Abend (Dual Spec), gezeigt die meistgenutzte. ` : ''}Klick zeigt den kompletten Talentbaum">${esc(r.tal)}${multi ? ` <span class="talmulti">+${sets.length - 1}</span>` : ''}</button>`; }
function talOverlay(player, idx) {
  const sets = (S.D.talents || {})[player] || [], T = (S.data.talents || {}).n || {}, E = (S.data.talents || {}).e || []; if (!sets.length) return;
  const r = S.D.perf.find(x => x.pull === NIGHT && x.player === player) || {}, names = TREE_NAMES[r.cls] || ['', '', ''];
  const set = sets[Math.min(idx, sets.length - 1)], have = new Map(set.nodes.map(([id, rk]) => [String(id), rk]));
  const treeId = (T[set.nodes.find(([id]) => T[id]) ? set.nodes.find(([id]) => T[id])[0] : ''] || [])[0];
  const nodes = Object.entries(T).filter(([, v]) => v[0] === treeId), pts = set.t.split('/');
  const C = 52, PAD = 10;
  const col = (b) => { const ns = nodes.filter(([, v]) => v[1] === b), W = 4 * C + PAD * 2, H = 7 * C + PAD * 2, pos = (v) => [PAD + v[2] * C + C / 2, PAD + v[3] * C + C / 2];
    const ids = new Set(ns.map(([id]) => id));
    const lines = E.filter(([a, b2]) => ids.has(String(a)) && ids.has(String(b2))).map(([a, b2]) => { const p1 = pos(T[a]), p2 = pos(T[b2]), on = have.get(String(a)) && have.get(String(b2));
      return `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" class="${on ? 'on' : ''}"/>`; }).join('');
    const icons = ns.map(([id, v]) => { const rk = have.get(id) || 0, [x, y] = pos(v), key = 'spell' + v[5];
      if (v[5] && !ICONS.has(key)) { ICONS.set(key, null); wh('spell', v[5]).then(d => { ICONS.set(key, d.icon || ''); clearTimeout(S.talWait); S.talWait = setTimeout(() => S.talOpen && talOverlay(...S.talOpen), 150); }); }
      const ic = ICONS.get(key);
      return `<a class="tnode${rk ? ' on' : ''}${rk && rk >= v[4] ? ' max' : ''}" style="left:${x - 20}px;top:${y - 20}px" href="https://www.wowhead.com/forever/spell=${v[5]}" target="_blank" rel="noopener" data-wh-icon-added="true" data-wh-rename-link="false">${ic ? `<img src="https://wow.zamimg.com/images/wow/icons/medium/${ic}.jpg" alt="">` : '<span class="ph"></span>'}${rk ? `<b>${rk}</b>` : ''}</a>`; }).join('');
    return `<div class="ttree"><div class="tth">${esc(names[b])} <span>${pts[b]}</span></div><div class="tgrid" style="width:${W}px;height:${H}px"><svg width="${W}" height="${H}">${lines}</svg>${icons}</div></div>`; };
  const tabs = sets.length > 1 ? `<div class="ttabs">${sets.map((x, i) => `<button class="segb${i === sets.indexOf(set) ? ' on' : ''}" data-talset="${i}">${esc(x.t)} <span class="muted small">(${x.pulls.length} Boss-Pull${x.pulls.length === 1 ? '' : 's'})</span></button>`).join('')}</div>` : '';
  const pl = set.pulls.length && sets.length > 1 ? `<div class="muted small tpulls">Benutzt auf: ${set.pulls.map(pullLabel).map(esc).join(', ')}</div>` : '';
  let el = $('taloverlay'); if (!el) { el = document.createElement('div'); el.id = 'taloverlay'; document.body.appendChild(el); }
  S.talOpen = [player, sets.indexOf(set)];
  el.innerHTML = `<div class="tbox" role="dialog" aria-label="Talente ${esc(player)}"><div class="thead"><b style="color:${clsOf(player) || 'inherit'}">${esc(player)}</b> <span class="muted">${esc(r.spec || '')} · ${esc(set.t)}</span><button class="tclose" aria-label="Schließen">×</button></div>${tabs}${pl}<div class="ttrees">${[0, 1, 2].map(col).join('')}</div><div class="muted small">Mouse-over zeigt den Talent-Tooltip von Wowhead. Klick öffnet das Talent bei Wowhead.</div></div>`;
  el.hidden = false; if (window.$WowheadPower) try { $WowheadPower.refreshLinks(); } catch (e) { /* ignore */ }
}
const TREE_NAMES = { WARRIOR: ['Arms', 'Fury', 'Protection'], PALADIN: ['Holy', 'Protection', 'Retribution'], HUNTER: ['Beast Mastery', 'Marksmanship', 'Survival'], ROGUE: ['Assassination', 'Combat', 'Subtlety'],
  PRIEST: ['Discipline', 'Holy', 'Shadow'], SHAMAN: ['Elemental', 'Enhancement', 'Restoration'], MAGE: ['Arcane', 'Fire', 'Frost'], WARLOCK: ['Affliction', 'Demonology', 'Destruction'], DRUID: ['Balance', 'Feral', 'Restoration'] };
document.addEventListener('click', (ev) => { const t = ev.target.closest && ev.target.closest('[data-tal],[data-talset],.tclose,#taloverlay');
  if (!t) return;
  if (t.dataset && t.dataset.tal) { ev.preventDefault(); ev.stopPropagation(); talOverlay(t.dataset.tal, +t.dataset.tali || 0); return; }
  if (t.dataset && t.dataset.talset) { talOverlay(S.talOpen[0], +t.dataset.talset); return; }
  if (t.classList.contains('tclose') || t.id === 'taloverlay' && ev.target.id === 'taloverlay') { $('taloverlay').hidden = true; S.talOpen = null; } }, true);
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && $('taloverlay') && !$('taloverlay').hidden) { $('taloverlay').hidden = true; S.talOpen = null; } });
// ---------- damage done ----------
const SCHOOL = { 1: ['Physical', '#c9a26b'], 2: ['Holy', '#ffe680'], 4: ['Fire', '#ff7d1a'], 8: ['Nature', '#4dd65a'], 16: ['Frost', '#7fd8ff'], 32: ['Shadow', '#9a7dff'], 64: ['Arcane', '#ff80ff'] };
const schoolOf = (m) => SCHOOL[m] || [Object.entries(SCHOOL).filter(([k]) => m & k).map(([, v]) => v[0]).join('/') || 'Andere', '#999'];
// extra damage: engineering explosives, consumables and item/enchant/racial procs (oils: Shadow Bolt / Frostbolt / Fireball from a class that has no such spell), pets and totems ("Name [Pet]")
const DD_ENGI = /Sapper|Dynamite|Grenade|Bomb|Mortar|Rocket/;
const DD_PROC = new Set(['Dragonbreath Chili', 'Dragonfire Potion', 'Stratholme Holy Water', 'Flame Lash', 'Touch of the Grave', 'Spearing Strike', 'Lacerating Strikes', 'Fiery Weapon', 'Lightning', 'Rotcleaver', 'Wound',
  'Bulwark of Lost Seasons', 'Cloud of Chained Essence', 'Gloves of Holy Might', "Smokey's Lighter", 'Fire Shield', 'Thorium Shield Spike', 'Thorns', 'Retribution Aura', 'Windfury Totem', 'Soulrip', 'Greater Cryoblast']);
function ddCat(ab, cls) { if (/ \[.*\]$/.test(ab)) return 'pet'; if (DD_ENGI.test(ab)) return 'engi';
  if (DD_PROC.has(ab) || (ab === 'Shadow Bolt' && cls !== 'WARLOCK') || (ab === 'Frostbolt' && cls !== 'MAGE') || (ab === 'Fireball' && cls !== 'MAGE')) return 'proc'; return ''; }
const DD_CAT = { engi: 'Engineering', proc: 'Consumables & Procs', pet: 'Pets & Totems' };
function ddPulls() { return allSel() ? selBoss() : new Set([S.pull]); }
function ddBossNames(pid) { const p = S.D.pulls.find(x => x.pull === pid) || {}; return new Set([p.boss, ...((p.parts || []).map(x => x.boss))].filter(Boolean)); }
// share of a row's damage that went to the chosen targets (abilities are not split by target in the data, so they are scaled)
function ddShare(r) { const f = S.ddtg || ''; if (!f) return 1; const tot = r.tg.reduce((a, x) => a + x[1], 0) || 1, bn = ddBossNames(r.pull);
  const on = r.tg.filter(([n]) => f === 'boss' ? bn.has(n) : f === 'adds' ? !bn.has(n) : n === f).reduce((a, x) => a + x[1], 0); return on / tot; }
DRAW.dd = () => {
  if (!S.D.dd) { $('t_dd').innerHTML = '<tr><td class="muted">Diese Raid-Datei ist noch ohne Damage-Done-Daten. Sie wird beim nächsten Neuauswerten ergänzt.</td></tr>'; return; }
  const pulls = ddPulls(), rows = S.D.dd.filter(r => pulls.has(r.pull)), dur = S.D.pulls.filter(p => pulls.has(p.pull)).reduce((a, p) => a + (p.dur || 0), 0) || 1;
  // target list for the search box
  const tgs = new Map(); for (const r of rows) for (const [n, v] of r.tg) tgs.set(n, (tgs.get(n) || 0) + v);
  $('ddtglist').innerHTML = [...tgs].sort((a, b) => b[1] - a[1]).map(([n]) => `<option value="${esc(n)}">`).join('');
  for (const b of document.querySelectorAll('[data-ddtg]')) b.classList.toggle('on', (S.ddtg || '') === b.dataset.ddtg);
  if (document.activeElement !== $('ddtgq')) $('ddtgq').value = ['boss', 'adds', ''].includes(S.ddtg || '') ? '' : S.ddtg;
  const per = new Map();
  for (const r of rows) { const cls = (S.D.perf.find(x => x.player === r.player) || {}).cls, k = ddShare(r); if (!k) continue;
    const o = per.get(r.player) || { player: r.player, cls, dmg: 0, sch: {}, engi: 0, proc: 0, pet: 0, ab: new Map(), tg: new Map() }; per.set(r.player, o); for (const [n, v] of r.tg) o.tg.set(n, (o.tg.get(n) || 0) + v);
    for (const [ab, tot, , , , sch] of r.ab) { const v = tot * k; o.dmg += v; o.sch[sch] = (o.sch[sch] || 0) + v; const x = o.ab.get(ab) || [0, sch]; x[0] += v; o.ab.set(ab, x); const c = ddCat(ab, cls); if (c) o[c] += v; } }
  const all = [...per.values()], raid = all.reduce((a, o) => a + o.dmg, 0) || 1, top = Math.max(1, ...all.map(o => o.dmg));
  for (const o of all) { o.dps = Math.round(o.dmg / dur); o.share = Math.round(1000 * o.dmg / raid) / 10; o.dmg = Math.round(o.dmg); }
  const rsch = {}; for (const o of all) for (const [k, v] of Object.entries(o.sch)) rsch[k] = (rsch[k] || 0) + v;
  const bar = (sch, tot, w, tip = true) => Object.entries(sch).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const [n, c] = schoolOf(+k); return `<span style="width:${100 * v / tot * w}%;background:${c}"${tip ? ` title="${esc(n)}: ${fmt(Math.round(v))} (${Math.round(100 * v / tot)} %)"` : ''}></span>`; }).join('');
  $('ddschool').innerHTML = `<div class="ddbar big">${bar(rsch, raid, 1)}</div><div class="ddleg">${Object.entries(rsch).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const [n, c] = schoolOf(+k); return `<span><i style="background:${c}"></i>${esc(n)} ${Math.round(100 * v / raid)} %</span>`; }).join('')}</div>`;
  // the bar shows the player's top abilities and targets on mouse-over
  const tipOf = (o) => { const l = [...o.ab].sort((a, b) => b[1][0] - a[1][0]), t = o.dmg || 1, mx = l.length ? l[0][1][0] : 1, more = l.slice(8).reduce((a, x) => a + x[1][0], 0), tg = [...o.tg].sort((a, b) => b[1] - a[1]), tt = tg.reduce((a, x) => a + x[1], 0) || 1;
    return `<div class="wtt" style="color:${clsOf(o.player) || 'inherit'}">${esc(o.player)}</div><div class="ddt">${l.slice(0, 8).map(([n, [v, sch]]) => { const ic = abInfo(n.replace(/ \[.*\]$/, '')).ic; return `<span>${ic ? `<img src="https://wow.zamimg.com/images/wow/icons/small/${ic}.jpg" alt="">` : '<img alt="" hidden>'}${esc(n)}</span><i><u style="width:${100 * v / mx}%;background:${schoolOf(sch)[1]}"></u></i><b>${fmt(Math.round(v))}</b><small>${Math.round(100 * v / t)} %</small>`; }).join('')}${more ? `<span class="muted">+ ${l.length - 8} weitere</span><i></i><b>${fmt(Math.round(more))}</b><small>${Math.round(100 * more / t)} %</small>` : ''}</div>` +
      `<div class="wtf">Ziele: ${tg.slice(0, 3).map(([n, v]) => `${esc(n)} ${Math.round(100 * v / tt)} %`).join(' · ')}${tg.length > 3 ? ` · + ${tg.length - 3} weitere` : ''}</div>`; };
  const list = sorted('dd', all, (a, b) => b.dmg - a.dmg);
  const ex = (v) => v ? fmt(Math.round(v)) : '<span class="muted">–</span>';
  $('t_dd').innerHTML = head('dd', [['Spieler', 'player'], ['Schaden', 'dmg', 1], ['DPS', 'dps', 1], ['Anteil', 'share', 1], ['Nach Schadensart', null], ['Engineering', 'engi', 1], ['Consumables & Procs', 'proc', 1], ['Pets & Totems', 'pet', 1]]) + '<tbody>' +
    list.map(o => `${prow(o.player)}<td class="pname">${esc(o.player)}</td><td class="n">${fmt(o.dmg)}</td><td class="n">${fmt(o.dps)}</td><td class="n">${o.share.toLocaleString('de-DE')} %</td><td class="ddbc hastip"><div class="ddbar">${bar(o.sch, o.dmg || 1, o.dmg / top, false)}</div><div class="tip">${tipOf(o)}</div></td><td class="n">${ex(o.engi)}</td><td class="n">${ex(o.proc)}</td><td class="n">${ex(o.pet)}</td></tr>`).join('') + '</tbody>';
  ddPlayer(rows, dur);
};
// casts per minute against the #1 log of the same spec on the same boss (Warcraft Logs, data/wcl-top.json)
const NO_CPM = new Set(['Melee', 'Auto Shot', 'Shoot', 'Shoot Bow', 'Shoot Crossbow', 'Throw', 'Wand']);
const coreTal = (nodes, cpm) => { const T = (S.data.talents || {}).n || {}; return (nodes || []).filter(([id]) => T[id] && T[id][7] && (cpm[T[id][6]] || 0) >= 0.5).map(([id]) => String(id)); };
const coreMatch = (c, myb, myCore) => { const cn = new Set((c.nodes || []).map(([id]) => String(id))), bn = new Set(myb.map(([id]) => String(id))); return myCore.every(id => cn.has(id)) && coreTal(c.nodes, c.cpm || {}).every(id => bn.has(id)); };
const talSim = (a, b) => { const m = new Map((a || []).map(([id, r]) => [String(id), r])); let s0 = 0, ta = 0, tb = 0; for (const [, r] of a || []) ta += r; for (const [id, r] of b) { tb += r; s0 += Math.min(r, m.get(String(id)) || 0); } return s0 / Math.max(ta, tb, 1); };
// talents that differ between the top log and the player: [spell id, top rank, own rank]
function talDiff(top, mine) { const T = (S.data.talents || {}).n || {}, a = new Map((top || []).map(([id, r]) => [String(id), r])), b = new Map((mine || []).map(([id, r]) => [String(id), r])), out = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) { const x = a.get(id) || 0, y = b.get(id) || 0; if (x !== y && T[id]) out.push([T[id][5], x, y, T[id][1], T[id][6] || 'Talent ' + T[id][5], id]); } return out.sort((p, q) => (q[1] - q[2]) - (p[1] - p[2])); }
// rotation grade per boss kill: main spells of the spec (casts per minute, uptime for debuffs) against the median of the 5 best logs with the same core talents
const GRADES = [[95, 'S', '#ff8000'], [85, 'A', '#a335ee'], [75, 'B', '#4f8cff'], [65, 'C', '#1eff00'], [50, 'D', '#e0b341'], [0, 'F', '#e05a4f']];
const gradeOf = (v) => GRADES.find(([m]) => v >= m);
const mainSpells = (cls, spec) => { const M = S.main || {}, k = `${cls}|${spec}`; return (M.manual || {})[k] || (M.auto || {})[k] || []; };
function topCompare(player, pulls) {
  const w = S.wcl && S.wcl.players && S.wcl.players[player]; if (!w || !S.D.casts) return [];
  if (!S.top) { loadTop(); return []; }
  const T = (S.data.talents || {}).n || {}, actNode = new Map(Object.entries(T).filter(([, v]) => v[7]).map(([id, v]) => [v[6], id])), out = [];
  for (const pl of S.D.pulls.filter(p => p.kind === 'boss' && p.kill && pulls.has(p.pull))) {
    const f = fightOf(w, pl), top = f && S.top[`${f[6]}|${f[7]}|${f[8]}|${f[3]}`]; if (!top || top.v !== 4) continue;
    const cr = S.D.casts.find(x => x.pull === pl.pull && x.player === player), pr = S.D.perf.find(x => x.pull === pl.pull && x.player === player); if (!cr || !pr) continue;
    const alive = pr.alive || pl.dur || 60, min = alive / 60, mine = Object.fromEntries(cr.c.map(([n, k]) => [n, Math.round(100 * k / min) / 100]));
    const upr = ((S.D.up || []).find(x => x.pull === pl.pull && x.player === player) || { u: [] }).u, myUp = Object.fromEntries(upr.map(([n, sec]) => [n, Math.min(100, Math.round(100 * sec / alive))]));
    for (const [n, sec] of Object.entries(f[9] || {})) if (myUp[n] == null && sec > 0) myUp[n] = Math.min(100, Math.round(100 * sec / alive)); // own buffs of older raids: uptime from Warcraft Logs
    const sets = (S.D.talents || {})[player] || [], myb = ((sets.find(x => x.pulls.includes(pl.pull)) || sets[0]) || {}).nodes || [], myCore = coreTal(myb, mine), sig = [...myCore].sort().join(',');
    const bn = new Set(myb.map(([id]) => String(id)));
    const bench = (top.bench || []).filter(b => b.n).find(b => b.sig === sig) || (top.bench || []).filter(b => b.n).find(b => { const l = b.logs[0], ln = new Set(l.nodes.map(([id]) => String(id))); return myCore.every(id => ln.has(id)) && coreTal(l.nodes, b.cpm).every(id => bn.has(id)); });
    if (!bench) { out.push({ pull: pl, top, none: true }); continue; }
    // Sunder Armor is shared work: it does not count if another player kept it up longer on this boss
    const oth = (S.D.up || []).filter(x => x.pull === pl.pull && x.player !== player).map(x => [x.player, Math.round(100 * Math.max(0, ...x.u.filter(([n]) => n === 'Sunder Armor' || n === 'Sundered Armor').map(([, sec]) => sec)) / (pl.dur || 1))]).sort((a, b) => b[1] - a[1])[0];
    const sund = oth && oth[1] >= 30 && oth[1] > (myUp['Sunder Armor'] || 0) ? oth : null, bval = (b, { n, m, sum }) => sum ? sum.reduce((a, x) => a + (b.cpm[x] || 0), 0) : ((m === 'up' ? b.up : b.cpm) || {})[n] || 0;
    // main spells: talents the player does not have are left out, as are spells the benchmark does not use
    // own buffs (Slice and Dice) count with their uptime; as long as one side has no uptime they count with casts per minute
    const bup = { ...bench.up, ...bench.bu }, asUp = (x) => !x.buff ? x : (bench.bu || {})[x.n] != null && (myUp[x.n] != null || !mine[x.n]) ? { ...x, m: 'up' } : { ...x, m: 'cpm' };
    const spells = mainSpells(top.cls, top.spec).map(asUp).filter((x) => (!actNode.has(x.n) || bn.has(String(actNode.get(x.n)))) && bval({ up: bup, cpm: bench.cpm }, x) >= (x.m === 'up' ? 5 : 0.5) && !(sund && x.n === 'Sunder Armor'))
      .map((x) => { const { n, m, sum } = x, b = Math.round(100 * bval({ up: bup, cpm: bench.cpm }, x)) / 100, y = bval({ up: myUp, cpm: mine }, x); return { n, m, b, y, r: b ? y / b : 0, ic: sum ? [...sum].sort((p, q) => (bench.cpm[q] || 0) - (bench.cpm[p] || 0))[0] : n }; });
    const score = spells.length ? Math.round(100 * spells.reduce((a, x) => a + Math.min(1, x.r), 0) / spells.length) : null;
    const tc = bench.cpm, rows = [...new Set([...Object.keys(tc), ...Object.keys(mine)])].filter(n => !NO_CPM.has(n) && ((tc[n] || 0) >= 1 || (mine[n] || 0) >= 1))
      .map(n => { const t = tc[n] || 0, m = mine[n] || 0, d = t ? Math.round(100 * (m - t) / t) : null, low = t >= 1 && d <= -15 && t - m >= 0.5; return { n, t, m, d, low, dc: Math.round((m - t) * min) }; }).sort((a, b) => b.t - a.t || b.m - a.m);
    out.push({ pull: pl, sund: mainSpells(top.cls, top.spec).some(x => x.n === 'Sunder Armor') ? sund : null, top, bench, spells, score, rows, myb, core: new Set([...myCore, ...bench.core]), dps: pr.dps, dur: pl.dur });
  }
  return out;
}
const rateCol = (r) => r >= 0.95 ? 'var(--ok)' : r >= 0.6 ? 'var(--warn)' : 'var(--bad)'; // like everywhere: green, yellow, red
const cpmF = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// radar chart: one corner per main spell, dashed ring = benchmark (100 %), filled shape = the player (capped at 150 %)
function radarSvg(spells) {
  const n = spells.length, W = 460, H = 336, cx = W / 2, cy = H / 2, R = 84, ang = (i) => -Math.PI / 2 + 2 * Math.PI * i / n, pt = (i, v) => [cx + Math.cos(ang(i)) * R * v, cy + Math.sin(ang(i)) * R * v];
  if (n < 3) return '';
  const ring = (v, cl) => `<polygon points="${spells.map((_, i) => pt(i, v).join(',')).join(' ')}" class="${cl}"/>`;
  const sc = (r) => Math.min(1.5, r) / 1.5 * 1.0; // 150 % = outer ring
  const mePts = spells.map((x, i) => pt(i, sc(x.r)).join(',')).join(' ');
  const axes = spells.map((_, i) => { const [x, y] = pt(i, 1); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" class="rdax"/>`; }).join('');
  const dots = spells.map((x, i) => { const [px, py] = pt(i, sc(x.r)), c = rateCol(x.r); return `<circle cx="${px}" cy="${py}" r="4" style="fill:${c}" stroke="#111"/>`; }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="rdsvg">${ring(1, 'rdring')}${ring(0.5, 'rdring')}${axes}${ring(1 / 1.5, 'rdbench')}<polygon points="${mePts}" class="rdme"/>${dots}</svg>`;
}
function radarLabels(spells) {
  const n = spells.length, W = 460, H = 336, cx = W / 2, cy = H / 2, R = 84;
  return spells.map((x, i) => { const a = -Math.PI / 2 + 2 * Math.PI * i / n, lx = cx + Math.max(-162, Math.min(162, Math.cos(a) * (R + 94))), ly = cy + Math.sin(a) * (R + 44), ic = abInfo(x.ic).ic, id = idOf(x.ic);
    const c = rateCol(x.r), val = x.m === 'up' ? `${x.y} / ${x.b} %` : `${cpmF(x.y)} / ${cpmF(x.b)}`;
    return `<div class="rdl" style="left:${(100 * lx / W).toFixed(1)}%;top:${(100 * ly / H).toFixed(1)}%"${id ? ` data-wowhead="spell=${id}&domain=forever"` : ''}>${ic ? `<img src="https://wow.zamimg.com/images/wow/icons/medium/${ic}.jpg" alt="">` : ''}<div><b style="color:${c}">${x.r > 2 ? '> 200' : Math.round(100 * x.r)} %</b> <span class="muted">${val}</span></div><small>${esc(x.n)}</small></div>`; }).join('');
}
// one card per boss pull: rotation grade (kills with Warcraft Logs data) next to the DPS graph
const clock0 = (t) => { const a = Math.floor(Math.abs(t)); return `${t <= -1 ? '−' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`; };
const DD_MK = { cd: ['Damage CD', 'var(--bad)'], tr: ['Trinket', 'var(--info)'], pot: ['Potion', 'var(--ok)'] };
// damage aimed at a boss that takes 99 % less while its add lives (parser: waste); the add of each boss by name
const SHIELD_ADD = { 'Sonya Darkhallow': 'Avatar' };
const wasteBad = (w) => w.w >= 2000 && w.w / (w.w + w.a) >= 0.1;
function wasteText(pu, pl) {
  if (!pu.shield) return ''; const w = (S.D.waste || []).find(x => x.pull === pu.pull && x.player === pl), add = SHIELD_ADD[aggEnc(pu)] || 'Add', boss = aggEnc(pu).split(' ')[0]; if (!w) return '';
  const pct = Math.round(100 * w.w / (w.w + w.a || 1)), tip = [...w.ab.map(([n, v]) => `${n}: ${fmt(v)}`), ...(w.s ? [`Nebenbei, zählt nicht (AoE, laufende DoTs): ${fmt(w.s)}`] : [])].join('\n');
  return `<p class="muted"${tip ? ` data-tip="${esc(tip)}"` : ''}><i class="shl"></i>${add} lebt ${pu.shield.map(([a, b]) => `${clock0(a)}–${clock0(b)}`).join(', ')}: ${w.w ? `<b class="${wasteBad(w) ? 'bad' : 'warn'}">${fmt(w.w)}</b> Schaden auf ${esc(boss)} verschwendet (${pct < 1 ? 'unter 1' : pct} % deines Schadens in der Phase)` : `<span class="ok">kein Schaden auf ${esc(boss)} verschwendet</span>`}</p>`;
}
// DPS graph: smoothed over 15 s (single 5 s steps jump with every big crit) next to the average of the other DPS, so a dip of the player can be told from a phase where nobody does damage
const CURVES = new Map();
function dpsCurve(pull, pl) {
  const pu = S.D.pulls.find(p => p.pull === pull) || {}, dur = pu.dur || 1, n = Math.max(1, Math.ceil(dur / 5)), P = new Map(S.D.perf.filter(x => x.pull === pull).map(x => [x.player, x]));
  const T = new Map((S.D.timeline || []).filter(x => x.pull === pull).map(x => [x.player, x])), end = (p) => { const t = T.get(p); return t && t.dead != null ? Math.min(dur, t.dead) : dur; };
  const secs = (i, e) => Math.max(0, Math.min(5, e - i * 5)), rows = (S.D.dd || []).filter(x => x.pull === pull && x.tl);
  // damage and seconds alive of a 15 s window around step i
  const win = (l, i) => { let d = 0, s = 0; for (const [tl, e] of l) for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) { const w = secs(j, e); if (w > 0) { d += tl[j] || 0; s += w; } } return s >= 2 ? d / s : null; };
  const me = rows.filter(x => x.player === pl).map(x => [x.tl, end(pl)]), oth = (P.get(pl) || {}).role === 'DPS' ? rows.filter(x => x.player !== pl && (P.get(x.player) || {}).role === 'DPS').map(x => [x.tl, end(x.player)]) : [];
  const a = [], b = []; for (let i = 0; i < n; i++) { a.push(i * 5 < end(pl) ? win(me, i) : null); b.push(oth.length ? win(oth, i) : null); }
  const avg = (l) => { const v = l.filter(x => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; }, ma = avg(a), mb = avg(b);
  // at least 10 s below 60 % of the own average while the others are near or above theirs
  const dips = []; if (oth.length) a.forEach((v, i) => { if (v == null || b[i] == null || v >= ma * 0.6 || b[i] < mb * 0.8) return; const l = dips[dips.length - 1]; if (l && l[1] === i * 5) l[1] = Math.min(end(pl), i * 5 + 5); else dips.push([i * 5, Math.min(end(pl), i * 5 + 5)]); });
  const t = T.get(pl) || { gaps: [] };
  return { pu, dur, a, b, ma, mb, oth: oth.length, dips: dips.filter(([x, y]) => y - x >= 10), gaps: t.gaps || [], dead: t.dead, max: Math.max(1, ...a.map(x => x || 0), ...b.map(x => x || 0)) };
}
function dpsChart(cv, pl, mx) {
  const col = clsOf(pl) || 'var(--acc)', { pu, dur } = cv, W = 600, H = 170, B = 10, id = pu.pull;
  // damage cooldowns, trinkets and potions as markers in the DPS graph
  const ev = S.D.events.filter(e => e.pull === id && e.player === pl && (e.kind === 'Trinket' || e.kind === 'Potion' || e.kind === 'Racial' || (e.kind === 'Cooldown' && !DEF_CD[e.spell] && !NON_DMG_CD.has(e.spell)))).sort((a, b) => a.t - b.t);
  const mkOf = (e) => e.kind === 'Trinket' ? 'tr' : e.kind === 'Potion' ? 'pot' : 'cd', X = (t) => Math.max(0, Math.min(W, W * t / dur)), Y = (v) => H - B - (H - B - 8) * v / mx;
  CURVES.set(id, { ...cv, ev, pl });
  // markers stand above the graph with a line down to their time: events within 4 s form one group, groups that would touch go to the next row (340 px = narrowest card)
  const grp = []; for (const e of ev) { const g = grp[grp.length - 1]; if (g && e.t - g[0].t <= 4) g.push(e); else grp.push([e]); }
  const ends = [], LH = 38;
  const mk = grp.map(g => { const t = g[0].t, x = Math.min(W - 1, X(t)), w = Math.max(22 * g.length, 34) + 4, m = Math.max(g.length * 11 + 2, Math.min(340 - g.length * 11 - 2, 340 * x / W));
    let ln = ends.findIndex(e => e <= m - w / 2); if (ln < 0) ln = ends.length; ends[ln] = m + w / 2;
    return `<i class="dmkl" style="left:${(100 * x / W).toFixed(2)}%;top:${ln * LH + 24}px"></i><div class="dmk" style="left:clamp(${g.length * 11 + 2}px, ${(100 * x / W).toFixed(2)}%, calc(100% - ${g.length * 11 + 2}px));top:${ln * LH}px"><div class="dmki">${g.map(e => { const k = mkOf(e), nm = PRETTY_BACK[e.spell] || e.spell, { id, ic } = abInfo(nm), iid = ICON_ITEM[e.spell];
      const href = iid ? `item=${iid}` : id ? `spell=${id}` : '', img = DD_MK_ICON[e.spell] || ic ? `https://wow.zamimg.com/images/wow/icons/small/${DD_MK_ICON[e.spell] || ic}.jpg` : '';
      return `<a ${href ? `href="https://www.wowhead.com/forever/${href}" data-wowhead="${href}&domain=forever"` : ''} target="_blank" rel="noopener" data-wh-icon-added="true" data-wh-rename-link="false" style="--hc:${DD_MK[k][1]}" aria-label="${esc(e.spell + ' · ' + clock0(e.t))}">${img ? `<img src="${img}" alt="">` : `<span class="ph">${esc(e.spell[0])}</span>`}</a>`; }).join('')}</div><span>${clock0(t)}</span></div>`; }).join('');
  // line through the middle of each step, drawn to the edges of the time alive
  const line = (l, e) => { const p = l.map((v, i) => v == null ? null : [Math.min(i * 5 + 2.5, e), v]).filter(Boolean); if (!p.length) return []; return [[0, p[0][1]], ...p, [e, p[p.length - 1][1]]].map(([t, v]) => [X(t).toFixed(1), Y(v).toFixed(1)]); };
  const str = (l) => l.map(p => p.join(',')).join(' '), e = cv.dead != null ? Math.min(dur, cv.dead) : dur, me = line(cv.a, e), ot = line(cv.b, dur), rect = (x, y, c, top = 0, h = H) => `<rect x="${X(x).toFixed(1)}" width="${Math.max(0, X(y) - X(x)).toFixed(1)}" y="${top}" height="${h}" class="${c}"/>`;
  const raw = mx / 3, mag = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 5, 10].map(k => k * mag).find(k => k >= raw) || raw, ys = []; for (let v = st; v < mx * 0.97; v += st) ys.push(v);
  const ts = dur > 420 ? 120 : dur > 150 ? 60 : 30, xs = []; for (let t = 0; t < dur - ts * 0.35; t += ts) xs.push(t);
  const idle = cv.gaps.reduce((s, [x, y]) => s + y - x, 0), span = ([x, y]) => `${clock0(x)}–${clock0(y)}`, big = cv.dips.slice().sort((p, q) => (q[1] - q[0]) - (p[1] - p[0])).slice(0, 3).sort((p, q) => p[0] - q[0]);
  const txt = [big.length ? `<span class="warn">Eingebrochen, während die anderen weiter Schaden machten:</span> ${big.map(span).join(', ')}` : cv.oth ? 'Keine längeren Einbrüche gegenüber den anderen.' : '', idle >= 5 ? `Untätig: ${Math.round(idle)} s` : ''].filter(Boolean).join(' · ');
  return `<div class="dhead"><b>DPS-Verlauf</b> <span class="muted">${cv.oth ? `andere DPS im Schnitt ${fmt(Math.round(cv.mb))}` : ''}</span></div><div class="dwrap" style="padding-top:${ends.length * LH}px"><div class="dplot" data-cv="${esc(id)}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="ddsvg">${(pu.shield || []).map(([a, b]) => rect(a, b, 'shb')).join('')}${cv.dips.map(([a, b]) => rect(a, b, 'ddip', 0, H - B)).join('')}` +
    `${ys.map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" class="dgrid"/>`).join('')}${me.length ? `<polygon points="${me[0][0]},${H - B} ${str(me)} ${me[me.length - 1][0]},${H - B}" fill="${col}" fill-opacity=".16"/>` : ''}${ot.length ? `<polyline points="${str(ot)}" class="doth"/>` : ''}<polyline points="${str(me)}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>` +
    `${cv.gaps.map(([a, b]) => rect(a, b, 'didle', H - 6, 6)).join('')}${cv.dead != null ? rect(e, dur, 'ddead') : ''}</svg>${ys.map(v => `<span class="dyl" style="top:${(100 * Y(v) / H).toFixed(1)}%">${fmt(v)}</span>`).join('')}${cv.dead != null && dur - e > dur * 0.08 ? `<span class="dtot" style="left:${(100 * e / dur).toFixed(1)}%">tot</span>` : ''}<i class="dhov" hidden></i><div class="dread" hidden></div></div>${mk}</div>` +
    `<div class="dax">${xs.map(t => `<span style="left:${(100 * t / dur).toFixed(2)}%">${clock0(t)}</span>`).join('')}<span class="end">${clock0(dur)}</span></div>${txt ? `<p class="muted">${txt}</p>` : ''}${wasteText(pu, pl)}`;
}
// values under the mouse or finger
const curveOut = (keep) => { for (const x of document.querySelectorAll('.dplot .dhov:not([hidden]),.dplot .dread:not([hidden])')) if (x.parentNode !== keep) x.hidden = true; };
for (const n of ['pointermove', 'pointerdown']) document.addEventListener(n, (ev) => {
  const el = ev.target.closest && ev.target.closest('.dplot'), c = el && CURVES.get(el.dataset.cv); curveOut(el); if (!c) return;
  const r = el.getBoundingClientRect(), f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), t = f * c.dur, i = Math.min(c.a.length - 1, Math.floor(t / 5)), h = el.querySelector('.dhov'), d = el.querySelector('.dread'), v = (x) => x == null ? '–' : fmt(Math.round(x));
  const near = c.ev.filter(e => Math.abs(e.t - t) <= Math.max(3, c.dur * 0.012)).map(e => e.spell), idle = c.gaps.some(([a, b]) => t >= a && t <= b);
  h.style.left = d.style.left = 100 * f + '%'; d.classList.toggle('l', f > 0.5);
  d.innerHTML = `<b>${clock0(t)}</b><br>${esc(c.pl)}: ${c.dead != null && t > c.dead ? 'tot' : v(c.a[i]) + ' DPS'}${c.oth ? `<br><span class="muted">Andere: ${v(c.b[i])} DPS</span>` : ''}${idle ? '<br><span class="bad">untätig</span>' : ''}${near.length ? '<br>' + esc([...new Set(near)].join(', ')) : ''}`;
  h.hidden = d.hidden = false; });
document.addEventListener('pointerleave', () => curveOut(null));
function bossCards(player, rows) {
  const pulls = ddPulls(), cmp = topCompare(player, pulls), host = (S.wcl && S.wcl.host) || 'https://forever.warcraftlogs.com', by = new Map(cmp.map(c => [c.pull.pull, c])), tl = new Map(rows.filter(r => r.tl && r.tl.length).map(r => [r.pull, r]));
  const sc = cmp.filter(c => c.score != null), avg = sc.length ? Math.round(sc.reduce((a, c) => a + c.score, 0) / sc.length) : null, list = S.D.pulls.filter(p => p.kind === 'boss' && pulls.has(p.pull) && (by.has(p.pull) || tl.has(p.pull)));
  if (!list.length) return '<p class="muted">Rotation und DPS-Verlauf gibt es nur für Boss-Kämpfe.</p>';
  const top = avg != null ? (() => { const [, L, col] = gradeOf(avg); return `<div class="rdavg"><span class="grade" style="--gc:${col}"><b>${L}</b></span><div><b>Ø ${avg}/100</b> über ${sc.length} Boss-Kill${sc.length > 1 ? 's' : ''}</div></div>`; })() : S.topP && !S.top ? '<p class="muted">Lade Top-Logs …</p>' : '';
  const cvs = new Map(list.filter(p => tl.has(p.pull)).map(p => [p.pull, dpsCurve(p.pull, player)])), top5 = (p) => Math.max(...list.filter(x => cvs.has(x.pull) && aggEnc(x) === aggEnc(p)).map(x => cvs.get(x.pull).max)); // same scale for all tries on a boss
  const leg = `<div class="ddleg"><span><i class="l" style="border-color:${clsOf(player) || 'var(--acc)'}"></i>${esc(player)}</span><span><i class="a"></i>Andere DPS im Schnitt</span><span><i class="dl1"></i>Eingebrochen</span><span><i class="dl2"></i>Untätig</span></div><div class="ddleg">${sc.length ? '<span><i class="b"></i>Median der Top-Logs</span><span><i class="m"></i>Du</span>' : ''}<span>Icon-Rand:</span>${Object.values(DD_MK).map(([n, c]) => `<span><i style="background:${c}"></i>${n}</span>`).join('')}</div>`;
  return `<div class="rdtop">${top}<div>${leg}</div></div><div class="rdgrid">` + list.map(p => { const c = by.get(p.pull), t = tl.get(p.pull), chart = t ? dpsChart(cvs.get(p.pull), player, top5(p)) : '', pr = S.D.perf.find(x => x.pull === p.pull && x.player === player) || {};
    const wipe = p.kill ? 'Kill' : `Wipe${p.bossHp != null ? ` bei ${fmt(p.bossHp)} %` : ''}`, more = list.filter(x => aggEnc(x) === aggEnc(p)).length > 1 ? ' #' + tryNo(p) : '';
    const hd = (g = '') => `<div class="rdh"><div><h3>${esc(aggEnc(p))}${more}</h3><div class="muted"><span class="${p.kill ? 'ok' : 'bad'}">${wipe}</span> · ${clock0(p.dur || 0)}${pr.dps ? ` · ${fmt(pr.dps)} DPS` : ''}</div></div>${g}</div>`;
    if (!c || c.none) return `<div class="rdcard">${hd()}${c ? '<p class="muted">Keine Note: Unter den besten 40 Logs der Spec hat keins deine Kern-Talente (aktive Talente, die du benutzt, z. B. Holy Shock).</p>' : p.kill && S.top ? '<p class="muted">Keine Note: Für diesen Kill fehlen noch Vergleichsdaten von Warcraft Logs.</p>' : ''}${chart}</div>`;
    const [, L, col] = c.score != null ? gradeOf(c.score) : [0, '–', 'var(--muted)'];
    const logs = c.bench.logs.map(l => `<a href="${host}/reports/${encodeURIComponent(l.code)}#fight=${l.fight}&type=${/Restoration|Holy|Discipline/.test(c.top.spec) ? 'healing' : 'damage-done'}&source=${l.actor}" target="_blank" rel="noopener" title="${esc(l.name)} · ${fmt(l.amount)}">#${l.pos}</a>`).join(' ');
    const diff = c.myb.length ? talDiff(c.bench.logs[0].nodes, c.myb) : [];
    const dl = diff.length ? `<details class="topdiff"><summary>${diff.length} Talente anders als ${esc(c.bench.logs[0].name)} (#${c.bench.logs[0].pos})</summary><ul>${diff.sort((p, q) => (c.core.has(q[5]) ? 1 : 0) - (c.core.has(p[5]) ? 1 : 0)).map(([sp, x, y, , nm, id]) => `<li${c.core.has(id) ? ' class="warn"' : ''}><a href="https://www.wowhead.com/forever/spell=${sp}" target="_blank" rel="noopener">${esc(nm)}</a> <span class="${c.core.has(id) ? '' : 'muted'}">Top ${x} · du ${y}</span></li>`).join('')}</ul></details>` : '';
    const tab = `<details class="topdiff"><summary>Alle Zauber (CPM)</summary><table class="topt"><thead><tr><th>Zauber</th><th class="n">Top CPM</th><th class="n">Du CPM</th><th class="n">Abweichung</th></tr></thead><tbody>${c.rows.map(r => `<tr><td>${abLink0(r.n)}</td><td class="n">${cpmF(r.t)}</td><td class="n">${cpmF(r.m)}</td><td class="n ${r.low ? 'warn' : 'muted'}" title="${r.d == null ? '' : (r.d > 0 ? '+' : '') + r.d + ' %'}">${r.dc ? (r.dc > 0 ? '+' : '−') + Math.abs(r.dc) + (Math.abs(r.dc) === 1 ? ' Cast' : ' Casts') : '±0'}</td></tr>`).join('')}</tbody></table></details>`;
    const sn = c.sund ? `<p class="muted">Sunder Armor zählt hier nicht mit: <span style="color:${clsOf(c.sund[0]) || 'inherit'}">${esc(c.sund[0])}</span> hat ihn länger gehalten (${c.sund[1]} %).</p>` : '';
    return `<div class="rdcard">${hd(`<div class="grade" style="--gc:${col}"><b>${L}</b><small>${c.score ?? '–'}/100</small></div>`)}<div class="rdtwo"><div>${c.spells.length >= 3 ? `<div class="rdwrap">${radarSvg(c.spells)}${radarLabels(c.spells)}</div>` : '<p class="muted">Zu wenige Hauptzauber für das Diagramm.</p>'}</div>
      <div>${chart}${sn}<p class="muted">Vergleich mit ${c.bench.n} Top-Log${c.bench.n > 1 ? 's' : ''}: ${logs}</p>${dl}${tab}</div></div></div>`; }).join('') + '</div>';
}
function ddPlayer(rows, dur) {
  const pl = S.hl && rows.some(r => r.player === S.hl) ? S.hl : null; $('ddpcard').hidden = !pl; if (!pl) return;
  const mine = rows.filter(r => r.player === pl), cls = (S.D.perf.find(x => x.player === pl) || {}).cls, ab = new Map(), tg = new Map(), mt = {};
  for (const r of mine) { const k = ddShare(r); for (const [n, tot, hits, crits, mx, sch, dot] of r.ab) { const o = ab.get(n) || { ab: n, dmg: 0, hits: 0, crits: 0, max: 0, sch, dot }; o.dmg += tot * k; o.hits += hits; o.crits += crits; o.max = Math.max(o.max, mx); ab.set(n, o); }
    for (const [n, v] of r.tg) tg.set(n, (tg.get(n) || 0) + v); for (const [x, v] of Object.entries(r.mt || {})) mt[x] = (mt[x] || 0) + v; }
  const tot = [...ab.values()].reduce((a, o) => a + o.dmg, 0) || 1;
  const list = sorted('ddab', [...ab.values()].map(o => ({ ...o, dmg: Math.round(o.dmg), pct: Math.round(1000 * o.dmg / tot) / 10, critp: o.hits ? Math.round(100 * o.crits / o.hits) : 0, avg: o.hits ? Math.round(o.dmg / o.hits) : 0, cat: DD_CAT[ddCat(o.ab, cls)] || '' })), (a, b) => b.dmg - a.dmg);
  $('ddptitle').innerHTML = `<span style="color:${clsOf(pl) || 'inherit'}">${esc(pl)}</span> <span class="muted small">· ${fmt(Math.round(tot))} Schaden, ${fmt(Math.round(tot / dur))} DPS</span>`;
  $('t_ddab').innerHTML = head('ddab', [['Fähigkeit', 'ab'], ['Schule', null], ['Schaden', 'dmg', 1], ['Anteil', 'pct', 1], ['Treffer', 'hits', 1], ['Crit', 'critp', 1], ['Ø', 'avg', 1], ['Max', 'max', 1], ['Art', 'cat']]) + '<tbody>' +
    list.map(o => { const m = o.ab.match(/^(.*) \[(.*)\]$/), [sn, sc] = schoolOf(o.sch); return `<tr><td>${m ? `${abLink0(m[1])} <span class="muted">(${esc(m[2])})</span>` : abLink0(o.ab)}${o.dot ? ' <span class="muted small">(DoT)</span>' : ''}</td><td><span class="ddsch" style="--c:${sc}">${esc(sn)}</span></td><td class="n">${fmt(o.dmg)}</td><td class="n">${o.pct.toLocaleString('de-DE')} %</td><td class="n">${fmt(o.hits)}</td><td class="n">${o.critp} %</td><td class="n">${fmt(o.avg)}</td><td class="n">${fmt(o.max)}</td><td class="muted small">${esc(o.cat)}</td></tr>`; }).join('') + '</tbody>';
  const tt = [...tg.values()].reduce((a, v) => a + v, 0) || 1;
  $('t_ddtg').innerHTML = '<tbody>' + [...tg].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, v]) => `<tr class="ddtgr${S.ddtg === n ? ' on' : ''}" data-ddtgname="${esc(n)}"><td>${esc(n)}</td><td class="n">${fmt(v)}</td><td class="n muted">${Math.round(100 * v / tt)} %</td></tr>`).join('') + '</tbody>';
  const sw = Object.values(mt).reduce((a, v) => a + v, 0);
  const MT = [['hit', 'Hit', '#6c9'], ['crit', 'Crit', '#e0b341'], ['glancing', 'Glancing', '#8ab'], ['block', 'Block', '#a98'], ['miss', 'Miss', '#c66'], ['dodge', 'Dodge', '#d85'], ['parry', 'Parry', '#e55']];
  $('ddmt').innerHTML = sw ? `<div class="ddbar">${MT.filter(([k]) => mt[k]).map(([k, n, c]) => `<span style="width:${100 * mt[k] / sw}%;background:${c}" title="${n}: ${mt[k]}"></span>`).join('')}</div><div class="ddleg">${MT.filter(([k]) => mt[k]).map(([k, n, c]) => `<span><i style="background:${c}"></i>${n} ${mt[k]} (${Math.round(100 * mt[k] / sw)} %)</span>`).join('')}</div>${(mt.parry || 0) >= Math.max(3, 0.03 * sw) ? '<p class="small warn">Auffällig viele Parrys: Gegner parieren nur von vorne, also vermutlich oft vor dem Gegner gestanden.</p>' : ''}` : '<p class="muted small">Keine eigenen Nahkampf-Schläge in dieser Auswahl.</p>';
  $('ddtop').innerHTML = bossCards(pl, mine);
}
document.addEventListener('click', (ev) => { const b = ev.target.closest && ev.target.closest('[data-ddtg],[data-ddtgname]'); if (!b) return;
  if (b.dataset.ddtgname != null) S.ddtg = S.ddtg === b.dataset.ddtgname ? '' : b.dataset.ddtgname; else S.ddtg = b.dataset.ddtg; DRAW.dd(); });
document.addEventListener('change', (ev) => { if (ev.target.id === 'ddtgq') { S.ddtg = ev.target.value.trim(); DRAW.dd(); } });
DRAW.overview = () => { if (S.tl !== S.me) S.tl = null; drawMe(); drawTimeline(); };
// elixir columns: ok = no remark, low = weaker version (orange !)
const ELIX = {
  hp: { name: 'Health', best: 'Elixir of Greater Fortitude', ok: ['Elixir of Greater Fortitude', 'Elixir of the Phalanx'], low: ['Elixir of Fortitude', 'Elixir of Lesser Fortitude', 'Elixir of Minor Fortitude'] },
  armor: { name: 'Armor', best: 'Elixir of Greater Defense', ok: ['Elixir of Greater Defense', 'Elixir of Superior Defense', 'Elixir of the Phalanx'], low: ['Elixir of Defense', 'Elixir of Lesser Defense', 'Elixir of Minor Defense'] },
  agi: { name: 'Agility', best: 'Elixir of the Mongoose', ok: ['Elixir of the Mongoose', 'Elixir of Greater Agility'], low: ['Elixir of Agility', 'Elixir of Lesser Agility', 'Elixir of Minor Agility', 'Elixir of Ferocity', 'Elixir of Cunning'] },
  str: { name: 'Strength', best: 'Juju Power', ok: ['Juju Power', 'Elixir of the Grizzly', 'Elixir of Greater Strength'], low: ['Elixir of Strength', 'Elixir of Ogre Strength', 'Elixir of Minor Strength', 'Elixir of Brute Force', 'Elixir of Ferocity'] },
  ap: { name: 'Attack Power', best: 'Winterfall Firewater', ok: ['Winterfall Firewater', 'Juju Might', 'Distilled Firewater'], low: [] },
  regen: { name: "Troll's Blood", best: "Troll's Blood Elixir", ok: ["Major Troll's Blood Elixir", "Mighty Troll's Blood Elixir", "Troll's Blood Elixir"], low: ["Lesser Troll's Blood Elixir", "Minor Troll's Blood Elixir"] },
  arthas: { name: 'Gift of Arthas', best: 'Gift of Arthas', ok: ['Gift of Arthas'], low: [] },
  sp: { name: 'Spell Power', best: 'Greater Arcane Elixir', ok: ['Greater Arcane Elixir'], low: ['Arcane Elixir', 'Lesser Arcane Elixir'] },
  school: { name: 'Schul-Elixier', best: 'Elixir of Shadow Power', ok: ['Elixir of Shadow Power', 'Elixir of Greater Firepower', 'Elixir of Frost Power', 'Elixir of Nature Power', 'Elixir of Holy Power', 'Elixir of Fire Power'], low: [] },
  mana: { name: 'Mana Regen', best: 'Greater Mageblood Elixir', ok: ['Greater Mageblood Elixir'], low: ['Mageblood Elixir', 'Lesser Mageblood Elixir', 'Minor Mageblood Elixir'] },
  int: { name: 'Intellect', best: 'Elixir of the Owl', ok: ['Elixir of the Owl', 'Elixir of Sages'], low: ['Elixir of the Sages', 'Elixir of Greater Intellect', 'Elixir of Intellect', 'Elixir of Lesser Intellect', 'Elixir of Cunning'] },
  spi: { name: 'Spirit', best: 'Elixir of the Whale', ok: ['Elixir of the Whale', 'Elixir of Greater Spirit'], low: ['Elixir of Spirit', 'Elixir of Lesser Spirit', 'Elixir of Minor Spirit', 'Elixir of the Sages'] },
  holy: { name: 'Holy Power', best: 'Elixir of Holy Power', ok: ['Elixir of Holy Power'], low: [] },
  fire: { name: 'Fire Power', best: 'Elixir of Fire Power', ok: ['Elixir of Greater Firepower', 'Elixir of Fire Power'], low: [] },
  crit: { name: 'Crit', best: 'Elixir of the Owl', ok: ['Elixir of the Owl', 'Elixir of Sages', 'Elixir of the Whale', 'Elixir of the Mongoose'], low: [] },
  chili: { name: 'Dragonbreath Chili', best: 'Dragonbreath Chili', item: 12217, ok: ['Dragonbreath Chili'], low: [] },
  heal: { name: 'Healing', best: "Greater Cleric's Elixir", ok: ["Greater Cleric's Elixir"], low: ["Cleric's Elixir", "Lesser Cleric's Elixir", "Minor Cleric's Elixir"] },
};
const ROLES = [
  { key: 'tank', name: 'Tanks', cols: ['hp', 'armor', 'agi', 'str', 'ap', 'sp', 'holy', 'regen', 'arthas', 'chili'] },
  { key: 'phys', name: 'Physical DPS', cols: ['hp', 'agi', 'str', 'ap', 'sp', 'holy', 'mana', 'fire', 'chili'] },
  { key: 'caster', name: 'Caster DPS', cols: ['hp', 'sp', 'school', 'mana', 'crit'] },
  { key: 'healer', name: 'Heiler', cols: ['hp', 'heal', 'mana', 'crit'] },
];
const CASTER_DPS = new Set(['MAGE', 'WARLOCK', 'PRIEST Shadow', 'SHAMAN Elemental', 'DRUID Balance']);
function roleGroup(r) { if (r.role === 'Tank') return 'tank'; if (r.role === 'Healer') return 'healer'; return CASTER_DPS.has(r.cls) || CASTER_DPS.has(r.cls + ' ' + r.spec) ? 'caster' : 'phys'; }
// optional columns: shown, but no warning and not part of the total
const OPT = new Set(['fire', 'chili', 'regen']);
// since the Dec 22 hotfix Dragonbreath Chili (like Shadow and Frost Oil) no longer scales with spell power: spell power is only optional for warrior and druid tanks, and spell power and Fire Power do nothing for pure melee
function optCols(r, g) { if (g !== 'tank' && g !== 'phys') return []; return r.cls === 'HUNTER' ? ['fire'] : g === 'tank' ? [...(r.cls === 'PALADIN' ? [] : ['sp']), 'regen', 'chili'] : ['chili']; }
function relevantCols(r, g) {
  if (g === 'tank') return ROLES.find(x => x.key === g).cols.filter(c => !OPT.has(c) && ((c !== 'sp' && c !== 'holy') || r.cls === 'PALADIN')); // spell power: only paladin tanks (their own spells), warriors and druids got it only through chili and oils
  if (g !== 'phys') return ROLES.find(x => x.key === g).cols;
  // Elixir of Holy Power is a school elixir and stacks with Greater Arcane Elixir: its own column for paladins
  if (['PALADIN Retribution', 'PALADIN Holy Shock'].includes(r.cls + ' ' + r.spec)) return ['hp', 'agi', 'str', 'ap', 'sp', 'holy', 'mana'];
  if (r.cls + ' ' + r.spec === 'SHAMAN Enhancement') return ['hp', 'agi', 'str', 'ap', 'sp', 'mana'];
  if (r.cls === 'HUNTER') return ['hp', 'agi', 'ap'];
  return ['hp', 'agi', 'str', 'ap'];
}
// uptime over the selected boss pulls, weighted by how long the player was alive in each (from the per-pull rows); older raid files: present at the pull = 100 %
function upRows(player) { const pulls = allSel() ? [...selBoss()] : [S.pull]; return S.D.perf.filter(x => x.player === player && pulls.includes(x.pull)); }
function upPct(rows, fn) { let w = 0, on = 0; for (const x of rows) { const a = x.alive || 1; w += a; on += a * Math.min(1, fn(x)); } return w ? Math.round(100 * on / w) : 0; }
const SCHOOL_ELIX = { shadow: { label: 'Shadow Power', ok: ['Elixir of Shadow Power'], low: [] }, fire: { label: 'Fire Power', ok: ['Elixir of Greater Firepower', 'Elixir of Fire Power'], low: [] }, // Greater Firepower is not in Forever's data, Fire Power is the fire elixir
  frost: { label: 'Frost Power', ok: ['Elixir of Frost Power'], low: [] }, nature: { label: 'Nature Power', ok: ['Elixir of Nature Power'], low: [] } };
// schools a spec deals damage in (agreed with the guild)
const SPEC_SCHOOLS = { 'WARLOCK Affliction': ['shadow'], 'WARLOCK Demonology': ['shadow'], 'WARLOCK Destruction': ['shadow', 'fire'], 'MAGE Fire': ['fire'], 'MAGE Frost': ['frost'], 'MAGE Arcane': ['fire'],
  'PRIEST Shadow': ['shadow'], 'SHAMAN Elemental': ['nature', 'fire'], 'DRUID Balance': ['nature'] };
// Arcane mages (Wowhead Forever): the Arcane Fire builds (e.g. 32/16/3, deep 35/13/3) do a large part of their damage with Fire Blast, Pyroblast and Ignite,
// so their school follows the second tree in the talents; without talent data Fire
// optional: shown in the tooltip, not part of the column (Affliction/Demonology: only Hellfire, 5–8 % of their boss damage)
const SPEC_SCHOOLS_OPT = { 'WARLOCK Affliction': ['fire'], 'WARLOCK Demonology': ['fire'] };
function specSchools(r) {
  if (r.cls === 'MAGE' && r.spec === 'Arcane' && r.tal) { const [, f, fr] = r.tal.split('/').map(Number); return fr > f && fr >= 10 ? ['frost'] : f >= 10 ? ['fire'] : null; }
  return SPEC_SCHOOLS[r.cls + ' ' + r.spec] || null;
}
function elixirStats() {
  // per player: for each column the share of boss pulls with an ok / weaker elixir of that column
  const boss = bossIds(), pulls = allSel() ? [...selBoss()] : [S.pull];
  const out = new Map();
  for (const r of S.D.perf.filter(x => x.pull === NIGHT)) {
    const g = roleGroup(r), rel = relevantCols(r, g), rows = S.D.perf.filter(x => x.player === r.player && pulls.includes(x.pull));
    const o = { player: r.player, group: g, rel, opt: optCols(r, g), n: rows.length, cols: {}, cls: r.cls };
    for (const c of ROLES.find(x => x.key === g).cols) { const e = ELIX[c]; let ok = 0, low = 0; const used = new Map();
      // Winterfall/Distilled Firewater only raise melee attack power: hunters need Juju Might
      const okL = c === 'ap' && r.cls === 'HUNTER' ? ['Juju Might'] : e.ok;
      const upOf = (x, list) => x.bup ? Math.max(0, ...list.map(n => x.bup[n] || 0)) : ((x.buffs || '').split('|').some(n => list.includes(n)) ? 1 : 0);
      for (const x of rows) { const b = (x.buffs || '').split('|'); const hit = b.find(n => okL.includes(n)), weak = b.find(n => e.low.includes(n));
        if (hit) { ok++; used.set(hit, (used.get(hit) || 0) + 1); } else if (weak) { low++; used.set(weak, (used.get(weak) || 0) + 1); } }
      const pct = c === 'chili' ? (rows.length ? Math.round(100 * (ok + low) / rows.length) : 0) : upPct(rows, x => upOf(x, [...okL, ...e.low]));
      o.cols[c] = { pct, low, used: [...used].sort((a, b) => b[1] - a[1]) };
      // school elixirs: one per school, they all stack; each school the spec deals damage in counts, the column is their average
      const sch = c === 'school' && specSchools(r);
      if (sch) { const parts = sch.map(k => { const S0 = SCHOOL_ELIX[k]; return { k, p: upPct(rows, x => upOf(x, [...S0.ok, ...S0.low])), weak: rows.some(x => S0.low.some(n => (x.bup ? x.bup[n] : 0) > 0) && !S0.ok.some(n => (x.bup ? x.bup[n] : 0) > 0)) ? S0.low[0] : null }; });
        o.cols[c] = { pct: Math.round(parts.reduce((a, x) => a + x.p, 0) / parts.length), low: parts.filter(x => x.weak).length, used: parts.filter(x => x.weak).map(x => [x.weak, 1]), tip: [...parts.map(x => `${SCHOOL_ELIX[x.k].label}: ${x.p} %${x.weak ? ` (teils nur ${x.weak})` : ''}`), ...(SPEC_SCHOOLS_OPT[r.cls + ' ' + r.spec] || []).map(k => `${SCHOOL_ELIX[k].label} (optional): ${upPct(rows, x => upOf(x, [...SCHOOL_ELIX[k].ok, ...SCHOOL_ELIX[k].low]))} %`)].join('\n') }; } }
    o.total = rel.length ? Math.round(rel.reduce((a, c) => a + o.cols[c].pct, 0) / rel.length) : 0;
    out.set(r.player, o);
  }
  return out;
}
// weaker spell power / fire power elixir is fine for warriors and other non-hybrid melee
const weakOk = (o, c) => (c === 'sp' || c === 'fire') && (o.group === 'tank' || o.group === 'phys') && !['PALADIN', 'SHAMAN'].includes(o.cls);
function elixirFlags() {
  const keep = S.pull; S.pull = NIGHT; const st = elixirStats(); S.pull = keep; const fl = [];
  for (const o of st.values()) for (const c of o.rel) { const x = o.cols[c];
    if (x.pct < lim('elix')[0]) fl.push({ player: o.player, area: 'elix', item: ELIX[c].name, text: `${ELIX[c].name}${ELIX[c].name.endsWith('Elixier') ? '' : '-Elixier'}: nur ${x.pct} % Uptime in den Boss-Kämpfen` });
    if (x.low && !weakOk(o, c)) fl.push({ player: o.player, area: 'elix', item: ELIX[c].name, sub: true, text: `${ELIX[c].name}: schwächere Version (${x.used.filter(([n]) => ELIX[c].low.includes(n)).map(([n]) => n).join(', ')}) auf ${x.low} Boss-Pulls` }); }
  return fl;
}
DRAW.consumables = () => {
  const upCat = (r, c, fb) => { const rs = upRows(r.player).filter(x => x.cup); return rs.length ? upPct(rs, x => x.cup[c] || 0) : r[fb]; };
  const rows = sorted('cons', S.D.perf.filter(inPull).map(r => ({ ...r, blasted: (blastedOf(r.player) || []).reduce((a, x) => a + x[1], 0), flaskpct: upCat(r, 'flask', 'flaskpct'), foodpct: upCat(r, 'food', 'foodpct'), alcpct: upCat(r, 'alcohol', 'alcpct'), cost: cost(r.player, 'cons').gold })), (a, b) => a.flaskpct - b.flaskpct || a.player.localeCompare(b.player));
  // one line per player: value and icons, the names are in the tooltips
  const icons = (text) => String(text || '').replace(/ \(\d+\)/g, '').split(', ').filter(Boolean).map(icoOnly).join('');
  const cell = (k, text, pct, none, noneCls) => `<td><span class="c1"><span class="pc1 ${text ? limCls(k, pct ?? 0) : noneCls}">${text ? `${pct ?? 0} %` : none}</span>${icons(text)}</span></td>`;
  const scr = rows.some(r => r.scroll), word = (f) => { const v = (f.text.match(/(\d+) %/) || [])[1]; return v != null && v !== '0' ? `${f.item} ${v} %` : `${f.item} fehlt`; };
  $('t_cons').innerHTML = head('cons', [['Spieler', 'player'], ...[['Flask', 'flaskpct'], ['Food', 'foodpct'], ['Alkohol', 'alcpct'], ['Weapon Buff', 'wbpct'], ...(S.D.blasted ? [['Blasted Lands', 'blasted']] : [])].map(([l, f]) => [l, f, 1]), ...(scr ? [['Scrolls', 'scroll']] : []), ...(isOffi() ? [['<span class="coin"></span>Kosten', 'cost', 1], ['Auffällig', null]] : [])]) + '<tbody>' +
    rows.map(r => { const fl = consFlags(r.player); return prow(r.player) + `<td>${esc(r.player)}${flagMark(fl)}</td>` + cell('flask', r.flask, r.flaskpct, 'keine', 'bad') +
      cell('food', r.food, r.foodpct, 'keins', 'warn') + cell('alc', r.alcohol, r.alcpct, 'keiner', 'muted') + cell('wb', r.weapon, r.wbpct, 'keiner', 'bad') + (S.D.blasted ? `<td><span class="c1">${(blastedOf(r.player) || []).map(([n, k]) => `${k > 1 ? `<span>${k}×</span>` : ''}${icoOnly(n)}`).join('') || '<span class="bad">keiner</span>'}</span></td>` : '') + (scr ? `<td><span class="c1">${icons(r.scroll)}</span></td>` : '') +
      (isOffi() ? goldCell(cost(r.player, 'cons')) + `<td class="rem1">${fl.map(f => `<span class="${f.sub ? 'warn' : 'bad'}" data-tip="${esc(f.text + (f.list && f.list.length ? `\n${f.listLabel}:\n${f.list.join('\n')}` : ''))}">${esc(word(f))}</span>`).join('')}</td>` : '') + '</tr>'; }).join('') + '</tbody>';
  // elixirs by role
  const st = elixirStats(); let html = '';
  for (const role of ROLES) {
    const ps = [...st.values()].filter(o => o.group === role.key); if (!ps.length) continue;
    // optional columns go to the right; one that is required for somebody here (spell power with a paladin tank) stays a normal column
    const isOpt = (c) => !ps.some(o => o.rel.includes(c)) && (OPT.has(c) || ps.some(o => o.opt.includes(c))), ecols = [...role.cols.filter(c => !isOpt(c)), ...role.cols.filter(isOpt)];
    const name = 'el_' + role.key, rows2 = sorted(name, ps.map(o => { const x = { player: o.player, total: o.total }; for (const c of ecols) x[c] = o.rel.includes(c) || o.opt.includes(c) ? o.cols[c].pct : -1; return x; }), (a, b) => a.total - b.total || a.player.localeCompare(b.player));
    html += `<h3>${role.name}</h3><div class="wrap"><table class="elix">` + head(name, [['Spieler', 'player'], ...ecols.map(c => [c === 'school' ? schoolHead(ps) : iconHead(ELIX[c].best, ELIX[c].name, isOpt(c)), c, 1]), ['Gesamt', 'total', 1]]) + '<tbody>' +
      rows2.map(x => { const o = st.get(x.player);
        return prow(x.player) + `<td>${esc(x.player)}</td>` + ecols.map(c => { const op = o.opt.includes(c); if (!o.rel.includes(c) && !op) return '<td class="n muted">—</td>'; const v = o.cols[c];
          const weak = weakOk(o, c) ? [] : v.used.filter(([n]) => ELIX[c].low.includes(n)).map(([n]) => n);
          return `<td class="n" title="${op ? 'Optional, zählt nicht in Gesamt\n' : ''}${esc(v.tip || v.used.map(([n, k]) => `${n}: ${k}×`).join('\n') || 'nicht benutzt')}"><span class="${op ? (v.pct >= lim('elix')[0] ? 'ok' : 'muted') : limCls('elix', v.pct)}">${v.pct} %</span>${weak.length ? ex('sub', 'Schwächere Version: ' + weak.join(', ')) : ''}</td>`; }).join('') +
          `<td class="n"><b class="${limCls('elix', o.total)}">${o.total} %</b></td></tr>`; }).join('') + '</tbody></table></div>';
  }
  $('elixirs').innerHTML = html;
};
const TOTALS = { 'Σ Potions': 'Potion', 'Σ Runes & Healthstone': 'Rune' };
DRAW.cooldowns = () => {
  const ev = S.D.events.filter(inPullEv).filter(e => e.spell !== 'Holy Power'), kindOf = new Map(S.D.events.map(e => [e.spell, e.kind === 'Cooldown' ? CD_CAT[e.spell] || 'CdOff' : e.kind])); for (const [k, v] of Object.entries(TOTALS)) kindOf.set(k, v);
  const by = new Map();
  for (const e of ev) { const r = by.get(e.player) || { player: e.player }; r[e.spell] = (r[e.spell] || 0) + 1;
    if (e.kind === 'Potion') r['Σ Potions'] = (r['Σ Potions'] || 0) + 1; if (e.kind === 'Rune') r['Σ Runes & Healthstone'] = (r['Σ Runes & Healthstone'] || 0) + 1; by.set(e.player, r); }
  const tot = new Map(); for (const r of by.values()) for (const k of Object.keys(r)) if (k !== 'player') tot.set(k, (tot.get(k) || 0) + r[k]);
  const order = { Potion: 0, Rune: 1, Other: 2, Engineering: 3, Racial: 4, Trinket: 5, CdOff: 6, CdDef: 7, CdUtil: 8 };
  const cols = [...tot.keys()].sort((a, b) => (order[kindOf.get(a)] ?? 9) - (order[kindOf.get(b)] ?? 9) || (TOTALS[a] ? 1 : 0) - (TOTALS[b] ? 1 : 0) || tot.get(b) - tot.get(a));
  const names = { Potion: 'Potions (geteilter CD)', Rune: '<span data-tip="Zwei getrennte Cooldowns: Demonic Rune und Dark Rune teilen sich einen, Healthstone, Whipper Root Tuber und Night Dragon\'s Breath einen anderen.">Runes, Healthstone & Whipper Root</span>', Other: 'Other', Engineering: 'Engineering', Racial: 'Racials', Trinket: 'Trinkets', CdOff: 'Offensive Cooldowns', CdDef: 'Defensive Cooldowns', CdUtil: 'Utility Cooldowns' };
  const rows = sorted('cd', [...by.values()].map(r => { const o = { ...r, cost: cost(r.player, 'pot').gold }; for (const c of cols) { o[c] = o[c] || 0; if (!TOTALS[c]) { const g = '__g:' + kindOf.get(c); o[g] = (o[g] || 0) + o[c]; } } return o; }), (a, b) => a.player.localeCompare(b.player));
  for (const p of S.D.perf.filter(r => r.pull === NIGHT)) if (!by.has(p.player) && S.pull === NIGHT) { /* nobody without uses is listed */ }
  const st = S.sort.cd || {}, sf = st.field;
  const edge = (i) => (i === 0 || kindOf.get(cols[i - 1]) !== kindOf.get(cols[i]) ? ' gs' : '') + (i === cols.length - 1 || kindOf.get(cols[i + 1]) !== kindOf.get(cols[i]) ? ' ge' : '');
  let top = `<tr><th rowspan="2" data-sort="cd" data-field="player" class="${sf === 'player' ? 'sorted' : ''}">Spieler</th>`, sub = '<tr>';
  for (let i = 0; i < cols.length;) { const k = kindOf.get(cols[i]); let n = 0; while (i + n < cols.length && kindOf.get(cols[i + n]) === k) n++;
    const gf = Object.keys(TOTALS).find(t => TOTALS[t] === k) || '__g:' + k;
    top += `<th colspan="${n}" class="group ${sf === gf ? 'sorted' : ''}" data-sort="cd" data-field="${esc(gf)}" data-num="1">${names[k] || k}</th>`;
    for (let j = 0; j < n; j++) { const c = cols[i + j];
      sub += `<th class="n vert${edge(i + j)}${TOTALS[c] ? ' total' : ''}${sf === c ? ' sorted' : ''}" data-sort="cd" data-field="${esc(c)}" data-num="1">${TOTALS[c] ? 'Σ gesamt' : iconHead(c)}</th>`; }
    i += n; }
  if (isOffi()) top += `<th rowspan="2" class="n gs${sf === 'cost' ? ' sorted' : ''}" data-sort="cd" data-field="cost" data-num="1"><span class="coin"></span>Kosten</th>`;
  top += '</tr>';
  const body = rows.map(r => { const fl = flags(r.player, 'cd');
    return prow(r.player) + `<td class="${sf === 'player' ? 'sorted' : ''}">${esc(r.player)}${flagMark(fl)}</td>` + cols.map((c, i) => {
      const n = r[c] || 0, k = TOTALS[c], cf = fl.filter(f => f.item === c || (k && f.item === k));
      const cls = 'n' + edge(i) + (TOTALS[c] ? ' total' : '') + (sf === c || sf === '__g:' + kindOf.get(c) ? ' sorted' : '');
      if (!n && !cf.length) return `<td class="${cls} muted">·</td>`;
      if (TOTALS[c] || !n) return `<td class="${cls}"><span class="${cf.length && isOffi() ? 'warn' : ''}">${n}</span>${flagMark(cf)}</td>`;
      const on = S.cdp === r.player && S.cds === c;
      return `<td class="${cls}"><button class="cnt${cf.length && isOffi() ? ' warn' : ''}" aria-pressed="${on}" data-cdp="${esc(r.player)}" data-cds="${esc(c)}">${n}</button>${flagMark(cf)}</td>`; }).join('') + (isOffi() ? goldCell(cost(r.player, 'pot'), sf === 'cost' ? 'sorted' : '') : '') + '</tr>'; }).join('');
  $('t_cd').innerHTML = `<thead>${top}${sub}</tr></thead><tbody>${body || '<tr><td class="muted">Nichts benutzt.</td></tr>'}</tbody>`;
  // S.cds: one spell, or a whole group when coming from the overview (__pot = potions, __cd = cooldowns, racials, trinkets)
  const GRP = { __pot: ['Alle Potions', ['Potion']], __cd: ['Alle Cooldowns, Racials & Trinkets', ['Cooldown', 'Racial', 'Trinket']] };
  $('cd_title').textContent = S.cdp ? (GRP[S.cds] ? GRP[S.cds][0] : S.cds) + ' – ' + S.cdp : 'Klick oben auf eine Zahl, um die Zeitpunkte zu sehen';
  const evs = S.cdp ? S.D.events.filter(e => inPullEv(e) && e.player === S.cdp && (GRP[S.cds] ? GRP[S.cds][1].includes(e.kind) : e.spell === S.cds)).sort((a, b) => +a.pull - +b.pull || a.t - b.t) : [];
  $('t_cdevents').innerHTML = S.cdp ? '<thead><tr><th class="nosort">Spieler</th><th class="nosort">Spell / Item</th><th class="n nosort">Sekunde</th><th class="nosort">Pull</th></tr></thead><tbody>' +
    evs.map(e => prow(e.player) + `<td>${esc(e.player)}</td><td>${link(e.spell)}</td><td class="n">${sec(e.t)}</td><td class="muted">${esc(pullLabel(e.pull))}</td></tr>`).join('') + '</tbody>' : '';
};
DRAW.cc = () => {
  const by = new Map();
  const able = (r) => ['WARRIOR', 'ROGUE', 'MAGE', 'SHAMAN', 'PALADIN'].includes(r.cls) || (r.cls === 'HUNTER' && r.spec === 'Beast Mastery');
  for (const r of S.D.perf) if (r.pull === S.pull && able(r)) by.set(r.player, { player: r.player, interrupts: 0, stuns: 0, late: 0, t: new Set() });
  for (const c of S.D.cc.filter(inPullEv)) { const r = by.get(c.player) || { player: c.player, interrupts: 0, stuns: 0, late: 0, t: new Set() }; if (c.kind === 'Interrupt') r.interrupts++; else r.stuns++; r.t.add(c.target); by.set(c.player, r);
    for (const [pl] of c.late || []) { const q = by.get(pl) || { player: pl, interrupts: 0, stuns: 0, late: 0, t: new Set() }; q.late++; by.set(pl, q); } }
  const rows = [...by.values()].sort((a, b) => b.interrupts + b.stuns - a.interrupts - a.stuns);
  $('t_ccsum').innerHTML = '<thead><tr><th class="nosort">Spieler</th><th class="n nosort">Interrupts</th><th class="n nosort">Stuns</th><th class="nosort">Ziele</th></tr></thead><tbody>' +
    (rows.map(r => prow(r.player, 'click' + (S.ccp === r.player ? ' sel' : ''), `data-ccp="${esc(r.player)}" tabindex="0"`) + `<td>${esc(r.player)}</td><td class="n ${r.interrupts || r.late ? '' : 'muted'}">${r.interrupts}${r.late ? ` <span class="muted" data-tip="${esc(r.late + '× hätte der Interrupt auch noch gesessen, aber jemand anderes war schneller')}">(+${r.late})</span>` : ''}</td><td class="n ${r.stuns ? '' : 'muted'}">${r.stuns}</td><td class="muted">${esc([...r.t].slice(0, 6).join(', '))}</td></tr>`).join('') || '<tr><td class="muted" colspan="4">Keine Interrupts oder Stuns.</td></tr>') + '</tbody>';
  $('cc_title').textContent = S.ccp ? 'Einzeln: ' + S.ccp : 'Einzeln: alle Spieler';
  const det = S.D.cc.filter(inPullEv).flatMap(c => [c, ...(c.late || []).map(([pl, sp, dt]) => ({ pull: c.pull, player: pl, kind: 'Interrupt', spell: sp, target: c.target, interrupted: c.interrupted, t: Math.round((c.t + dt) * 10) / 10, by: c.player, dt }))])
    .filter(c => !S.ccp || c.player === S.ccp).sort((a, b) => +a.pull - +b.pull || a.t - b.t);
  $('t_ccdetail').innerHTML = '<thead><tr><th class="n nosort">Sekunde</th><th class="nosort">Spieler</th><th class="nosort">Art</th><th class="nosort">Spell</th><th class="nosort">Ziel</th><th class="nosort">Unterbrochen</th><th class="nosort">Pull</th></tr></thead><tbody>' +
    det.map(c => prow(c.player) + `<td class="n">${fmt(c.t)}</td><td>${esc(c.player)}</td><td class="muted">${c.kind}${c.by ? ` <span class="small" data-tip="${esc(`${c.by} war ${fmt(c.dt)} s schneller. Der Interrupt hätte noch während der Cast-Zeit gesessen, also trotzdem gut.`)}">(eigentlich zu spät, ${esc(c.by)} war schneller)</span>` : ''}</td><td>${link(c.spell)}</td><td>${esc(c.target)}</td><td class="muted">${c.interrupted ? link(c.interrupted) : ''}</td><td class="muted">${esc(pullLabel(c.pull))}</td></tr>`).join('') + '</tbody>';
};
// avoidable part of a damage-taken row: all, not for tanks, or not for the primary target (whoever the source was hitting)
function avAmount(t, a, role) { if (!a) return 0; if (a === 'all') return t.amount; if (a === 'nontank') return role === 'Tank' ? 0 : t.amount; if (a === 'nonprimary') return Math.max(0, t.amount - (t.prim || 0)); return 0; }
const avAny = (t, A) => avAmount(t, A[t.ability], tankIn(S.D, t.player, t.pull) ? 'Tank' : '');
// what counts against a player: avoidable and not marked as harmless
const avRow = (t, A) => A[HARM].has(t.ability) ? 0 : avAny(t, A);
// avoidable hits of a death: harmless ones only if they did a good part of the damage
function deathAv(r, hits) {
  const H = avList()[HARM], tot = hits.reduce((a, h) => a + h.amount, 0), hs = hits.filter(h => H.has(h.ability) && isAvoid(r.player, h.ability, h.prim, r.pull)).reduce((a, h) => a + h.amount, 0), big = tot > 0 && hs / tot >= HARM_SHARE;
  return (ability, prim) => isAvoid(r.player, ability, prim, r.pull) && (big || !H.has(ability));
}
// prim: the hit was on the primary target, which can't avoid abilities set to "not for the primary target"
function isAvoid(player, ability, prim, pull) { return avoidIn(S.D, player, ability, prim, pull); }
const tryNo = (p) => (p.label.match(/#(\d+)/) || [])[1] || '';
const hitsOf = (D, d) => D.deathhits.filter(h => h.pull === d.pull && h.player === d.player && h.death === d.t);
function avoidIn(D, player, ability, prim, pull) { const a = avList()[ability]; return !a ? false : a === 'nonprimary' ? !prim : a === 'nontank' ? !tankIn(D, player, pull) : true; }
// what a death is put down to: the ability that did the most damage in the last 10 s (the killing blow is often just a small tick)
function deathCause(D, d) { const m = new Map(); for (const h of hitsOf(D, d)) m.set(h.ability, (m.get(h.ability) || 0) + h.amount); const t = [...m].sort((a, b) => b[1] - a[1])[0]; return t ? t[0] : d.killer === 'unknown' ? null : d.killer; }
// death recap: hits and heals of the last 10 s on one time line, own actions of the last 15 s, defensives that were ready
const DD_MK_ICON = { 'Mana Potion': 'inv_potion_76', 'Healing Potion': 'inv_potion_131', 'Thistle Tea': 'inv_drink_milk_05' };
const NON_DMG_CD = new Set(['Innervate', 'Mana Tide Totem', 'Evocation', 'Rebirth', 'Tranquility', 'Divine Favor', "Nature's Swiftness", 'Frenzied Regeneration', 'Death Coil', 'Insight', 'Inner Focus']);
const DEF_CD = { 'Shield Wall': 1800, 'Last Stand': 600, 'Retaliation': 1800, 'Divine Shield': 300, 'Divine Protection': 300, 'Blessing of Protection': 300, 'Lay on Hands': 3600, 'Ice Block': 300,
  'Evasion': 300, 'Frenzied Regeneration': 180, 'Barkskin': 60, 'Healthstone': 120, 'Major Healthstone': 120, 'Whipper Root Tuber': 120, "Night Dragon's Breath": 120, 'Greater Healthstone': 120 };
const clk = (x) => { const m = String(x || '').match(/(\d+):(\d+):(\d+)/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null; };
function defReady(r) {
  // defensives this player has used during the night, ready = not used within its cooldown before the death
  const p0 = clk((S.D.pulls.find(p => p.pull === r.pull) || {}).start), at = p0 != null ? p0 + r.t : null;
  const mine = S.D.events.filter(e => e.player === r.player && (DEF_CD[e.spell] || e.kind === 'Potion')).map(e => ({ sp: e.kind === 'Potion' ? 'Potion' : e.spell, at: (clk((S.D.pulls.find(p => p.pull === e.pull) || {}).start) ?? 0) + e.t }));
  const kinds = [...new Set(mine.map(m => m.sp))];
  return at == null ? [] : kinds.map(k => { const cd = k === 'Potion' ? 120 : DEF_CD[k], last = mine.filter(m => m.sp === k && m.at <= at).sort((a, b) => b.at - a.at)[0];
    return [k, !last || at - last.at >= cd, last ? Math.round(at - last.at) : null]; });
}
function deathRecap(r, hits) {
  const heals = (S.D.deathheals || []).filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t);
  const casts = (S.D.deathcasts || []).filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t);
  const ev = [...hits.map((h, i) => ({ ...h, k: 'hit', i })), ...heals.map(h => ({ ...h, k: 'heal' }))].sort((a, b) => a.dt - b.dt);
  const mx = Math.max(1, ...ev.map(h => h.amount)), dmg = hits.reduce((a, h) => a + h.amount, 0), hl = heals.reduce((a, h) => a + h.amount, 0);
  // avoidable hits get a red mark in front of the time, visible for everyone
  const last = hits[hits.length - 1], isAv = deathAv(r, hits);
  const rdt = (h) => { if (!isAv(h.ability, h.prim)) return `<span class="rdt">${fmt(h.dt)} s</span>`;
    const k = h === last; return `<span class="rdt" title="${k ? 'Tödlicher Treffer, war vermeidbar' : 'Vermeidbarer Treffer'}"><b class="avm">!</b>${fmt(h.dt)} s</span>`; };
  const line = ev.map(h => h.k === 'hit'
    ? `${rdt(hits[h.i])}<span>${abLink(h.ability)} <span class="muted">${esc(h.source)}</span></span><div class="hbar" style="width:${100 * h.amount / mx}%"></div><span class="n bad">−${fmt(h.amount)}${h.hp != null ? ` <span class="chip">${h.hp} % HP</span>` : ''}</span>`
    : `<span class="rdt">${fmt(h.dt)} s</span><span>${abLink(h.spell)} <span class="muted">von ${esc(h.healer)}</span></span><div class="hbar hheal" style="width:${100 * h.amount / mx}%"></div><span class="n ok">+${fmt(h.amount)}</span>`).join('');
  const ready = defReady(r);
  return `<div class="recap"><div class="rsum"><b>Letzte 10 s:</b> <span class="bad">${fmt(dmg)} Schaden</span> in ${hits.length} Treffern, <span class="ok">${fmt(hl)} Heilung</span> von ${new Set(heals.map(h => h.healer)).size} Heiler${new Set(heals.map(h => h.healer)).size === 1 ? '' : 'n'}</div>` +
    `<div class="hits recapl">${line || '<span class="muted">Keine Ereignisse.</span>'}</div>` +
    `<div class="rsum"><b>Eigene Aktionen (letzte 15 s):</b> ${casts.length ? casts.map(c => `${abLink(c.spell)} <span class="muted">${fmt(c.dt)} s</span>`).join(' · ') : '<span class="muted">keine</span>'}</div>` +
    (ready.length ? `<div class="rsum"><b>Defensive:</b> ${ready.map(([k, ok, ago]) => ok ? `<span class="chip cbad" title="War bereit">${k === 'Potion' ? 'Potion' : abLink(k)} bereit</span>` : `<span class="chip" title="Vor ${ago} s benutzt">${k === 'Potion' ? 'Potion' : abLink(k)} auf CD</span>`).join(' ')} <span class="muted small">nur was der Spieler an dem Abend überhaupt benutzt hat</span></div>` : '') + '</div>';
}
DRAW.deaths = () => {
  const names = [...new Set(S.D.perf.filter(r => r.pull === NIGHT).map(r => r.player))].sort();
  { const it = (n) => { const c = clsOf(n), k = clsKey(n); return `<span class="pname" style="color:${c || 'inherit'}">${k ? `<img src="https://wow.zamimg.com/images/wow/icons/small/classicon_${k.toLowerCase()}.jpg" alt="">` : ''}${esc(n)}</span>`; };
    $('deathplayer').innerHTML = `<div class="mepick"><button class="mebtn" id="dpbtn" aria-haspopup="listbox" aria-expanded="false">${S.dp ? it(S.dp) : 'Alle Spieler'} ▾</button>` +
      `<div class="melistbox" id="dplist" role="listbox" hidden><button role="option" data-dpick="" aria-selected="${!S.dp}" style="grid-column:1/-1">Alle Spieler</button>${names.map(n => `<button role="option" data-dpick="${esc(n)}" aria-selected="${n === S.dp}">${it(n)}</button>`).join('')}</div></div>`; }
  const rows = sorted('de', S.D.deaths.filter(r => inPullEv(r) && (!S.dp || r.player === S.dp)), (a, b) => +a.pull - +b.pull || a.t - b.t);
  let html = head('de', [['Sekunde', 't', 1], ['% des Pulls', 'pct', 1], ['Spieler', 'player'], ['Letzter Treffer', 'killer'], ['Quelle', 'source'], ['Schaden 10 s', 'dmg10', 1], ['Größte Anteile', null], ['Pull', 'pull']]) + '<tbody>';
  for (const r of rows) { const k = r.pull + '|' + r.player + '|' + r.t, open = S.open.has(k) || (S.dp && rows.length === 1 && !S.open.size);
    html += prow(r.player, 'click', `data-death="${esc(k)}" tabindex="0" aria-expanded="${open}"`) + `<td class="n">${fmt(r.t)}</td><td class="n ${r.kill ? 'bad' : r.pct < 80 ? 'warn' : 'muted'}">${r.pct} %</td><td>${esc(r.player)}</td><td>${abLink(r.killer)}${(() => { const hs = S.D.deathhits.filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t); const tot = hs.reduce((a, h) => a + h.amount, 0);
      const isAv = deathAv(r, hs), share = tot ? Math.round(100 * hs.filter(h => isAv(h.ability, h.prim)).reduce((a, h) => a + h.amount, 0) / tot) : 0;
      return (isAv(r.killer, r.prim) ? ex('bad pub', `Letzter Treffer war vermeidbar. ${share} % des Schadens der letzten 10 s kamen aus vermeidbaren Fähigkeiten.`) : share > 0 ? ex('bad pub', `Letzter Treffer war nicht vermeidbar, aber ${share} % des Schadens der letzten 10 s kamen aus vermeidbaren Fähigkeiten.`) : '') + (share > 0 ? `<span class="muted small"> ${share} %</span>` : ''); })()}</td><td class="muted">${esc(r.source)}</td><td class="n">${fmt(r.dmg10)}</td><td class="muted">${esc(r.top10)}</td><td class="muted">${esc(pullLabel(r.pull))}</td></tr>`;
    if (open) { const hits = S.D.deathhits.filter(h => h.pull === r.pull && h.player === r.player && h.death === r.t); const mx = Math.max(1, ...hits.map(h => h.amount));
      html += `<tr class="detail"><td colspan="8">${deathRecap(r, hits)}</td></tr>`; } }
  $('t_deaths').innerHTML = html + (rows.length ? '' : `<tr><td class="muted" colspan="8">${S.dp ? esc(S.dp) + ' ist hier nicht gestorben.' : 'Keine Tode.'}</td></tr>`) + '</tbody>';
};
// ---------- settings (officers only, kept in this browser) ----------
// Only what differs from the guild's standard is stored. It counts while the officer view is on, and only for raids from C.from on (own logs always).
const HARM = Symbol('harmless'), SET_KEY = 'rb-settings', AV_MODE = { all: 'Alle', nontank: 'Nicht für Tanks', nonprimary: 'Nicht für das primäre Ziel' };
// green from / yellow from, in percent uptime
const gapVal = (v) => Math.min(10, Math.max(0, Math.round(10 * +v) / 10 || 0)); // DPS, one decimal
const LIM_DEF = { flask: [95, 50], food: [95, 50], alc: [95, 50], wb: [95, 50], elix: [95, 50], deb: [80, 50], debHint: [85, 70], buff: [85, 70], praise: [95, 0], ench: [80, 33], enchGap: [1, 0] };
const dayOf = (file) => (String(file || '').match(/\d{4}-\d\d-\d\d/) || [''])[0];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const raidDay = () => S.evalFile ? dayOf(S.evalFile) : S.own ? '' : dayOf(S.raid);
const NOCFG = Object.freeze({ from: '', avoid: {}, harm: {}, swaps: {}, lim: {}, ench: {} }), SET_CARDS = ['avoid', 'swaps', 'cons', 'deb', 'ench'];
const CONS_LIM = ['flask', 'food', 'alc', 'wb', 'elix'], DEB_LIM = ['deb', 'debHint', 'buff', 'praise'];
// takes over only what the page knows, whatever a file or the storage contains
function cleanCfg(o) {
  const out = { from: '', avoid: {}, harm: {}, swaps: {}, lim: {}, ench: {} }, obj = (x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x) : [], pct = (v) => Math.min(100, Math.max(0, Math.round(+v)));
  if (!o || typeof o !== 'object') return out;
  if (/^\d{4}-\d\d-\d\d$/.test(o.from)) out.from = o.from;
  for (const [k, v] of obj(o.avoid)) if (v === '' || AV_MODE[v]) out.avoid[k] = v;
  for (const [k, v] of obj(o.harm)) if (typeof v === 'boolean') out.harm[k] = v;
  for (const [k, v] of obj(o.swaps)) { if (!TS_DEFAULT.some(d => d.name === k) || !v) continue; const x = {}; if (Number.isFinite(+v.stacks) && +v.stacks >= 1) x.stacks = Math.min(20, Math.round(+v.stacks)); if (typeof v.on === 'boolean') x.on = v.on; if (Object.keys(x).length) out.swaps[k] = x; }
  for (const [k, v] of obj(o.lim)) if (LIM_DEF[k] && Array.isArray(v) && v.length === 2 && v.every(x => Number.isFinite(+x))) out.lim[k] = k === 'enchGap' ? [gapVal(v[0]), 0] : [pct(v[0]), Math.min(pct(v[0]), pct(v[1]))];
  for (const [k, v] of obj(o.ench)) { if (!SPECS.includes(k)) continue; const x = {}; for (const [i, l] of obj(v)) if (ENCH_SLOTS.includes(+i) && l && typeof l === 'object') { // first version: only the list of the best ones
    const L = (a) => Array.isArray(a) ? [...new Set(a.filter(y => typeof y === 'string'))].slice(0, 60) : null, b = L(Array.isArray(l) ? l : l.b), sub = L(l.s); if (b && b.length) x[i] = sub ? { b, s: sub.filter(y => !b.includes(y)) } : { b }; } if (Object.keys(x).length) out.ench[k] = x; }
  return out;
}
let CFG = null;
function myCfg() {
  if (CFG) return CFG;
  let o = null; try { o = JSON.parse(localStorage.getItem(SET_KEY) || 'null'); } catch (e) { /* private mode or broken */ }
  if (!o) { // settings from before there was one page for all of them
    const old = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { return {}; } }; o = { avoid: old('rb-avoidable'), harm: old('rb-harmless'), swaps: old('rb-tankswap') };
    if (Object.values(o).some(x => x && Object.keys(x).length)) o.from = today(); }
  return CFG = cleanCfg(o);
}
const cfgFor = (file) => { const d = file === undefined ? raidDay() : dayOf(file), c = myCfg(); return isOffi() && c.from && (!d || d >= c.from) ? c : NOCFG; };
const cfg = () => cfgFor(undefined);
// two enchant lists (best, suboptimal, the rest counts as missing): for raids from this day on; older raids keep the old rules unless an officer applies his settings to them
const ENCH_DAY = '2026-12-30', enchNew = () => { const d = raidDay(); return !d || d >= ENCH_DAY || cfg() !== NOCFG; }, gearKey = () => JSON.stringify([enchNew(), cfg().ench, cfg().lim.ench || 0, cfg().lim.enchGap || 0]);
const lim = (k, file) => cfgFor(file).lim[k] || LIM_DEF[k];
const limCls = (k, v, good = 'ok', file) => { const [g, y] = lim(k, file); return v < y ? 'bad' : v < g ? 'warn' : good; };
// everything that was worked out with other settings has to go
function cfgChanged() {
  S.elixFl = null; S.playFl = null; if (O.extra) { O.extra = null; if (!$('offi').hidden && O.data) offiDraw(); }
  if (!S.D || O.busy) return;
  const e = gearKey();
  if (S.gearCfg !== e) { S.gearCfg = e; const D = S.D; S.gearP = Promise.resolve(S.gearP).catch(() => {}).then(() => S.D === D ? buildGear() : null); S.gearP.then(() => { if (S.D === D && !$('app').hidden && ['overview', 'gear'].includes(tab)) draw(); }).catch(() => {}); }
  if (!$('app').hidden) draw();
}
function saveCfg(c) { c.from = c.from || today(); CFG = cleanCfg(c); try { localStorage.setItem(SET_KEY, JSON.stringify(CFG)); S.setErr = ''; } catch (e) { S.setErr = 'Dein Browser speichert nichts (privates Fenster?). Die Einstellungen gelten nur, bis du die Seite schließt.'; } cfgChanged(); }
// harmless abilities: the guild's list from its day on, plus own changes
function harmSet(c, day) { const l = S.data.harmless || {}, loc = c.harm; return new Set([...new Set([...Object.keys(l), ...Object.keys(loc)])].filter(k => k in loc ? loc[k] : harmlessOn(l, k, day))); }
// day '' = own log; c = other settings than the ones that count for the open raid (settings page)
function avList(day, c) { const cc = c || (day === '' ? (isOffi() && myCfg().from ? myCfg() : NOCFG) : cfg()), o = { ...(S.data.avoid || {}) }, d = day ?? raidDay(); for (const [k, f] of Object.entries(S.data.avoidFrom || {})) if (d && d < f) delete o[k]; /* added later: older raids stay as they were */ for (const [k, v] of Object.entries(cc.avoid)) { if (v) o[k] = v; else delete o[k]; } o[HARM] = harmSet(cc, d); return o; }
// flask, food, alcohol, weapon buff: the raid file has the remarks for the standard limits, other limits need new ones
// Blasted Lands buffs: counted over the whole raid. Raids saved before Dec 30 have no data (null); the remark counts for raids from that day on
const blastedOf = (player) => S.D.blasted ? (S.D.blasted.find(x => x.player === player) || { items: [] }).items : null;
function consFlags(player) {
  const l = consFlags0(player), b = blastedOf(player);
  return b && !b.length && (!raidDay() || raidDay() >= '2026-12-30') ? [...l, { player, area: 'cons', item: 'Blasted Lands', text: 'Kein Blasted Lands Buff benutzt' }] : l;
}
function consFlags0(player) {
  const std = flags(player, 'cons'), D = [['flask', 'Flask', 'flaskpct', 'flask'], ['wb', 'Weapon Buff', 'wbpct', null], ['food', 'Food', 'foodpct', 'food'], ['alc', 'Alkohol', 'alcpct', 'alcohol']];
  if (D.every(([k]) => lim(k)[0] === LIM_DEF[k][0])) return std;
  const r = S.D.perf.find(x => x.pull === NIGHT && x.player === player), bp = bossIds(), rows = S.D.perf.filter(x => x.player === player && bp.has(x.pull) && x.cup); if (!r) return std;
  return D.flatMap(([k, label, f, c]) => { if (lim(k)[0] === LIM_DEF[k][0]) return std.filter(x => x.item === label);
    const u = c && rows.length ? upPct(rows, x => x.cup[c] || 0) : null, v = u ?? r[f] ?? 0;
    return v < lim(k)[0] ? [{ player, area: 'cons', item: label, ...(k === 'alc' ? { sub: true } : {}), text: u != null ? `${label}: nur ${v} % Uptime in den Boss-Kämpfen` : `${label} nur auf ${v} % der Boss-Pulls` }] : []; });
}
DRAW.damage = () => { DRAW.ff(); DRAW.damage2(); };
// timestamps of the avoidable hits of the highlighted player, for the abilities picked above (none picked = all in his list)
function avTimes(per2) {
  const el = $('avtimes'), o = per2.find(x => x.player === S.hl);
  if (!per2.length) { el.innerHTML = ''; return; }
  if (!o) { el.innerHTML = '<p class="muted small avt-hint">Klick auf einen Spieler, dann stehen hier die Zeitpunkte seiner Treffer.</p>'; return; }
  const pulls = allSel() ? selBoss() : new Set([S.pull]), abs = new Set(o.top.keys()), by = new Map(), seen = new Set(), A = avList();
  for (const h of S.D.avhits || []) { if (h.player !== o.player || !pulls.has(h.pull) || !abs.has(h.ability) || (A[h.ability] === 'nontank' && tankIn(S.D, h.player, h.pull))) continue;
    const k = h.pull + '|' + h.ability; if (seen.has(k)) continue; seen.add(k);
    for (const [t, a] of h.hits) (by.get(h.pull) || by.set(h.pull, []).get(h.pull)).push([t, h.ability, a]); }
  const order = S.D.pulls.map(p => p.pull).filter(id => by.has(id));
  if (!order.length) { el.innerHTML = `<p class="muted small avt-hint">Für ${esc(o.player)} gibt es zu dieser Auswahl keine Zeitpunkte (nur für Fähigkeiten auf der Gildenliste gespeichert).</p>`; return; }
  el.innerHTML = `<h3 class="avt-h">Zeitpunkte: ${esc(o.player)}</h3>` + order.map(id => { const l = by.get(id).sort((x, y) => x[0] - y[0]);
    return `<div class="avt-row"><div class="avt-pull">${esc(pullLabel(id))}</div><div class="avt-hits">${l.map(([t, ab, a]) => `<span class="avt"><b>${mmss(t)}</b> ${abLink0(ab)}${ab.startsWith('Melee (') ? ' <span class="muted">' + esc(ab.slice(6)) + '</span>' : ''} <span class="muted">${fmt(a)}</span></span>`).join('')}</div></div>`; }).join('');
}
DRAW.damage2 = () => {
  const av = avList(), rows = S.D.taken.filter(inPull);
  const by = new Map(); for (const r of rows) { const o = by.get(r.ability) || { ability: r.ability, source: r.source, boss: r.boss, amount: 0, players: new Set() }; o.amount += r.amount; o.players.add(r.player); by.set(r.ability, o); }
  const ab = sorted('ab', [...by.values()].map(o => ({ ...o, n: o.players.size })), (a, b) => b.amount - a.amount);
  $('t_abilities').innerHTML = head('ab', [['Fähigkeit', 'ability'], ['Quelle', 'source'], ['Boss', 'boss'], ['Schaden', 'amount', 1], ['Spieler', 'n', 1], ['Vermeidbar', null]]) + '<tbody>' +
    ab.map(o => `<tr><td>${abLink0(o.ability)}${o.ability.startsWith('Melee (') ? ' <span class="muted">' + esc(o.ability.slice(6)) + '</span>' : ''}${tipIcon(o.ability)}</td><td class="muted">${esc(o.source)}</td><td class="muted">${esc(o.boss)}</td><td class="n">${fmt(o.amount)}</td><td class="n">${o.n}</td><td>${av[o.ability] ? `${AV_MODE[av[o.ability]]}${av[HARM].has(o.ability) ? ' <span class="muted">(harmlos)</span>' : ''}` : '<span class="muted">—</span>'}</td></tr>`).join('') + '</tbody>';
  // the single pulls, not the stored sums: who tanks is decided per boss
  const per = new Map(), pulls = allSel() ? selBoss() : new Set([S.pull]);
  for (const r of S.D.taken) { if (!pulls.has(r.pull)) continue; const v = avAny(r, av); if (!v) continue; const o = per.get(r.player) || { player: r.player, amount: 0, top: new Map() }; o.amount += v; o.top.set(r.ability, (o.top.get(r.ability) || 0) + v); per.set(r.player, o); }
  $('avoidnote').textContent = Object.keys(av).length ? 'Summe der als vermeidbar markierten Fähigkeiten.' : 'Noch keine Fähigkeit ist als vermeidbar markiert.';
  // ability picker above the list: several can be active, none = all
  const abt = new Map(); for (const o of per.values()) for (const [k, v] of o.top) abt.set(k, (abt.get(k) || 0) + v);
  const H = av[HARM], abl = [...abt].sort((x, y) => H.has(x[0]) - H.has(y[0]) || y[1] - x[1]);
  for (const k of [...S.avSel]) if (!abt.has(k)) S.avSel.delete(k);
  $('avsel').innerHTML = abl.length ? abl.map(([k, v]) => `<span class="abwrap${H.has(k) ? ' harm' : ''}"${H.has(k) ? ' title="Harmlos: steht hier nur zur Info"' : ''}>${abBtn(k, v)}${tipIcon(k)}</span>`).join('') + (S.avSel.size ? '<button class="abtn clr" data-avclr="1">Alle zeigen</button>' : '') : '';
  const sel = S.avSel.size ? S.avSel : null;
  const per2 = [...per.values()].map(o => { const top = new Map([...o.top].filter(([k]) => !sel || sel.has(k))); const sum = (f) => [...top].filter(f).reduce((s, [, v]) => s + v, 0), harm = sel ? 0 : sum(([k]) => H.has(k)); return { ...o, top, harm, amount: sum(() => true) - harm }; }).filter(o => o.amount + o.harm > 0);
  const abMax = new Map(); for (const o of per2) for (const [k, v] of o.top) abMax.set(k, Math.max(abMax.get(k) || 0, v));
  $('t_avoid').innerHTML = '<thead><tr><th class="nosort">Spieler</th><th class="n nosort">' + (sel ? 'Schaden der Auswahl' : 'Vermeidbarer Schaden') + '</th><th class="nosort">Davon am meisten <span class="muted small">(Balken: voll = wer davon am meisten abbekommen hat)</span></th></tr></thead><tbody>' +
    per2.sort((a, b) => b.amount - a.amount || b.harm - a.harm).map(o => prow(o.player) + `<td>${esc(o.player)}</td><td class="n">${fmt(o.amount)}${o.harm ? `<div class="muted small" title="Aus harmlosen Fähigkeiten, zählt nicht mit">+ ${fmt(o.harm)} harmlos</div>` : ''}</td><td><div class="topab">${[...o.top].filter(([k]) => sel || !H.has(k)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `<div class="ta"><span class="tn">${abLink(k, o.player)}</span><span class="tv">${fmt(v)}</span><span class="tb" data-tip="${esc(`${Math.round(100 * v / (abMax.get(k) || v))} % vom höchsten Wert bei ${k.replace(/^Melee \((.*)\)$/, 'Melee Attack ($1)')} (${fmt(abMax.get(k) || v)})`)}"><i style="width:${Math.round(100 * v / (abMax.get(k) || v))}%"></i></span></div>`).join('')}</div></td></tr>`).join('') + '</tbody>';
  avTimes(per2);
};
// ---- ability buttons with icon, name, Wowhead tooltip and a colour taken from the icon ----
S.avSel = new Set(); const ICOL = new Map();
function iconColor(icon) {
  if (ICOL.has(icon)) return ICOL.get(icon); ICOL.set(icon, null);
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 12; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 12, 12);
    const d = x.getImageData(1, 1, 10, 10).data; let r = 0, g = 0, b = 0, w = 0;
    for (let i = 0; i < d.length; i += 4) { const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), s = mx ? (mx - mn) / mx : 0, wt = 0.15 + s * mx / 255; r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt; }
    r /= w; g /= w; b /= w; const mx = Math.max(r, g, b, 1), f = 220 / mx; // brighten to a readable tone
    ICOL.set(icon, `rgb(${Math.min(255, r * f) | 0},${Math.min(255, g * f) | 0},${Math.min(255, b * f) | 0})`); clearTimeout(iconWait); iconWait = setTimeout(draw, 150); } catch (e) { ICOL.set(icon, ''); } };
  img.onerror = () => ICOL.set(icon, ''); img.src = `https://wow.zamimg.com/images/wow/icons/large/${icon}.jpg`; return null;
}
function abInfo(k) {
  const m = k.match(/^(.*?) \(([^()]*)\)$/), base = m && (m[1] === 'Melee' || !idOf(k)) ? m[1] : k, id = idOf(base), key = id ? 'spell' + id : null;
  if (key && !ICONS.has(key)) { ICONS.set(key, null); wh('spell', id).then(d => { ICONS.set(key, d.icon || ''); clearTimeout(iconWait); iconWait = setTimeout(draw, 150); }); }
  const ic = base === 'Melee' ? MELEE_ICON : key && ICONS.get(key), col = ic ? iconColor(ic) : null;
  return { m, base, id, ic, col: col || null, suffix: m && base !== k ? m[2] : null };
}
function abBtn(k, v, attr = 'avb', set = S.avSel) {
  const { base, id, ic, col, suffix } = abInfo(k);
  const img = ic ? `<img src="https://wow.zamimg.com/images/wow/icons/small/${ic}.jpg" alt="">` : '<span class="ph"></span>';
  return `<button class="abtn" data-${attr}="${esc(k)}" aria-pressed="${set.has(k)}" ${col ? `style="--ac:${col}"` : ''} ${id ? `data-wowhead="spell=${id}&domain=forever"` : base === 'Melee' && suffix ? `data-tip="${esc('Melee Attack (' + suffix + ')')}"` : ''}>${img}<span>${esc(base)}${suffix ? ` <small>(${esc(suffix)})</small>` : ''}</span><small class="amt">${fmtK(v)}</small></button>`;
}
const fmtK = (v) => v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + ' Mio' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : String(v);
// ability with icon and tooltip; "Melee (Boss)" and "X (Splash)" link the base spell and keep the suffix as text
const MELEE_ICON = 'inv_sword_04';
const meleeLink = (src) => `<span class="melee" data-tip="${esc('Melee Attack (' + src + ')')}"><img src="https://wow.zamimg.com/images/wow/icons/small/${MELEE_ICON}.jpg" alt="">Melee</span>`;
function abLink(k, pl) { return abLink0(k) + tipIcon(k, pl); }
function abLink0(k) { const mm = k.match(/^Melee \((.*)\)$/); if (mm) return meleeLink(mm[1]); const m = k.match(/^(.*?) \(([^()]*)\)$/); if (m && (m[1] === 'Melee' || !idOf(k))) return `${link(m[1])} <span class="muted">(${esc(m[2])})</span>`; return link(k); }
// how to avoid it (data/tips.json, written with the guild): a small icon after the name, the tooltip lists the tips one per line
const KICKS = { WARRIOR: 'Pummel oder Shield Bash', ROGUE: 'Kick', SHAMAN: 'Earth Shock', MAGE: 'Counterspell' };
const FF_TIP = new Set(["Heaven's Wrath", 'Arcane Bloom', 'Out With a Bang', 'Fractured Soul', 'Detonate', 'Power Overwhelming', 'Arcane Bloom (Splash)', 'Power Overwhelming (Splash)']);
function tipIcon(k, pl) {
  const t = ((S.data && S.data.tips) || {})[k]; if (!t) return '';
  const mode = (avList() || {})[k], r = pl && S.D && S.D.perf.find(x => x.player === pl), kick = t.kick && r && KICKS[r.cls];
  const lines = t.tips.map(x => `<li>${esc(x)}</li>`).join('');
  const extra = [t.note || (mode === 'nontank' ? 'Für Tanks nicht vermeidbar.' : mode === 'nonprimary' ? 'Für das primäre Ziel nicht vermeidbar.' : ''),
    FF_TIP.has(k) ? 'Zählt als Friendly Fire für den Spieler, der den Schaden auslöst.' : '',
    t.kick ? (kick ? `Du hast selbst einen Kick: ${KICKS[r.cls]}.` : 'Kicks haben Warrior (Pummel, Shield Bash), Rogue (Kick), Shaman (Earth Shock) und Mage (Counterspell).') : ''].filter(Boolean);
  return ` <span class="hastip tipi" tabindex="0" aria-label="So vermeidest du ${esc(k)}">?<span class="tip"><b>So vermeidest du ${esc(k)}</b><ul class="tipl">${lines}</ul>${extra.map(x => `<div class="tipx">${esc(x)}</div>`).join('')}</span></span>`;
}
S.ffSel = new Set();
DRAW.ff = () => {
  const all = (S.D.ff || []).filter(inPull);
  const tot = new Map(); for (const r of all) tot.set(r.spell, (tot.get(r.spell) || 0) + r.amount);
  for (const k of [...S.ffSel]) if (!tot.has(k)) S.ffSel.delete(k);
  const sel = S.ffSel.size ? S.ffSel : null;
  $('ffsel').innerHTML = tot.size > 1 || sel ? [...tot].sort((x, y) => y[1] - x[1]).map(([k, v]) => `<span class="abwrap">${abBtn(k, v, 'ffb', S.ffSel)}${tipIcon(k)}</span>`).join('') + (sel ? '<button class="abtn clr" data-ffclr="1">Alle zeigen</button>' : '') : '';
  const rows = all.filter(r => !sel || sel.has(r.spell));
  const by = new Map();
  for (const r of rows) { const o = by.get(r.culprit) || { player: r.culprit, amount: 0, hits: 0, victims: new Map(), spells: new Map() };
    o.amount += r.amount; o.hits += r.hits; const s = o.spells.get(r.spell) || { amount: 0, hits: 0 }; s.amount += r.amount; s.hits += r.hits; o.spells.set(r.spell, s);
    const v = o.victims.get(r.victim) || new Map(); v.set(r.spell, (v.get(r.spell) || 0) + r.amount); o.victims.set(r.victim, v); by.set(r.culprit, o); }
  const spMax = new Map(); for (const o of by.values()) for (const [k, s] of o.spells) spMax.set(k, Math.max(spMax.get(k) || 0, s.amount));
  const col = (k) => abInfo(k).col || 'var(--acc)';
  // when and where: per pull rows carry the second of each hit
  const bpIds = bossIds(), when = new Map();
  for (const r of (S.D.ff || [])) { if (!r.at || !(allSel() ? r.pull === S.pull : r.pull === S.pull) || (sel && !sel.has(r.spell))) continue;
    const k = r.culprit + '|' + r.victim; const l = when.get(k) || []; l.push({ pull: r.pull, spell: r.spell, at: r.at }); when.set(k, l); }
  const whenTxt = (cul, vic, only) => { const l = (when.get(cul + '|' + vic) || []).filter(x => !only || x.spell === only); if (!l.length) return '';
    const g = new Map(); for (const x of l) { const a = g.get(x.pull) || []; a.push(...x.at); g.set(x.pull, a); }
    return [...g].sort((x, y) => +x[0] - +y[0]).map(([p, at]) => `<span class="wh">${esc(pullLabel(p))}: ${at.sort((x, y) => x[0] - y[0]).map(([t]) => mmss(t)).join(', ')}</span>`).join(''); };
  // tooltip: everyone hit, with amount and a bar coloured by mechanic
  const vtip = (title, vm, cul, only) => { const v = [...vm].map(([n, m]) => [n, m, [...m.values()].reduce((s, x) => s + x, 0)]).sort((x, y) => y[2] - x[2]), mx = v.length ? v[0][2] : 1;
    return `<div class="tip"><b>${esc(title)}</b><div class="vt">` + v.map(([n, m, t]) => `<span style="color:${clsOf(n) || 'inherit'}">${esc(n)}</span><span class="n">${fmt(t)}</span><span class="vb" style="width:${Math.max(4, Math.round(100 * t / mx))}%">${[...m].map(([k, x]) => `<i style="width:${100 * x / t}%;background:${col(k)}"></i>`).join('')}</span>` + (cul ? `<span class="whl">${whenTxt(cul, n, only)}</span>` : '')).join('') + '</div></div>'; };
  const l = sorted('ff', [...by.values()].map(o => ({ ...o, n: o.victims.size })), (a, b) => b.amount - a.amount);
  // one column per mechanic: same row height everywhere, mechanics line up
  const mcols = [...tot].sort((x, y) => y[1] - x[1]).map(([k]) => k).filter(k => !sel || sel.has(k));
  $('t_ff').innerHTML = head('ff', [['Verursacher', 'player'], [sel ? 'Schaden der Auswahl' : 'Schaden', 'amount', 1], ['Treffer', 'hits', 1], ['Getroffene Spieler', 'n', 1]]).replace('</tr></thead>', mcols.map(k => `<th class="mcol nosort">${abLink(k)}</th>`).join('') + '</tr></thead>') + '<tbody>' +
    (l.map(o => {
      const cells = mcols.map(k => { const s = o.spells.get(k); if (!s) return '<td class="mcol muted">—</td>'; const w = Math.round(100 * s.amount / (spMax.get(k) || s.amount));
        const vm = new Map(); for (const [v, m] of o.victims) if (m.has(k)) vm.set(v, new Map([[k, m.get(k)]]));
        return `<td class="mcol hastip">${vtip(`${o.player}: ${k} · ${s.hits} Treffer auf ${vm.size} Spieler`, vm, o.player, k)}<div class="mc"><span class="tv">${fmt(s.amount)}</span><span class="tb"><i style="width:${w}%;background:${col(k)}"></i></span></div></td>`; }).join('');
      return prow(o.player) + `<td>${esc(o.player)}</td><td class="n"><b>${fmt(o.amount)}</b></td><td class="n">${o.hits}</td><td class="n hastip">${vtip(`${o.player} hat ${o.n} Spieler getroffen`, o.victims, o.player)}<span class="dotted">${o.n}</span></td>${cells}</tr>`; }).join('') || `<tr><td colspan="${4 + mcols.length}" class="muted">Kein Friendly Fire.</td></tr>`) + '</tbody>';
};
const dbLink = (n) => n === 'Demoralizing Shout / Roar' ? `<span data-tip="Demoralizing Shout (Warrior) oder Demoralizing Roar (Druid) – zählt zusammen">${link('Demoralizing Shout')} / ${link('Demoralizing Roar')}</span>` : n === 'Minor Armor Reduction' ? `<span data-tip="Faerie Fire, Faerie Fire (Feral) oder Curse of Recklessness – zählt zusammen">${link('Faerie Fire')} / ${link('Curse of Recklessness')} <span class="muted small">Minor Armor Reduction</span></span>` : link(n);
const HIDE_DEBUFF = new Set(['Stormstrike', 'Faerie Fire', 'Faerie Fire (Feral)', 'Curse of Recklessness', 'Demoralizing Shout', 'Demoralizing Roar']); // shown together as Minor Armor Reduction and Demoralizing Shout / Roar
const mmss = (s) => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
DRAW.debuffs = () => {
  const bp = S.D.pulls.filter(r => r.kind === 'boss'), bosses = [];
  const inSel = allSel() ? selBoss() : bossIds(); // the strips follow the choice above (kills, wipes, all); with one pull chosen they show every boss
  for (const p of bp) { if (!inSel.has(p.pull)) continue; let b = bosses.find(x => x.boss === p.boss); if (!b) bosses.push(b = { boss: p.boss, ids: [], dur: 0, kill: 0 }); b.ids.push(p.pull); b.dur += (p.act ?? p.dur); if (p.act != null) b.act = p.grp ? 'grp' : p.shield || b.act === 'shield' ? 'shield' : 'act'; if (p.kill) b.kill++; }
  // councils (several bosses, one health pool): one column per boss in the debuff table, bosses the raid ignored are greyed out
  const cols = bosses.flatMap(b => { const ps = bp.filter(p => p.boss === b.boss && p.parts && inSel.has(p.pull)); if (!ps.length) return [b];
    return [...new Set(ps.flatMap(p => p.parts.map(x => x.boss)))].map(n => { const l = ps.map(p => [p, p.parts.find(x => x.boss === n)]).filter(x => x[1]), d = l.reduce((s, [p]) => s + p.dur, 0) || 1;
      return { ...b, part: n, dim: !l.some(x => x[1].focus), share: Math.round(l.reduce((s, [p, x]) => s + x.share * p.dur, 0) / d), rows: l.flatMap(([p, x]) => x.debuffs.map(r => ({ ...r, pull: p.pull }))) }; }).sort((x, y) => y.share - x.share); });
  const dur = new Map(bp.map(p => [p.pull, p.act ?? p.dur])), sel = (bp.find(p => p.pull === S.pull || aggEnc(p) === selEnc()) || {}).boss;
  // Sunder Armor: time to 5 stacks per boss pull
  const sp = bp.filter(p => allSel() ? selBoss().has(p.pull) : p.pull === S.pull).flatMap(p => p.parts ? p.parts.filter(x => x.focus).map(x => [p, x]) : [[p, null]]).map(([p, part]) => { const r = (part ? part.debuffs.find(x => x.debuff === 'Sunder Armor') : S.D.debuffs.find(x => x.pull === p.pull && x.debuff === 'Sunder Armor')) || {};
    return { pull: p.pull, label: p.label + (part ? ' · ' + part.boss : ''), lim: sunderLimit(p.pull), dur: p.grp ? p.dur : (p.act ?? p.dur), inact: p.act === 0, first: r.first ?? null, five: r.five ?? null, full: r.full ?? null, main: (r.by && r.by[0]) ? r.by[0][0] : '', by: r.by || [] }; });
  const fc = (v, lim) => v == null ? 'bad' : v > lim + 10 ? 'bad' : v > lim ? 'warn' : 'ok';
  // cards: one per boss pull on a common 30 s scale, above them what each warrior did
  { const SC = 30, pos = (v) => Math.min(100, 100 * v / SC), n1 = (v) => fmt(Math.round(v * 10) / 10), live = sp.filter(r => !r.inact), good = live.filter(r => fc(r.five, r.lim) === 'ok').length, w = live.reduce((a, r) => a + (r.full != null ? r.dur : 0), 0), full = w ? Math.round(live.reduce((a, r) => a + (r.full || 0) * (r.full != null ? r.dur : 0), 0) / w) : null, col = (p) => clsOf(p) || 'inherit';
    const one = !allSel(), N = !(S.D.casts || []).length ? [] : one ? S.D.perf.filter(r => r.pull === NIGHT && r.cls === 'WARRIOR').map(r => ({ p: r.player, ...sunderUse(r.player, new Set([S.pull])) })).filter(x => x.pulls).sort((a, b) => b.n - a.n) : sunderNight(), top = Math.max(1, ...N.map(x => x.n)), trash = !one && N.some(x => x.trash != null);
    $('sunderuse').innerHTML = (live.length > 1 ? `<div class="suncard sunsum"><div><b class="${good * 3 > live.length * 2 ? 'ok' : 'warn'}">${good} von ${live.length}</b><span>rechtzeitig auf 5 Stacks</span></div>${full != null ? `<div><b class="${limCls('deb', full)}">${full} %</b><span>Uptime mit 5 Stacks</span></div>` : ''}</div>` : '') +
      (N.length ? `<div class="suncard"><div class="sunhd"><b>${one ? 'Sunder Armor in diesem Pull' : trash ? 'Sunder Armor im ganzen Raid' : 'Sunder Armor auf allen Boss-Pulls'}</b><span class="muted small">${one ? '' : trash ? `${fmt(N.reduce((a, x) => a + x.n, 0))}× auf Bossen und Trash` : ''}</span></div>` +
        N.map(x => { const bad = !one && sunderNew() && x.slack; return `<div class="sunw"><span style="color:${col(x.p)}">${esc(x.p)}</span><span class="sunbar" ${trash ? `data-tip="${esc(`${x.boss}× auf Bossen, ${x.trash}× auf Trash`)}"` : ''}><i style="width:${100 * (one ? x.n : x.boss) / top}%;background:${col(x.p)}"></i>${trash ? `<i style="width:${100 * x.trash / top}%;background:${col(x.p)};opacity:.45"></i>` : ''}</span><b class="${bad ? 'bad' : ''}">${fmt(x.n)}×</b>${bad ? `<span class="bad small sunnote">${x.ref ? `Ausreißer: ${Math.round(100 * x.share)} % vom Schnitt der anderen Warrior` : 'seltener als 1× pro Boss-Pull'}</span>` : ''}</div>`; }).join('') +
        (trash ? '<div class="muted small">Kräftig: auf Bossen. Blass: auf Trash' + (S.D.sunderTrash ? '.' : ', in diesem Raid nur auf dem Hauptgegner jedes Trash-Pulls gezählt.') + '</div>' : '') + '</div>' : '');
    $('t_sunder').innerHTML = sp.map(r => { const c = r.inact ? '' : fc(r.five, r.lim), tot = r.by.reduce((a, x) => a + x[1], 0) || 1, [l0, res0] = r.label.split(' – '), pt = (res0 || '').split(' · '), nm0 = pt[1] || l0, res = pt[1] ? `${l0} · ${pt[0]}` : pt[0];
      if (r.inact) return `<article class="suncard off"><div class="sunhd"><b>${esc(r.label)}</b></div><div class="muted">Boss war nie angreifbar.</div></article>`;
      return `<article class="suncard s-${c}"><div class="sunhd"><b>${esc(nm0)}</b><span class="muted small">${res ? esc(res) + ' · ' : ''}${mmss(r.dur)}</span></div>` +
        `<div class="sunbig"><b class="${c}">${r.five != null ? n1(r.five) + ' s' : 'nie'}</b><span class="muted">bis 5 Stacks<br>Ziel ${n1(r.lim)} s</span></div>` +
        `<div class="suntime" role="img" aria-label="${esc(`Erster Sunder ${r.first != null ? 'nach ' + n1(r.first) + ' s' : 'nie'}, 5 Stacks ${r.five != null ? 'nach ' + n1(r.five) + ' s' : 'nie'}, Ziel ${n1(r.lim)} s`)}"><i class="fill ${c}" style="width:${r.five != null ? pos(r.five) : 100}%"></i>${r.first != null ? `<i class="dot" style="left:${pos(r.first)}%"></i>` : ''}<i class="goal" style="left:${pos(r.lim)}%"></i></div>` +
        `<div class="sunrow"><span class="muted">Erster Sunder</span><span class="${r.first == null ? 'bad' : ''}">${r.first != null ? n1(r.first) + ' s' : 'nie'}</span></div>` +
        `<div class="sunrow"><span class="muted">Uptime mit 5 Stacks</span><span class="${r.full == null ? 'muted' : limCls('deb', r.full)}">${r.full != null ? r.full + ' %' : '—'}</span></div>` +
        (r.by.length ? `<div class="sunby">${r.by.map(([p, n]) => `<span><span style="color:${col(p)}">${esc(p)}</span> ${n}× <span class="muted">${Math.round(100 * n / tot)} %</span></span>`).join('')}</div>` : '') + '</article>'; }).join(''); }
  // one row per buff or debuff: uptime, who kept it up (class colour), one box per boss, and in words where it was too low
  const bossName = (b) => b.part || b.boss, short = (b) => bossName(b).replace(/,.*$/, '').replace(/ (and|the) .*$/, '');
  const bossTip = (b) => `${bossName(b)}${b.part ? ` (${b.boss}, ${b.share} % des Schadens${b.dim ? ', kaum angegriffen, zählt nicht mit' : ''})` : ''}\n${b.ids.length} Pull${b.ids.length > 1 ? 's' : ''}, ${mmss(b.dur)}${b.act === 'grp' ? ' Boss-Zeit' : b.act === 'shield' ? ' ohne Avatar' : b.act ? ' angreifbar' : ' Kampfzeit'}`;
  const strips = (el, kind, list, cs, val, empty) => { el.style.setProperty('--n', cs.length || 1);
    el.innerHTML = !list.length ? `<p class="muted">${empty}</p>` : `<div class="uprow uphd" aria-hidden="true"><span></span><span></span><div class="upst">${cs.map(b => `<span class="${b.boss === sel ? 'sel' : ''}${b.dim ? ' dim' : ''}" data-tip="${esc(bossTip(b))}">${esc(short(b))}</span>`).join('')}</div><span>Zu niedrig auf</span></div>` +
      list.map(r => { const by = r.by || [], tot = by.reduce((a, x) => a + x[1], 0) || 1, pc = (c) => Math.round(100 * c / tot), main = by[0], col = main && clsOf(main[0]) || 'var(--line)', lk = kind === 'buff' ? 'buff' : 'deb', vs = cs.map(b => [b, val(r.n, b)]);
        const low = vs.filter(([b, v]) => v && !b.dim && limCls(lk, v.up) !== 'ok').sort((a, b) => a[1].up - b[1].up), tip = [main ? (kind === 'buff' ? 'Gegeben von:' : 'Aufgetragen von:') : '', ...by.map(([p, c]) => `${p}: ${c}× (${pc(c)} %)`), r.first != null ? `Zuerst nach ${fmt(r.first)} s` : ''].filter(Boolean).join('\n');
        return `<div class="uprow" role="listitem" style="--c:${col}"><div class="upnm"><b>${dbLink(r.n)}</b><span class="small" data-tip="${esc(tip)}">${main ? `<span style="color:${col}">${esc(main[0])}</span> <span class="muted">${pc(main[1])} %</span>${by.length > 1 && pc(by[1][1]) >= 1 ? ` <span class="muted">+${by.slice(1).filter(x => pc(x[1]) >= 1).length}</span>` : ''}` : '<span class="muted">—</span>'}</span></div>` +
          `<div class="uppc"><b class="${limCls(lk, r.up)}">${r.up} %</b>${r.on ? `<span class="muted small">${esc(r.on)}</span>` : ''}</div>` +
          `<div class="upst">${vs.map(([b, v]) => `<i class="${v ? limCls(lk, v.up) : 'none'}${b.boss === sel ? ' sel' : ''}${b.dim ? ' dim' : ''}" role="img" tabindex="0" aria-label="${esc(`${bossName(b)}: ${v ? v.up + ' %' : 'nicht vorhanden'}`)}" data-tip="${esc(`${bossTip(b)}\n${v ? `${v.up} %${v.txt ? ', ' + v.txt : ''}` : 'nicht vorhanden'}`)}"></i>`).join('')}</div>` +
          `<div class="uplow small">${low.length ? low.slice(0, 4).map(([b, v]) => `<span>${esc(short(b))} <b class="${limCls(lk, v.up)}">${v.up} %</b></span>`).join('') + (low.length > 4 ? `<span class="muted" data-tip="${esc(low.slice(4).map(([b, v]) => `${bossName(b)}: ${v.up} %`).join('\n'))}">+${low.length - 4} weitere</span>` : '') : '<span class="muted">überall gut</span>'}</div></div>`; }).join(''); };
  const TO = new Set(['Thunder Clap', 'Demoralizing Shout', 'Demoralizing Roar', 'Demoralizing Shout / Roar']);
  strips($('t_debuffs'), 'deb', S.D.debuffs.filter(r => inPull(r) && !HIDE_DEBUFF.has(r.debuff) && r.debuff !== 'Sunder Armor' && r.debuff !== 'Sundered Armor').map(r => ({ ...r, n: r.debuff })).sort((x, y) => y.up - x.up), cols, (n, b) => {
    const l = (b.rows || S.D.debuffs).filter(r => r.debuff === n && b.ids.includes(r.pull)); if (!l.length) return null;
    const dd = (pl) => { const p = bp.find(q => q.pull === pl); return TO.has(n) && p && p.tt != null ? p.tt : dur.get(pl); }, base = b.ids.reduce((a, id) => a + (dd(id) || 0), 0) || 1, on = l.reduce((a, r) => a + r.up / 100 * dd(r.pull), 0);
    return { up: Math.round(100 * on / base), txt: `${mmss(on)} von ${mmss(base)}${TO.has(n) && base !== b.dur ? ' (nur Zeit, in der ein Warrior oder Druid den Boss tankt)' : ''}` }; }, 'Keine Debuffs im Log gefunden.');
  const B = S.D.buffs || [];
  strips($('t_buffs'), 'buff', [...new Set(B.map(r => r.buff))].map(n => ({ n, ...(B.find(x => x.buff === n && inPull(x)) || (allSel() ? B.find(x => x.buff === n && x.pull === NIGHT) : null) || { up: null }) })).filter(r => r.up != null), bosses, (n, b) => {
    const l = B.filter(r => r.buff === n && b.ids.includes(r.pull)); if (!l.length) return null; const w = l.reduce((a, r) => a + (dur.get(r.pull) || 1), 0);
    return { up: Math.round(l.reduce((a, r) => a + r.up * (dur.get(r.pull) || 1), 0) / w) }; }, 'Keine Raid-Buffs im Log gefunden.');
};
// ---------- tank swaps ----------
const TS_DEFAULT = [
  { name: 'Chilling Blade', boss: 'Tracker Stillwind', type: 'swap', stacks: 2, on: true },
  { name: 'Pierce Armor', boss: 'Tracker Stillwind', type: 'swap', stacks: 1, on: true },
  { name: 'Vicious Bite', boss: 'Gharalis the Abyssal', type: 'swap', stacks: 1, on: true },
  { name: 'Shrouding Bolt', boss: 'Kathris', type: 'swap', stacks: 1, on: true },
  { name: 'Mycosis', boss: 'Ancient of Decay', type: 'swap', stacks: 1, on: true },
  { name: 'Lunar Fire', boss: 'Anara Chillwind', type: 'swap', stacks: 1, on: true },
  { name: 'Umbral Fire', boss: 'Anara Chillwind', type: 'swap', stacks: 1, on: true },
  { name: 'Charged Shot', boss: 'Sylvestris Dusksong', type: 'retaunt', stacks: 1, on: true },
  { name: 'Jagged Wounds', boss: 'Amethrax (Crystal Breaker)', type: 'swap', stacks: 1, on: true },
  { name: 'Arcane Orb', boss: "Del'lynar Songwood", type: 'swap', stacks: 1, on: true },
  { name: 'Shadow Strike', boss: 'Sonya Darkhallow', type: 'swap', stacks: 1, on: true }];
const TAUNT_CD = { 'Taunt': 8, 'Growl': 8, 'Judgement': 10, 'Swift Judgement': 60 };
function tsCfg(c = cfg()) { return TS_DEFAULT.map(d => ({ ...d, ...(c.swaps[d.name] || {}) })); }
function tankSwaps() {
  const cfg = new Map(tsCfg().filter(c => c.on).map(c => [c.name, c]));
  const tanks = new Set(S.D.perf.filter(r => r.pull === NIGHT && r.role === 'Tank').map(r => r.player));
  const out = [];
  for (const x of (S.D.tankswap || [])) {
    const died = new Map(S.D.deaths.filter(d => d.pull === x.pull).map(d => [d.player, d.t]));
    const stack = new Map(), fired = new Set();
    for (const [t, pl, name, st, kind] of x.ev) {
      const c = cfg.get(name); if (!c || kind === 'START' || !tanks.has(pl) || kind === 'REFRESH') continue;
      const key = pl + '|' + name; let trig = false;
      if (c.type === 'retaunt') trig = kind === 'CAST';
      else if (kind === 'CAST') { const k2 = key + '#cast'; if (!stack.has(k2) || t - stack.get(k2) > 25) { stack.set(k2, t); trig = true; } }
      else { if (kind === 'REMOVED') { stack.set(key, 0); fired.delete(key); continue; } stack.set(key, st); if (st >= c.stacks && !fired.has(key)) { fired.add(key); trig = true; } }
      if (!trig) continue;
      const who = c.type === 'retaunt' ? [pl] : [...tanks].filter(p => p !== pl && !(died.has(p) && died.get(p) <= t));
      if (!who.length) continue;
      // taunt ready? look at each expected taunter's last taunt before the trigger
      const ready = who.filter(p => { let l = null; for (const [tt, q, sp] of x.taunts) if (q === p && tt < t - 1) l = [tt, TAUNT_CD[sp] || 8]; return !l || l[0] + l[1] <= t; });
      // a cast (Arcane Orb): taunts from the start of the cast count, as 0 s
      const st0t = kind === 'CAST' ? Math.max(...x.ev.filter(e => e[4] === 'START' && e[2] === name && e[0] <= t && e[0] >= t - 6).map(e => e[0]), -Infinity) : -Infinity;
      const from = Number.isFinite(st0t) ? st0t : t - 1;
      const resp = x.taunts.filter(([tt, q]) => who.includes(q) && tt >= from && tt <= t + 30).sort((a, b) => a[0] - b[0])[0];
      const st0 = !ready.length ? 'cd' : !resp ? 'miss' : 'ok';
      // the same mechanic on both tanks at once (raid-wide debuff): no clear swap, not counted
      const both = c.type === 'swap' && x.ev.some(([t2, p2, n2, s2, k2]) => n2 === name && p2 !== pl && tanks.has(p2) && Math.abs(t2 - t) <= 3 && (k2 === 'APPLIED' ? c.stacks <= 1 : k2 === 'APPLIED_DOSE' && s2 === c.stacks));
      if (both) { out.push({ pull: x.pull, t, from: pl, name, type: c.type, by: who.join(' / '), via: '', dt: null, st: 'both' }); continue; }
      out.push({ pull: x.pull, t, from: pl, name, type: c.type, by: resp ? resp[1] : (who.length === 1 ? who[0] : who.join(' / ')), via: resp ? resp[2] : '', dt: resp ? Math.max(0, Math.round((resp[0] - t) * 10) / 10) : null, st: st0 });
    }
  }
  return out;
}
function drawTankSwaps() {
  const all = tankSwaps().filter(e => allSel() ? selBoss().has(e.pull) : e.pull === S.pull);
  const per = new Map(); for (const e of all) { const o = per.get(e.by) || { player: e.by, n: 0, ok: [], miss: 0, cd: 0 }; if (e.st === 'both') continue; o.n++; if (e.st === 'ok') o.ok.push(e.dt); else if (e.st === 'miss') o.miss++; else o.cd++; per.set(e.by, o); }
  const cls = (v) => v == null ? 'muted' : v <= 2 ? 'ok' : v <= 4 ? 'warn' : 'bad';
  const rows = [...per.values()].filter(o => o.ok.length || o.miss).map(o => ({ ...o, avg: o.ok.length ? Math.round(10 * o.ok.reduce((s, x) => s + x, 0) / o.ok.length) / 10 : null, med: o.ok.length ? median(o.ok) : null, max: o.ok.length ? Math.max(...o.ok) : null }));
  $('ts_sum').textContent = all.length ? `${all.filter(e => e.st === 'ok').length} Tankswaps gemessen, ${all.filter(e => e.st === 'miss').length} verpasst, ${all.filter(e => e.st === 'cd').length} nicht gewertet, weil der Taunt auf CD war${all.some(e => e.st === 'both') ? `, ${all.filter(e => e.st === 'both').length} nicht gewertet, weil beide Tanks den Debuff gleichzeitig bekamen` : ''}.` : 'Keine Tankswap-Mechanik in der Auswahl.';
  $('t_tswap').innerHTML = head('ts', [['Taunt von', 'player'], ['Gemessen', 'n', 1], ['Ø Reaktion', 'avg', 1], ['Median', 'med', 1], ['Langsamste', 'max', 1], ['Verpasst', 'miss', 1], ['Taunt auf CD', 'cd', 1]]) + '<tbody>' +
    sorted('ts', rows, (a, b) => (a.avg ?? 99) - (b.avg ?? 99)).map(o => prow(o.player) + `<td>${esc(o.player)}</td><td class="n">${o.ok.length}</td><td class="n ${cls(o.avg)}"><b>${o.avg != null ? fmt(o.avg) + ' s' : '—'}</b></td><td class="n ${cls(o.med)}">${o.med != null ? fmt(o.med) + ' s' : '—'}</td><td class="n ${cls(o.max)}">${o.max != null ? fmt(o.max) + ' s' : '—'}</td><td class="n ${o.miss ? 'bad' : 'muted'}">${o.miss}</td><td class="n muted">${o.cd}</td></tr>`).join('') + '</tbody>';
  $('t_tsev').innerHTML = '<thead><tr><th class="nosort">Pull</th><th class="n nosort">Zeit</th><th class="nosort">Mechanik</th><th class="nosort">Auf</th><th class="nosort">Taunt von</th><th class="n nosort">Reaktion</th></tr></thead><tbody>' +
    all.sort((a, b) => +a.pull - +b.pull || a.t - b.t).map(e => `<tr><td>${esc(pullLabel(e.pull))}</td><td class="n">${mmss(e.t)}</td><td>${abLink(e.name)}${e.type === 'retaunt' ? ' <span class="muted small">(Nachtaunten)</span>' : ''}</td><td style="color:${clsOf(e.from) || 'inherit'}">${esc(e.from)}</td><td style="color:${clsOf(e.by) || 'inherit'}">${esc(e.by)}${e.via ? ` <span class="muted small">${esc(e.via)}</span>` : ''}</td>` +
      `<td class="n ${e.st === 'ok' ? cls(e.dt) : e.st === 'miss' ? 'bad' : 'muted'}">${e.st === 'ok' ? fmt(e.dt) + ' s' : e.st === 'miss' ? 'verpasst' : e.st === 'both' ? 'beide Tanks' : 'Taunt auf CD'}</td></tr>`).join('') + '</tbody>';
}
// opener per boss: what the tank pressed in the first 10 s, what did not land, whom the boss hit and how close a player came to pulling aggro
const OP_SEC = 10, OP_HIDE = /^(Shield Block|Bloodrage|Berserker Rage|Shield Wall|Last Stand|Greater Stoneshield|Defensive Stance|Battle Stance|Berserker Stance|Emerald Weakness|Astral Weakness|Enrage|Barkskin|Holy Shield|Blood Fury|War Stomp|Will of the Forsaken|Cannibalize|Berserking)$|Potion|Weakness/;
const OP_OFF = new Set(['Heroic Strike', 'Cleave', 'Maul', 'Taunt', 'Growl', 'Charge', 'Intercept']), OP_MISS = { PARRY: 'pariert', DODGE: 'ausgewichen', MISS: 'verfehlt', BLOCK: 'geblockt', IMMUNE: 'immun', RESIST: 'widerstanden', DEFLECT: 'abgewehrt', EVADE: 'Evade' };
function openerOf(r) {
  const seen = r.acts.filter(a => a[1] !== 'Melee' && !OP_HIDE.test(a[1]) && a[0] >= -0.5 && (a[2] !== 'IMMUNE' || a[1] === 'Charge' || a[1] === 'Intercept')).map(a => a[1] === 'Charge' || a[1] === 'Intercept' ? [a[0], a[1], '', ...a.slice(3)] : a), miss = seen.filter(a => a[2]), tauntMiss = miss.filter(a => a[1] === 'Taunt' || a[1] === 'Growl');
  const start = seen.length ? Math.max(0, seen[0][0]) : 0, away = r.sw.filter(x => !x[2] && x[1]), lost = away.filter(x => x[0] >= start);
  // closest player, from second 3 on (before that single hits decide)
  let near = null; r.line.forEach((x, i) => { if (i < 2 || !x[2] || x[0] < 300) return; const v = x[2] / x[3] / x[0]; if (!near || v > near.v) near = { v, who: x[1], t: i + 1 }; });
  // longest pause between two abilities on the global cooldown in the first 10 s
  const g = seen.filter(a => !OP_OFF.has(a[1])); let gap = null; for (let i = 1; i < g.length; i++) if (g[i - 1][0] < 10) { const d = g[i][0] - g[i - 1][0]; if (d >= 2.2 && (!gap || d > gap.d)) gap = { d, a: g[i - 1][0], b: g[i][0], rage: g[i - 1][5] }; }
  const de = (x) => fmt(Math.round(x * 10) / 10), notes = [], names = (l) => [...new Set(l.map(x => x[1]))].join(', ');
  const add = (c, k, tip) => notes.push({ c, k, tip });
  // someone else started the fight: shown in the pull column, only on the first row of the pull
  const pl = r.pl && r.pl.early.length ? r.pl : null;
  if (lost.length) { const at = (t) => Math.max(0, ...r.line.slice(Math.max(0, Math.floor(t) - 1), Math.floor(t) + 2).map(x => x[0] && x[3] ? x[2] / x[3] / x[0] : 0)), mech = lost.every(x => at(x[0]) < 0.8); add(lost.length > 1 && !mech ? 'bad' : 'warn', `Boss auf ${names(lost)}`, `${r.mob} schlug ${lost.map(x => `${x[1]} (Sekunde ${de(x[0])})`).join(', ')}, obwohl ${r.tank} schon dran war.${mech ? ' Rechnerisch reichte der Schadens-Threat in dem Moment nicht dafür, es war also eher eine Mechanik oder Threat von Heilung.' : ''}`); }
  else if (away.length > 1) add('warn', `erst auf ${names(away)}`, `${r.mob} schlug vor der ersten Fähigkeit von ${r.tank} schon ${names(away)}.`);
  for (const a of miss) add(a[0] <= 6 || tauntMiss.includes(a) ? 'bad' : 'warn', `${a[1]} ${OP_MISS[a[2]] || a[2]}`, `${a[1]} bei Sekunde ${de(Math.max(0, a[0]))} ${OP_MISS[a[2]] || a[2]}: kein Threat.`);
  if (near && near.v >= 0.8 && !(lost.length && near.v < 1)) add(near.v >= 1 ? 'bad' : 'warn', `${near.who} ${near.v >= 1 ? 'über' : 'knapp unter'} der Grenze`, `${near.who} hatte bei Sekunde ${near.t} rechnerisch ${Math.round(100 * near.v)} % der Aggro-Grenze.`);
  if (gap) { const low = gap.rage != null && gap.rage <= 30; add('warn', `${de(gap.d)} s Pause${low ? `, ${gap.rage} Rage` : ''}`, `Zwischen Sekunde ${de(gap.a)} und ${de(gap.b)} keine Fähigkeit mit Global Cooldown.${gap.rage != null ? ` Davor hatte ${r.tank} noch ${gap.rage} Rage${low ? ', wahrscheinlich fehlte Rage' : ''}.` : ''}`); }
  const st = (pl && pl.st === 'bad') || notes.some(n => n.c === 'bad') ? 'bad' : pl || notes.length ? 'warn' : 'ok';
  return { ...r, seen, miss, near, notes, st, tps: r.line[4][0] / 5 };
}
// who touched the boss first: times are relative to the first tank
function firstHits() {
  return (S.D.firsthit || []).filter(r => allSel() ? selBoss().has(r.pull) : r.pull === S.pull).map(r => { const k = r.hits.findIndex(h => h[4]), tank = k < 0 ? null : r.hits[k], early = k < 0 ? [] : r.hits.slice(0, k), next = k < 0 ? null : r.hits.slice(k + 1).find(h => !h[4]) || null, lead = early.length ? tank[0] - early[0][0] : 0;
    return { ...r, tank, early, next, lead, st: !tank ? 'off' : !early.length ? 'ok' : lead < 0.3 ? 'warn' : 'bad' }; });
}
const secs = (x) => x < 0.05 ? '< 0,1' : fmt(Math.round(x * 10) / 10);
// the "Pull" cell of an opener row: who touched the boss first, with what, and how close the others were
function pullCell(pl) {
  if (!pl) return '<div class="tkop-p"></div>';
  const f = pl.hits[0], col = (n) => clsOf(n) || 'inherit', more = pl.early.length - 1;
  const tip = pl.early.length ? pl.early.map(h => `${h[1]}: ${h[2] || 'der Boss schlug zuerst zu'}, ${secs(pl.tank[0] - h[0])} s vor dem Tank`).join('\n') : f[2] ? `${f[1]} startet mit ${f[2]}` : `Der Boss schlug zuerst zu, und zwar ${f[1]}`;
  return `<div class="tkop-p" data-tip="${esc(tip)}"><div class="tkop-p1">${f[2] ? icoFirst(f[2]) : ''}<b style="color:${col(f[1])}">${esc(f[1])}</b></div><div class="small">` + (!pl.tank ? '<span class="muted">kein Tank am Boss</span>' : pl.early.length
    ? `<span class="${pl.st}">${secs(pl.lead)} s vor dem Tank</span>${more ? ` <span class="muted">+${more}</span>` : ''}` : `<span class="ok">Tank zuerst</span>`) + `</div>${pl.next ? `<div class="small muted">dann <span style="color:${col(pl.next[1])}">${esc(pl.next[1])}</span> nach ${secs(pl.next[0] - pl.tank[0])} s</div>` : ''}</div>`;
}
const icoFirst = (n) => n === 'Melee' ? '' : icoOnly(n).replace(/^<span class="it">.*<\/span>$/, '');
function drawOpeners() {
  const fh = new Map(firstHits().map(r => [r.pull, r])), box = $('openbox'), all = (S.D.opener || []).filter(r => allSel() ? selBoss().has(r.pull) : r.pull === S.pull).map(r => { const pl = fh.get(r.pull); fh.delete(r.pull); return openerOf({ ...r, pl }); }), left = [...fh.values()]; box.hidden = !all.length; if (!all.length) return;
  const rated = firstHits().filter(r => r.tank), cnt = new Map(); for (const r of rated) if (r.st === 'bad') cnt.set(r.hits[0][1], (cnt.get(r.hits[0][1]) || 0) + 1);
  const by = new Map(); for (const r of all) { if (!by.has(r.tank)) by.set(r.tank, []); by.get(r.tank).push(r); }
  const tanks = [...by].sort((a, b) => b[1].length - a[1].length);
  $('op_sum').innerHTML = tanks.map(([t, l]) => { const hits = l.flatMap(r => r.seen), m = l.flatMap(r => r.miss), over = l.filter(r => r.near && r.near.v >= 1).length, away = l.filter(r => r.notes.some(x => /^Boss auf/.test(x.k))).length, avg = l.reduce((a, r) => a + r.tps, 0) / l.length;
    return `<div class="tkop-sum"><b style="color:${clsOf(t) || 'inherit'}">${esc(t)}</b><span>${l.length} Opener</span><span class="${l.some(r => r.st === 'bad') ? 'bad' : 'ok'}">${l.filter(r => r.st === 'bad').length} mit Problem</span><span data-tip="Fähigkeiten in den ersten ${OP_SEC} Sekunden, die nicht getroffen haben. Auto Attacks zählen nicht.">${m.length} von ${hits.length} nicht getroffen</span><span>${away ? `${away + '×'} Boss auf anderen` : 'Boss immer beim Tank'}</span><span data-tip="Opener, in denen ein anderer Spieler rechnerisch genug Threat hatte, um die Aggro zu ziehen.">${over}× über der Aggro-Grenze</span><span data-tip="Durchschnitt über die ersten 5 Sekunden, berechnet.">Ø ${fmt(Math.round(avg / 10) * 10)} Threat/s am Anfang</span></div>`; }).join('') + (rated.length ? `<div class="tkop-sum"><b>Pulls</b><span class="ok">${rated.filter(r => r.st === 'ok').length} von ${rated.length} vom Tank</span>${rated.some(r => r.st === 'warn') ? `<span class="warn">${rated.filter(r => r.st === 'warn').length}× fast gleichzeitig</span>` : ''}${[...cnt].sort((a, b) => b[1] - a[1]).map(([n, c]) => `<span><b style="color:${clsOf(n) || 'inherit'}">${esc(n)}</b> <span class="bad">${c}× zu früh</span></span>`).join('')}</div>` : '');
  const X = (t) => 100 * Math.min(OP_SEC, Math.max(0, t)) / OP_SEC;
  $('op_list').innerHTML = all.map(r => {
    const ic = r.seen.map(a => `<span class="tkop-ic${OP_OFF.has(a[1]) ? ' off' : ''}${a[2] ? ' miss' : ''}" style="left:${X(a[0])}%" data-tip="${esc(`${a[1]} · Sekunde ${fmt(Math.max(0, a[0]))}${a[2] ? ` · ${OP_MISS[a[2]] || a[2]}` : ''}${a[3] ? ` · ${fmt(a[3])} Schaden` : ''}${a[4] > 0 && !a[2] ? ` · ${fmt(a[4])} Threat` : ''}${a[5] != null ? ` · ${a[5]} Rage` : ''}${a[6] ? ` · auf ${a[6]}` : ''}`)}">${icoOnly(a[1])}</span>`).join('');
    const p0 = r.pl && r.pl.early.length ? r.pl.hits[0] : null, pc = p0 && (clsOf(p0[1]) || 'var(--fg)');
    const pi = p0 && p0[2] && p0[3] === r.mob && icoFirst(p0[2]) ? `<span class="tkop-ic pull" style="left:0;outline-color:${pc}" data-tip="${esc(`${p0[1]} startet den Fight mit ${p0[2]}`)}">${icoFirst(p0[2])}</span>` : '';
    const sw = r.sw.filter(x => x[1]).map(x => `<i class="${x[1] === r.tank ? 'me' : x[2] ? 'tk' : 'away'}" style="left:${X(x[0])}%" data-tip="${esc(`${r.mob} schlägt ${x[1]} · Sekunde ${fmt(x[0])}`)}"></i>`).join('');
    const nc = !r.near ? 'muted' : r.near.v >= 1 ? 'bad' : r.near.v >= 0.8 ? 'warn' : 'ok', w = r.near ? Math.min(100, 100 * r.near.v / 1.25) : 0, lab = pullLabel(r.pull).replace(/ – (Kill|Wipe).*$/, ''), enc = lab.replace(/ #\d+$/, '');
    return `<div class="tkop-row s-${r.st}"><div class="tkop-b"><b>${esc(enc)}</b><span class="muted small">${enc !== r.mob && !enc.includes(r.mob) ? esc(r.mob) + ' · ' : ''}<span style="color:${clsOf(r.tank) || 'inherit'}">${esc(r.tank)}</span>${/Wipe/.test(pullLabel(r.pull)) ? ' · Wipe' : ''}</span></div>` +
      pullCell(r.pl) + `<div class="tkop-t"><div class="tkop-l">${pi}${ic}</div><div class="tkop-s">${sw}</div></div>` +
      `<div class="tkop-n" ${r.near ? `data-tip="${esc(`${r.near.who} kam bei Sekunde ${r.near.t} am nächsten: ${Math.round(100 * r.near.v)} % der Aggro-Grenze (berechnet).`)}"` : ''}><span class="${nc}">${r.near ? (r.near.v > 2 ? '> 200' : Math.round(100 * r.near.v)) + ' %' : '–'}</span> <span class="muted small">${r.near ? esc(r.near.who) : ''}</span><div class="tkop-bar"><i class="${nc}" style="width:${w}%"></i><u></u></div></div>` +
      `<div class="tkop-x">${r.notes.length ? r.notes.map(n => `<span class="${n.c}" data-tip="${esc(n.tip)}">${esc(n.k)}</span>`).join('<span class="muted"> · </span>') : `<span class="ok">${r.st === 'ok' ? 'sauber' : 'sonst sauber'}</span>`}</div></div>`; }).join('') +
    left.map(r => `<div class="tkop-row"><div class="tkop-b"><b>${esc(pullLabel(r.pull).replace(/ #\d+ – (Kill|Wipe).*$/, ''))}</b></div>${pullCell(r)}<div class="tkop-t muted small">kein Opener: In den ersten Sekunden war kein Tank am Boss.</div><div class="tkop-n"></div><div class="tkop-x"></div></div>`).join('');
}
DRAW.tanks = () => {
  drawOpeners();
  drawTankSwaps();
  const rows = sorted('tk', S.D.tank.filter(r => inPull(r) && (!allSel() || r.role === 'Tank')), (a, b) => b.swings - a.swings);
  $('t_tank').innerHTML = head('tk', [['Tank', 'player'], ['Schläge', 'swings', 1], ['Avoid %', 'avoid', 1], ['Avoid+Block %', 'mitig', 1], ['Dodge', 'dodge', 1], ['Parry', 'parry', 1], ['Miss', 'miss', 1], ['Blocks', 'block', 1], ['Crushing', 'crush', 1], ['Melee Taken', 'melee', 1], ['Total Taken', 'taken', 1]]) + '<tbody>' +
    rows.map(r => prow(r.player) + `<td>${esc(r.player)}</td><td class="n">${fmt(r.swings)}</td><td class="n">${r.avoid} %</td><td class="n">${r.mitig} %</td><td class="n">${fmt(r.dodge)}</td><td class="n">${fmt(r.parry)}</td><td class="n">${fmt(r.miss)}</td><td class="n">${fmt(r.block)}</td><td class="n ${r.crush ? 'bad' : ''}">${fmt(r.crush)}</td><td class="n">${fmt(r.melee)}</td><td class="n">${fmt(r.taken)}</td></tr>`).join('') + '</tbody>';
  // death risk
  const de = (n, d) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d });
  const rk = sorted('rk', S.D.tankrisk.filter(inPull), (x, y) => y.m100 - x.m100);
  $('t_tankrisk').innerHTML = head('rk', [['Tank', 'tank'], ['Max HP', 'maxhp', 1], ['Crush', 'crushpct', 1], ['Crit', 'critpct', 1], ['Block', 'blockpct', 1], ['Ø Treffer', 'avghit', 1], ['Max Treffer', 'maxhitpct', 1], ['≥ 75 % HP', 'w75', 1], ['Tödlich / 3 s', 'm100', 1], ['Tode', 'deaths', 1]]) + '<tbody>' +
    (rk.map(r => prow(r.tank) + `<td>${esc(r.tank)}</td><td class="n">${fmt(r.maxhp)}</td><td class="n ${r.crushpct >= 5 ? 'bad' : r.crushpct >= 2 ? 'warn' : ''}">${de(r.crushpct, 1)} %</td><td class="n">${de(r.critpct, 1)} %</td><td class="n">${de(r.blockpct, 0)} %</td><td class="n">${r.avghit == null ? '–' : fmt(r.avghit)}</td>` +
      `<td class="n" title="${fmt(r.maxhit)} Schaden">${r.maxhitpct} % HP</td><td class="n" title="${esc(`≥ 50 % HP: ${de(r.w50, 2)} % · ≥ 100 % HP: ${de(r.w100, 2)} % von ${fmt(r.windows)} Fenstern`)}">${de(r.w75, 2)} %</td>` +
      (r.m100 == null ? '<td class="n muted" title="Das Modell gibt es nur für den ganzen Abend und für einzelne Versuche.">–</td>' : `<td class="n" title="Modell ≥ 75 % HP in 3 s: ${de(r.m75, 2)} %">${de(r.m100, 2)} %</td>`) + `<td class="n ${r.deaths ? '' : 'muted'}">${r.deaths}</td></tr>`).join('') || '<tr><td class="muted" colspan="10">In diesem Pull hat kein Tank Melee abbekommen.</td></tr>') + '</tbody>';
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

};

// activity timeline: one bar per boss pull, idle gaps (≥ 2.5 s) red, time after death dark
function drawTimeline() {
  const box = $('tlbox'), pl = S.tl; if (!pl) { box.hidden = true; return; } box.hidden = false;
  const ids = allSel() ? [...selBoss()] : [S.pull], rows = (S.D.timeline || []).filter(x => x.player === pl && ids.includes(x.pull));
  const lab = (id) => (S.D.pulls.find(p => p.pull === id) || {}).label || id, mx = Math.max(1, ...rows.map(r => r.dur));
  const gc = topCompare(pl, new Set(ids)).filter(c => c.score != null), ga = gc.length ? Math.round(gc.reduce((a, c) => a + c.score, 0) / gc.length) : null, gg = ga != null ? gradeOf(ga) : null;
  $('tltitle').innerHTML = `Activity-Zeitleiste – <span style="color:${clsOf(pl) || 'inherit'}">${esc(pl)}</span>` + (gg ? ` <button class="gchip" style="--gc:${gg[2]}" data-go="dd" data-player="${esc(pl)}" data-tip="Rotations-Note: Ø ${ga}/100 über ${gc.length} Boss-Kill${gc.length > 1 ? 's' : ''}. Klick: Details unter Damage Done">${gg[1]} <small>${ga}</small></button>` : '');
  $('tlbody').innerHTML = rows.length ? rows.map(r => { const idle = r.gaps.reduce((a, [x, y]) => a + y - x, 0);
    return `<div class="tlrow"><div class="tllab">${esc(lab(r.pull))}<span class="muted small"> · ${Math.round(idle)} s untätig</span></div><div class="tlbar" style="width:${100 * r.dur / mx}%">` +
      r.gaps.map(([x, y]) => `<span class="tlgap" style="left:${100 * x / r.dur}%;width:${100 * (y - x) / r.dur}%" data-tip="${esc(`Untätig ${fmt(Math.round((y - x) * 10) / 10)} s (Sekunde ${Math.round(x)} bis ${Math.round(y)})`)}"></span>`).join('') +
      (r.dead != null ? `<span class="tldead" style="left:${100 * r.dead / r.dur}%;width:${100 * (r.dur - r.dead) / r.dur}%" data-tip="Tot ab Sekunde ${Math.round(r.dead)}"></span>` : '') + '</div></div>'; }).join('')
    : '<p class="muted">Keine Boss-Pulls in dieser Auswahl.</p>';
}
document.addEventListener('click', (e) => { const b = e.target.closest('#dpbtn'), o = e.target.closest('[data-dpick]'), box = $('dplist');
  if (b) { box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); return; }
  if (o) { S.dp = o.dataset.dpick || ''; S.open.clear(); draw(); return; }
  if (box && !box.hidden && !e.target.closest('#deathplayer')) box.hidden = true; });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-tl]'); if (b) { S.tl = b.dataset.tl; drawTimeline(); $('tlbox').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  if (e.target.closest('#tlclose')) { S.tl = null; drawTimeline(); } });

// mana per boss pull: lines per player in class colour, filter by role or class; healer mana at the end of each kill
const MANA_CLS = new Set(['PRIEST', 'MAGE', 'WARLOCK', 'DRUID', 'PALADIN', 'SHAMAN', 'HUNTER']);
function drawMana() {
  const MS = S.D.manaSeries || []; if (!MS.length) { $('manabox').hidden = true; return; } $('manabox').hidden = false;
  const ids = allSel() ? [...selBoss()] : [S.pull], avail = S.D.pulls.filter(p => ids.includes(p.pull) && MS.some(m => m.pull === p.pull));
  if (!avail.some(p => p.pull === S.mpull)) S.mpull = avail.length ? avail[0].pull : null;
  const role = (pl) => (S.D.perf.find(r => r.player === pl && r.pull === NIGHT) || {}).role;
  // healers of the night, all shown until some are switched off
  const healers = [...new Set(MS.map(m => m.player).filter(pl => role(pl) === 'Healer'))].sort();
  if (!S.mhs || S.mhsRaid !== S.raid) { S.mhs = new Set(healers); S.mhsRaid = S.raid; }
  const pass = (pl) => S.mhs.has(pl);
  const it = (n) => { const k = clsKey(n); return `${k ? `<img src="https://wow.zamimg.com/images/wow/icons/small/classicon_${k.toLowerCase()}.jpg" alt="">` : ''}${esc(n)}`; };
  $('manactl').innerHTML = '<div class="mgrp"><span class="mlab">Boss</span>' + avail.map(p => `<button class="mboss ${p.kill ? 'k' : 'w'}${p.pull === S.mpull ? ' on' : ''}" data-mpull="${p.pull}">${esc(p.label.replace(/ – (Kill|Wipe)( \(.*\))?$/, ''))}<span>${p.kill ? 'Kill' : 'Wipe' + (p.bossHp != null ? ' ' + String(p.bossHp).replace('.', ',') + ' %' : '')}</span></button>`).join('') + '</div>' +
    '<div class="mgrp"><span class="mlab">Heiler</span>' + healers.map(h => `<button class="mheal" aria-pressed="${S.mhs.has(h)}" data-mh="${esc(h)}" style="--hc:${clsOf(h) || 'var(--fg)'}">${it(h)}</button>`).join('') + '</div>';
  const L = MS.filter(m => m.pull === S.mpull && pass(m.player));
  const W = 900, H = 290, n = Math.max(2, ...L.map(m => m.v.length)), X = (i) => 40 + (W - 50) * i / (n - 1), Y = (v) => 10 + (H - 30) * (1 - v / 100);
  const grid = [0, 25, 50, 75, 100].map(v => `<line x1="40" x2="${W - 10}" y1="${Y(v)}" y2="${Y(v)}" class="mgrid"/><text x="34" y="${Y(v) + 4}" class="maxis" text-anchor="end">${v} %</text>`).join('') +
    Array.from({ length: Math.floor((n - 1) * 5 / 60) + 1 }, (_, k) => `<text x="${X(k * 12)}" y="${H - 4}" class="maxis" text-anchor="middle">${k} min</text>`).join('');
  const lines = L.map(m => { let d = '', pen = false; m.v.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); pen = true; });
    return `<path d="${d}" fill="none" stroke="${clsOf(m.player) || 'var(--fg)'}" stroke-width="2" opacity=".9"><title>${esc(m.player)}</title></path>`; }).join('');
  // markers where mana came back: item/spell icon with Wowhead tooltip, second below
  const MK = { 'Innervate': ['spell', 29166, 'spell_nature_lightning'], 'Mana Tide Totem': ['spell', 16190, 'spell_frost_summonwaterelemental'], 'Mana Tide': ['spell', 16190, 'spell_frost_summonwaterelemental'],
    'Demonic Rune': ['item', 12662, 'inv_misc_rune_04'], 'Dark Rune': ['item', 20520, 'spell_shadow_sealofkings'] };
  const mmss2 = (t) => Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0');
  const marks = L.flatMap(m => (m.marks || []).map(([t, sp, from]) => { const i = Math.max(0, Math.min(m.v.length - 1, Math.round(t / 5))), v = m.v[i] ?? m.v.filter(x => x != null).pop() ?? 50, [kind, id, ic] = MK[sp] || ['item', 13444, 'inv_potion_76'];
    const tip = `${m.player}: ${sp === 'Restore Mana' ? 'Mana Potion' : sp}${from && from !== m.player ? ' von ' + from : ''} · ${mmss2(Math.max(0, t))}`;
    return `<a class="mmk" href="https://www.wowhead.com/forever/${kind}=${id}" target="_blank" rel="noopener" data-wowhead="${kind}=${id}&domain=forever" data-wh-icon-added="true" data-wh-rename-link="false" style="left:${(100 * X(Math.max(0, t) / 5) / W).toFixed(2)}%;top:${(100 * Y(v) / H).toFixed(2)}%;--hc:${clsOf(m.player) || '#fff'}" aria-label="${esc(tip)}"><img src="https://wow.zamimg.com/images/wow/icons/small/${ic}.jpg" alt=""><span>${mmss2(Math.max(0, t))}</span></a>`; })).join('');
  $('manachart').innerHTML = L.length ? `<div class="mwrap"><svg viewBox="0 0 ${W} ${H}" class="mchart">${grid}<rect x="40" y="${Y(20)}" width="${W - 50}" height="${Y(0) - Y(20)}" class="mlow"/>${lines}</svg>${marks}</div><div class="mlegend muted">Icons: Mana Potion, Demonic/Dark Rune, Innervate und Mana Tide, Rand in der Klassenfarbe des Spielers, darunter die Kampfzeit. Mouse-over zeigt den Tooltip.</div>` : '<p class="muted">Keine Daten für diese Auswahl.</p>';
  const stat = (m) => { const v = m.v.filter(x => x != null); return { end: v[v.length - 1], min: Math.min(...v), low: v.filter(x => x < 20).length * 5, dead: m.v.includes(null) }; };
  $('t_mana').innerHTML = '<thead><tr><th>Spieler</th><th class="n">Mana am Ende</th><th class="n">Minimum</th><th class="n">Zeit unter 20 %</th></tr></thead><tbody>' +
    L.map(m => [m, stat(m)]).sort((a, b) => a[1].end - b[1].end).map(([m, x]) => `<tr><td style="color:${clsOf(m.player) || 'inherit'}">${esc(m.player)}</td><td class="n ${x.end < 10 ? 'bad' : x.end < 30 ? 'warn' : ''}">${x.end} %${x.dead ? ' <span class="muted small">(gestorben)</span>' : ''}</td><td class="n">${x.min} %</td><td class="n ${x.low ? 'warn' : 'muted'}">${x.low} s</td></tr>`).join('') + '</tbody>';
  // healer mana at the end of every kill (whole night): helps to judge whether fewer healers would do
  const kills = S.D.pulls.filter(p => p.kind === 'boss' && p.kill && MS.some(m => m.pull === p.pull));
  $('t_manakill').innerHTML = '<thead><tr><th>Kill</th><th class="n">Heiler</th><th class="n">Ø Heiler-Mana am Ende</th><th class="n">Niedrigster Heiler</th><th class="n">Heiler-Zeit unter 20 %</th></tr></thead><tbody>' +
    kills.map(p => { const h = MS.filter(m => m.pull === p.pull && role(m.player) === 'Healer').map(m => [m.player, stat(m)]); if (!h.length) return '';
      const avg = Math.round(h.reduce((a, [, x]) => a + x.end, 0) / h.length), lo = h.slice().sort((a, b) => a[1].end - b[1].end)[0];
      return `<tr><td>${esc(p.label)}</td><td class="n">${h.length}</td><td class="n ${avg < 20 ? 'bad' : avg < 40 ? 'warn' : 'ok'}">${avg} %</td><td class="n"><span style="color:${clsOf(lo[0]) || 'inherit'}">${esc(lo[0])}</span> ${lo[1].end} %</td><td class="n">${Math.round(h.reduce((a, [, x]) => a + x.low, 0) / h.length)} s</td></tr>`; }).join('') + '</tbody>';
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-mpull]'), h = e.target.closest('[data-mh]');
  if (b) { S.mpull = b.dataset.mpull; drawMana(); refreshTips(); }
  if (h) { const n = h.dataset.mh; if (S.mhs.has(n)) S.mhs.delete(n); else S.mhs.add(n); drawMana(); refreshTips(); } });
DRAW.healers = () => {
  drawMana();
  const rows = sorted('hl', (S.D.heal || []).filter(inPull), (a, b) => b.total - a.total);
  const tot = rows.reduce((a, r) => a + r.total, 0) || 1, mx = Math.max(1, ...rows.map(r => r.total));
  const ev = S.D.events.filter(inPullEv), cnt = (pl, f) => ev.filter(e => e.player === pl && f(e)).length;
  const perf = new Map(S.D.perf.filter(inPull).map(r => [r.player, r]));
  const avg = (f) => rows.length ? rows.reduce((a, r) => a + f(r), 0) / rows.length : 0;
  const aOver = avg(r => r.overpct), aHps = avg(r => r.hps);
  $('t_heal').innerHTML = head('hl', [['Heiler', 'player'], ['Spec', null], ['HPS', 'hps', 1], ['Effektive Heilung', 'eff', 1], ['Verhinderter Schaden (Absorbs)', 'absorb', 1], ['Gesamt', 'total', 1], ['Anteil', null, 1], ['Overheal', 'over', 1], ['Overheal %', 'overpct', 1], ['Dispels', null, 1], ['Mana Potions', null, 1], ['Runes', null, 1], ['Activity', null, 1], ['Tode', null, 1]]) + '<tbody>' +
    rows.map(r => { const p = perf.get(r.player) || {}; const d = (x, a) => a ? Math.round(100 * (x / a - 1)) : 0;
      return prow(r.player) + `<td>${esc(r.player)}</td><td class="muted">${esc(p.spec || '')}</td><td class="n" title="${d(r.hps, aHps) >= 0 ? '+' : ''}${d(r.hps, aHps)} % gegenüber dem Heiler-Schnitt">${fmt(r.hps)}</td>` +
        `<td class="n barcell"><div class="barfill" style="width:${100 * r.total / mx}%;background:var(--ok)"></div><span>${fmt(r.eff)}</span></td><td class="n">${fmt(r.absorb)}</td><td class="n"><b>${fmt(r.total)}</b></td><td class="n">${Math.round(100 * r.total / tot)} %</td>` +
        `<td class="n">${fmt(r.over)}</td><td class="n ${r.overpct > aOver + 10 ? 'warn' : ''}" title="Heiler-Schnitt ${Math.round(aOver)} %">${r.overpct} %</td><td class="n">${p.disp ?? ''}</td>` +
        `<td class="n">${cnt(r.player, e => e.spell === 'Mana Potion')}</td><td class="n">${cnt(r.player, e => e.spell === 'Demonic Rune' || e.spell === 'Dark Rune')}</td><td class="n">${p.act != null ? p.act + ' %' : ''}</td><td class="n">${p.deaths ?? ''}</td></tr>`; }).join('') + '</tbody>';
  const sel = S.hp && rows.find(r => r.player === S.hp) ? S.hp : (rows[0] || {}).player; S.hp = sel;
  $('healsel').innerHTML = rows.map(r => `<button class="pbtn" data-hp="${esc(r.player)}" aria-pressed="${r.player === sel}" style="--cls:${clsOf(r.player) || 'var(--fg)'}">${esc(r.player)}</button>`).join('');
  const r = rows.find(x => x.player === sel);
  $('t_healspells').innerHTML = r ? '<thead><tr><th class="nosort">Spell</th><th class="n nosort">Effektiv</th><th class="n nosort">Absorbs</th><th class="n nosort">Overheal</th><th class="n nosort">Overheal %</th><th class="n nosort">Treffer</th><th class="n nosort">Ø pro Treffer</th></tr></thead><tbody>' +
    r.spells.map(([n, e, o, a, h]) => `<tr><td>${link(n)}</td><td class="n">${fmt(e)}</td><td class="n">${a ? fmt(a) : ''}</td><td class="n">${fmt(o)}</td><td class="n">${e + o ? Math.round(100 * o / (e + o)) + ' %' : ''}</td><td class="n">${h || ''}</td><td class="n">${h ? fmt(Math.round((e + o) / h)) : ''}</td></tr>`).join('') + '</tbody>' : '';
};

// ---------- gear ----------
const WORD = { Head: 1, Neck: 2, Shoulder: 3, Chest: 5, Waist: 6, Legs: 7, Feet: 8, Wrist: 9, Hands: 10, Finger: 11, Trinket: 12, 'One-Hand': 13, 'Off Hand': 22, Ranged: 15, Back: 16, 'Two-Hand': 17, 'Main Hand': 21, 'Held In Off-hand': 23, Thrown: 15, Relic: 28 };
const SLOTS = { 0: 'Head', 1: 'Neck', 4: 'Chest', 7: 'Feet', 8: 'Wrist', 9: 'Hands', 14: 'Back', 15: 'Main Hand', 16: 'Off Hand' };
const SLOTWORD = { 1: ['Necklace'], 4: ['Chest'], 7: ['Boots'], 8: ['Bracer'], 9: ['Gloves'], 14: ['Cloak'], 15: ['Weapon', '2H Weapon'], 16: ['Shield', 'Off-Hand', 'Weapon'], 18: ['2H Weapon', 'Weapon'] };
const STATKEY = { ap: 'Ap', str: 'Strength', agi: 'Agility', sta: 'Stamina', int: 'Intellect', spi: 'Spirit', def: 'DefenseRating', armor: 'Armor', heal: 'Healing', spell: 'SpellDamage', crit: 'CritRating', scrit: 'SpellCritRating',
  haste: 'HasteRating', dodge: 'DodgeRating', block: 'BlockRating', fire: 'FireSpellDamage', frost: 'FrostSpellDamage', shadow: 'ShadowSpellDamage', nature: 'NatureSpellDamage', arcane: 'ArcaneSpellDamage', holy: 'HolySpellDamage', mp5: 'Mp5' };
const STATNAME = { ap: 'Attack Power', str: 'Strength', agi: 'Agility', sta: 'Stamina', int: 'Intellect', spi: 'Spirit', def: 'Defense', armor: 'Armor', heal: 'Healing', spell: 'Spell Damage', crit: '% Crit', scrit: '% Spell Crit', haste: '% Haste',
  dodge: '% Dodge', block: '% Block', dmg: 'Weapon Damage', fire: 'Fire Damage', frost: 'Frost Damage', shadow: 'Shadow Damage', nature: 'Nature Damage', arcane: 'Arcane Damage', holy: 'Holy Damage', mp5: 'MP5', threat: '% Threat' };
const SPIKES = { 1704: 'Thorium Shield Spike', 43: 'Iron Shield Spike', 463: 'Mithril Shield Spike' };
// enchant ids without a recipe in enchants.json (names from the Wowhead Forever spell pages)
const KITS = { 8719: 'Wild Leather Armor Kit (+4 Defense, +10 Stamina)', 8737: 'Enchant Boots - Speed (+8 % Laufgeschwindigkeit)', 8491: 'Forceful Rugged Armor Kit', 8492: 'Mystic Rugged Armor Kit',
  8490: 'Rugged Armor Kit (+5 Stamina, +40 Armor)', 8489: 'Mystic Thick Armor Kit (+5 Spell Power, +32 Armor)', 8488: 'Forceful Thick Armor Kit (+8 Attack Power, +32 Armor)', 8487: 'Thick Armor Kit (+4 Stamina, +32 Armor)', 2503: 'Core Armor Kit (+3 Defense)',
  2483: 'Flame Mantle of the Dawn (+5 Fire Resistance)', 2484: 'Frost Mantle of the Dawn (+5 Frost Resistance)', 2485: 'Arcane Mantle of the Dawn (+5 Arcane Resistance)', 2486: 'Nature Mantle of the Dawn (+5 Nature Resistance)', 2487: 'Shadow Mantle of the Dawn (+5 Shadow Resistance)',
  32: 'Standard Scope (+2 Damage)', 33: 'Accurate Scope (+3 Damage)', 663: 'Deadly Scope (+5 Damage)', 664: 'Sniper Scope (+7 Damage)', 2523: 'Biznicks 247x128 Accurascope (+3 % Hit)', 8720: 'SAF-T Ultra Precision Scope (+2 % Crit)',
  1888: 'Enchant Cloak - Greater Resistance', 865: 'Enchant Gloves - Skinning' };
// movement speed on the boots (Minor Speed and Speed) is at least as good as the otherwise best enchant, for every spec
const SPEED = new Set([911, 8737]);
// armor kits that count as an enchant: only used where a spec's list below names them
const KIT_ENCH = { kit8492: { enchant: 8492, class: 4, inv: 1 << 5 | 1 << 20 | 1 << 7 | 1 << 8 | 1 << 10, sub: 0, stats: { spell: 6, armor: 40 }, special: 'kit', name: 'Mystic Rugged Armor Kit', item: 252487 },
  kit8491: { enchant: 8491, class: 4, inv: 1 << 5 | 1 << 20 | 1 << 7 | 1 << 8 | 1 << 10, sub: 0, stats: { ap: 10, armor: 40 }, special: 'kit', name: 'Forceful Rugged Armor Kit', item: 252488 } };
const ARCANA = { 2543: 'Arcanum of Rapidity (+1% Haste)', 2544: 'Arcanum of Focus (+8 Spell Damage/Healing)', 2545: 'Arcanum of Protection (+1% Dodge)', 1503: 'Lesser Arcanum of Constitution (+150 HP)',
  1504: 'Lesser Arcanum of Tenacity (+125 Armor)', 1505: 'Lesser Arcanum of Resilience (+20 Fire Resistance)', 1506: 'Lesser Arcanum of Voracity (+8 Strength)', 1507: 'Lesser Arcanum of Voracity (+8 Stamina)',
  1508: 'Lesser Arcanum of Voracity (+8 Agility)', 1509: 'Lesser Arcanum of Voracity (+8 Intellect)', 1510: 'Lesser Arcanum of Voracity (+8 Spirit)', 1483: 'Lesser Arcanum of Rumination (+150 Mana)' };
const HEAD = { Tank: ['Arcanum of Protection', 18334, '+1% Dodge', [[1, 'Pristine Black Diamond', 18335], [2, 'Large Brilliant Shard', 14344], [1, 'Frayed Abomination Stitching', 12735]]],
  Caster: ['Arcanum of Focus', 18333, '+8 Spell Damage/Healing', [[1, 'Pristine Black Diamond', 18335], [4, 'Large Brilliant Shard', 14344], [2, 'Skin of Shadow', 12753]]],
  Melee: ['Arcanum of Rapidity', 18332, '+1% Haste', [[1, 'Pristine Black Diamond', 18335], [2, 'Large Brilliant Shard', 14344], [1, 'Blood of Heroes', 19726]]] };
// specs whose guide puts the Agility arcanum before Arcanum of Rapidity
const HEAD_AGI = ['Lesser Arcanum of Voracity', 11737, '+8 Agility', [[1, 'Black Diamond', 11754], [4, 'Whipper Root Tuber', 11951], [4, 'Crystal Force', 11563]], 30], HEAD_PREF = { 'HUNTER Marksmanship': HEAD_AGI, 'ROGUE Combat': HEAD_AGI, 'ROGUE Assassination': HEAD_AGI };
const CASTER_SPECS = new Set(['PALADIN Holy Shock', 'SHAMAN Elemental', 'SHAMAN Restoration', 'DRUID Balance', 'DRUID Restoration', 'PALADIN Holy']);
const FORCE = { '14 PALADIN Protection': 1219587, '14 WARRIOR Protection': 1219587, '16 PALADIN Protection': 1219581, '16 WARRIOR Protection': 1219581, '16': 1220623 };
// enchants per spec where the stat weights alone pick the wrong one: tiers from best to worst (names as in the recipe), same tier = equally good.
// Sources: Wowhead Forever enchant guides (Retribution incl. Shockadin, Feral DPS, Balance, Enhancement, Hunter, Priest, Rogue; Revelation for Shadow is not in the guide and just not marked down), guild feedback for Feral weapons.
const HUNTER_PREF = { 15: [['Enchant 2H Weapon - Agility', 'Enchant Weapon - Agility']], 16: [['Enchant Weapon - Agility']], 1: [['Enchant Necklace - Agility']], 14: [['Enchant Cloak - Agility']], 4: [['Enchant Chest - Greater Stats']],
  8: [['Enchant Bracer - Superior Agility']], 9: [['Enchant Gloves - Greater Agility']], 7: [['Enchant Boots - Greater Agility']] };
const HEALPRIEST_PREF = { 15: [['Enchant Weapon - Insight', 'Enchant 2H Weapon - Mighty Healing Power']], 16: [['Enchant Off-Hand - Excellent Spirit', 'Enchant Off-Hand - Wisdom']], 1: [['Enchant Necklace - Healing Power']],
  4: [['Enchant Chest - Greater Stats'], ['Mystic Rugged Armor Kit']], 8: [['Enchant Bracer - Healing Power'], ['Enchant Bracer - Lesser Healing Power']], 9: [['Enchant Gloves - Minor Haste'], ['Mystic Rugged Armor Kit']], 7: [['Mystic Rugged Armor Kit']] };
const ROGUE_PREF = { ...HUNTER_PREF, 15: [['Enchant Weapon - Crusader', 'Enchant Weapon - Agility']], 16: [['Enchant Weapon - Crusader', 'Enchant Weapon - Agility']], 4: [['Enchant Chest - Greater Stats', 'Forceful Rugged Armor Kit']] };
const ENCH_PREF = {
  'HUNTER Marksmanship': HUNTER_PREF, 'HUNTER Beast Mastery': HUNTER_PREF,
  'HUNTER Survival': { ...HUNTER_PREF, 15: [['Enchant 2H Weapon - Agility', 'Enchant Weapon - Fiery Weapon'], ['Enchant Weapon - Agility']], 9: [['Enchant Gloves - Greater Agility', 'Enchant Gloves - Minor Haste']] }, // guide: Minor Haste; guild: +10 Agility is at least as good
  'PRIEST Holy': HEALPRIEST_PREF, 'PRIEST Discipline': HEALPRIEST_PREF,
  'PRIEST Shadow': { 15: [['Enchant 2H Weapon - Spellblasting', 'Enchant Weapon - Spell Power', 'Enchant Weapon - Revelation'], ['Enchant Weapon - Insight']], 16: [['Enchant Off-Hand - Wisdom']], 1: [['Enchant Necklace - Spell Power']], 4: [['Mystic Rugged Armor Kit']],
    8: [['Enchant Bracer - Greater Spellpower']], 9: [['Mystic Rugged Armor Kit']], 7: [['Mystic Rugged Armor Kit']] },
  'ROGUE Combat': ROGUE_PREF, 'ROGUE Assassination': ROGUE_PREF,
  'DRUID Balance': { 15: [['Enchant 2H Weapon - Spellblasting', 'Enchant Weapon - Revelation'], ['Enchant 2H Weapon - Mighty Spell Power', 'Enchant Weapon - Spell Power']],
    1: [['Enchant Necklace - Spell Power']], 4: [['Mystic Rugged Armor Kit'], ['Enchant Chest - Major Intellect', 'Enchant Chest - Greater Stats', 'Enchant Chest - Superior Intellect']], 7: [['Mystic Rugged Armor Kit']],
    8: [['Enchant Bracer - Greater Spellpower']], 9: [['Enchant Gloves - Arcane Power'], ['Enchant Gloves - Natural Power'], ['Mystic Rugged Armor Kit']] },
  'SHAMAN Enhancement': { 15: [['Enchant Weapon - Crusader', 'Enchant 2H Weapon - Spellblasting']], 1: [['Enchant Necklace - Strength']], 14: [['Enchant Cloak - Agility']], 4: [['Enchant Chest - Greater Stats']],
    7: [['Enchant Boots - Greater Agility']], 8: [['Enchant Bracer - Superior Strength', 'Enchant Bracer - Greater Spellpower']], 9: [['Enchant Gloves - Superior Strength']] },
  'DRUID Feral': { 15: [['Enchant 2H Weapon - Superior Impact', 'Enchant Weapon - Crusader'], ['Enchant 2H Weapon - Agility', 'Enchant Weapon - Agility']],
    1: [['Enchant Necklace - Agility'], ['Enchant Necklace - Strength']], 8: [['Enchant Bracer - Superior Agility'], ['Enchant Bracer - Greater Agility']], 9: [['Enchant Gloves - Greater Agility'], ['Enchant Gloves - Agility']] },
  'PALADIN Retribution': { 15: [['Enchant Weapon - Crusader', 'Enchant 2H Weapon - Spellblasting'], ['Iron Counterweight']],
    1: [['Enchant Necklace - Spell Power', 'Enchant Necklace - Strength']], 8: [['Enchant Bracer - Greater Spellpower'], ['Enchant Bracer - Superior Strength']],
    9: [['Enchant Gloves - Holy Power'], ['Enchant Gloves - Minor Haste'], ['Enchant Gloves - Greater Strength']] },
  'PALADIN Holy Shock': { 15: [['Enchant 2H Weapon - Spellblasting', 'Enchant Weapon - Spell Power'], ['Enchant Weapon - Crusader', 'Enchant Weapon - Mighty Intellect']],
    1: [['Enchant Necklace - Spell Power']], 8: [['Enchant Bracer - Greater Spellpower']], 9: [['Enchant Gloves - Holy Power']], 14: [['Enchant Cloak - Agility']], 4: [['Enchant Chest - Greater Stats']] },
};
const PROC = /Crusader|Fiery|Revelation|Insight|Lifestealing|Icy|Unholy|Demonslaying|Beastslaying|Mongoose|Executioner/;
const UTIL = /Minor Speed|Minor Haste|Riding|Mining|Herbalism|Skinning|Fishing|Minor Mount/;
const TANKSTAT = new Set(['agi', 'sta', 'def', 'armor', 'dodge', 'block', 'parry']);
// five equal base stats (chest "Stats" enchants) read as one "+N Stats"
function normStats(st) { const b = ['str', 'agi', 'sta', 'int', 'spi']; if (b.every(k => st[k] && st[k] === st.str)) { const o = { all: st.str }; for (const [k, v] of Object.entries(st)) if (!b.includes(k)) o[k] = v; return o; } return st; }
const stext = (st) => Object.entries(normStats(st)).map(([k, v]) => `+${v} ${k === 'all' ? 'Stats' : (STATNAME[k] || k)}`).join(', ');
// hit from talents the usual build of each spec takes (WoW Forever talent data, max rank)
const TALENT_EXP = { ROGUE: [2, 'Weapon Expertise'] };
// consumables that raise hit or expertise; count if active on at least half of the player's boss pulls
// (Natural flasks only work in Mount Hyjal, Hyjal Summit and the Barrow Deeps). Hit food: add here once it exists.
const CONS_HIT = { 'Flask of Natural Accuracy': { hit: 2 }, 'Flask of Natural Precision': { exp: 2 }, 'Scroll of Imbue Accuracy': { shit: 0.5 } };
function consHit(player) {
  const bp = bossIds(), rows = S.D.perf.filter(r => r.player === player && bp.has(r.pull)), out = { hit: 0, exp: 0, hitName: [], expName: [] };
  if (!rows.length) return out;
  for (const [n, v] of Object.entries(CONS_HIT)) {
    const k = rows.filter(r => (r.buffs || '').split('|').includes(n) || String(r.weapon || '').startsWith(n)).length;
    if (k * 2 < rows.length) continue;
    const lab = `${n} (${k}/${rows.length} Boss-Pulls)`;
    if (v.hit || v.shit) { out.hit += (v.hit || 0) + (v.shit || 0); out.hitName.push(`${v.hit || v.shit} % ${lab}`); }
    if (v.exp) { out.exp += v.exp; out.expName.push(`${v.exp} % ${lab}`); }
  }
  return out;
}
const TALENT_HIT = { ROGUE: [3, 'Precision'], HUNTER: [3, 'Surefooted'], MAGE: [6, 'Elemental Precision'], PALADIN: [3, 'Precision'],
  'SHAMAN Elemental': [5, 'Tidal Focus'], 'SHAMAN Enhancement': [5, 'Tidal Focus'], 'DRUID Balance': [4, "Nature's Reach"], WARLOCK: [5, 'Suppression'], 'PRIEST Shadow': [5, 'Shadow Focus'] };
function iteminfo(d) {
  const tt = d.tooltip || ''; const m = tt.match(/<table width="100%"><tr><td>([^<]+)<\/td>/); const slotw = m ? m[1] : null;
  const m3 = tt.match(/scstart(\d+):(\d+)/); let cls = m3 ? +m3[1] : null, sub = m3 ? +m3[2] : null;
  if (cls == null && slotw === 'Back') { cls = 4; sub = 1; }
  if (cls == null && ['Neck', 'Finger', 'Trinket', 'Held In Off-hand'].includes(slotw)) { cls = 4; sub = 0; }
  let inv = WORD[slotw]; if (cls === 4 && sub === 6) inv = 14; if (slotw === 'Chest' && /Robe/.test(tt)) inv = 20;
  return { name: d.name, q: d.quality, inv, cls, sub };
}
const ORDER = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];
const SLOTNAME = { 0: 'Head', 1: 'Neck', 2: 'Shoulder', 14: 'Back', 4: 'Chest', 8: 'Wrist', 9: 'Hands', 5: 'Waist', 6: 'Legs', 7: 'Feet', 10: 'Finger', 11: 'Finger', 12: 'Trinket', 13: 'Trinket', 15: 'Main Hand', 16: 'Off Hand', 17: 'Ranged' };
const TANK_HEAD = ['Lesser Arcanum of Constitution', 11733, '+150 Health', [[1, 'Black Diamond', 11754], [1, 'Lung Juice Cocktail', 8411], [4, "Night Dragon's Breath", 11952]], 30];
function gearStats(tt) {
  const t = String(tt || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), o = { sp: 0, heal: 0, ap: 0, crit: 0, scrit: 0, hit: 0, shit: 0, exp: 0 }; let m;
  const all = (re, f) => { for (const x of t.matchAll(re)) f(x); };
  all(/Increases damage and healing done by magical spells and effects by up to (\d+)/g, x => { o.sp += +x[1]; o.heal += +x[1]; });
  all(/Increases healing done by up to (\d+) and damage done by up to (\d+)/g, x => { o.heal += +x[1]; o.sp += +x[2]; });
  all(/Increases spell damage and healing by up to (\d+)/g, x => { o.sp += +x[1]; o.heal += +x[1]; });
  all(/Increases healing done by spells and effects by up to (\d+)/g, x => { o.heal += +x[1]; });
  all(/(?:^|[^a-z])\+ ?(\d+) Attack Power\.(?! against)/g, x => { o.ap += +x[1]; });
  all(/Improves your chance to get a critical strike by (\d+(?:\.\d+)?)/gi, x => { o.crit += +x[1]; });
  all(/Improves your chance to get a Critical Strike with Melee and Ranged attacks by (\d+(?:\.\d+)?)/g, x => { o.crit += +x[1]; });
  all(/Improves your chance to get a Critical Strike with Spells by (\d+(?:\.\d+)?)/gi, x => { o.scrit += +x[1]; });
  all(/Improves your chance to get a critical strike with spells by (\d+(?:\.\d+)?)/g, x => { o.scrit += +x[1]; });
  all(/Improves your chance to hit by (\d+(?:\.\d+)?)/g, x => { o.hit += +x[1]; });
  all(/Improves your chance to hit with spells by (\d+(?:\.\d+)?)/gi, x => { o.shit += +x[1]; });
  all(/Improves your chance to hit with all spells and attacks by (\d+(?:\.\d+)?)/gi, x => { o.hit += +x[1]; o.shit += +x[1]; });
  all(/Reduces chance to be Dodged or Parried by (\d+(?:\.\d+)?)/g, x => { o.exp += +x[1]; });
  void m; return o;
}
// recipes, prices and stat weights, shared by the gear evaluation and the settings page
function enchDb() {
  if (S.edb) return S.edb;
  const E = S.data.ench, ENCH = { ...E.ench, ...KIT_ENCH }, RN = { ...E.recipeNames }, PRICE = E.price, REAG = { ...E.reag };
  for (const [k, e] of Object.entries(KIT_ENCH)) { RN[k] = e.name; REAG[k] = [e.item, 1]; }
  delete ENCH['1217203']; // old duplicate of Superior Agility, named like the +5 enchant
  const byEnch = new Map(); for (const [sid, e] of Object.entries(ENCH)) { const l = byEnch.get(e.enchant) || []; l.push(sid); byEnch.set(e.enchant, l); }
  const W = (p, k) => +(p[k + 'Level60'] ?? p[k] ?? 0) || 0;
  const value = (p, st, two) => { let v = 0; for (const [k, x] of Object.entries(st)) { if (k === 'dmg') v += (W(p, 'MeleeDps') + W(p, two ? 'TwoHandDps' : 'MainHandDps')) * x / (two ? 3.3 : 2.4); else if (STATKEY[k]) v += W(p, STATKEY[k]) * x; } return v; };
  const fits = (e, it) => { const { inv, cls, sub } = it; if (inv == null) return false;
    if (e.class === 2) return cls === 2 && sub != null && !!((e.sub >> sub) & 1);
    if (e.inv && !((e.inv >> inv) & 1)) return false;
    if (!e.inv) return cls === 4 && sub != null && !!((e.sub >> sub) & 1);
    if (e.sub && cls === 4 && sub != null && !((e.sub >> sub) & 1)) return false; return true; };
  return S.edb = { ENCH, RN, PRICE, REAG, byEnch, fits, value };
}
// what an enchant does: [short, long]. Effects the stats alone don't show, texts after the Wowhead Forever tooltips
const ENCH_TXT = {
  'Enchant Weapon - Crusader': ['Proc: +100 Strength', 'Proc bei Melee-Angriffen: +100 Strength für 15 s, dazu 75 bis 125 Heilung.'],
  'Enchant Weapon - Fiery Weapon': ['Proc: 40 Fire Damage', 'Proc bei Melee-Angriffen: 40 zusätzlicher Fire Damage.'],
  'Enchant Weapon - Revelation': ['Proc: nächster Spell crittet', 'Crittet ein direkter Spell nicht, kann Revelation auslösen: +100 % Crit-Chance für den nächsten direkten Spell. DoTs und HoTs zählen nicht. Je höher deine Crit-Chance, desto seltener der Proc.'],
  'Enchant Weapon - Insight': ['Proc: +100 % Spirit', 'Proc beim Casten: +100 % Spirit für 10 s.'],
  'Enchant Weapon - Grand Sorcerer': ['Proc: +70 Spell Power, Mana', 'Proc bei Spell-Treffern: +70 Spell Power für 20 s, dazu 350 bis 450 Mana.'],
  'Enchant Weapon - Recovery': ['Proc: 5 % HP Heilung', 'Wenn deine Angriffe pariert werden oder ihnen ausgewichen wird: Heilung um 5 % deiner Max HP, höchstens alle 10 s.'],
  'Enchant Chest - Absorption': ['Proc: 50 Absorb', '25 % Chance pro erlittenem Treffer: absorbiert 50 Schaden, höchstens alle 5 s.'],
  'Mystic Rugged Armor Kit': ['+6 Spell Power, +40 Armor', '+6 Spell Power, +40 Armor'],
  'Enchant Boots - Minor Speed': ['+4 % Laufgeschwindigkeit', '+4 % Laufgeschwindigkeit.'],
  'Enchant Gloves - Minor Haste': ['+1 % Haste', '+1 % Attack Speed und Casting Speed.'],
  'Enchant Gloves - Threat': ['+2 % Threat', '+2 % Threat mit allen Angriffen und Spells.'],
  ...Object.fromEntries(Object.values(SPIKES).map(n => [n, ['Schaden beim Blocken', 'Macht dem Angreifer jedes Mal Schaden, wenn du mit dem Shield blockst.']])) };
function enchInfo(name) {
  if (ENCH_TXT[name]) return ENCH_TXT[name]; if (!name || name.includes('(')) return ['', '']; // the name already says it
  const { ENCH, RN } = enchDb(), sid = Object.keys(ENCH).find(x => RN[x] === name); if (!sid) return ['', ''];
  const { heal, spell, crit, scrit, ...st } = normStats(ENCH[sid].stats || {}), l = [];
  if (spell && heal === spell) l.push(`+${spell} Spell Power`); else { if (heal) l.push(`+${heal} Healing`); if (spell) l.push(`+${spell} Spell Damage`); }
  if (crit && crit === scrit) l.push(`+${crit} % Crit (Melee und Spells)`); else { if (crit) l.push(`+${crit} % Crit`); if (scrit) l.push(`+${scrit} % Spell Crit`); }
  if (Object.keys(st).length) l.push(stext(st).replace(/\+(\d+) %/g, '+$1 %')); const t = l.join(', '); return [t, t];
}
// name with its effect behind it, details on mouse-over
function enchHtml(name) { const base = name.replace(/ \(.*\)$/, ''), [a, b] = enchInfo(ENCH_TXT[base] ? base : name); return a ? `<span class="enchi" data-tip="${esc(b)}">${esc(base)} <span class="muted small">${esc(a)}</span></span>` : esc(name); }
const specKey = (r) => r.cls === 'DRUID' && r.role === 'Tank' ? 'DRUID Bear' : r.cls + ' ' + r.spec;
const isCaster = (r) => ['MAGE', 'WARLOCK', 'PRIEST'].includes(r.cls) || CASTER_SPECS.has(r.cls + ' ' + r.spec);
function profOf(r) { const pawn = S.data.pawn, c = r.cls.charAt(0) + r.cls.slice(1).toLowerCase() + ' '; return pawn[c + (r.cls === 'DRUID' && r.role === 'Tank' ? 'Bear' : r.spec === 'Holy Shock' ? 'Retribution' : r.spec)] || pawn[c + r.spec] || null; }
// best enchant for one item: fixed picks, the list of the spec, then the stat weights
function bestEnch(r, idx, it, all) {
  const { ENCH, RN, fits, value } = enchDb(), two = it.inv === 17, prof = profOf(r); let best = null, bv = 0;
  const forced = FORCE[`${idx} ${r.cls} ${r.spec}`] || FORCE[String(idx)];
  if (forced && ENCH[forced] && fits(ENCH[forced], it)) { best = String(forced); bv = 1e9; }
  const pref = r.role === 'Tank' && idx !== 15 ? null : (ENCH_PREF[r.cls + ' ' + r.spec] || {})[idx];
  if (pref && !bv) for (const t of pref) { const c = Object.keys(ENCH).filter(x => t.includes(RN[x]) && fits(ENCH[x], it)).sort((a, b) => t.indexOf(RN[a]) - t.indexOf(RN[b])); if (c.length) { best = c.find(x => all.includes(x)) || c[0]; bv = 1e9; break; } }
  if (!bv && prof) for (const [sid, e] of Object.entries(ENCH)) { if (e.special || !Object.keys(e.stats || {}).length || !fits(e, it)) continue; const v = value(prof, e.stats, two); if (v > bv) { best = sid; bv = v; } }
  return { best, bv, pref, forced, two };
}
// ---------- best enchants on the settings page ----------
const ENCH_SLOTS = [15, 18, 16, 0, 1, 14, 4, 8, 9, 7];
const SPECS = ['DRUID Balance', 'DRUID Bear', 'DRUID Feral', 'DRUID Restoration', 'HUNTER Beast Mastery', 'HUNTER Marksmanship', 'HUNTER Survival', 'MAGE Arcane', 'MAGE Fire', 'MAGE Frost', 'PALADIN Holy', 'PALADIN Holy Shock', 'PALADIN Protection', 'PALADIN Retribution',
  'PRIEST Discipline', 'PRIEST Holy', 'PRIEST Shadow', 'ROGUE Assassination', 'ROGUE Combat', 'ROGUE Subtlety', 'SHAMAN Elemental', 'SHAMAN Enhancement', 'SHAMAN Restoration', 'WARLOCK Affliction', 'WARLOCK Demonology', 'WARLOCK Destruction', 'WARRIOR Arms', 'WARRIOR Fury', 'WARRIOR Protection'];
const HEALSPEC = new Set(['DRUID Restoration', 'PALADIN Holy', 'PRIEST Discipline', 'PRIEST Holy', 'SHAMAN Restoration']), TANKSPEC = new Set(['DRUID Bear', 'PALADIN Protection', 'WARRIOR Protection']);
const HEAD_ALL = { 'Arcanum of Protection (+1% Dodge)': [2545, [...HEAD.Tank, 0]], 'Arcanum of Focus (+8 Spell Damage/Healing)': [2544, [...HEAD.Caster, 0]], 'Arcanum of Rapidity (+1% Haste)': [2543, [...HEAD.Melee, 0]],
  'Lesser Arcanum of Voracity (+8 Agility)': [1508, HEAD_AGI], 'Lesser Arcanum of Constitution (+150 HP)': [1503, TANK_HEAD] };
function specRow(key) { const i = key.indexOf(' '), spec = key.slice(i + 1); return { cls: key.slice(0, i), spec: spec === 'Bear' ? 'Feral' : spec, role: TANKSPEC.has(key) ? 'Tank' : HEALSPEC.has(key) ? 'Healer' : 'DPS' }; }
// item kinds a spec can wear in a slot: [slot number, item class, subclass] as in iteminfo()
function kindsFor(key, idx) {
  const r = specRow(key), A = { 1: [2, 4, 0], 14: [16, 4, 1], 4: [5, 4, 1], 8: [9, 4, 1], 9: [10, 4, 1], 7: [8, 4, 1] }, arm = { WARRIOR: 4, PALADIN: 4, HUNTER: 3, SHAMAN: 3, ROGUE: 2, DRUID: 2 }[r.cls] || 1;
  const K = (inv, cls, sub) => ({ inv, cls, sub });
  if (idx === 18) return r.cls === 'ROGUE' || ['WARRIOR Protection', 'PALADIN Protection'].includes(key) ? [] : [K(17, 2, 10)];
  if (idx === 15) return [K(13, 2, 7)];
  if (idx === 16) { const shield = ['PALADIN Holy', 'PALADIN Holy Shock', 'PALADIN Protection', 'SHAMAN Elemental', 'SHAMAN Restoration', 'WARRIOR Protection'].includes(key), held = isCaster(r);
    return [...(shield ? [K(14, 4, 6)] : []), ...(held ? [K(23, 4, 0)] : []), ...(['ROGUE', 'HUNTER'].includes(r.cls) || ['WARRIOR Fury', 'SHAMAN Enhancement'].includes(key) ? [K(13, 2, 7)] : [])]; }
  return A[idx] ? [K(A[idx][0], 4, idx === 1 ? 0 : idx === 14 ? 1 : arm)] : [];
}
// standard lists for a spec and slot: { b: best, s: suboptimal }. data/enchant-ep.json holds for each enchant how much of the best one's value it reaches (percent, from WoWSims Forever);
// the two limits in the settings turn that into the lists. Enchants nobody can get yet are never "best"
const enchPct = (key, idx) => ((S.data.ep.pct[key] || {})[idx]) || {}, enchGap = (key, idx) => (((S.data.ep.gap || {})[key] || {})[idx]) || {}; // gap: DPS behind the best one, simulated specs only
function enchStd(key, idx, c = NOCFG) {
  const [g, y] = c.lim.ench || LIM_DEF.ench, opts = new Set(enchOptions(key, idx)), later = new Set(S.data.ep.later), dps = enchGap(key, idx), [mg] = c.lim.enchGap || LIM_DEF.enchGap, l = Object.entries(enchPct(key, idx)).filter(([n]) => opts.has(n)), b = l.filter(([n, v]) => (v >= g || (v >= y && dps[n] < mg)) && !later.has(n)).map(([n]) => n), s = l.filter(([n, v]) => v >= y && !b.includes(n)).map(([n]) => n);
  if (idx === 7) { b.unshift(KITS[8737]); const m = 'Enchant Boots - Minor Speed'; if (b.includes(m)) b.splice(b.indexOf(m), 1); if (!s.includes(m)) s.unshift(m); } // guild rule: +8 % run speed is always among the best, +4 % always fine
  if (idx === 0) for (const n of Object.values(ARCANA)) if (!b.includes(n) && !s.includes(n)) s.push(n); // the wrong arcanum is suboptimal, never missing
  return { b, s: b.length ? s : [] };
}
// the lists that count with these settings; an enchant that left the best list is suboptimal unless the officer said otherwise
function enchLists(key, idx, c) { const std = enchStd(key, idx, c), o = (c.ench[key] || {})[idx]; return o ? { b: [...o.b], s: o.s ? [...o.s] : [...std.b, ...std.s].filter(n => !o.b.includes(n)) } : { b: [...std.b], s: [...std.s] }; }
// all names an enchant id goes by
function enchNames(eid) { const { RN, byEnch } = enchDb(); return new Set([...(byEnch.get(eid) || []).map(x => RN[x]), KITS[eid], SPIKES[eid], ARCANA[eid]].filter(Boolean)); }
// every enchant that can go on the slot, weapon kinds by what the spec wears
function enchOptions(key, idx) {
  if (idx === 0) return Object.values(ARCANA);
  const { ENCH, RN, fits } = enchDb(), kinds = kindsFor(key, idx), W0 = SLOTWORD[idx]; if (!kinds.length) return []; const n = new Set();
  for (const [sid, e] of Object.entries(ENCH)) if (RN[sid] && (e.special === 'kit' || W0.some(w => RN[sid].startsWith('Enchant ' + w + ' -'))) && kinds.some(k => fits(e, k))) n.add(RN[sid]);
  if ([4, 9, 7].includes(idx)) for (const id of [8719, 8490, 8489, 8488, 8487, 2503]) n.add(KITS[id]);
  if (idx === 7) n.add(KITS[8737]); if (idx === 9) n.add(KITS[865]); if (idx === 16 && kinds.some(k => k.inv === 14)) for (const x of Object.values(SPIKES)) n.add(x);
  return [...n].sort((a, b) => a.localeCompare(b));
}
// who played both tank and DPS on boss pulls wears much of the same gear for both, so the lists of the other role count too
const DUAL = { DRUID: [['DRUID Bear'], ['DRUID Feral']], WARRIOR: [['WARRIOR Protection'], ['WARRIOR Fury', 'WARRIOR Arms']], PALADIN: [['PALADIN Protection'], ['PALADIN Retribution', 'PALADIN Holy Shock']] };
function dualKeys(r) {
  const bp = new Set(S.D.pulls.filter(p => p.kind === 'boss' && !p.agg).map(p => p.pull)), roles = new Set(S.D.perf.filter(x => x.player === r.player && bp.has(x.pull)).map(x => x.role));
  const add = (S.D.addTank || []).some(x => x.player === r.player); // tanked one of the big adds at Onyxia
  return DUAL[r.cls] && (add || (roles.has('Tank') && roles.has('DPS'))) ? DUAL[r.cls][r.role === 'Tank' ? 1 : 0].filter(k => k !== specKey(r)) : [];
}
// on-use trinkets that help with damage, healing or mana and were worn but never used: the log has nothing about them, so this comes from the gear worn per pull.
// Using one locks the other, most likely for as long as the first one's effect lasts (20 s for the common ones, seen in the guild's logs), so only boss pulls of at least 30 s count
const TRINKET_DAY = '2026-12-28', TR_USE = /(critical strike|spell hit|hit) chance|spell (power|damage)|attack power|haste|increases (your )?(spirit|strength|agility|intellect)|suffer|dealing|mana/i, TR_NOT = /absorb|block chance|dodge|parry|removes? |negates|returns you|heal/i;
async function buildGear() {
  const { ENCH, RN, PRICE, REAG, byEnch, fits, value } = enchDb();
  const night = new Map(S.D.perf.filter(r => r.pull === NIGHT).map(r => [r.player, r]));
  const players = S.D.playersRaw, nBoss = S.D.pulls.filter(r => r.kind === 'boss').length;
  // every item worn on boss pulls; fall back to the last snapshot for raids saved before this existed
  const worn = {}; for (const [g, gl] of Object.entries(S.D.gearRaw)) worn[g] = {};
  if (S.D.gearPulls) for (const [g, o] of Object.entries(S.D.gearPulls)) { worn[g] = {}; for (const [k, n] of Object.entries(o)) { const [idx, iid, ench] = k.split('|'); (worn[g][idx] = worn[g][idx] || []).push([iid, ench, n]); } }
  else for (const [g, gl] of Object.entries(S.D.gearRaw)) gl.forEach(([iid, , ench], idx) => { if (iid !== '0') worn[g][idx] = [[iid, ench, nBoss]]; });
  const ids = [...new Set(Object.values(worn).flatMap(o => Object.values(o).flatMap(l => l.map(x => x[0]))))];
  $('gearnote2').textContent = 'Lade Item-Daten von Wowhead …';
  const infos = new Map(); await pool(ids, 8, async (id) => { const d = await wh('item', id); infos.set(id, { ...iteminfo(d), st: gearStats(d.tooltip), tt: (d.tooltip || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), nm: d.name || '' }); });
  $('gearnote2').textContent = '';
  const costOf = (sid) => { const r = REAG[sid] || []; let t = 0; for (let k = 0; k + 1 < r.length; k += 2) t += (PRICE[r[k]] || 0) * r[k + 1]; return t; };
  const rname = (eid, idx, sid) => { if (ENCH[sid] && ENCH[sid].special === 'kit') return RN[sid]; if ((SLOTWORD[idx] || []).some(w => (RN[sid] || '').startsWith('Enchant ' + w + ' -'))) return RN[sid]; for (const x of byEnch.get(eid) || []) { const n = RN[x] || ''; if ((SLOTWORD[idx] || []).some(w => n.startsWith('Enchant ' + w + ' -'))) return n; } return 'Enchant ' + ((SLOTWORD[idx] || ['Item'])[0]) + ' - ' + ((RN[sid] || 'Enchant').split(' - ').pop()); };
  const gp = (i) => (PRICE[i] || 0) / 10000;
  const headCost = (arc, lib, mats, fee) => { const parts = [[1, arc.replace(/^(Lesser )?Arcanum/, 'Libram'), lib], ...mats]; const buy = parts.filter(p => gp(p[2])), nob = parts.filter(p => !gp(p[2]));
    const tot = buy.reduce((s, p) => s + p[0] * gp(p[2]), 0) + (fee || 0);
    return { tot, nobuy: nob.map(p => `${p[0]}× ${p[1]}`).join(', '), extra: 'Kosten = alles, was es im Auktionshaus gibt:\n' + buy.map(p => `  ${p[0]}× ${p[1]}: ${(p[0] * gp(p[2])).toFixed(1)} g`).join('\n') + (fee ? `\n  Gebühr beim Turn-in: ${fee} g` : '') +
      (nob.length ? '\nNicht im Auktionshaus (selbst besorgen, nicht eingerechnet):\n' + nob.map(p => `  ${p[0]}× ${p[1]}`).join('\n') : '') }; };
  const slots = [], sum = [], gflags = [];
  for (const [g, wl] of Object.entries(worn)) {
    const pl = players[g]; if (!pl) continue; const r = night.get(pl.name); if (!r) continue;
    const prof = profOf(r), caster = isCaster(r), two2 = enchNew(), key2 = specKey(r), dual = two2 ? dualKeys(r) : [], troll = {};
    const miss = [], missSt = {}; let missGold = 0, headTxt = '', extra = false; const tot = { sp: 0, heal: 0, ap: 0, crit: 0, scrit: 0, hit: 0, shit: 0, exp: 0 };
    for (const idx of ORDER) {
      const list = (wl[idx] || []).slice().sort((a, b) => b[2] - a[2]); if (!list.length) continue;
      list.forEach(([iid, ench, n], li) => {
        const it = infos.get(iid) || {}; const main = li === 0;
        const eid = +((ench || '').split(',')[0] || 0);
        const cands = (byEnch.get(eid) || []).filter(x => fits(ENCH[x], it)); const all = cands.length ? cands : (byEnch.get(eid) || []);
        const cur = all.length ? ENCH[all[0]] : null;
        const curtext = cur ? rname(eid, idx, all[0]) : (SPIKES[eid] || KITS[eid] || ARCANA[eid] || (eid ? `unbekanntes Enchant (ID ${eid})` : ''));
        const row = { player: pl.name, slot: SLOTNAME[idx], idx, item: it.name || 'Item ' + iid, iid, q: it.q, enchant: ARCANA[eid] || (cur && cur.special === 'kit' ? curtext + ' (' + stext(cur.stats) + ')' : curtext), worn: n, swap: !main, missing: false, enchanter: false, best: '', beststats: '', bestgold: null, note: '', extra: '', nobuy: '' };
        if (main) { const st = it.st || {}; for (const k in tot) tot[k] += st[k] || 0;
          if (cur && cur.stats) { const es = cur.stats; tot.sp += es.spell || 0; tot.heal += es.heal || es.spell || 0; /* healing enchants state the full amount, spell damage is not on top */ tot.crit += es.crit || 0; tot.scrit += es.scrit || 0; } if (eid === 2544) { tot.sp += 8; tot.heal += 8; } }
        if (!main || [10, 11, 12, 13, 17, 5, 6, 2].includes(idx) || (idx === 16 && ![13, 14, 22, 23].includes(it.inv))) { slots.push(row); return; }
        row.enchanter = true; row.missing = !eid;
        if (two2) { const two = it.inv === 17; // two lists per spec and slot: best, suboptimal; everything else counts as missing
          const listOf2 = (k) => enchLists(k, idx === 15 && two && enchOptions(k, 18).length ? 18 : idx, cfg()), { b, s } = listOf2(key2), alt = dual.map(listOf2), nm = enchNames(eid), slot = SLOTNAME[idx], unknown = eid && !cur && !KITS[eid] && !SPIKES[eid] && !ARCANA[eid];
          if (!b.length && !s.length) { Object.assign(row, { enchanter: false, missing: false, best: 'keins nötig' }); slots.push(row); return; }
          const inB = [b, ...alt.map(l => l.b)].some(l => l.some(n => nm.has(n))), inS = [s, ...alt.map(l => l.s)].some(l => l.some(n => nm.has(n))), sids = Object.keys(ENCH).filter(x => b.includes(RN[x]) && fits(ENCH[x], it)).sort((x, y) => b.indexOf(RN[x]) - b.indexOf(RN[y]));
          let sid = sids[0], names = b.filter(n => sids.some(x => RN[x] === n) || !Object.values(RN).includes(n)), gold = 0; if (!names.length) { sid = bestEnch(r, idx, it, all).best; names = sid ? [RN[sid]] : b; } // nothing on the list fits this item
          row.best = names.join(' oder ');
          if (idx === 0) { const h = HEAD_ALL[names[0]]; if (h) { const [, lib, st, mats, fee] = h[1], c = headCost(h[1][0], lib, mats, fee); gold = c.tot; Object.assign(row, { beststats: st, bestgold: Math.round(gold * 10) / 10, extra: c.extra + '\nTurn-in: ' + (h[1] === TANK_HEAD ? 'Mathredis Firestar (Burning Steppes).' : 'Lorekeeper Lydros (Dire Maul).'), nobuy: c.nobuy }); } }
          else if (sid) { const c = costOf(sid); gold = c / 10000; Object.assign(row, { beststats: stext(ENCH[sid].stats || {}), bestgold: c ? Math.round(c / 1000) / 10 : null }); }
          row.missing = !eid || !(inB || inS || unknown); row.troll = !!eid && row.missing;
          if (row.missing) { miss.push(slot); missGold += gold; if (idx === 0) { headTxt = row.beststats + ' (Head)'; extra = true; } else if (sid) for (const [k, v] of Object.entries(normStats(ENCH[sid].stats || {}))) missSt[k] = (missSt[k] || 0) + v;
            if (row.troll) troll[slot] = `${slot}: ${curtext} zählt als fehlend, besser ${row.best}`; }
          else if (!inB) { row.note = unknown ? `${slot}: ${curtext}, bitte prüfen` : `${slot}: ${curtext} statt ${row.best}`; gflags.push({ player: pl.name, area: 'gear', item: slot, sub: true, text: row.note }); }
          slots.push(row); return;
        }
        if (idx === 0) {
          const kind = r.role === 'Tank' ? 'Tank' : (caster || r.role === 'Healer' ? 'Caster' : 'Melee');
          const [arc, lib, st, mats, fee] = kind === 'Tank' ? TANK_HEAD : HEAD_PREF[r.cls + ' ' + r.spec] || [...HEAD[kind], 0]; const c = headCost(arc, lib, mats, fee);
          Object.assign(row, { best: arc, beststats: st, bestgold: Math.round(c.tot * 10) / 10, extra: c.extra + '\nTurn-in: ' + (kind === 'Tank' ? 'Mathredis Firestar (Burning Steppes).' : 'Lorekeeper Lydros (Dire Maul).'), nobuy: c.nobuy });
          if (!eid) { headTxt = st + ' (Head)'; missGold += c.tot; miss.push('Head'); extra = true; }
          slots.push(row); return;
        }
        if (idx === 7 && (r.role === 'Tank' || !(ENCH_PREF[r.cls + ' ' + r.spec] || {})[7])) { const c = costOf('13890');
          Object.assign(row, { best: 'Enchant Boots - Minor Speed', beststats: '+4 % Laufgeschwindigkeit', bestgold: c ? Math.round(c / 1000) / 10 : null });
          if (!eid) { missGold += c / 10000; miss.push('Feet'); } slots.push(row); return; }
        if (idx === 14 && caster && !(ENCH_PREF[r.cls + ' ' + r.spec] || {})[14]) { Object.assign(row, { enchanter: false, missing: false, best: 'kein relevantes Enchant für Caster' }); slots.push(row); return; }
        const { best, bv, pref, forced, two } = bestEnch(r, idx, it, all), tierOf = (sids) => pref ? pref.findIndex(t => sids.some(x => t.includes(RN[x]))) : -1;
        if (best) { const e = ENCH[best], c = costOf(best);
          Object.assign(row, { best: rname(e.enchant, idx, best) + (idx === 7 ? ' oder +8 % Laufgeschwindigkeit' : ''), beststats: stext(e.stats), bestgold: c ? Math.round(c / 1000) / 10 : null });
          if (!eid) { for (const [k, v] of Object.entries(normStats(e.stats))) missSt[k] = (missSt[k] || 0) + v; missGold += c / 10000; miss.push(SLOTNAME[idx]); }
          else if (pref && bv === 1e9 && !forced) { const ct = tierOf(all), bt = tierOf([best]);
            if (ct !== bt && !UTIL.test(curtext) && !(idx === 7 && SPEED.has(eid))) { row.note = `${SLOTNAME[idx]}: ${curtext} statt ${row.best}` + (ct > bt ? ' (schwächere Alternative)' : ''); gflags.push({ player: pl.name, area: 'gear', item: SLOTNAME[idx], sub: true, text: row.note }); } }
          else if (cur && Object.keys(cur.stats || {}).length && prof) {
            const gain = value(prof, e.stats, two) - value(prof, cur.stats, two);
            const ok = cur.enchant === e.enchant || cur.special === 'kit' || PROC.test(curtext) || UTIL.test(curtext) || (idx === 16 && r.spec === 'Protection' && (SPIKES[eid] || 'sta' in cur.stats)) || (r.role === 'Tank' && Object.keys(cur.stats).every(k => TANKSTAT.has(k)));
            if (!ok && gain >= 3) { row.note = `${SLOTNAME[idx]}: ${curtext} (${stext(cur.stats)}) statt ${row.best} (${row.beststats})`; gflags.push({ player: pl.name, area: 'gear', item: SLOTNAME[idx], sub: true, text: row.note }); } } }
        else if (!eid) { if (prof) row.missing = false; else miss.push(SLOTNAME[idx]); }
        slots.push(row);
      });
    }
    for (const m of miss) gflags.push({ player: pl.name, area: 'gear', item: m, text: troll[m] || `${m}: Enchant fehlt` });
    const g2 = roleGroup(r), warn = [];
    tot.hit += tot.shit; tot.crit += tot.scrit;
    const th = TALENT_HIT[r.cls + ' ' + r.spec] || TALENT_HIT[r.cls]; tot.talhit = th ? th[0] : 0; tot.talname = th ? th[1] : ''; tot.gearhit = tot.hit; tot.hit += tot.talhit;
    const te = TALENT_EXP[r.cls]; tot.talexp = te ? te[0] : 0; tot.gearexp = tot.exp; tot.exp += tot.talexp;
    const ch = consHit(pl.name); tot.conshit = ch.hit; tot.consexp = ch.exp; tot.conshitTxt = ch.hitName.join(', '); tot.consexpTxt = ch.expName.join(', '); tot.hit += ch.hit; tot.exp += ch.exp;
    if (g2 === 'phys' && tot.hit < 8) warn.push('hit'); if (g2 === 'caster' && tot.hit < 17) warn.push('shit'); if (r.role === 'Tank' && tot.exp < 6.5) warn.push('exp');
    const hitTxt = `Hit ${Math.round(tot.hit * 10) / 10} % (Gear ${Math.round(tot.gearhit * 10) / 10} %${tot.talhit ? ` + ${tot.talname} ${tot.talhit} %` : ''}${tot.conshit ? ` + Consumables ${tot.conshit} %` : ''})`;
    if (warn.includes('hit')) gflags.push({ player: pl.name, area: 'gear', sub: true, item: 'Hit', text: `${hitTxt}, Cap 8 %` });
    if (warn.includes('shit')) gflags.push({ player: pl.name, area: 'gear', sub: true, item: 'Hit', text: `${hitTxt}, Spell-Cap 17 %` });
    if (warn.includes('exp')) gflags.push({ player: pl.name, area: 'gear', sub: true, item: 'Expertise', text: `Expertise ${Math.round(tot.exp * 10) / 10} % (Gear ${Math.round(tot.gearexp * 10) / 10} %${tot.consexp ? ` + Consumables ${tot.consexp} %` : ''}, Softcap 6,5 % für Tanks)` });
    sum.push({ player: pl.name, cls: r.cls, spec: r.spec, role: r.role, group: g2, missing: miss.length, slots: miss.join(', '), stats: [headTxt, stext(missSt)].filter(Boolean).join(', '), gold: Math.round(missGold * 10) / 10, extra,
      subopt: slots.filter(x => x.player === pl.name && x.note).length, ...tot, warn });
  }
  // trinkets without use in a boss fight: only mount speed, or every effect only against a creature type that wasn't in that fight.
  // Trinkets with stats or an effect that always works (also "x times as much against …") are fine; trash pulls don't count.
  const bp = S.D.pulls.filter(p => p.kind === 'boss'), npcIds = [...new Set(bp.flatMap(p => p.npcs || []))], ntype = new Map();
  await pool(npcIds, 8, async (id) => { const d = await wh('npc', id); const m = (d.tooltip || '').match(/<td>([A-Za-z]+)(?: \([^)]*\))?<\/td>/); if (m) ntype.set(id, m[1]); });
  const TY = (w) => { const k = w[0].toUpperCase() + w.slice(1).toLowerCase(); return { Demons: 'Demon', Beasts: 'Beast', Elementals: 'Elemental', Giants: 'Giant', Humanoids: 'Humanoid' }[k] || k; };
  const TYPE_RE = /(?:against|versus|vs\.?|to|from) (Undead|Demons?|Beasts?|Dragonkin|Elementals?|Giants?|Humanoids?|Mechanical)\b/i;
  const useless = (it) => { // null = useful; otherwise {mount} or {type}
    if (/\+\d+ (Stamina|Strength|Agility|Intellect|Spirit|Armor)|Armor\b/.test(it.tt.split(/Equip:|Use:|Chance on hit:/)[0].replace(/^[^+]*Trinket/, ''))) return null;
    const segs = it.tt.split(/(?=Equip:|Use:|Chance on hit:)/).slice(1).map(x => x.replace(/(Sell Price|Requires|Durability|Item Level|Max Stack).*$/, ''));
    if (!segs.length) return null;
    let mount = false, type = null;
    for (const sg of segs) { if (/mount speed|speed while mounted|mounted movement/i.test(sg)) { mount = true; continue; }
      const m = sg.match(TYPE_RE); if (!m || /(double|triple|twice|three times|increased by \d+%|additional|\d+% more)/i.test(sg)) return null; type = TY(m[1]); }
    return mount && !type ? { mount: true } : type ? { type } : null; };
  const pullTypes = new Map(bp.map(p => [p.pull, new Set((p.npcs || []).map(id => ntype.get(id)).filter(Boolean))]));
  const bad = new Map(); // player|iid -> {n, bosses, why}
  for (const tp of (S.D.trinketPulls || [])) for (const [plName, ids] of Object.entries(tp.w)) { if (!night.has(plName)) continue;
    for (const iid of ids) { const it = infos.get(iid) || (await (async () => { const d = await wh('item', iid); const v = { ...iteminfo(d), st: gearStats(d.tooltip), tt: (d.tooltip || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), nm: d.name || '' }; infos.set(iid, v); return v; })());
      const u = useless(it); if (!u) continue;
      if (u.type && pullTypes.get(tp.pull) && pullTypes.get(tp.pull).has(u.type)) continue;
      const k = plName + '|' + iid, o = bad.get(k) || { pl: plName, nm: it.nm || iid, n: 0, bosses: new Set(), why: u.mount ? 'erhöht nur die Mount-Geschwindigkeit' : `wirkt nur gegen ${u.type}` }; o.n++; o.bosses.add((bp.find(p => p.pull === tp.pull) || {}).boss || ''); bad.set(k, o); } }
  for (const o of bad.values()) gflags.push({ player: o.pl, area: 'gear', item: 'Trinket', text: `Trinket ohne Nutzen: ${o.nm} (${o.why}) auf ${o.n} Boss-Pull${o.n > 1 ? 's' : ''} ohne passenden Gegner: ${[...o.bosses].filter(Boolean).join(', ')}` });
  if (!raidDay() || raidDay() >= TRINKET_DAY) {
    const of = new Map(); for (const [sp, id] of Object.entries(S.D.trinketItems || {})) of.set(String(id), [...(of.get(String(id)) || []), sp]);
    const worn2 = new Map(); // player|item -> boss pulls he wore it on
    for (const tp of S.D.trinketPulls || []) { const p = bp.find(x => x.pull === tp.pull); if (!p || p.dur < 30) continue; for (const [pl, ids] of Object.entries(tp.w)) if (night.has(pl)) for (const id of new Set(ids)) { const k = pl + '|' + id; worn2.set(k, [...(worn2.get(k) || []), p]); } }
    const offensive = (id) => { const u = ((infos.get(String(id)) || {}).tt || '').split(/(?=Equip:|Use:|Chance on hit:|Sell Price)/).filter(x => x.startsWith('Use:')).join(' '); return TR_USE.test(u) && !TR_NOT.test(u); };
    for (const [k, pulls] of worn2) { const [pl, id] = k.split('|'), sps = of.get(id) || []; if (pulls.length < 3 || !offensive(id)) continue;
      if (S.D.events.some(e => e.player === pl && e.kind === 'Trinket' && sps.includes(e.spell) && bp.some(p => p.pull === e.pull))) continue;
      const other = [...worn2].some(([k2, p2]) => { const [a, b] = k2.split('|'); return a === pl && b !== id && offensive(b) && p2.some(p => pulls.includes(p)); });
      gflags.push({ player: pl, area: 'cd', src: 'trinket', item: sps[0] || infos.get(id).name, text: `${infos.get(id).name || infos.get(id).nm}: 0 von möglichen ${pulls.length} Nutzungen auf Boss-Pulls${other ? ' (gesperrt, solange das andere Trinket wirkt, danach nutzbar)' : ''}`, list: pulls.map(p => p.label), listLabel: 'Getragen, aber nicht benutzt' }); }
  }
  S.D.flags = S.D.flags.filter(f => f.area !== 'gear' && f.src !== 'trinket').concat(gflags);
  S.gear = { slots, sum };
}
function capCell(v, gear, tal, talname, cap, consTxt = '') {
  const r1 = (x) => Math.round(x * 10) / 10;
  const tip = `${r1(gear)} % aus Gear${tal ? ` + ${tal} % aus Talenten (${talname})` : ''}${consTxt ? ` + ${consTxt}` : ''}` + (cap ? `\nunter ${cap}` : '');
  return `<td class="n ${cap ? 'warn' : v ? '' : 'muted'}" title="${esc(tip)}">${v ? fmt(r1(v)) : '·'}${cap ? ex('sub', tip) : ''}</td>`;
}
DRAW.gear = async () => {
  if (!S.gear) { await (S.gearP || (S.gearP = buildGear())); }
  const { slots, sum } = S.gear, Q = { 2: '#1eff00', 3: '#0070dd', 4: '#a335ee', 5: '#ff8000' };
  const rows = sorted('gs', sum.slice(), (a, b) => b.missing - a.missing || b.gold - a.gold || a.player.localeCompare(b.player));
  const num = (v, w, cap) => `<td class="n ${w ? 'bad' : v ? '' : 'muted'}" ${w ? `title="unter ${cap}"` : ''}>${v ? fmt(Math.round(v * 10) / 10) : '·'}${w ? ex('bad', 'unter ' + cap) : ''}</td>`;
  $('t_gearsum').innerHTML = head('gs', [['Spieler', 'player'], ['Spec', 'spec'], ['Fehlend', 'missing', 1], ['Slots', 'slots'], ['Fehlende Stats mit bestem Enchant', 'stats'], ['Kosten (Gold)', 'gold', 1], ['Suboptimal', 'subopt', 1],
    ['Spell Power', 'sp', 1], ['Healing', 'heal', 1], ['Attack Power', 'ap', 1], ['Crit %', 'crit', 1], ['Hit %', 'hit', 1], ['Expertise %', 'exp', 1]]) + '<tbody>' +
    rows.map(r => prow(r.player, 'click' + (S.gp === r.player ? ' sel' : ''), `data-gp="${esc(r.player)}" tabindex="0"`) + `<td>${esc(r.player)}${r.missing ? ex('bad', 'Fehlende Enchants: ' + r.slots) : ''}${r.subopt ? ex('sub', flags(r.player, 'gear').filter(f => f.sub).map(f => f.text).join('\n')) : ''}</td><td class="muted">${esc(r.spec)}</td>` +
      `<td class="n ${r.missing ? 'bad' : 'muted'}">${r.missing || '·'}</td><td class="muted">${esc(r.slots)}</td><td>${esc(r.stats)}</td><td class="n" ${r.extra ? 'title="Head: Libram und Materialien aus dem Auktionshaus eingerechnet. + = dazu kommt, was man selbst besorgen muss."' : ''}>${r.gold ? fmt(r.gold) + (r.extra ? ' +' : '') : ''}</td><td class="n ${r.subopt ? '' : 'muted'}">${r.subopt || '·'}</td>` +
      num(r.sp) + num(r.heal) + num(r.ap) + num(r.crit) + capCell(r.hit, r.gearhit, r.talhit, r.talname, r.warn.includes('shit') ? 'Spell-Hit-Cap von 17 %' : r.warn.includes('hit') ? 'Melee-Hit-Cap von 8 %' : '', r.conshitTxt) + capCell(r.exp, r.gearexp, r.talexp, 'Weapon Expertise', r.warn.includes('exp') ? 'Expertise-Softcap von 6,5 %' : '', r.consexpTxt) + '</tr>').join('') + '</tbody>';
  $('gear_title').textContent = S.gp ? 'Alle Slots: ' + S.gp : 'Klick oben auf einen Spieler, um sein ganzes Gear zu sehen';
  $('t_gearslots').innerHTML = S.gp ? '<thead><tr><th class="nosort">Slot</th><th class="nosort">Item</th><th class="n nosort">Getragen</th><th class="nosort">Enchant</th><th class="nosort">Bestes Enchant</th><th class="nosort">Stats</th><th class="n nosort">Kosten (Gold)</th><th class="nosort">Hinweis</th></tr></thead><tbody>' +
    slots.filter(x => x.player === S.gp).sort((a, b) => ORDER.indexOf(a.idx) - ORDER.indexOf(b.idx) || a.swap - b.swap).map(r => `<tr class="${r.swap ? 'swap' : ''}"><td>${r.swap ? '<span class="muted">↳ Wechsel</span>' : r.slot}</td><td><a href="https://www.wowhead.com/forever/item=${r.iid}" target="_blank" rel="noopener" style="color:${Q[r.q] || 'inherit'}">${esc(r.item)}</a></td><td class="n muted">${r.worn} Pulls</td>` +
      `<td>${r.troll ? `<span class="bad">${esc(r.enchant)}</span>` : r.missing ? '<span class="bad">fehlt</span>' : r.enchant ? enchHtml(r.enchant) : '<span class="muted">—</span>'}</td><td class="${r.missing ? '' : 'muted'}"${enchInfo(r.best)[1] ? ` data-tip="${esc(enchInfo(r.best)[1])}"` : ''}>${esc(r.best)}</td><td class="muted">${esc(ENCH_TXT[r.best] ? enchInfo(r.best)[0] : r.beststats || enchInfo(r.best)[0])}</td>` +
      `<td class="n" ${r.extra ? `title="${esc(r.extra)}"` : ''}>${(r.missing || r.note) && r.bestgold ? fmt(r.bestgold) + (r.nobuy ? ' +' : '') : ''}</td>` +
      `<td>${r.missing && r.enchanter ? ex('bad', r.troll ? 'Passt nicht zur Spec und zählt deshalb als fehlend' : 'Enchant fehlt') + (r.troll ? ' zählt als fehlend' : ' fehlt') + (r.nobuy ? ` <span class="muted" title="${esc(r.extra)}">· dazu selbst besorgen: ${esc(r.nobuy)}</span>` : '') : r.note ? ex('sub', r.note) + ' <span class="muted">suboptimal</span>' : ''}</td></tr>`).join('') + '</tbody>' : '';
};

// ---------- settings page ----------
const LIM_TXT = { flask: ['Flask', ''], food: ['Food', ''], alc: ['Alkohol', ''], wb: ['Weapon Buff', 'Anteil der Boss-Pulls'], elix: ['Elixiere', 'jede Spalte und Gesamt'],
  deb: ['Debuffs, Farbe in den Tabellen', 'auch Sunder Armor mit 5 Stacks'], debHint: ['Debuffs, Hinweis bei Spielern', 'unter Grün gibt es einen Hinweis, unter Gelb ist er rot'], buff: ['Raid-Buffs', 'Farbe und Hinweis beim Haupt-Buffer'], praise: ['Lob bei „Das lief gut“', 'für Debuffs und Buffs'] };
const setBtns = (k) => `<span class="setact"><button class="btn small" data-setx="${k}">Export</button><button class="btn small" data-seti="${k}">Import</button><button class="btn small" data-setr="${k}">Reset</button></span>`;
const setMark = (on) => on ? '<span class="setmod" title="Weicht vom Standard ab">geändert</span>' : '';
const setCount = (k, c = myCfg()) => k === 'avoid' ? new Set([...Object.keys(c.avoid), ...Object.keys(c.harm)]).size : k === 'swaps' ? Object.keys(c.swaps).length : k === 'ench' ? Object.values(c.ench).reduce((a, x) => a + Object.keys(x).length, 0) + (c.lim.ench ? 1 : 0) + (c.lim.enchGap ? 1 : 0) : (k === 'cons' ? CONS_LIM : DEB_LIM).filter(x => c.lim[x]).length;
const SET_NAME = { avoid: 'Vermeidbarer DMG', swaps: 'Tankswaps', cons: 'Consumes', deb: 'Debuffs und Buffs', ench: 'BiS Enchants' };
const setHead = (k, note) => { const n = setCount(k); return `<div class="sethd"><h2>${SET_NAME[k]}</h2>${n ? `<span class="setmod">${n} geändert</span>` : '<span class="muted small">Standard</span>'}${setBtns(k)}</div><p class="note">${note}</p>`; };
function setLims(keys) {
  const c = myCfg(); return `<table class="setlim"><thead><tr><th class="nosort"></th><th class="n nosort"><span class="ok">Grün</span> ab</th><th class="n nosort"><span class="warn">Gelb</span> ab</th><th class="nosort"></th></tr></thead><tbody>` + keys.map(k => { const v = c.lim[k] || LIM_DEF[k], one = k === 'praise';
    const inp = (i, l) => `<input type="number" class="num" min="0" max="100" value="${v[i]}" data-lim="${k}" data-li="${i}" aria-label="${esc(LIM_TXT[k][0])}: ${l}"> %`;
    return `<tr><td>${esc(LIM_TXT[k][0])}${LIM_TXT[k][1] ? `<br><span class="muted small">${esc(LIM_TXT[k][1])}</span>` : ''}</td><td class="n">${inp(0, one ? 'Lob ab' : 'Grün ab')}</td><td class="n">${one ? '<span class="muted">—</span>' : inp(1, 'Gelb ab')}</td><td>${setMark(!!c.lim[k])}</td></tr>`; }).join('') + '</tbody></table>';
}
function setAvoid() {
  const c = myCfg(), A = avList('', c), std = S.data.avoid || {}, info = new Map();
  for (const t of S.D.taken) { const o = info.get(t.ability) || { dmg: 0, boss: new Map() }; o.dmg += t.amount; o.boss.set(t.boss, (o.boss.get(t.boss) || 0) + t.amount); info.set(t.ability, o); }
  const REST = 'Nicht in diesem Raid', groups = new Map(), first = S.D.pulls.filter(p => p.kind === 'boss').map(p => p.boss);
  for (const k of new Set([...info.keys(), ...Object.keys(std), ...Object.keys(c.avoid), ...Object.keys(c.harm)])) { const o = info.get(k), b = o ? [...o.boss].sort((x, y) => y[1] - x[1])[0][0] || 'Trash' : REST; (groups.get(b) || groups.set(b, []).get(b)).push([k, o ? o.dmg : 0]); }
  const ord = (b) => b === REST ? 1e6 : first.includes(b) ? first.indexOf(b) : 1e5;
  return [...groups].sort((x, y) => ord(x[0]) - ord(y[0]) || x[0].localeCompare(y[0])).map(([b, l]) => { const on = l.filter(([k]) => A[k]).length;
    return `<details class="setboss" data-boss="${esc(b)}" ${S.setOpen && S.setOpen.has(b) ? 'open' : ''}><summary>${esc(b)} <span class="muted small">${on} von ${l.length} vermeidbar</span></summary><div class="setrows">${l.sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).map(([k, d]) => { const mod = k in c.avoid || k in c.harm;
      return `<div class="setrow" data-q="${esc((k + ' ' + b).toLowerCase())}"><span class="setab">${abLink0(k)}${k.startsWith('Melee (') ? ` <span class="muted">${esc(k.slice(6))}</span>` : ''}${d ? ` <span class="muted small">${fmt(Math.round(d))}</span>` : ''}</span>` +
        `<select class="small" data-av="${esc(k)}" aria-label="${esc(k)} ist vermeidbar für"><option value="">Nicht vermeidbar</option>${Object.entries(AV_MODE).map(([m, t]) => `<option value="${m}" ${A[k] === m ? 'selected' : ''}>${t}</option>`).join('')}</select>` +
        `<label class="setharm ${A[k] ? '' : 'off'}"><input type="checkbox" data-harm="${esc(k)}" ${A[HARM].has(k) ? 'checked' : ''} ${A[k] ? '' : 'disabled'}> harmlos</label>${setMark(mod)}</div>`; }).join('')}</div></details>`; }).join('');
}
function setSwaps() {
  const c = myCfg(); return '<div class="wrap"><table><thead><tr><th class="nosort">Mechanik</th><th class="nosort">Boss</th><th class="n nosort">Ab Stacks</th><th class="nosort">Zählt</th><th class="nosort"></th></tr></thead><tbody>' +
    tsCfg(c).map(x => `<tr><td>${abLink(x.name)}${x.type === 'retaunt' ? '<br><span class="muted small">Nachtaunten</span>' : ''}</td><td class="muted">${esc(x.boss)}</td><td class="n">${x.type === 'retaunt' ? '—' : `<input type="number" min="1" max="20" value="${x.stacks}" data-tss="${esc(x.name)}" class="num" aria-label="Stacks für ${esc(x.name)}">`}</td><td><input type="checkbox" ${x.on ? 'checked' : ''} data-tso="${esc(x.name)}" aria-label="${esc(x.name)} zählt"></td><td>${setMark(!!c.swaps[x.name])}</td></tr>`).join('') + '</tbody></table></div>';
}
const enchShort = (n) => n.replace(/^Enchant (2H Weapon|Weapon|Shield|Off-Hand) - (.*)$/, (m, w, x) => `${x} (${w})`).replace(/^Enchant [\w-]+ - /, '');
function setEnch() {
  const c = myCfg(), here = new Set(S.D.perf.filter(r => r.pull === NIGHT).map(specKey)), k = SPECS.includes(S.setSpec) ? S.setSpec : S.setSpec = SPECS.find(x => here.has(x)) || SPECS[0], own = c.ench[k] || {};
  // one column per class, its specs below each other; specs that are not in the open raid are paler
  const col = (cl) => `<div class="speccol" style="--cls:${CLS[cl]}"><b><img src="https://wow.zamimg.com/images/wow/icons/small/classicon_${cl.toLowerCase()}.jpg" alt="">${cl.charAt(0) + cl.slice(1).toLowerCase()}</b>${SPECS.filter(x => x.startsWith(cl + ' ')).map(x =>
    `<button class="specb${here.has(x) ? '' : ' away'}" data-setspec="${esc(x)}" aria-pressed="${x === k}" title="${here.has(x) ? 'In diesem Raid dabei' : 'Nicht in diesem Raid'}${c.ench[x] ? ', Enchants geändert' : ''}">${roleIcon(specRow(x).role)}<span>${esc(x.slice(cl.length + 1))}</span>${c.ench[x] ? '<i class="specmod"></i>' : ''}</button>`).join('')}</div>`;
  const [g0, y0] = c.lim.ench || LIM_DEF.ench, inp = (i, v, l) => `<label>${l} <input type="number" class="num" min="0" max="100" value="${v}" data-lim="ench" data-li="${i}"> %</label>`;
  return `<div class="enchlim"><b>Grenzen</b> ${inp(0, g0, '<span class="ok">BiS</span> ab')} <label>oder weniger als <input type="number" class="num" min="0" max="10" step="0.1" value="${(c.lim.enchGap || LIM_DEF.enchGap)[0]}" data-lim="enchGap" data-li="0"> DPS Abstand</label> ${inp(1, y0, '<span class="warn">Suboptimal</span> ab')} <span class="muted small">des besten Enchants für den Slot, darunter zählt es immer als fehlend</span>${setMark(!!(c.lim.ench || c.lim.enchGap))}</div><div class="specgrid" role="group" aria-label="Spec wählen">${[...new Set(SPECS.map(x => x.slice(0, x.indexOf(' '))))].map(col).join('')}</div><h3 style="color:${CLS[k.slice(0, k.indexOf(' '))]}">${esc(k.charAt(0) + k.slice(1, k.indexOf(' ')).toLowerCase() + k.slice(k.indexOf(' ')))}</h3><div class="setrows">` +
    `<div class="setrow ench hd"><b></b><span class="ok">BiS</span><span class="warn">Suboptimal</span><span></span></div>` + ENCH_SLOTS.map(i => { const opts = enchOptions(k, i); if (!opts.length) return ''; const L = enchLists(k, i, c), slot = { 15: 'One-Hand', 16: 'Off Hand', 18: 'Two-Hand' }[i] || SLOTNAME[i], pct = enchPct(k, i), dps = enchGap(k, i), away = opts.filter(n => !L.b.includes(n) && !L.s.includes(n));
      const list = (w, name) => `<span class="setchips">${L[w].map(n => `<span class="setchip ${w}" data-tip="${esc(n + (enchInfo(n)[1] ? '\n' + enchInfo(n)[1] : ''))}">${esc(enchShort(n))}${enchInfo(n)[0] ? ` <small>${esc(enchInfo(n)[0])}</small>` : ''}${pct[n] ? ` <small class="spct">${pct[n]} %${dps[n] ? `, −${String(dps[n]).replace('.', ',')} DPS` : ''}</small>` : ''}${w === 's' || L.b.length > 1 ? `<button data-ex="${esc(n)}" data-ei="${i}" data-el="${w}" aria-label="${esc(n)} aus ${name} entfernen">×</button>` : ''}</span>`).join('') || `<span class="muted">${w === 'b' ? 'keins nötig' : '—'}</span>`}` +
        `<select class="small" data-ea="${i}" data-el="${w}" aria-label="${slot}: zu ${name} hinzufügen"><option value="">+ Hinzufügen</option>${L[w === 'b' ? 's' : 'b'].length && (w === 'b' || L.b.length > 1) ? `<optgroup label="Von ${w === 'b' ? 'Suboptimal' : 'BiS'} verschieben">${L[w === 'b' ? 's' : 'b'].map(n => `<option value="${esc(n)}">${esc(enchShort(n) + (enchInfo(n)[0] ? ': ' + enchInfo(n)[0] : '') + (pct[n] ? ` (${pct[n]} %)` : ''))}</option>`).join('')}</optgroup>` : ''}<optgroup label="Zählt bisher als fehlend">${away.map(n => `<option value="${esc(n)}">${esc(enchShort(n) + (enchInfo(n)[0] ? ': ' + enchInfo(n)[0] : '') + (pct[n] ? ` (${pct[n]} %)` : ''))}</option>`).join('')}</optgroup></select></span>`;
      return `<div class="setrow ench"><b>${slot}</b>${list('b', 'BiS')}${list('s', 'Suboptimal')}<span class="setend">${own[i] ? `<button class="btn small" data-er="${i}">Standard</button>${setMark(true)}` : ''}</span></div>`; }).join('') + '</div>';
}
const deDay = (d) => d ? d.split('-').reverse().join('.') : '';
DRAW.settings = () => {
  const c = myCfg(), day = raidDay(), n = SET_CARDS.reduce((a, k) => a + setCount(k), 0), act = !!c.from && (!day || day >= c.from), box = $('settings'); if (!box) return;
  const foc = document.activeElement && box.contains(document.activeElement) ? ['av', 'harm', 'tss', 'tso', 'lim', 'ea', 'setq', 'setspec'].map(k => document.activeElement.dataset[k] != null ? `[data-${k}="${CSS.escape(document.activeElement.dataset[k])}"]${k === 'lim' ? `[data-li="${document.activeElement.dataset.li}"]` : k === 'ea' ? `[data-el="${document.activeElement.dataset.el}"]` : ''}` : '').join('') : '';
  const state = act ? `<span class="ok">Der offene Raid${day ? ` vom ${deDay(day)}` : ''} wird ${n ? 'mit deinen Einstellungen' : 'nach den neuen Regeln mit dem Standard'} bewertet.</span>` : !n && (!day || day >= ENCH_DAY) ? 'Alles steht auf Standard.'
    : `<span class="warn">Der offene Raid vom ${deDay(day)} ist älter und wird ${n ? 'mit dem Standard' : 'nach den alten Regeln'} bewertet.</span> <button class="btn small" data-setday="${day}">Ab diesem Raid anwenden</button>`;
  box.innerHTML = `<div class="card"><div class="sethd"><h2>Einstellungen</h2>${n ? `<span class="setmod">${n} geändert</span>` : ''}${setBtns('all')}</div><p class="note">Gelten nur in diesem Browser und nur für dich. Der Raid sieht weiter den Standard. Mit Export und Import bekommen andere Offis dieselben Einstellungen.</p>
    <div class="bar-row"><label>Gilt für Raids ab <input type="date" id="setfrom" value="${c.from || today()}"></label><span>${state}</span></div><p class="note" id="setmsg" aria-live="polite">${esc(S.setErr || S.setMsg || '')}</p><input type="file" id="setfile" accept=".json" hidden></div>
    <div class="setgrid"><div class="card">${setHead('avoid', 'Für wen ist eine Fähigkeit vermeidbar? „Harmlos“ steht grau dabei, zählt aber nur, wenn es wesentlich zu einem Tod beiträgt.')}<input type="search" id="setq" data-setq="1" placeholder="Fähigkeit oder Boss suchen …" aria-label="Fähigkeit oder Boss suchen" value="${esc(S.setQ || '')}"><div id="setav">${setAvoid()}</div></div>
    <div class="setcol"><div class="card">${setHead('cons', 'Ab wie viel Prozent Uptime ist es gut? Unter Gelb ist rot.')}${setLims(CONS_LIM)}</div><div class="card">${setHead('deb', 'Ab wie viel Prozent Uptime ist es gut? Unter Gelb ist rot.')}${setLims(DEB_LIM)}</div><div class="card">${setHead('swaps', 'Welche Mechaniken verlangen einen Tankswap, und ab wie vielen Stacks?')}${setSwaps()}</div></div>
    <div class="card setwide">${setHead('ench', 'BiS ist in Ordnung, mehrere sind gleich gut. Suboptimal wird gelb. Alles andere ist rot und zählt als fehlend. Die Prozente sind der simulierte Wert im Vergleich zum besten Enchant, aus <a href="https://github.com/wowsims/forever" target="_blank" rel="noopener">WoWSims Forever</a>; bei Tanks und Healern teils nach Gear-Listen und Stat Weights. Gilt für Raids ab dem 30.12.')}${setEnch()}</div></div>`;
  S.setMsg = ''; setFilter(); if (foc) { const el = box.querySelector(foc); if (el) el.focus({ preventScroll: true }); }
};
// words in any order, beginnings are enough
function setFilter() {
  const w = (S.setQ || '').toLowerCase().split(/\s+/).filter(Boolean);
  for (const d of document.querySelectorAll('#setav details')) { let n = 0; for (const r of d.querySelectorAll('.setrow')) { const t = r.dataset.q.split(/[^\p{L}\p{N}']+/u), hit = w.every(x => t.some(y => y.startsWith(x))); r.hidden = !hit; if (hit) n++; }
    d.hidden = !n; if (w.length) d.open = true; else d.open = !!(S.setOpen && S.setOpen.has(d.dataset.boss)); }
}
// one card (or all of them) as a part of the settings
function setPart(c, k) { const L = (keys) => Object.fromEntries(Object.entries(c.lim).filter(([x]) => keys.includes(x))); return k === 'all' ? { from: c.from, avoid: c.avoid, harm: c.harm, swaps: c.swaps, lim: c.lim, ench: c.ench } : k === 'avoid' ? { avoid: c.avoid, harm: c.harm } : k === 'cons' ? { lim: L(CONS_LIM) } : k === 'deb' ? { lim: L(DEB_LIM) } : k === 'ench' ? { ench: c.ench, lim: L(['ench', 'enchGap']) } : { [k]: c[k] }; }
function setWith(k, part) { // the settings with this card taken from part
  const c = structuredClone(myCfg()), p = cleanCfg(part); if (k === 'all') return { ...p, from: p.from || c.from };
  if (k === 'avoid') { c.avoid = p.avoid; c.harm = p.harm; } else if (k === 'cons' || k === 'deb') { const keys = k === 'cons' ? CONS_LIM : DEB_LIM; for (const x of keys) { delete c.lim[x]; if (p.lim[x]) c.lim[x] = p.lim[x]; } } else { c[k] = p[k]; if (k === 'ench') for (const x of ['ench', 'enchGap']) { delete c.lim[x]; if (p.lim[x]) c.lim[x] = p.lim[x]; } }
  return c; }
// keeps the lists only if they differ from the standard
function setEnchList(o, k, i, L) { const std = enchStd(k, i, myCfg()), same = (a, b) => a.length === b.length && a.every(x => b.includes(x)); if (same(L.b, std.b) && same(L.s, std.s)) delete o[i]; else o[i] = L; }
async function setImport(file, want) {
  let o; try { o = JSON.parse(await file.text()); } catch (e) { S.setMsg = 'Import nicht möglich: Das ist keine gültige Einstellungs-Datei.'; return draw(); }
  // the old export of the avoidable list was just ability -> kind
  if (o && !o.settings && Object.keys(o).length && Object.values(o).every(v => AV_MODE[v])) { const std = S.data.avoid || {}, a = {}; for (const k of new Set([...Object.keys(std), ...Object.keys(o)])) if ((std[k] || '') !== (o[k] || '')) a[k] = o[k] || ''; o = { card: 'avoid', settings: { avoid: a, harm: myCfg().harm } }; }
  if (!o || !o.settings || typeof o.settings !== 'object' || !(o.card === 'all' || SET_CARDS.includes(o.card))) { S.setMsg = 'Import nicht möglich: Das ist keine Einstellungs-Datei dieser Seite.'; return draw(); }
  if (want !== 'all' && o.card !== 'all' && o.card !== want) { S.setMsg = `Diese Datei enthält „${SET_NAME[o.card]}“, nicht „${SET_NAME[want]}“. Nichts geändert.`; return draw(); }
  const k = want !== 'all' ? want : o.card; S.setMsg = `Importiert: ${k === 'all' ? 'alle Einstellungen' : SET_NAME[k]}.`; saveCfg(setWith(k, o.settings));
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#settings button'); if (!b) return; const d = b.dataset;
  if (d.setspec) { S.setSpec = d.setspec; draw(); }
  else if (d.setx) { const u = URL.createObjectURL(new Blob([JSON.stringify({ card: d.setx, settings: setPart(myCfg(), d.setx) }, null, 1)], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = `raid-breakdown-${d.setx === 'all' ? 'einstellungen' : SET_NAME[d.setx].toLowerCase().replace(/\s+/g, '-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
  else if (d.seti) { S.setWant = d.seti; $('setfile').click(); }
  else if (d.setr) { if (confirm(d.setr === 'all' ? 'Alle Einstellungen auf Standard zurücksetzen?' : `„${SET_NAME[d.setr]}“ auf Standard zurücksetzen?`)) { S.setMsg = 'Zurückgesetzt.'; saveCfg(d.setr === 'all' ? cleanCfg({}) : setWith(d.setr, {})); } }
  else if (d.setday != null) saveCfg({ ...structuredClone(myCfg()), from: d.setday });
  else if (d.er || d.ex) { const c = structuredClone(myCfg()), k = S.setSpec, i = d.er || d.ei, o = c.ench[k] = c.ench[k] || {}; if (d.er) delete o[i]; else { const L = enchLists(k, +i, myCfg()); L[d.el] = L[d.el].filter(n => n !== d.ex); setEnchList(o, k, +i, L); } saveCfg(c); }
});
document.addEventListener('toggle', (e) => { const d = e.target; if (!d.matches || !d.matches('.setboss') || S.setQ) return; S.setOpen = S.setOpen || new Set(); S.setOpen[d.open ? 'add' : 'delete'](d.dataset.boss); }, true);
document.addEventListener('input', (e) => { if (e.target.id === 'setq') { S.setQ = e.target.value; setFilter(); } });
document.addEventListener('change', (e) => {
  const t = e.target, d = t.dataset; if (!t.closest('#settings')) return;
  if (t.id === 'setfile') { const f = t.files[0]; t.value = ''; if (f) setImport(f, S.setWant || 'all'); return; }
  const c = structuredClone(myCfg());
  if (t.id === 'setfrom') { if (!t.value) return draw(); c.from = t.value; }
  else if (d.av != null) { if ((S.data.avoid[d.av] || '') === t.value) delete c.avoid[d.av]; else c.avoid[d.av] = t.value; if (!t.value) delete c.harm[d.av]; }
  else if (d.harm != null) { if (t.checked === harmlessOn(S.data.harmless || {}, d.harm, '')) delete c.harm[d.harm]; else c.harm[d.harm] = t.checked; }
  else if (d.tss != null || d.tso != null) { const k = d.tss ?? d.tso, D = TS_DEFAULT.find(x => x.name === k), o = { ...D, ...(c.swaps[k] || {}), ...(d.tss != null ? { stacks: Math.min(20, Math.max(1, Math.round(+t.value) || D.stacks)) } : { on: t.checked }) }, x = {}; if (o.stacks !== D.stacks) x.stacks = o.stacks; if (o.on !== D.on) x.on = o.on; if (Object.keys(x).length) c.swaps[k] = x; else delete c.swaps[k]; }
  else if (d.lim) { const v = [...(c.lim[d.lim] || LIM_DEF[d.lim])], i = +d.li; if (t.value === '') return draw(); v[i] = d.lim === 'enchGap' ? gapVal(t.value.replace(',', '.')) : Math.min(100, Math.max(0, Math.round(+t.value) || 0)); if (v[1] > v[0]) v[1 - i] = v[i]; if (v.join() === LIM_DEF[d.lim].join()) delete c.lim[d.lim]; else c.lim[d.lim] = v; }
  else if (d.ea != null) { if (!t.value) return; const k = S.setSpec, L = enchLists(k, +d.ea, myCfg()), n = t.value; L.b = L.b.filter(x => x !== n); L.s = L.s.filter(x => x !== n); L[d.el].push(n); setEnchList(c.ench[k] = c.ench[k] || {}, k, +d.ea, L); }
  else return;
  saveCfg(c);
});

// ---------- page ----------
let tab = 'overview';
async function draw() {
  if (tab === 'settings' && !isOffi()) tab = 'overview'; $('pulls').hidden = tab === 'settings'; // officers only; the boss choice changes nothing there
  for (const b of document.querySelectorAll('.tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  showSel();
  for (const s of document.querySelectorAll('main section')) s.hidden = s.id !== tab;
  const p = S.D.pulls.find(r => r.pull === S.pull);
  if (p) { const m = Math.floor(p.dur / 60), s = Math.round(p.dur % 60); $('pullinfo').textContent = (p.kind === 'night' ? 'Kampfzeit ' : 'Dauer ') + m + ':' + String(s).padStart(2, '0') + ' min · ' + p.deaths + ' Tode' + (p.boss ? ' · Haupt-Gegner: ' + p.boss : ''); }
  await DRAW[tab]();
  if (!$('app').hidden) syncUrl();
  markSorted(); refreshTips(); hideMarks();
  if (S.flash) { S.flash = false; const r = document.querySelector('main section:not([hidden]) tr.hl'); if (r) { r.scrollIntoView({ block: 'center', behavior: 'smooth' }); for (const x of document.querySelectorAll('main section:not([hidden]) tr.hl')) { x.classList.add('flash'); setTimeout(() => x.classList.remove('flash'), 1600); } } }
}
function start(st) {
  const bp = S.D.pulls.filter(r => r.kind === 'boss');
  const zones = [...new Set(bp.map(r => r.zone).filter(Boolean))].join(', ');
  const nf = S.D.perf.filter(r => r.pull === NIGHT);
  $('summary').textContent = `${zones || 'Raid'}: ${bp.length} Boss-Pulls, ${bp.filter(r => r.kill).length} Kills, ${bp.filter(r => !r.kill).length} Wipes, ${bp.reduce((a, r) => a + r.deaths, 0)} Tode. Mit Flask auf allen Boss-Pulls: ${nf.filter(r => r.flaskpct === 100).length} von ${nf.length} Spielern.`;
  // icons for group parts that did not happen in this log
  S.D.nameId = S.D.nameId || {}; for (const [n, id] of [['Demoralizing Shout', '11556'], ['Demoralizing Roar', '9898'], ['Faerie Fire', '9907'], ['Curse of Recklessness', '11717'], ['Holy Binding', '1328570']]) if (!S.D.nameId[n]) S.D.nameId[n] = id;
  S.D.nameId.Bloom = '1328622'; // the heal itself; raids saved earlier have no id for it, or the talent's
  $('start').hidden = true; $('app').hidden = false; $('savebar').hidden = !S.own; tab = 'overview'; S.pull = S.D.pulls.some(r => r.pull === KILLS) ? KILLS : NIGHT; S.me = ''; S.gear = null; S.elixFl = null; S.playFl = null;
  $('offi').hidden = true;
  if (st) { if (st.tab && DRAW[st.tab]) tab = st.tab; if (st.me) S.me = st.me; if (st.pull && aggAdd(S.D, st.pull)) S.pull = st.pull; if (st.p) { S.hl = st.p; S.flash = true; if (tab === 'gear') S.gp = st.p; if (tab === 'healers') S.hp = st.p; if (tab === 'deaths') S.dp = st.p; } }
  S.pmode = selMode() || 'a'; drawPulls(); $('sharebtn').hidden = S.own; S.gearCfg = gearKey(); S.gearP = buildGear(); draw();
  S.gearP.then(() => { if (tab === 'overview') draw(); }).catch(() => {});
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-sort],[data-go],[data-cdp],[data-ccp],[data-death],[data-gp],[data-raid],[data-hp],[data-avb],[data-avclr],[data-ffb],[data-ffclr],[data-me],[data-tl],[data-ptry],.tab');
  const row = e.target.closest('tr[data-hl]');
  if (row) { const p = row.dataset.hl; if (!t) { S.hl = S.hl === p ? null : p; return draw(); } S.hl = p; }
  if (!t) return;
  if (t.dataset.raid) return openRaid(t.dataset.raid);
  if (t.dataset.avb) { const k = t.dataset.avb; S.avSel.has(k) ? S.avSel.delete(k) : S.avSel.add(k); return draw(); }
  if (t.dataset.avclr) { S.avSel.clear(); return draw(); }
  if (t.dataset.ffb) { const k = t.dataset.ffb; S.ffSel.has(k) ? S.ffSel.delete(k) : S.ffSel.add(k); return draw(); }
  if (t.dataset.ffclr) { S.ffSel.clear(); return draw(); }
  if (t.dataset.hp) { S.hp = t.dataset.hp; S.hl = t.dataset.hp; return draw(); }
  if (t.classList.contains('tab')) { tab = t.dataset.tab; return draw(); }
  if (t.dataset.sort) { e.preventDefault(); const n = t.dataset.sort, f = t.dataset.field, cur = S.sort[n]; S.sort[n] = { field: f, dir: cur && cur.field === f ? (cur.dir === 'desc' ? 'asc' : 'desc') : (t.dataset.num === '1' ? 'desc' : 'asc') }; return draw(); }
  if (t.dataset.go === 'deaths') { S.dp = t.dataset.dp; S.open.clear(); tab = 'deaths'; return draw(); }
  if (['consumables', 'cooldowns', 'gear', 'dd'].includes(t.dataset.go)) { tab = t.dataset.go; S.hl = t.dataset.player; S.flash = true; if (tab === 'gear') S.gp = t.dataset.player; if (t.dataset.cdg) { S.cdp = t.dataset.player; S.cds = t.dataset.cdg; } return draw(); }
  if (t.dataset.go === 'cc') { S.ccp = t.dataset.ccp; tab = 'cc'; return draw(); }
  if (t.dataset.go === 'damage') { tab = 'damage'; S.hl = t.dataset.player; S.flash = true; draw(); const to = $(t.dataset.ff ? 't_ff' : 't_avoid'); if (to) setTimeout(() => to.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50); return; }
  if (t.dataset.go && DRAW[t.dataset.go]) { tab = t.dataset.go; S.hl = t.dataset.player; S.flash = true; if (tab === 'healers' && t.dataset.player) S.hp = t.dataset.player; return draw(); }
  if (t.dataset.cdp) { const on = S.cdp === t.dataset.cdp && S.cds === t.dataset.cds; S.cdp = on ? null : t.dataset.cdp; S.cds = on ? null : t.dataset.cds; return draw(); }
  if (t.dataset.ccp) { S.ccp = S.ccp === t.dataset.ccp ? null : t.dataset.ccp; return draw(); }
  if (t.dataset.death) { // one open at a time; the clicked row stays where it is on the screen
    const k = t.dataset.death, y = t.getBoundingClientRect().top, was = t.getAttribute('aria-expanded') === 'true'; S.open.clear(); S.open.add(was ? '-' : k);
    const fix = () => { const n = document.querySelector(`[data-death="${CSS.escape(k)}"]`); if (n) { scrollBy(0, n.getBoundingClientRect().top - y); n.focus({ preventScroll: true }); } };
    draw().then(() => { fix(); setTimeout(fix, 60); }); return fix(); } // again once the spell icons are in
  if (t.dataset.gp) { S.gp = S.gp === t.dataset.gp ? null : t.dataset.gp; return draw(); }
});
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[tabindex],th[data-sort]')) { e.preventDefault(); e.target.click(); } });
document.addEventListener('change', (e) => {
  if (e.target.id === 'trashsel') setPull(e.target.value);
  if (e.target.id === 'file' && e.target.files[0]) run(e.target.files[0]);
});
$('pick').onclick = () => $('file').click();
$('saveraid').onclick = saveRaid;
// feedback: opens a prefilled GitHub issue with what the person is looking at
$('fb').onclick = (e) => { const body = ['**Was ist dir aufgefallen?**', '', '', '---', `Raid: ${S.raid || (S.own ? 'eigener Log' : '–')}`, `Tab: ${typeof tab !== 'undefined' ? tab : '–'}`, `Pull: ${S.D ? pullLabel(S.pull) : '–'}`, `Spieler: ${S.hl || '–'}`, `Seite: ${location.href}`, `Version: Beta 2.1`].join('\n');
  e.currentTarget.href = 'https://github.com/d3stroza/Raid-Breakdown/issues/new?labels=feedback&title=' + encodeURIComponent('Feedback: ') + '&body=' + encodeURIComponent(body); };
$('back').onclick = () => { history.pushState(null, '', location.pathname); showStart(); };
$('sharebtn').onclick = async () => { const b = $('sharebtn'); try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link kopiert ✓'; } catch (e) { prompt('Link zum Kopieren:', location.href); } setTimeout(() => { b.textContent = 'Link kopieren'; }, 1800); };
function openFromHash() { const q = new URLSearchParams(location.hash.slice(1)); const r = q.get('raid'); if (r && /^[\w.-]+\.json$/.test(r)) { S.fromUrl = true; openRaid(r, { tab: q.get('tab'), pull: q.get('pull'), p: q.get('p'), me: q.get('me') }); } }
// ---------- address bar and back button ----------
// a new raid or tab is a new entry for the back button; pull and marked player only update the current one
const hashKey = (h) => { const q = new URLSearchParams(h.replace(/^#/, '')); return q.has('raid') || q.has('own') ? `${q.has('own') ? 'own' : q.get('raid')}|${q.get('tab') || 'overview'}${(q.get('tab') || 'overview') === 'overview' ? '|' + (q.get('me') || '') : ''}` : ''; };
const defPull = () => S.D.pulls.some(r => r.pull === KILLS) ? KILLS : NIGHT;
function syncUrl() {
  const q = new URLSearchParams(S.own ? { own: 1, tab } : { raid: S.raid, tab }); if (S.pull !== defPull()) q.set('pull', S.pull); if (S.hl) q.set('p', S.hl); if (S.me) q.set('me', S.me);
  const h = '#' + q, push = !S.fromUrl && hashKey(h) !== hashKey(location.hash); S.fromUrl = false;
  if (h !== location.hash) history[push ? 'pushState' : 'replaceState'](null, '', h);
}
function showStart() { S.nav++; S.fromUrl = false; $('raidlist').classList.remove('busy'); $('app').hidden = true; $('offi').hidden = true; $('start').hidden = false; }
function route() { // back, forward or a changed link
  const h = location.hash, q = new URLSearchParams(h.slice(1)), r = q.get('raid');
  if (h === '#offi' && O.data) { S.nav++; return showOffi(); }
  const open = S.D && (q.has('own') ? S.own : !S.own && r && r === S.raid);
  if (!open) return r ? openFromHash() : showStart();
  S.nav++; $('raidlist').classList.remove('busy');
  $('start').hidden = true; $('offi').hidden = true; $('app').hidden = false;
  const t = q.get('tab'), p = q.get('pull');
  tab = DRAW[t] && $(t) ? t : 'overview';
  S.pull = p && aggAdd(S.D, p) ? p : defPull(); S.hl = q.get('p'); S.me = q.get('me') || ''; S.flash = false; S.open.clear();
  drawPulls(); S.fromUrl = true; draw();
}
addEventListener('popstate', route);
listRaids();
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) run(f); });
S.ready = loadData(); S.ready.then(() => S.login).then(openFromHash).catch(() => { $('err').textContent = 'Die Daten der Seite konnten nicht geladen werden.'; $('err').hidden = false; });

// ---------- Offi-Ecke (encrypted raid comparison) ----------
const OFFI_M = [
  ['flask', 'Flask', '%', 1], ['elix', 'Elixiere', '%', 1], ['food', 'Food', '%', 1], ['wb', 'Weapon Buff', '%', 1], ['alc', 'Alkohol', '%', 1],
  ['deaths', 'Tode', '', -1], ['avDeaths', 'Vermeidbare Tode', '', -1], ['avDmg', 'Vermeidbarer Schaden / min', '', -1],
  ['pots', 'Potions', '', 1], ['cds', 'Cooldowns', '', 1], ['int', 'Interrupts', '', 1], ['dps', 'DPS', '', 1], ['hps', 'HPS', '', 1], ['act', 'Aktivität', '%', 1],
  ['gold', 'Consumable-Gold', '', 1], ['att', 'Anwesenheit (Pulls)', '', 1]];
const O = { data: null, m: 'flask' };
// officer view can be switched off without logging out (e.g. to see the page like everyone else)
const isOffi = () => !!O.data && !S.offiOff;
// without the Offi unlock the ⚠ / ! marks disappear; their text stays readable on mouse-over of the cell
// own log -> gzip download + prefilled GitHub issue; an officer adds the label "freigeben", then a GitHub Action puts the raid online
async function submitRaid() {
  const f = S.file; if (!f) return; const b = $('submitbtn'); b.disabled = true; b.textContent = 'Wird gepackt …';
  try {
    const gz = await new Response(f.stream().pipeThrough(new CompressionStream('gzip'))).blob();
    if (gz.size > 25e6) { alert(`Die gepackte Datei ist ${Math.round(gz.size / 1e6)} MB groß, GitHub erlaubt nur 25 MB. Lösch im Logs-Ordner vorher den Teil von anderen Abenden oder schick den Log direkt einem Offi.`); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(gz); a.download = f.name + '.gz'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    const bosses = [...new Set(S.D.pulls.filter(p => p.kind === 'boss').map(p => p.label.replace(/ #\d+.*$/, '')))];
    const raid = `${f.name}: ${bosses.slice(0, 4).join(', ')}${bosses.length > 4 ? ' …' : ''}`;
    const u = 'https://github.com/d3stroza/Raid-Breakdown/issues/new?template=raid-einreichen.yml&title=' + encodeURIComponent('Raid einreichen: ' + f.name) + '&raid=' + encodeURIComponent(raid);
    window.open(u, '_blank', 'noopener');
  } catch (e) { alert('Das Packen hat nicht geklappt: ' + e.message); }
  finally { b.disabled = false; b.textContent = 'Für die Gilde einreichen'; }
}
$('submitbtn').onclick = submitRaid;
function offiBar() { $('offibar').hidden = !O.data; $('loginbtn').hidden = !!O.data; const b = $('offiview'); if (b) { b.textContent = S.offiOff ? 'Offi-Ansicht: aus' : 'Offi-Ansicht: an'; b.classList.toggle('off', !!S.offiOff); } }
function hideMarks() {
  document.body.classList.toggle('offi', isOffi()); offiBar(); if (isOffi()) return;
  for (const m of document.querySelectorAll('#app .flag, #app .ex:not(.pub)')) {
    const t = (m.querySelector('.tip') ? m.querySelector('.tip').textContent : m.getAttribute('title') || m.dataset.tip || '').trim();
    const host = m.parentElement.closest('td,th,li,p,div') || m.parentElement; m.remove(); if (!t) continue;
    const cur = (host.getAttribute('title') || host.dataset.tip || '').trim(); host.removeAttribute('title');
    host.dataset.tip = cur && cur.includes(t) ? cur : cur ? cur + '\n' + t : t; }
}
new MutationObserver(() => { if (!isOffi() && document.querySelector('#app .flag, #app .ex:not(.pub)')) hideMarks(); }).observe(document.body, { childList: true, subtree: true });
function showOffi() { $('start').hidden = true; $('app').hidden = true; $('offi').hidden = false; offiDraw(); }
$('offigo').onclick = () => { if (location.hash !== '#offi') history.pushState(null, '', '#offi'); S.nav++; showOffi(); };
$('offiout').onclick = () => { $('offilock').click(); };
$('offiview').onclick = () => { S.offiOff = !S.offiOff; try { sessionStorage.setItem('rb-offioff', S.offiOff ? '1' : ''); } catch (e) {} offiBar(); cfgChanged(); };
try { S.offiOff = sessionStorage.getItem('rb-offioff') === '1'; } catch (e) {}
// login and logout (login.js): stay on the current page and show or hide the officer parts
rbLogin.onChange((d) => { const inOffi = !$('offi').hidden; O.data = d; if (!d) { O.extra = null; if (inOffi) { history.replaceState(null, '', location.pathname); showStart(); } }
  hideMarks(); cfgChanged(); });
$('loginbtn').onclick = () => rbLogin.open();
S.login = rbLogin.resume(); S.login.then(() => { if (location.hash === '#offi') { history.replaceState(null, '', location.pathname); if (O.data) $('offigo').click(); else rbLogin.open(); } });
async function offiExtra() {
  if (O.extra || O.busy) return; O.busy = true; $('offirep').innerHTML = '<p class="muted">Wird ausgewertet …</p>'; $('offiboss').innerHTML = '';
  const keep = { D: S.D, gear: S.gear, elixFl: S.elixFl, playFl: S.playFl, pull: S.pull };
  const files = await fetchJson('raids/index.json'), raids = [];
  try {
    for (const file of files) {
      S.D = await fetchJson('raids/' + encodeURIComponent(file)); S.gear = null; S.elixFl = null; S.playFl = null; S.pull = NIGHT; S.evalFile = file;
      await buildGear(); const fl = {};
      for (const r of S.D.perf.filter(x => x.pull === NIGHT)) fl[r.player] = { cls: r.cls, list: allFlags(r.player) };
      const enc = new Map();
      for (const p of S.D.pulls.filter(x => x.kind === 'boss')) { const n = p.label.replace(/ #\d+.*$/, ''); const e = enc.get(n) || { wipes: 0, kill: null, tries: 0 };
        e.tries++; if (p.kill) e.kill = p.dur; else e.wipes++; enc.set(n, e); }
      const m = file.match(/^raid-(\d{4})-(\d\d)-(\d\d)-?(.*)\.json$/);
      raids.push({ file, date: m ? `${m[3]}.${m[2]}.` : file, name: m ? m[4].replace(/-/g, ' ') : '', fl, enc });
    }
  } finally { Object.assign(S, { D: keep.D, gear: keep.gear, elixFl: keep.elixFl, playFl: keep.playFl, pull: keep.pull, evalFile: null }); O.busy = false; }
  O.extra = raids; offiDrawExtra();
}
function offiDrawExtra() {
  const R = O.extra; if (!R) return; const lab = Object.fromEntries(AREAS);
  // a remark is "the same" across nights when area and item match (numbers in the text ignored)
  const key = (f) => f.area + '|' + (f.item || f.text.replace(/[\d.,]+/g, '#'));
  const P = new Map();
  R.forEach((r, i) => { for (const [pl, o] of Object.entries(r.fl)) { const p = P.get(pl) || { cls: o.cls, nights: [], keys: new Map() }; P.set(pl, p);
    p.nights[i] = { bad: o.list.filter(f => !f.sub).length, sub: o.list.filter(f => f.sub).length };
    for (const f of o.list) { const k = key(f), e = p.keys.get(k) || { label: (lab[f.area] || '') + ': ' + (f.item || f.text.split(':')[0].replace(/[\d.,]+ ?%?/g, '').replace(/\s+/g, ' ').trim()), n: new Set(), bad: false, texts: [] };
      e.n.add(i); e.bad = e.bad || !f.sub; e.texts.push(r.date + ' ' + f.text); p.keys.set(k, e); } } });
  const rows = [...P].map(([n, p]) => { const rep = [...p.keys.values()].filter(e => e.n.size >= 2).sort((a, b) => b.n.size - a.n.size || b.bad - a.bad);
    const there = p.nights.filter(Boolean).length; return { n, p, rep, there, bad: p.nights.reduce((a, x) => a + (x ? x.bad : 0), 0) }; })
    .sort((a, b) => b.rep.length - a.rep.length || b.bad - a.bad || a.n.localeCompare(b.n));
  $('offirep').innerHTML = '<div class="wrap"><table><thead><tr><th>Spieler</th>' + R.map(r => `<th class="n">${esc(r.date)}<br><span class="muted small">${esc(r.name)}</span></th>`).join('') + '<th class="n">Wiederholt</th><th>Was sich wiederholt</th></tr></thead><tbody>' +
    rows.map(r => `<tr><td style="color:${CLS[r.p.cls] || 'inherit'}">${esc(r.n)}</td>` + R.map((x, i) => { const v = r.p.nights[i];
      return v ? `<td class="n"><span class="bad">${v.bad}</span> · <span class="warn">${v.sub}</span></td>` : '<td class="n muted">—</td>'; }).join('') +
      `<td class="n ${r.rep.length ? 'bad' : 'muted'}">${r.rep.length}</td><td class="chips">${r.rep.map(e => `<span class="chip ${e.bad ? 'cbad' : 'csub'}" data-tip="${esc(e.texts.join('\n'))}">${esc(e.label)} ${e.n.size}/${r.there}</span>`).join(' ')}</td></tr>`).join('') + '</tbody></table></div>';
  // boss progress: kill time and wipes per encounter and night
  const encs = []; for (const r of R) for (const n of r.enc.keys()) if (!encs.includes(n)) encs.push(n);
  const mmss = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
  $('offiboss').innerHTML = '<div class="wrap"><table><thead><tr><th>Encounter</th>' + R.map(r => `<th class="n">${esc(r.date)}<br><span class="muted small">${esc(r.name)}</span></th>`).join('') + '<th class="n">Trend</th></tr></thead><tbody>' +
    encs.map(n => { const ks = []; const cells = R.map(r => { const e = r.enc.get(n); if (!e) return '<td class="n muted">—</td>'; if (e.kill != null) ks.push(e.kill);
      return `<td class="n">${e.kill != null ? `<span class="ok">${mmss(e.kill)}</span>` : '<span class="bad">kein Kill</span>'}${e.wipes ? ` <span class="muted small">${e.wipes} Wipe${e.wipes > 1 ? 's' : ''}</span>` : ''}</td>`; }).join('');
      const tr = ks.length >= 2 ? ks[ks.length - 1] - ks[ks.length - 2] : null;
      return `<tr><td>${esc(n)}</td>${cells}<td class="n ${tr == null || Math.abs(tr) < 1 ? 'muted' : tr < 0 ? 'ok' : 'bad'}">${tr == null ? '—' : (tr < 0 ? '▼ ' : '▲ +') + Math.round(tr) + ' s'}</td></tr>`; }).join('') + '</tbody></table></div>';
}
function offiDraw() {
  offiExtra().catch(() => { $('offirep').innerHTML = '<p class="muted">Konnte nicht ausgewertet werden.</p>'; O.busy = false; });
  const D = O.data, R = D.raids, [mk, ml, unit, dir] = OFFI_M.find(x => x[0] === O.m);
  $('offiinfo').textContent = `${R.length} Raid-Abend${R.length === 1 ? '' : 'e'} · Stand ${new Date(D.built).toLocaleString('de-DE')}`;
  $('offimetric').innerHTML = OFFI_M.map(([k, l]) => `<button class="pbtn" data-om="${k}" aria-pressed="${k === O.m}">${esc(l)}</button>`).join('');
  const val = (r) => !r ? null : mk === 'att' ? r.pulls : r[mk];
  const f = (v) => v == null ? '<span class="muted">—</span>' : fmt(v) + (unit ? ' ' + unit : '');
  const cls = (v, file) => unit !== '%' || v == null ? '' : LIM_DEF[mk] ? limCls(mk, v, 'ok', file) : v < 50 ? 'bad' : v < 95 ? 'warn' : 'ok', newest = (R[R.length - 1] || {}).file;
  const rows = Object.entries(D.players).map(([n, p]) => { const vs = R.map(x => val(p.r[x.file])), have = vs.filter(v => v != null);
    const avg = have.length ? have.reduce((a, b) => a + b, 0) / have.length : null;
    const li = vs.map((v, i) => v != null ? i : -1).filter(i => i >= 0), last = li.length ? vs[li[li.length - 1]] : null, prev = li.slice(0, -1).map(i => vs[i]);
    const pavg = prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
    const tr = last != null && pavg != null ? last - pavg : null;
    return { n, p, vs, avg: avg == null ? null : Math.round(avg * 10) / 10, tr: tr == null ? null : Math.round(tr * 10) / 10, cnt: have.length }; });
  const sk = O.sort || 'avg', sd = O.dir || (dir > 0 ? 'asc' : 'desc');
  rows.sort((a, b) => { const x = sk === 'n' ? a.n.localeCompare(b.n) : ((a[sk] ?? -1e9) - (b[sk] ?? -1e9)); return sd === 'asc' ? x : -x; });
  const th = (k, l, n) => `<th class="${n ? 'n ' : ''}${sk === k ? 'sorted' : ''}" data-os="${k}" tabindex="0">${l}</th>`;
  $('t_offi').innerHTML = '<thead><tr>' + th('n', 'Spieler') + '<th class="nosort">Spec</th>' + R.map(r => `<th class="n nosort" title="${esc(r.zones + ' · ' + r.kills + ' Kills, ' + r.wipes + ' Wipes, ' + r.mins + ' min Boss-Kampfzeit')}">${esc(r.date)}<br><span class="muted small">${esc(r.name)}</span></th>`).join('') +
    th('avg', 'Ø', 1) + th('tr', 'Trend', 1) + '</tr></thead><tbody>' +
    rows.map(r => `<tr><td style="color:${CLS[r.p.cls] || 'inherit'}">${esc(r.n)}</td><td class="muted">${esc(r.p.spec || '')}</td>` + r.vs.map((v, i) => `<td class="n ${cls(v, R[i].file)}">${f(v)}</td>`).join('') +
      `<td class="n"><b class="${cls(r.avg, newest)}">${f(r.avg)}</b></td><td class="n ${r.tr == null || r.tr === 0 ? 'muted' : (r.tr * dir > 0 ? 'ok' : 'bad')}">${r.tr == null ? '—' : (r.tr > 0 ? '▲ +' : '▼ ') + fmt(r.tr) + (unit ? ' ' + unit : '')}</td></tr>`).join('') + '</tbody>';
}
$('offiback').onclick = () => { history.pushState(null, '', location.pathname); showStart(); };
$('offilock').onclick = () => rbLogin.logout();
document.addEventListener('click', (e) => { const b = e.target.closest('[data-om],[data-os]'); if (!b || !O.data) return;
  if (b.dataset.om) { O.m = b.dataset.om; O.sort = null; O.dir = null; }
  else { const k = b.dataset.os; O.dir = O.sort === k ? (O.dir === 'asc' ? 'desc' : 'asc') : (k === 'n' ? 'asc' : 'desc'); O.sort = k; }
  offiDraw(); });

// ---------- own tooltip: floats above everything, never hidden by the sticky name column or clipped by scrolling tables ----------
(() => {
  const tip = document.createElement('div'); tip.id = 'rbtip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true; document.body.appendChild(tip);
  let cur = null;
  const src = (el) => el.closest('[title],[data-tip],.flag,.hastip');
  const show = (el, x, y) => {
    if (el.hasAttribute('title')) { const t = el.getAttribute('title'); el.removeAttribute('title'); if (t) el.dataset.tip = t; }
    const fl = (el.classList.contains('flag') || el.classList.contains('hastip')) && el.querySelector(':scope > .tip');
    const html = fl ? fl.innerHTML : esc(el.dataset.tip || '');
    if (!html.trim()) return hide();
    cur = el; tip.innerHTML = html; tip.hidden = false; place(x, y);
  };
  const place = (x, y) => { const r = tip.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    let l = x + 14, t = y + 16; if (l + r.width > W - 8) l = Math.max(8, x - r.width - 14); if (t + r.height > H - 8) t = Math.max(8, y - r.height - 12);
    tip.style.left = l + 'px'; tip.style.top = t + 'px'; };
  const hide = () => { cur = null; tip.hidden = true; };
  document.addEventListener('mouseover', (e) => { const el = src(e.target); if (!el) return hide(); if (el !== cur) show(el, e.clientX, e.clientY); });
  document.addEventListener('mousemove', (e) => { if (cur) place(e.clientX, e.clientY); });
  document.addEventListener('focusin', (e) => { const el = src(e.target); if (el) { const r = el.getBoundingClientRect(); show(el, r.left, r.bottom); } });
  document.addEventListener('focusout', hide);
  addEventListener('scroll', hide, true);
})();
