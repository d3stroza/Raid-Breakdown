// parser.js – reads a WoW Forever combat log in a Web Worker and builds the breakdown's tables.
// Port of the Python analysis used for the first dashboard. Runs fully in the browser; nothing is uploaded.
'use strict';

const CLASS_SPELLS = {
  WARRIOR: ['Heroic Strike','Sunder Armor','Bloodthirst','Shield Slam','Battle Shout','Whirlwind','Mortal Strike','Revenge','Overpower','Bloodrage'],
  PALADIN: ['Holy Strike','Flash of Light','Seal of Command','Seal of Righteousness','Judgement','Consecration','Holy Light','Cleanse','Holy Shock','Seal of Wisdom'],
  SHAMAN: ['Lightning Bolt','Chain Heal','Earth Shock','Flame Shock','Healing Wave','Stormstrike','Riptide','Water Shield','Chain Lightning','Lesser Healing Wave'],
  DRUID: ['Rejuvenation','Regrowth','Shred','Rake','Wild Growth','Moonfire','Wrath','Starfire','Cat Form','Mark of the Wild','Swiftmend'],
  ROGUE: ['Sinister Strike','Mutilate','Eviscerate','Slice and Dice','Hemorrhage','Kick','Stealth','Rupture','Garrote'],
  HUNTER: ['Auto Shot','Arcane Shot','Aimed Shot','Serpent Sting','Multi-Shot','Raptor Strike',"Hunter's Mark"],
  MAGE: ['Arcane Missiles','Arcane Blast','Fireball','Fire Blast','Frostbolt','Scorch','Pyroblast','Blink','Arcane Explosion'],
  WARLOCK: ['Life Tap','Shadow Bolt','Corruption','Immolate','Incinerate','Bane of Agony','Hellfire','Conflagrate','Shadowburn'],
  PRIEST: ['Greater Heal','Flash Heal','Renew','Prayer of Healing','Mind Blast','Shadow Word: Pain','Power Word: Shield','Mind Flay','Smite'],
};
const SPELL_CLASS = {}; for (const [c, l] of Object.entries(CLASS_SPELLS)) for (const s of l) SPELL_CLASS[s] = c;
const SPEC_SIG = {
  WARRIOR: { Protection: ['Shield Slam','Concussion Blow','Last Stand'], Fury: ['Bloodthirst','Death Wish','Rampage'], Arms: ['Mortal Strike','Sweeping Strikes'] },
  PALADIN: { Holy: ['Holy Shock','Divine Favor','Flash of Light'], Protection: ['Holy Shield',"Templar's Bulwark","Avenger's Shield"], Retribution: ['Seal of Command','Repentance','Crusader Strike'] },
  SHAMAN: { Enhancement: ['Stormstrike','Maelstrom Ready!','Shamanistic Rage'], Restoration: ['Riptide','Mana Tide Totem','Chain Heal'], Elemental: ['Elemental Mastery','Lightning Mastery','Chain Lightning','Rage of the Farseer'] },
  DRUID: { Feral: ['Shred','Rake','Rip','Ferocious Bite','Mangle'], Restoration: ['Wild Growth','Swiftmend','Regrowth'], Balance: ['Starfire','Moonkin Form','Insect Swarm'] },
  ROGUE: { Assassination: ['Mutilate','Cold Blood'], Combat: ['Blade Flurry','Adrenaline Rush','Riposte'], Subtlety: ['Hemorrhage','Premeditation','Preparation'] },
  HUNTER: { Marksmanship: ['Aimed Shot','Trueshot Aura'], 'Beast Mastery': ['Bestial Wrath','Intimidation'], Survival: ['Wyvern Sting','Counterattack'] },
  MAGE: { Arcane: ['Arcane Blast','Arcane Power','Missile Barrage','Presence of Mind'], Fire: ['Pyroblast','Combustion','Blast Wave'], Frost: ['Ice Barrier','Icy Veins','Ice Lance'] },
  WARLOCK: { Destruction: ['Conflagrate','Shadowburn','Incinerate'], Affliction: ['Siphon Life','Amplify Curse','Wrack'], Demonology: ['Demonic Sacrifice','Soul Link'] },
  PRIEST: { Shadow: ['Shadowform','Mind Flay','Vampiric Embrace'], Discipline: ['Power Infusion','Power Word: Shield','Penance'], Holy: ['Circle of Healing','Prayer of Healing','Greater Heal'] },
};
// talent trees left / middle / right as in the talent window
const TREE_SPECS = { WARRIOR: ['Arms', 'Fury', 'Protection'], PALADIN: ['Holy', 'Protection', 'Retribution'], HUNTER: ['Beast Mastery', 'Marksmanship', 'Survival'], ROGUE: ['Assassination', 'Combat', 'Subtlety'],
  PRIEST: ['Discipline', 'Holy', 'Shadow'], SHAMAN: ['Elemental', 'Enhancement', 'Restoration'], MAGE: ['Arcane', 'Fire', 'Frost'], WARLOCK: ['Affliction', 'Demonology', 'Destruction'], DRUID: ['Balance', 'Feral', 'Restoration'] };
const HEAL_SPECS = new Set(['Restoration','Holy','Discipline']), TANK_SPECS = new Set(['Protection','Feral']);
const BIG_CDS = new Set(['Blood Fury','Berserking','Stoneform','Perception','Analyzing Weaknesses','Lightning Mastery',"Nature's Swiftness",'Serenity',
  'Cold Blood','Innervate','Death Wish','Amplify Curse','Divine Favor','Divine Shield','Blade Flurry','Adrenaline Rush','Rage of the Farseer',
  'Mana Tide Totem','Blessing of Protection','Death Coil','Rapid Fire','Evasion','Arcane Power','Combustion','Insight','Last Stand','Presence of Mind',
  'Shield Wall',"Templar's Bulwark",'Evocation','Lay on Hands','Rebirth','Recklessness','Retaliation','Premeditation','Frenzied Regeneration',
  'Tranquility','Reincarnation','Elemental Mastery','Bestial Wrath','Readiness','Power Infusion','Inner Focus','Ice Block','Icy Veins','Divine Protection']);
const RACIALS = new Set(['Blood Fury','Berserking','Stoneform','Perception','Shadowmeld','Escape Artist','Cannibalize']);
const DROP = new Set(['Will of the Forsaken','War Stomp','Vanish','Evasion']);
const POTION_RE = /^(?!Create ).*(?:Potion|^Restore Mana$|Stoneshield|Mighty Rage|Great Rage|^Rage$|Invulnerability|Free Action|Living Action|Healthstone|Demonic Rune|Dark Rune|Whipper Root Tuber|Night Dragon's Breath|Restore Energy|Purging|Nightmare)/;
const ENGI_RE = /Sapper|Dynamite|Grenade|Bomb|Target Dummy|Explosive Sheep/;
const PRETTY = { 'Restore Mana': 'Mana Potion', 'Restore Energy': 'Thistle Tea', 'Invulnerability': 'Limited Invulnerability Potion',
  'Greater Stoneshield': 'Greater Stoneshield Potion', 'Mighty Rage': 'Mighty Rage Potion', 'Great Rage': 'Great Rage Potion' };
const RUNE_HS = new Set(['Demonic Rune','Dark Rune','Major Healthstone','Whipper Root Tuber',"Night Dragon's Breath"]);
const OTHER_POT = new Set(['Thistle Tea']);
const FLASK_RE = /^Flask of|^Supreme Power$|^Distilled Wisdom$|Chromatic Resistance|Petrification/;
const ELIXIR_RE = /Elixir|^Greater Armor$|^Greater Agility$|^Greater Strength$|^Shadow Power$|^Fire Power$|^Frost Power$|^Greater Firepower$|^Lesser Agility$|Mageblood|Cleric|^Arcane Elixir$|Mongoose|Giants/;
const SCROLL_NAMES = new Set(['Agility','Strength','Stamina','Spirit','Armor','Intellect']);
const WORLD_RE = /Juju|Winterfall Firewater|Rallying Cry|Songflower|Spirit of Zandalar|Fengus|Mol'dar|Slip'kik|Warchief|Dragonslayer|Mojo|Gordok|Sayge|Darkmoon|Boon/;
const ALC_RE = /Rumsey Rum|Kreeg|Gordok Green Grog|Rum$|Brew|Ale$|Stout/;
const DRINK_RE = /Dragonbreath|Chili/;
// what each Forever Well Fed buff raises (SpellEffect table on wago.tools; the amount is not in the game data or the log)
const WELL_FED = { 1248406: 'Stamina', 1248420: 'Agility', 1248421: 'Intellect', 1248422: 'Strength', 1249520: 'Spell Damage', 1249926: 'Spirit', 1249927: 'Healing', 1249523: 'Critical Strike' };
const EXTRA_NAMES = { 1249523: 'Well Fed', 1248406: 'Well Fed', 1248420: 'Well Fed', 1248421: 'Well Fed', 1248422: 'Well Fed', 1249520: 'Well Fed', 1249926: 'Well Fed', 1249927: 'Well Fed',
  16323: 'Juju Power', 16329: 'Juju Might', 16322: 'Juju Flurry', 16321: 'Juju Escape', 16326: 'Juju Ember', 16325: 'Juju Chill', 16327: 'Juju Guile' };
const TEMP_ENCH = { 2506: 'Elemental Sharpening Stone', 2627: 'Wizard Oil', 2625: 'Lesser Mana Oil', 2628: 'Brilliant Wizard Oil', 2629: 'Brilliant Mana Oil',
  25: 'Shadow Oil', 1643: 'Dense Sharpening Stone', 1703: 'Dense Weightstone', 2623: 'Minor Wizard Oil', 2624: 'Minor Mana Oil' };
const STUNS = new Set(['Kidney Shot', 'Cheap Shot', 'Hammer of Justice', 'Concussion Blow', 'Bash', 'Pounce', 'Intimidation']);
const CC_SPELLS = new Set(['Kidney Shot','Cheap Shot','Hammer of Justice','Concussion Blow','War Stomp','Intercept Stun','Intercept','Death Coil','Blind','Gouge',
  'Bash','Pounce','Intimidation','Scatter Shot','Repentance','Howl of Terror','Psychic Scream','Holy Wrath','Shadowfury','Feral Charge Effect',
  'Improved Concussive Shot','Blackout','Hibernate','Polymorph','Sap','Freezing Trap Effect','Shackle Undead','Banish','Fear','Seduction','Entangling Roots']);
const TRACK_DEBUFFS = new Set(['Sunder Armor','Sundered Armor','Demoralizing Shout','Demoralizing Roar','Thunder Clap','Faerie Fire','Faerie Fire (Feral)','Curse of the Elements',
  'Curse of Recklessness','Curse of Shadow','Expose Armor','Judgement of Wisdom','Judgement of Light','Judgement of the Crusader','Shadow Weaving',
  'Improved Scorch','Fire Vulnerability',"Winter's Chill","Hunter's Mark",'Insect Swarm']);
const CD_SECS = { 'Death Wish': 180, 'Recklessness': 1800, 'Blood Fury': 120, 'Berserking': 180, 'Stoneform': 180, 'Perception': 180, 'Innervate': 360,
  "Nature's Swiftness": 180, 'Tranquility': 300, 'Mana Tide Totem': 300, 'Elemental Mastery': 180, 'Arcane Power': 180, 'Presence of Mind': 180,
  'Combustion': 180, 'Evocation': 480, 'Cold Blood': 180, 'Adrenaline Rush': 300, 'Blade Flurry': 120, 'Rapid Fire': 300, 'Bestial Wrath': 120,
  'Divine Favor': 120, 'Amplify Curse': 180, 'Power Infusion': 180, 'Inner Focus': 180, 'Premeditation': 120, 'Lightning Mastery': 120,
  'Rage of the Farseer': 180, 'Icy Veins': 180 };
const THROUGHPUT = new Set(['Death Wish','Recklessness','Blood Fury','Berserking','Innervate','Mana Tide Totem','Arcane Power','Presence of Mind','Combustion',
  'Cold Blood','Adrenaline Rush','Blade Flurry','Rapid Fire','Bestial Wrath','Divine Favor','Power Infusion','Inner Focus','Elemental Mastery',
  'Lightning Mastery','Rage of the Farseer','Icy Veins']);
const TRASH_GAP = 15, PRE = 30;
// on-use trinkets from the item tooltip: [spell id, cooldown in seconds] per "Use:" effect
function trinketUses(tooltip) {
  const t = String(tooltip || ''), out = [];
  for (const m of t.matchAll(/Use: <!--useEffect:[^>]*--><a href="\/forever\/spell=(\d+)/g)) {
    const c = t.slice(m.index + 5).split('Use: ')[0].match(/\(([^()]*) Cooldown\)/), s = c ? c[1] : ''; let cd = 0;
    for (const x of s.matchAll(/(\d+)\s*(Hour|Hr|Min|Sec)/gi)) cd += +x[1] * { h: 3600, m: 60, s: 1 }[x[2][0].toLowerCase()];
    out.push([+m[1], cd]); }
  return out;
}
// one use can log a cast per target hit or tick (Cloud of Chained Essence): within a minute only the first one counts
function oneUse(cds, trinkets, trinketCd) {
  const last = new Map(), drop = new Set();
  for (const x of cds.slice().sort((a, b) => a[0] - b[0])) { if (!trinkets.has(x[1])) continue; const l = last.get(x[1]), gap = Math.min(60, (trinketCd && trinketCd.get(x[1])) || 60);
    if (l != null && x[0] - l < gap) drop.add(x); else last.set(x[1], x[0]); }
  return drop.size ? cds.filter(x => !drop.has(x)) : cds;
}
// possible trinket uses: the end of a boss fight resets the cooldown (all our logs show it), so every boss pull starts with the trinket ready
// Second Wind is the exception: 13 uses in 4 raids, never before its 15 min were over
const NO_RESET = new Set(['Second Wind']);
function trinketPossible(ws, cd, sp) { let n = 0, ready = -1e18; for (const [s0, e0] of ws) { if (!NO_RESET.has(sp)) ready = s0; while (ready <= e0) { const use = Math.max(ready, s0); n++; ready = use + cd; } } return n; }
const JUJU_BUFFS = { 16323: 'Juju Power', 16329: 'Juju Might', 16322: 'Juju Flurry', 16326: 'Juju Ember', 16325: 'Juju Chill', 16327: 'Juju Guile', 16321: 'Juju Escape' };
// friendly fire: damage a player with this debuff causes to others (debuff -> damage spells), and direct player-to-player boss mechanics
const FF_CARRY = { "Heaven's Wrath": ["Heaven's Wrath"], 'Arcane Bloom': ['Arcane Bloom'], 'Out With a Bang': ['Out With a Bang'], 'Power Overwhelming': ['Power Overwhelming'] };
const FF_DMG = {}; for (const [d, l] of Object.entries(FF_CARRY)) for (const x of l) FF_DMG[x] = d;
const FF_DIRECT = new Set(['Fractured Soul', 'Power Overwhelming']);
// the carrier always takes his own hit, only the players next to him can avoid it: theirs is kept apart as "… (Splash)"
const CARRY_SPLASH = new Set(['Arcane Bloom', 'Power Overwhelming']);
const FF_FIXATE = new Set(['Detonate']);
const SPLIT_NAMES = { 1271414: ['Collapsing Star', 'Collapsing Star (Debuff)'] }; // the debuff ticking on its carrier; the star left behind keeps the name
const NEAR_PRIM = new Set(['Fan of Knives']);
const COST_POT = /^(?!Create ).*(?:Potion|^Restore Mana$|Stoneshield|Mighty Rage|Great Rage|^Rage$|Invulnerability|Free Action|Living Action|Healthstone|Demonic Rune|Dark Rune|Restore Energy|Purging|Nightmare|Shadow Protection|Beast Slaying|Spellblasting|Frenzy|Healing Potion|Thistle Tea)|Sapper|Dynamite|Grenade|Bomb|Target Dummy|Explosive Sheep|Repair Bot|Oil of Immolation|Fire Shield/;

// own buffs that count with their uptime in the rotation grade (data/mainspells-manual.json: "buff")
const SELF_UP = new Set(['Slice and Dice']);
// --- line splitting: commas outside quotes; brackets are only in COMBATANT_INFO (handled apart)
function split(s) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 34) { q = !q; continue; }
    if (c === 44 && !q) { out.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur); return out;
}
// "12/16/2026 19:46:09.1741" -> seconds (local, only differences matter)
function ts(d) {
  const sp = d.indexOf(' '); const [mo, da, yr] = d.slice(0, sp).split('/').map(Number);
  const [h, mi, se] = d.slice(sp + 1).split(':');
  return Date.UTC(yr, mo - 1, da, +h, +mi, 0) / 1000 + parseFloat(se);
}
const isP = (g) => g.startsWith('Player-');
const hostile = (f) => (parseInt(f, 16) & 0x40) !== 0;
const short = (n) => (n || '').split('-')[0];
const clock = (t) => { const d = new Date(t * 1000); return d.toISOString().slice(11, 19); };

function newSeg(kind, name, start) {
  return { kind, name, start, end: start, lastev: start, kill: null, dmg: new Map(), heal: new Map(), taken: new Map(), takenAb: new Map(), takenPrim: new Map(), abSrc: new Map(),
    npcTaken: new Map(), npcNames: new Map(), deaths: [], casts: new Map(), active: new Map(), swing: new Map(), blocked: new Map(), meleeTaken: new Map(),
    interrupts: new Map(), dispels: new Map(), cc: [], kicks: [], kickCasts: [], avHits: new Map(), tal: new Map(), auraEv: new Map(), dd: new Map(), ddT: new Map(), ddTl: new Map(), mt: new Map(), mana: new Map(), auras: new Map(), gear: new Map(), debuffs: [], recent: new Map(), recentHeal: new Map(), manaEv: [], npcHp: new Map(), diedAt: new Map(), tracked: null, pre: [], tk: new Map(), tkev: new Map(), ff: [], healAb: new Map(), chili: new Set(), actAt: new Map(), pres: new Map(), tankSw: new Map(), tsev: [], taunts: [], npcs: new Set() };
}
// a boss that takes 99 % less damage while an add lives (Sonya: she carries this buff exactly as long as her Avatar lives)
const SHIELD = { 'Sonya Darkhallow': { aura: '1292836', add: 'Avatar of Vengeance' } };
const SIDE_HIT = new Set(['Blade Flurry']); // always a second target
const inc = (m, k, v = 1) => m.set(k, (m.get(k) || 0) + v);
const listOf = (m, k) => { let l = m.get(k); if (!l) { l = []; m.set(k, l); } return l; };

// Blasted Lands quest buffs (buff spell -> item): +25 to one stat for 60 min, shared 1 h cooldown, only one active. They are counted, not measured by uptime
const BLASTED = { 10667: 'R.O.I.D.S.', 10668: 'Lung Juice Cocktail', 10669: 'Ground Scorpok Assay', 10692: 'Cerebral Cortex Compound', 10693: 'Gizzard Gum' };
// big adds that need a tank of their own: who tanks one counts as tank on that pull (encounter -> add names)
// opener: the first seconds of a boss pull. WoW logs no threat, so it is worked out from damage and abilities.
// Values: WoWSims Forever (game data and its measurements); [factor on the damage, flat threat per hit]
const OPENER = 10, OPENER_LOG = 25, FIRST_LOG = 15; // seconds shown per boss, counted from its first contact; seconds read from the pull
const THR_MUL = { 'Revenge': 2.25, 'Shield Bash': 1.5, 'Execute': 1.25, 'Overpower': 0.75, 'Hamstring': 1.25, 'Maul': 1.2, 'Swipe': 1.75, 'Primal Bite': 2.1, 'Holy Shield': 1.2, 'Earth Shock': 2, 'Searing Pain': 2, 'Holy Nova': 0, 'Shadowguard': 0, 'Concussion Blow': 0 };
const THR_FLAT = { 78: 17, 284: 28, 285: 40, 1608: 60, 11564: 80, 11565: 100, 11566: 120, 11567: 145, 25286: 150, 845: 30, 7369: 46, 11608: 62, 11609: 80, 20569: 100,
  23922: 178, 23923: 203, 23924: 229, 23925: 254, 1240193: 30, 1464: 45, 8820: 57, 11604: 69, 11605: 81, 1310196: 30, 1310197: 45, 1310198: 57, 1310199: 69, 1310200: 81 };
// threat on the cast, no damage: [flat, share of attack power]
const THR_CAST = { 7386: [34, 0.05], 7405: [75, 0.05], 8380: [117, 0.05], 11596: [158, 0.05], 11597: [206, 0.05], 1966: [-750, 0], 6768: [-1200, 0], 8637: [-1950, 0], 11303: [-3000, 0], 25302: [-4000, 0], 8998: [-480, 0], 9000: [-780, 0], 9892: [-1200, 0] };
const OP_TAUNT = new Set(['Taunt', 'Growl', 'Challenging Shout', 'Challenging Roar', 'Mocking Blow', 'Judgement', 'Swift Judgement']);
// talents that change threat: name -> [per cent at full rank, spell schools (bit mask, 127 = all)]
const THR_TAL = { 'Burning Soul': [-30, 4], 'Frost Channeling': [-30, 16], 'Silent Resolve': [-30, 34], 'Suppression': [-20, 127], 'Natural Grace': [-30, 126], 'Spirit Weapons': [-30, 127], 'Subtlety': [-30, 72], 'Arcane Subtlety': [-30, 64] };
// procs and shields that hit back: a miss there says nothing about the opener
const OP_PASSIVE = /Shield Spike|Bulwark|Thorns|Touch of the Grave|Dragonbreath|Retribution Aura|Windfury|Proc|Stun$|Fiery Weapon|Lifestealing|Holy Shield/i;
// first contact with the boss: these do not pull
const NO_PULL = new Set(['Distract', "Hunter's Mark", 'Mind Soothe', 'Soothe Animal', 'Mind Vision', 'Detect Magic']);
const ADD_TANK = { Onyxia: ['Onyxian Lair Guard'] };
function analyse(text, progress, CONS) {
  CONS = CONS || { cons: {}, food: {}, temp: {} };
  const fixated = new Map(), opPre = [], touch = []; // touch: who touched which enemy in the last seconds (the pulling hit is often logged just before the encounter starts)
  const hpSamples = new Map(), meleeTarget = new Map(), carriers = new Map(), carryAt = new Map(), trapTrig = new Map(), lastPos = new Map();
  const talents = new Map(), talSeen = new Map(), uses = new Map(), blasted = new Map(), casted = new Map(), firstSeen = new Set(), foodPrev = new Map(), foodLast = new Map(), lastGear = new Map();
  const addUse = (g, t, name, price, spell) => listOf(uses, g).push([t, COST_POT.test(spell || '') || COST_POT.test(name) ? 'pot' : 'cons', name, price]);
  const pickItem = (sid, name) => { const l = CONS.cons[sid]; if (!l) return null; return l.find(x => x[0] === name) || l[0]; };
  const names = new Map(Object.entries(EXTRA_NAMES).map(([k, v]) => [String(k), v]));
  const nameId = new Map(), hostId = new Map();
  const players = new Map(), owner = new Map(), buffs = new Map(), npcLast = new Map(), feign = new Map(), specCount = new Map();
  const precast = []; const segs = []; let cur = null, trash = null; let t = 0;
  let pos = 0; const len = text.length; let lineNo = 0; let zone = '';
  // Chaotic Attack (Vaelorian) hits a target and everyone around it with the same damage; the target is the hit player
  // closest to all others (smallest largest distance), and only the others count as splash
  const chaos = [], sealFury = new Set(), castStart = new Map(), npcCast = new Map(), castDur = new Map();
  // debuffs a player keeps on enemies (Flame Shock, Sunder Armor, Corruption …): time any enemy had it, for the rotation grade
  const pdbOn = new Map(), pdbIv = new Map(), pdbRev = new Map();
  const pdbSet = (k, d, on, t) => { let o = pdbOn.get(k); if (!o) { o = { set: new Set(), since: 0 }; pdbOn.set(k, o); } const had = o.set.size;
    if (on) { o.set.add(d); let r = pdbRev.get(d); if (!r) { r = new Set(); pdbRev.set(d, r); } r.add(k); } else o.set.delete(d);
    if (!had && o.set.size) o.since = t; else if (had && !o.set.size) listOf(pdbIv, k).push([o.since, t]); };
  const dbState = new Map(); // debuffs currently on enemies (also outside fights), to seed a pull with what was applied before it
  const buffOn = new Map(), buffIv = new Map(), buffBy = new Map(), wfCasts = [], diedAt = new Map(); let t0 = null, tLast = 0;
  // abilities whose primary target is the player standing nearest to the caster (Sonya jumps onto a ranged player, then Fan of Knives)
  // spells that jump on from a target: the primary target is the one the cast was aimed at, everyone else was hit by the chain
  const CAST_PRIM = new Set(['Chain Lightning']), castAt = new Map(); // castAt: src|ability -> [time, target]
  const primHit = (src, key, dst) => { if (CAST_PRIM.has(key)) { const c = castAt.get(src + '|' + key); if (c && t - c[0] <= 3) return c[1] === dst; } return meleeTarget.get(src) === dst; };
  const nearHits = [], castPos = new Map(), nearPrim = new Map(); // nearPrim: src|ability|player -> until when that player's bleed counts as primary
  function flushNear() {
    const l = nearHits.splice(0); if (!l.length) return;
    const by = new Map(); for (const h of l) listOf(by, h.src + '|' + h.key).push(h);
    for (const [k, hs] of by) { const cp = castPos.get(k); if (!cp || hs[0].t - cp[0] > 3) continue;
      const pr = hs.reduce((a, b) => Math.hypot(b.x - cp[1], b.y - cp[2]) < Math.hypot(a.x - cp[1], a.y - cp[2]) ? b : a);
      nearPrim.set(k + '|' + pr.dst, pr.t + 20);
      let pm = pr.s.takenPrim.get(pr.dst); if (!pm) { pm = new Map(); pr.s.takenPrim.set(pr.dst, pm); } inc(pm, pr.key, pr.amt); if (pr.rl) pr.rl[5] = 1;
      const al = pr.s.avHits.get(pr.dst) && pr.s.avHits.get(pr.dst).get(pr.key), i = al ? al.findIndex(x => x[0] === pr.rel && x[1] === pr.amt) : -1; if (i >= 0) al.splice(i, 1); }
  }
  function flushChaos() {
    const l = chaos.splice(0); if (!l.length) return;
    const far = (a) => Math.max(...l.map(b => Math.hypot(a.x - b.x, a.y - b.y)));
    let tg = l[0], best = far(l[0]); for (const a of l.slice(1)) { const f = far(a); if (f < best - 0.5) { best = f; tg = a; } }
    const m = tg.s.takenAb.get(tg.dst); if (m) { inc(m, 'Chaotic Attack (Splash)', -tg.amt); if (!m.get('Chaotic Attack (Splash)')) m.delete('Chaotic Attack (Splash)'); inc(m, 'Chaotic Attack', tg.amt); }
    if (tg.rl) tg.rl[1] = 'Chaotic Attack'; tg.s.abSrc.set('Chaotic Attack', tg.sname);
  }
  while (pos < len) {
    let nl = text.indexOf('\n', pos); if (nl < 0) nl = len;
    const line = text.slice(pos, nl).replace(/\r$/, ''); pos = nl + 1; lineNo++;
    if ((lineNo & 0x3fff) === 0) progress(pos / len);
    const i = line.indexOf('  '); if (i < 0) continue;
    const body = line.slice(i + 2); const ev = body.slice(0, body.indexOf(','));
    if (ev === 'SPELL_CAST_FAILED' || ev === 'SPELL_PERIODIC_ENERGIZE' || ev === 'SPELL_ENERGIZE') continue;
    t = ts(line.slice(0, i)); tLast = t;
    if (chaos.length && t !== chaos[0].t) flushChaos();
    if (nearHits.length && t !== nearHits[0].t) flushNear();
    if (ev === 'COMBATANT_INFO') {
      const g = body.slice(15, body.indexOf(',', 15));
      const m = body.match(/\],\[(.*)\],\d+,\d+,\d+,\d+\s*$/);
      const auras = [];
      if (m) { const parts = m[1].split(','); for (let k = 1; k < parts.length; k += 3) auras.push(parts[k]); }
      // buff from before the log started (or a use out of range): seen on a pull without a use in the last hour
      for (const a of auras) if (BLASTED[a] && !(blasted.get(g) || []).some(u => u[1] === a && t - u[0] < 3700)) listOf(blasted, g).push([t, a]);
      const gear = [...body.matchAll(/\((\d+),(\d+),\(([^)]*)\),\([^)]*\),\([^)]*\)\)/g)].map(x => [x[1], x[2], x[3]]);
      lastGear.set(g, gear);
      { const tm = body.match(/,\[(\(\d+,\d+,\d+\)(?:,\(\d+,\d+,\d+\))*)\]/); if (tm) { /* dual spec: keep every set seen and how often (one COMBATANT_INFO per boss pull), the most used one counts */ let m = talSeen.get(g); if (!m) { m = new Map(); talSeen.set(g, m); } const o = m.get(tm[1]) || { n: 0, list: [...tm[1].matchAll(/\((\d+),\d+,(\d+)\)/g)].map(x => [+x[1], +x[2]]) }; o.n++; m.set(tm[1], o); talents.set(g, [...m.values()].sort((a, b) => b.n - a.n)[0].list); if (cur) cur.tal.set(g, tm[1]); } }
      if (!firstSeen.has(g)) {
        firstSeen.add(g); const cs = casted.get(g) || new Set();
        for (const a of auras) if (CONS.cons[a] && !cs.has(a)) { const it = pickItem(a, ''); if (it) addUse(g, t - 0.001, it[0], it[1], ''); }
        if (gear.length > 15) { const e = gear[15][2].split(','); const te = CONS.temp[e[1]]; if (te && !(uses.get(g) || []).some(u => u[2] === te[0])) addUse(g, t - 0.001, te[0], te[1], ''); }
      }
      const fa = auras.filter(a => CONS.food[a]), prev = foodPrev.get(g) || [];
      for (const a of fa) if (!prev.includes(a) || t - (foodLast.get(g + a) ?? -1e9) >= 900) { const f = CONS.food[a]; addUse(g, t, f[0], f[1], ''); foodLast.set(g + a, t); }
      foodPrev.set(g, fa);
      if (!cur) continue;
      cur.auras.set(g, auras); cur.gear.set(g, gear);
      continue;
    }
    const p = split(body);
    // same name, different spells: keep them apart where only one of them is avoidable
    if (SPLIT_NAMES[p[9]] && p[10] === SPLIT_NAMES[p[9]][0]) p[10] = SPLIT_NAMES[p[9]][1];
    if (ev === 'ZONE_CHANGE') { zone = p[2]; continue; }
    if (ev === 'ENCOUNTER_START') {
      if (trash) { trash.end = trash.lastev; segs.push(trash); trash = null; }
      cur = newSeg('boss', p[2], t); cur.zone = zone;
      for (const [k, [st, who]] of dbState) { const i = k.lastIndexOf('|'); cur.debuffs.push([t, k.slice(0, i), k.slice(i + 1), 'SPELL_AURA_APPLIED', st, who]); }
      cur.touch = touch.filter(x => t - x[0] <= 5); cur.op = opPre.filter(x => t - x[0] <= 2).map(([a, b, c]) => [a - t, b, c]); // Charge is logged just before the encounter starts
      cur.tracked = new Map([...buffs].map(([g, b]) => [g, new Set(b)]));
      cur.pre = precast.filter(x => t - x[0] <= PRE).map(x => [x[1], Math.round((x[0] - t) * 10) / 10, x[2]]);
      continue;
    }
    if (ev === 'ENCOUNTER_END') { if (cur) { cur.end = t; cur.kill = p[5] === '1'; segs.push(cur); cur = null; } continue; }
    if (ev === 'COMBAT_LOG_VERSION' || ev === 'MAP_CHANGE' || ev.startsWith('WORLD_MARKER') || ev === 'EMOTE') continue;
    const src = p[1], sname = p[2], sflags = p[3], dst = p[5], dname = p[6], dflags = p[7];
    if (isP(src) && !players.has(src)) players.set(src, { name: short(sname), full: sname, cls: null });
    if (isP(dst) && !players.has(dst)) players.set(dst, { name: short(dname), full: dname, cls: null });
    if (ev === 'SPELL_SUMMON' && isP(src)) owner.set(dst, src);
    if (!cur || t - cur.start <= FIRST_LOG) { let x = null; const who = isP(src) ? src : owner.get(src);
      if (who && dst && /^(Creature|Vehicle)/.test(dst) && !owner.has(dst) && (ev.endsWith('_DAMAGE') || ev.endsWith('_MISSED') || (ev === 'SPELL_AURA_APPLIED' && p[12] === 'DEBUFF'))) { const sp = ev.startsWith('SWING') ? 'Melee' : (p[10] || '').replace(/^(Charge|Intercept) Stun$/, '$1'); if (!NO_PULL.has(sp)) x = [t, who, sp, dst, dname, who === src ? 0 : 1]; }
      else if (isP(dst) && /^(Creature|Vehicle)/.test(src) && !who && (ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED')) x = [t, dst, '', src, sname, 0];
      if (x) { if (cur) cur.touch.push(x); else { touch.push(x); while (touch.length && t - touch[0][0] > 5) touch.shift(); } } }
    if ((!cur || t - cur.start <= OPENER_LOG) && ((isP(src) && !isP(dst)) || (isP(dst) && !isP(src) && (ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED')))) { if (cur) cur.op.push([t - cur.start, ev, p]); else { opPre.push([t, ev, p]); while (t - opPre[0][0] > 2) opPre.shift(); } }
    const dmgEv = ev === 'SPELL_DAMAGE' || ev === 'SWING_DAMAGE' || ev === 'RANGE_DAMAGE' || ev === 'SPELL_PERIODIC_DAMAGE' || ev === 'SWING_MISSED' || ev === 'SPELL_MISSED';
    const combat = dmgEv && (((isP(src) || owner.has(src)) && hostile(dflags)) || (isP(dst) && hostile(sflags)));
    if (!cur && combat) {
      if (trash && t - trash.lastev > TRASH_GAP) { trash.end = trash.lastev; segs.push(trash); trash = null; }
      if (!trash) { trash = newSeg('trash', '', t); trash.zone = zone; trash.tracked = new Map([...buffs].map(([g, b]) => [g, new Set(b)])); }
      trash.lastev = t;
    }
    if (isP(dst) && (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH' || ev === 'SPELL_AURA_REMOVED') && p[12] === 'BUFF') {
      if (!names.has(p[9])) names.set(p[9], p[10]);
      let b = buffs.get(dst); if (!b) { b = new Set(); buffs.set(dst, b); }
      if (ev === 'SPELL_AURA_REMOVED') b.delete(p[9]); else b.add(p[9]);
      if (cur && ev !== 'SPELL_AURA_REFRESH') listOf(cur.auraEv, dst).push([t, p[9], ev === 'SPELL_AURA_APPLIED']); // consumable uptime within the pull
    }
    if (ev === 'SPELL_CAST_SUCCESS' && isP(src)) {
      const sp = p[10]; if (!names.has(p[9])) names.set(p[9], sp); if (!nameId.has(sp)) nameId.set(sp, p[9]);
      precast.push([t, src, sp]); while (precast.length && t - precast[0][0] > PRE) precast.shift();
      if (sp === 'Feign Death') feign.set(src, t);
      if (p[12] === src && +p[15] > 0) listOf(hpSamples, src).push(+p[15]);
      if (BLASTED[p[9]]) listOf(blasted, src).push([t, p[9]]);
      if (CONS.cons[p[9]]) { const it = pickItem(p[9], sp); if (it) { addUse(src, t, it[0], it[1], sp); let cs = casted.get(src); if (!cs) { cs = new Set(); casted.set(src, cs); } cs.add(p[9]); } }
      const pl = players.get(src); if (!pl.cls && SPELL_CLASS[sp]) pl.cls = SPELL_CLASS[sp];
      let sc = specCount.get(src); if (!sc) { sc = new Map(); specCount.set(src, sc); } inc(sc, sp);
    }
    if ((ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED') && !isP(src) && isP(dst)) {
      meleeTarget.set(src, dst);
      if (cur && (ADD_TANK[cur.name] || []).includes(sname)) { const m = cur.addSw || (cur.addSw = new Map()); let x = m.get(src); if (!x) m.set(src, x = new Map()); inc(x, dst); }
    }
    // Freezing Trap (Tracker Stillwind): the first player its initial hit reaches set it off
    if ((ev === 'SPELL_DAMAGE' || ev === 'SPELL_MISSED') && p[9] === '1294353' && isP(dst) && !trapTrig.has(src)) trapTrig.set(src, dst);
    // last known position of every player (advanced info of spell events describes the unit in p[12])
    if (ev.startsWith('SPELL_') && p[12] && isP(p[12]) && p[25] && !isNaN(+p[25])) lastPos.set(p[12], [t, +p[25], +p[26]]);
    // raid buffs on players: on/off intervals per player and buff group, who applied them; Windfury Totem by its casts
    if (t0 == null) t0 = t;
    // lowest HP of every enemy in a boss pull (advanced info: the unit in p[12] with current/max HP; swings carry it in p[9])
    if (cur && cur.kind === 'boss' && ev !== 'UNIT_DIED') { let u = null, hp = null, mx = null;
      if (ev === 'SWING_DAMAGE' || ev === 'SWING_DAMAGE_LANDED') { u = p[9]; hp = +p[11]; mx = +p[12]; } else if (ev.startsWith('SPELL_') || ev.startsWith('RANGE_')) { u = p[12]; hp = +p[14]; mx = +p[15]; }
      if (u && !isP(u) && !owner.has(u) && mx > 0 && hp >= 0 && (u === src || u === dst)) { const nmU = u === src ? sname : dname, o = cur.npcHp.get(u) || { n: nmU, min: 1, max: 0 };
        o.min = Math.min(o.min, hp / mx); o.max = Math.max(o.max, mx); cur.npcHp.set(u, o); } }
    // mana sources for the mana chart: Innervate / Mana Tide received, runes and mana potions used
    if (cur && isP(dst) && (p[10] === 'Innervate' || p[10] === 'Mana Tide Totem' || p[10] === 'Mana Tide') && ev === 'SPELL_AURA_APPLIED') cur.manaEv.push([t, dst, p[10], isP(src) ? src : (owner.get(src) || '')]);
    if (cur && isP(src) && ev === 'SPELL_CAST_SUCCESS' && (p[10] === 'Demonic Rune' || p[10] === 'Dark Rune' || /Mana Potion|^Restore Mana$/.test(p[10]))) cur.manaEv.push([t, src, p[10], '']);
    if (TRACK_DEBUFFS.has(p[10]) && p[12] === 'DEBUFF' && !isP(dst) && ev.startsWith('SPELL_AURA_')) { const k = dst + '|' + p[10];
      if (ev === 'SPELL_AURA_REMOVED') dbState.delete(k);
      else { const o = dbState.get(k) || [1, null]; if (/^\d+$/.test(p[13] || '') && ev.endsWith('_DOSE')) o[0] = +p[13]; if (ev === 'SPELL_AURA_APPLIED') o[0] = 1; const w = isP(src) ? src : (owner.get(src) || null); if (w) o[1] = w; dbState.set(k, o); } }
    if (ev === 'UNIT_DIED' && !isP(dst)) for (const k of [...dbState.keys()]) if (k.startsWith(dst + '|')) dbState.delete(k);
    if (p[12] === 'DEBUFF' && isP(src) && !isP(dst) && (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH' || ev === 'SPELL_AURA_APPLIED_DOSE' || ev === 'SPELL_AURA_REMOVED')) pdbSet(src + '|' + p[10], dst, ev !== 'SPELL_AURA_REMOVED', t);
    if (p[12] === 'BUFF' && src === dst && isP(src) && SELF_UP.has(p[10]) && ev.startsWith('SPELL_AURA_')) pdbSet(src + '|' + p[10], dst, ev !== 'SPELL_AURA_REMOVED', t);
    if (ev === 'UNIT_DIED' && !isP(dst) && pdbRev.has(dst)) { for (const k of pdbRev.get(dst)) pdbSet(k, dst, false, t); pdbRev.delete(dst); }
    if (isP(dst) && BUFF_GROUP[p[10]] && p[12] === 'BUFF' && ev.startsWith('SPELL_AURA_')) { const k = dst + '|' + BUFF_GROUP[p[10]];
      if (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH') { if (!buffOn.has(k)) buffOn.set(k, ev === 'SPELL_AURA_REFRESH' && !(buffIv.get(k) || []).length ? t0 : t); /* a refresh without an apply: it was already on when logging started */ if (isP(src)) { const b = listOf(buffBy, BUFF_GROUP[p[10]]); b.push(src); } }
      else if (ev === 'SPELL_AURA_REMOVED') { listOf(buffIv, k).push([buffOn.has(k) ? buffOn.get(k) : t0, t]); buffOn.delete(k); } }
    if (ev === 'SPELL_CAST_SUCCESS' && p[10] === 'Windfury Totem' && isP(src)) wfCasts.push([t, src]);
    if (ev === 'UNIT_DIED' && isP(dst)) listOf(diedAt, dst).push(t);
    // Wild Spirit (The Wild King): its Detonate counts as friendly fire for the player it was fixated on
    if (ev === 'SPELL_CAST_SUCCESS' && !isP(src) && CAST_PRIM.has(p[10]) && isP(dst)) castAt.set(src + '|' + p[10], [t, dst]);
    if (ev === 'SPELL_CAST_SUCCESS' && !isP(src) && NEAR_PRIM.has(p[10]) && p[12] === src && !isNaN(+p[25])) castPos.set(src + '|' + p[10], [t, +p[25], +p[26]]);
    if (p[10] === 'Fixate' && !isP(src) && isP(dst) && (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_CAST_SUCCESS')) fixated.set(src, dst);
    if (isP(dst) && FF_CARRY[p[10]] && (p[12] === 'DEBUFF' || (p[12] === 'BUFF' && p[10] === 'Power Overwhelming'))) { let m = carriers.get(p[10]); if (!m) { m = new Map(); carriers.set(p[10], m); }
      if (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH') { if (m.get(dst) !== 1e18) carryAt.set(p[10] + '|' + dst, t); m.set(dst, 1e18); } else if (ev === 'SPELL_AURA_REMOVED') m.set(dst, t); }
    const s = cur || trash; if (!s) continue;
    if (cur && isP(dst) && !isP(src) && hostile(sflags) && (ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED' || ev === 'SPELL_DAMAGE' || ev === 'SPELL_MISSED' || ev === 'RANGE_DAMAGE')) {
      const ab = ev.startsWith('SWING') ? 'Melee' : p[10];
      if (!/Aura|Thorns|Shield/.test(ab)) {
        const k = dst + '|' + ab + '|' + sname; let v = cur.tk.get(k); if (!v) { v = [0, 0, 0]; cur.tk.set(k, v); } v[0]++;
        if (ev === 'SWING_DAMAGE') { v[1]++; v[2] += (+p[28]) + (+p[34] || 0); }
        else if (ev === 'SPELL_DAMAGE' || ev === 'RANGE_DAMAGE') { v[1]++; v[2] += (+p[31]) + (+p[37] || 0); }
      }
      const kind = ev === 'SWING_MISSED' ? 'avoid' : ev === 'SPELL_MISSED' ? 'savoid' : ev === 'SWING_DAMAGE' ? (p[37] && p[37] !== 'nil' ? 'crush' : p[35] && p[35] !== 'nil' ? 'crit' : p[33] && p[33] !== '0' && p[33] !== 'nil' ? 'block' : 'hit') : 'spell';
      const dmg = ev === 'SWING_DAMAGE' ? (+p[28]) + (+p[34] || 0) : (ev === 'SPELL_DAMAGE' || ev === 'RANGE_DAMAGE') ? (+p[31]) + (+p[37] || 0) : 0;
      listOf(cur.tkev, dst).push([t, dmg, kind]);
    }
    if (cur && cur.kind === 'boss' && SHIELD[cur.name]) {
      const sh = cur.sh || (cur.sh = { iv: [], sw: [], au: new Map(), hit: [], oth: [] }), onB = dname === cur.name, w = isP(src) ? src : owner.get(src);
      if (onB && p[9] === SHIELD[cur.name].aura) { if (ev === 'SPELL_AURA_APPLIED') sh.iv.push([t, null]); else if (ev === 'SPELL_AURA_REMOVED' && sh.iv.length) sh.iv[sh.iv.length - 1][1] = t; }
      if (sname === cur.name && isP(dst) && (ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED')) sh.sw.push([t, dst]);
      if (onB && w && p[12] === 'DEBUFF' && /^SPELL_AURA_(APPLIED|REFRESH)/.test(ev)) listOf(sh.au, w + '|' + p[10]).push(t);
      if (w && !isP(dst) && /_(DAMAGE|MISSED|SHIELD)$/.test(ev) && !/HEAL|LANDED/.test(ev)) { const swg = ev.startsWith('SWING'), dm = !ev.endsWith('MISSED'), ab = swg ? 'Melee' : p[10], amt = dm ? +(swg ? p[28] : p[31]) || 0 : 0;
        if (!onB) sh.oth.push([t, w, ab, amt]);
        else if (dm) sh.hit.push({ t, w, ab, amt, raw: +(swg ? p[29] : p[32]) || 0, phys: swg || parseInt(p[11], 16) === 1, crit: (swg ? p[35] : p[38]) === '1', dot: ev === 'SPELL_PERIODIC_DAMAGE', side: ev === 'DAMAGE_SHIELD' || /AOE\s*$/.test(p[p.length - 1]) || SIDE_HIT.has(ab) || (w !== src && /Totem/.test(sname)) }); }
    }
    if (cur && ev === 'SPELL_PERIODIC_DAMAGE' && isP(dst) && !isP(src) && hostile(sflags)) listOf(cur.tkev, dst).push([t, (+p[31]) + (+p[37] || 0), 'spell']);
    if (ev === 'SPELL_DAMAGE' || ev === 'SPELL_PERIODIC_DAMAGE' || ev === 'RANGE_DAMAGE' || ev === 'SWING_DAMAGE' || ev === 'DAMAGE_SHIELD') {
      let amt, over, blocked, crush, ab, info, own;
      if (ev === 'SWING_DAMAGE') { amt = +p[28]; over = +p[30]; blocked = p[33]; crush = p[37]; ab = 'Melee'; info = p[9]; own = p[10]; }
      else { amt = +p[31]; over = +p[33]; blocked = p[36]; crush = p[40]; ab = p[10]; info = p[12]; own = p[13]; if (!nameId.has(ab)) nameId.set(ab, p[9]);
        // enemy abilities that share a name with a player spell (Multi-Shot) get the enemy's spell id for icon and tooltip, a boss's id before trash
        if (isP(dst) && !isP(src) && !owner.has(src) && hostile(sflags)) { const pr = cur && cur.kind === 'boss' ? 2 : 1; if ((hostId.get(ab) || 0) < pr) { hostId.set(ab, pr); nameId.set(ab, p[9]); } } }
      if (info === src && own && own !== '0000000000000000' && isP(own)) owner.set(src, own);
      const who = isP(src) ? src : owner.get(src);
      if (who && hostile(dflags) && !isP(dst)) {
        inc(s.dmg, who, amt);
        // damage done breakdown: per ability (pets and totems under their own name), target, 5 s buckets, own melee hit table
        { const sw = ev === 'SWING_DAMAGE', key = who === src ? ab : `${ab} [${sname}]`, crit = sw ? (p[35] && p[35] !== 'nil') : (p[38] && p[38] !== 'nil'), sch = sw ? 1 : (parseInt(p[11], 16) || 1);
          let m = s.dd.get(who); if (!m) { m = new Map(); s.dd.set(who, m); } let v = m.get(key); if (!v) { v = [0, 0, 0, 0, sch, ev === 'SPELL_PERIODIC_DAMAGE' ? 1 : 0]; m.set(key, v); }
          v[0] += amt; v[1]++; if (crit) v[2]++; if (amt > v[3]) v[3] = amt;
          let tg = s.ddT.get(who); if (!tg) { tg = new Map(); s.ddT.set(who, tg); } inc(tg, dname, amt);
          if (s.kind === 'boss') { let tl = s.ddTl.get(who); if (!tl) { tl = []; s.ddTl.set(who, tl); } const b = Math.max(0, Math.floor((t - s.start) / 5)); tl[b] = (tl[b] || 0) + amt; }
          if (sw && who === src) { let mt = s.mt.get(who); if (!mt) { mt = {}; s.mt.set(who, mt); } const k = crit ? 'crit' : (p[36] && p[36] !== 'nil') ? 'glancing' : (p[33] && p[33] !== '0' && p[33] !== 'nil') ? 'block' : 'hit'; mt[k] = (mt[k] || 0) + 1; } }
        // own auto attacks keep you busy until the next swing (slow two-handers up to ~3.8 s); pet swings count 1.5 s
        if (ev === 'SWING_DAMAGE' || ev === 'RANGE_DAMAGE') listOf(s.active, who).push(who === src ? [t, 3.8] : t);
        inc(s.npcTaken, dst, amt); s.npcNames.set(dst, dname); npcLast.set(dst, t);
      }
      if (cur && isP(src) && isP(dst) && src !== dst && FF_DIRECT.has(ab)) cur.ff.push([src, dst, ab, amt, t - cur.start]);
      // boss debuffs that tick on the player with the player as source (Mycosis, Reeking Miasma, ...): Forever spell ids, never the player's own
      const selfMech = ev !== 'SWING_DAMAGE' && src === dst && isP(src) && +p[9] >= 1250000;
      const splashP = CARRY_SPLASH.has(ab) && isP(src) && isP(dst) && src !== dst && ev !== 'SWING_DAMAGE'; // logged with the carrier as source
      if (isP(dst) && (hostile(sflags) || (ev === 'SPELL_DAMAGE' && !isP(src)) || selfMech || splashP)) {
        inc(s.taken, dst, amt);
        let key = ab !== 'Melee' ? ab : 'Melee (' + sname + ')';
        const isChaos = ab === 'Chaotic Attack' && ev === 'SPELL_DAMAGE'; if (isChaos) key = 'Chaotic Attack (Splash)';
        // own hit: the debuff ran before the blast (the blast itself may put it on the players around)
        const ownHit = CARRY_SPLASH.has(ab) && !splashP && (selfMech || (((carriers.get(ab) || new Map()).get(dst) ?? -1) >= t - 0.6 && (carryAt.get(ab + '|' + dst) ?? 1e18) <= t - 0.6));
        if (CARRY_SPLASH.has(ab) && !ownHit) key = ab + ' (Splash)';
        if (ab === 'Freezing Trap') {
          if (ev === 'SPELL_PERIODIC_DAMAGE' || p[9] !== '1294353') key = 'Freezing Trap (Area)';
          else if (trapTrig.get(src) === dst) key = 'Freezing Trap (Trigger)';
          else { key = 'Freezing Trap (Splash)'; if (cur && trapTrig.has(src)) cur.ff.push([trapTrig.get(src), dst, 'Freezing Trap', amt, t - cur.start]); }
        }
        if (cur && !isP(src) && FF_FIXATE.has(ab) && fixated.has(src) && fixated.get(src) !== dst) cur.ff.push([fixated.get(src), dst, ab, amt, t - cur.start]);
        if (cur && !isP(src) && FF_DMG[ab] && !(ownHit && ab === 'Power Overwhelming')) { const m = carriers.get(FF_DMG[ab]) || new Map(), all = [...m].filter(([g, until]) => until >= t - 0.6 && !(ab === 'Arcane Bloom' && (carryAt.get(ab + '|' + g) ?? 0) > t - 1.5)).map(([g]) => g) /* the blast puts the debuff on everyone it hits: they did not cause it */, self = all.includes(dst);
          let who = all.filter(g => g !== dst);
          // several bombs at once: only the carrier(s) standing within 10 yd of the victim, else the nearest one; a carrier hit by nobody else's bomb took his own
          if (who.length && (who.length > 1 || self) && p[12] === dst && !isNaN(+p[25])) { const d = who.map(g => { const q = lastPos.get(g); return [g, q && Math.abs(q[0] - t) <= 3 ? Math.hypot(q[1] - +p[25], q[2] - +p[26]) : null]; }).filter(x => x[1] != null);
            if (d.length) { const near = d.filter(x => x[1] <= 10); who = near.length ? near.map(x => x[0]) : self ? [] : [d.sort((a, b) => a[1] - b[1])[0][0]]; } }
          else if (self) who = [];
          for (const g of who) cur.ff.push([g, dst, ab, amt / who.length, t - cur.start]); }
        let m = s.takenAb.get(dst); if (!m) { m = new Map(); s.takenAb.set(dst, m); } inc(m, key, amt);
        // timestamps of avoidable hits (guild list) for the list under "Vermeidbarer Schaden pro Spieler"
        if (CONS.avoid && CONS.avoid[key] && amt > 0 && !(CONS.avoid[key] === 'nonprimary' && !isP(src) && !NEAR_PRIM.has(key) && primHit(src, key, dst)) && !(NEAR_PRIM.has(key) && ev === 'SPELL_PERIODIC_DAMAGE' && (nearPrim.get(src + '|' + key + '|' + dst) || 0) >= t)) { let h = s.avHits.get(dst); if (!h) { h = new Map(); s.avHits.set(dst, h); } listOf(h, key).push([Math.round((t - s.start) * 10) / 10, amt]); }
        // part of it on the primary target (whoever the source is hitting in melee): for "not for the primary target"
        const nearTick = NEAR_PRIM.has(key) && !isP(src) && ev === 'SPELL_PERIODIC_DAMAGE', tickPrim = nearTick && (nearPrim.get(src + '|' + key + '|' + dst) || 0) >= t;
        let isPrim = tickPrim, near = null; // isPrim: this hit was on the primary target
        if (tickPrim) { let pm = s.takenPrim.get(dst); if (!pm) { pm = new Map(); s.takenPrim.set(dst, pm); } inc(pm, key, amt); }
        else if (nearTick) { /* bleed on a bystander: avoidable */ }
        else if (!isP(src) && NEAR_PRIM.has(key) && p[12] === dst && !isNaN(+p[25])) nearHits.push(near = { t, s, src, dst, key, amt, rel: Math.round((t - s.start) * 10) / 10, x: +p[25], y: +p[26] });
        else if (!isP(src) && primHit(src, key, dst)) { isPrim = true; let pm = s.takenPrim.get(dst); if (!pm) { pm = new Map(); s.takenPrim.set(dst, pm); } inc(pm, key, amt); }
        s.abSrc.set(key, sname === 'nil' || selfMech || splashP ? (s.abSrc.get(key) || '') : sname);
        let hpp = null;
        const hp = ev === 'SWING_DAMAGE' ? (p[9] === dst ? [p[11], p[12]] : null) : (p[12] === dst ? [p[14], p[15]] : null);
        if (hp && +hp[1]) hpp = Math.round(100 * hp[0] / hp[1]);
        const rl = listOf(s.recent, dst), re = [Math.round((t - s.start) * 10) / 10, key, amt, sname, hpp, isPrim ? 1 : 0]; rl.push(re); if (rl.length > 40) rl.shift(); if (near) near.rl = re;
        if (isChaos && p[12] === dst) chaos.push({ t, s, dst, amt, rl: re, sname, x: +p[25], y: +p[26] });
        if (ev === 'SWING_DAMAGE') {
          let sw = s.swing.get(dst); if (!sw) { sw = {}; s.swing.set(dst, sw); }
          sw.hit = (sw.hit || 0) + 1; inc(s.meleeTaken, dst, amt);
          if (blocked !== '0' && blocked !== 'nil' && blocked !== '') { sw.block = (sw.block || 0) + 1; inc(s.blocked, dst, +blocked); }
          if (crush && crush !== 'nil') sw.crush = (sw.crush || 0) + 1;
        }
      }
    } else if (ev === 'SWING_MISSED') {
      if (isP(dst) && hostile(sflags)) { let sw = s.swing.get(dst); if (!sw) { sw = {}; s.swing.set(dst, sw); } const k = p[9].toLowerCase(); sw[k] = (sw[k] || 0) + 1; }
      else { const who = isP(src) ? src : owner.get(src); if (who) listOf(s.active, who).push(who === src ? [t, 3.8] : t);
        if (who && who === src && hostile(dflags)) { let mt = s.mt.get(who); if (!mt) { mt = {}; s.mt.set(who, mt); } const k = (p[9] || '').toLowerCase(); mt[k] = (mt[k] || 0) + 1; } }
    } else if (ev === 'SPELL_HEAL' || ev === 'SPELL_PERIODIC_HEAL') {
      const who = isP(src) ? src : owner.get(src);
      if (isP(dst)) { const rh = listOf(s.recentHeal, dst); rh.push([Math.round((t - s.start) * 10) / 10, p[10], (+p[31]) - (+p[33]), who ? (players.get(who) || {}).name || '' : '', +p[33]]); if (rh.length > 60) rh.shift(); }
      if (!nameId.has(p[10])) nameId.set(p[10], p[9]); // spells that only heal (Bloom) have no cast or damage event
      if (who) { inc(s.heal, who, (+p[31]) - (+p[33]));
        let m = s.healAb.get(who); if (!m) { m = new Map(); s.healAb.set(who, m); } const v = m.get(p[10]) || [0, 0, 0, 0]; v[0] += (+p[31]) - (+p[33]); v[1] += +p[33]; v[3]++; m.set(p[10], v); }
    } else if (ev === 'SPELL_ABSORBED') {
      const caster = p[p.length - 10], a = +p[p.length - 3]; if (isP(caster) && !isNaN(a)) { inc(s.heal, caster, a);
        let m = s.healAb.get(caster); if (!m) { m = new Map(); s.healAb.set(caster, m); } const sp = p[p.length - 5]; const v = m.get(sp) || [0, 0, 0, 0]; v[2] += a; m.set(sp, v); }
    } else if (ev === 'SPELL_CAST_SUCCESS' && isP(src)) {
      // advanced logging: power type, current and max power of the caster (0 = mana)
      if (p[22] === '0' && +p[24] > 0) listOf(s.mana, src).push([t, Math.round(100 * (+p[23]) / (+p[24]))]);
      listOf(s.casts, src).push([Math.round((t - s.start) * 10) / 10, p[10]]); listOf(s.active, src).push(t);
      // a cast with cast time keeps you busy from its start to its end
      const cs = castStart.get(src); if (cs && cs[1] === p[10] && t - cs[0] <= 10) listOf(s.active, src).push([cs[0], t - cs[0]]); castStart.delete(src);
    } else if (ev === 'SPELL_CAST_START' && isP(src)) {
      listOf(s.active, src).push(t); castStart.set(src, [t, p[10]]);
    } else if (ev === 'UNIT_DIED' && isP(dst)) {
      if (p[p.length - 1] === '1' || t - (feign.get(dst) ?? -99) < 2) continue;
      const tt = Math.round((t - s.start) * 10) / 10;
      s.deaths.push({ p: dst, t: tt, last: (s.recent.get(dst) || []).filter(x => tt - x[0] <= 10), heals: (s.recentHeal.get(dst) || []).filter(x => tt - x[0] <= 10 && x[2] > 0), casts: (s.casts.get(dst) || []).filter(x => tt - x[0] <= 15 && x[0] <= tt) }); s.diedAt.set(dst, t);
    } else if (ev === 'SPELL_RESURRECT' && isP(dst)) { s.diedAt.delete(dst);
    } else if (ev === 'SPELL_INTERRUPT' && (isP(src) || owner.has(src))) {
      const who = isP(src) ? src : owner.get(src); inc(s.interrupts, who); const tup = [who, 'Interrupt', p[10], dname, p[13], Math.round((t - s.start) * 10) / 10, []]; s.cc.push(tup);
      const nc = npcCast.get(dst); s.kicks.push({ tup, t, dst, who, spell: p[13], id: p[12], start: nc && nc[1] === p[13] ? nc[0] : null }); npcCast.delete(dst);
    } else if (ev === 'SPELL_DISPEL' && isP(src)) { inc(s.dispels, src);
    } else if (ev.startsWith('SPELL_AURA_')) {
      if ((ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH') && STUNS.has(p[10]) && p[12] === 'DEBUFF' && !isP(dst) && (isP(src) || owner.has(src))) {
        s.cc.push([isP(src) ? src : owner.get(src), 'Stun', p[10], dname, '', Math.round((t - s.start) * 10) / 10]);
      }
      if (TRACK_DEBUFFS.has(p[10]) && !nameId.has(p[10])) nameId.set(p[10], p[9]);
      if (TRACK_DEBUFFS.has(p[10]) && !isP(dst) && p[12] === 'DEBUFF') s.debuffs.push([t, dst, p[10], ev, /^\d+$/.test(p[13] || '') ? +p[13] : null, isP(src) ? src : (owner.get(src) || null)]);
    }
    // bosses that only become attackable later: the removal of this aura on them marks the start
    if (ev === 'SPELL_AURA_REMOVED' && BOSS_ACTIVE[dname] === p[10] && !s.actAt.has(dst)) s.actAt.set(dst, t);
    // Dragonbreath Chili has no aura in the log; a proc (15851) on the pull counts as having it
    // encounters with several bosses that come and go: note when each of them is around
    if (cur && BOSS_GROUP[cur.name]) { const g = BOSS_GROUP[cur.name]; if (g.includes(dname)) listOf(cur.pres, dst).push(t); if (g.includes(sname)) listOf(cur.pres, src).push(t);
      // who the boss is hitting in melee: tank windows for Thunder Clap / Demoralizing Shout
      if (g.includes(sname) && (ev === 'SWING_DAMAGE' || ev === 'SWING_MISSED') && isP(dst)) { const c = (players.get(dst) || {}).cls; if (c === 'WARRIOR' || c === 'DRUID') listOf(cur.tankSw, src).push(t); } }
    // which creatures fought in a boss pull (for trinkets that only work against one creature type)
    if (cur && cur.kind === 'boss' && dmgEv) { const c = !isP(src) && src.startsWith('Creature-') ? src : (!isP(dst) && dst.startsWith('Creature-') ? dst : null); if (c) cur.npcs.add(c.split('-')[5]); }
    // tank swaps: debuffs on players that call for a swap, boss casts at a player, and taunts
    // enemy cast times (start to success) to know how long an interrupted cast would have run
    if (!isP(src) && !owner.has(src)) { if (ev === 'SPELL_CAST_START') npcCast.set(src, [t, p[10]]);
      else if (ev === 'SPELL_CAST_SUCCESS') { const c = npcCast.get(src); if (c && c[1] === p[10] && t - c[0] <= 10) listOf(castDur, p[10]).push(t - c[0]); npcCast.delete(src); } }
    if (ev === 'SPELL_CAST_SUCCESS' && KICKS.has(p[10]) && (isP(src) || owner.has(src))) s.kickCasts.push([t, isP(src) ? src : owner.get(src), p[10], dst]);
    if (cur && cur.kind === 'boss') {
      if (TS_AURAS.has(p[10]) && isP(dst) && ev.startsWith('SPELL_AURA_') && p[12] === 'DEBUFF') cur.tsev.push([t - cur.start, dst, p[10], /^\d+$/.test(p[13] || '') ? +p[13] : (ev === 'SPELL_AURA_REMOVED' ? 0 : 1), ev.slice(11)]);
      if (ev === 'SPELL_CAST_SUCCESS' && TS_CASTS.has(p[10]) && isP(dst) && !isP(src)) cur.tsev.push([t - cur.start, dst, p[10], 1, 'CAST']);
      // cast start: taunting during the cast is allowed (counts as 0 s)
      if (ev === 'SPELL_CAST_START' && TS_CASTS.has(p[10]) && !isP(src)) cur.tsev.push([t - cur.start, '', p[10], 0, 'START']);
      if ((ev === 'SPELL_DAMAGE' || ev === 'SPELL_MISSED') && TS_HITS.has(p[10]) && isP(dst) && !isP(src)) cur.tsev.push([t - cur.start, dst, p[10], 1, 'CAST']);
      if (ev === 'SPELL_CAST_SUCCESS' && isP(src) && TAUNTS[p[10]] && (p[10] === 'Taunt' || p[10] === 'Growl' || sealFury.has(src))) cur.taunts.push([t - cur.start, src, p[10]]);
    }
    if (p[10] === 'Seal of Fury' && isP(dst)) { if (ev === 'SPELL_AURA_APPLIED' || ev === 'SPELL_AURA_REFRESH') sealFury.add(dst); else if (ev === 'SPELL_AURA_REMOVED') sealFury.delete(dst); }
    // channeled spells: every tick counts as activity (the log only has the cast start otherwise)
    if (cur && isP(src) && CHANNELS.has(p[10]) && /DAMAGE|HEAL|ENERGIZE|DRAIN|LEECH/.test(ev)) listOf(cur.active, src).push(t);
    // wands (auto-repeat Shoot) keep you busy until the next shot
    if (cur && isP(src) && p[10] === 'Shoot' && (ev === 'SPELL_DAMAGE' || ev === 'SPELL_MISSED')) listOf(cur.active, src).push([t, 2]);
    if (p[9] === '15851' && isP(src) && (ev === 'SPELL_DAMAGE' || ev === 'SPELL_MISSED')) s.chili.add(src);
  }
  if (cur) { cur.end = t; segs.push(cur); }
  if (trash) { trash.end = trash.lastev; segs.push(trash); }
  progress(1);
  const maxhp = new Map(); for (const [g, l] of hpSamples) { l.sort((a, b) => a - b); maxhp.set(g, l[l.length >> 1]); }
  flushChaos(); flushNear();
  // buffs that were already running when logging started (flask, elixirs, scrolls) never show up with a name in the log: take the name from the data file
  for (const [id, n] of Object.entries(CONS.aura || {})) if (!names.has(id)) names.set(id, n);
  for (const [k, o] of pdbOn) if (o.set.size) listOf(pdbIv, k).push([o.since, t]);
  return { pdbIv, segs, players, names, nameId, specCount, talents, talSeen, npcLast, uses, blasted, lastGear, maxhp, CONS, castDur, buffIv: (() => { for (const [k, a] of buffOn) listOf(buffIv, k).push([a, tLast]); return buffIv; })(), buffBy, wfCasts, diedAt, castTimes: (CONS && CONS.castTimes) || {} };
}

function activity(times, start, end) {
  const l = times.map(x => Array.isArray(x) ? x : [x, 1.5]).filter(([x]) => x >= start && x <= end).sort((a, b) => a[0] - b[0]);
  let tot = 0, last = null;
  for (const [x, d] of l) { let a = x; const b = Math.min(x + d, end); if (last !== null && a < last) a = last; if (b > a) tot += b - a; last = Math.max(last ?? 0, b); }
  return tot;
}
// mechanics that can call for a tank swap (which ones count is set on the page) and taunts with cooldown in seconds
const CHANNELS = new Set(['Blizzard', 'Arcane Missiles', 'Drain Life', 'Drain Soul', 'Drain Mana', 'Health Funnel', 'Mind Flay', 'Hurricane', 'Tranquility', 'Rain of Fire', 'Hellfire Effect', 'Volley', 'Starfall', 'Penance', 'Wrack']);
const TS_AURAS = new Set(['Jagged Wounds', 'Shadow Strike', 'Chilling Blade', 'Pierce Armor', 'Vicious Bite', 'Shrouding Bolt', 'Mycosis', 'Lunar Fire', 'Umbral Fire']);
const TS_CASTS = new Set(['Charged Shot', 'Arcane Orb']), TS_HITS = new Set();
const KICKS = new Set(['Kick', 'Pummel', 'Shield Bash', 'Earth Shock', 'Counterspell', 'Spell Lock', 'Feral Charge', 'Silence', 'Wind Shear']);
const TAUNTS = { 'Taunt': 8, 'Growl': 8, 'Judgement': 10, 'Swift Judgement': 60 };
// Elder Minderel can only be damaged once Ala'ro is healed to 100 %; Thorns Aura drops at that moment
const BOSS_ACTIVE = { 'Elder Minderel': 'Thorns Aura' };
// Time-Lost Battalion: Vaelorian, Basaltus and Astraea each come twice; debuffs count only while the boss is there
const BOSS_GROUP = { 'Time-Lost Battalion': ['Vaelorian', 'Basaltus', 'Astraea'], 'Sylvestris and Stormwraith': ['Sylvestris Dusksong', 'Stormwraith'] };
// councils: several bosses that share one health pool and are all there for the whole fight. Each one gets its own debuff uptimes (pull.parts).
// focus = took at least 10 % of the damage done to the council; the others are shown greyed out and don't count anywhere
const COUNCIL = { 'Council of Thorns': ['Elder Sendariel', 'Mave Whisperwind', 'Baelin Ashleaf', 'Lady Starsong'] };
const COUNCIL_FOCUS = 0.1;
function councilParts(s) {
  const l = COUNCIL[s.name].map(n => { const ids = [...s.npcNames].filter(([, x]) => x === n).map(([g]) => g); if (!ids.length) return null;
    return { boss: n, dmg: ids.reduce((a, g) => a + (s.npcTaken.get(g) || 0), 0), debuffs: uptimeW(s.debuffs, new Map(ids.slice(0, 1).map(g => [g, [[s.start, s.end]]])), s.start) }; }).filter(Boolean);
  const tot = l.reduce((a, x) => a + x.dmg, 0) || 1; for (const x of l) { x.share = Math.round(100 * x.dmg / tot); x.focus = x.dmg / tot >= COUNCIL_FOCUS; }
  return l.sort((a, b) => b.dmg - a.dmg);
}
// one value per debuff for the whole council: the focused boss where it was up the longest (Hunter's Mark, judgements and curses can't be on all of them at once),
// credit goes to everyone who put it on a focused boss
function councilBest(parts) {
  const res = {}; for (const x of parts) if (x.focus) for (const [n, v] of Object.entries(x.debuffs)) {
    const o = res[n], by = { ...(o ? o.by : {}) }; for (const [g, c] of Object.entries(v.by)) by[g] = (by[g] || 0) + c;
    res[n] = { ...(!o || v.up > o.up ? v : o), by, on: !o || v.up > o.up ? x.boss : o.on }; }
  return res;
}
function presence(times, end) {
  const w = []; for (const x of times) { const l = w[w.length - 1]; if (l && x - l[1] <= 8) l[1] = x; else w.push([x, x]); }
  return w.filter(([a, b]) => b - a >= 3).map(([a, b]) => [a, Math.min(b + 1, end)]);
}
const overlap = (iv, win) => { let t = 0; for (const [a, b] of iv) for (const [c, d] of win) t += Math.max(0, Math.min(b, d) - Math.max(a, c)); return t; };
// debuff uptime on one or more targets, each only inside its own time windows
// Sunder Armor; in future Sunder and Expose Armor may both apply "Sundered Armor"
const SUNDER = new Set(['Sunder Armor', 'Sundered Armor']);
// debuffs that do the same job count together (time with any of them on the boss)
// raid buffs checked like debuffs: group name per aura name (Windfury Totem is counted from its casts, 5 min)
const BUFF_GROUP = { 'Battle Shout': 'Battle Shout', 'Thorns': 'Thorns', 'Mark of the Wild': 'Mark of the Wild', 'Gift of the Wild': 'Mark of the Wild',
  'Power Word: Fortitude': 'Power Word: Fortitude', 'Prayer of Fortitude': 'Power Word: Fortitude', 'Blessing of Might': 'Blessing of Might', 'Greater Blessing of Might': 'Blessing of Might',
  'Blessing of Kings': 'Blessing of Kings', 'Greater Blessing of Kings': 'Blessing of Kings' };
const BUFF_ORDER = ['Battle Shout', 'Windfury Totem', 'Thorns', 'Mark of the Wild', 'Power Word: Fortitude', 'Blessing of Kings', 'Blessing of Might'];
const DEBUFF_GROUP = { 'Curse of Recklessness': 'Minor Armor Reduction', 'Faerie Fire': 'Minor Armor Reduction', 'Faerie Fire (Feral)': 'Minor Armor Reduction',
  'Demoralizing Shout': 'Demoralizing Shout / Roar', 'Demoralizing Roar': 'Demoralizing Shout / Roar' };
// debuffs only a tank puts on the boss he is tanking: on multi-boss fights they count only while a tank has that boss
const TANK_ONLY = new Set(['Thunder Clap', 'Demoralizing Shout', 'Demoralizing Roar', 'Demoralizing Shout / Roar']);
// damage on a shielded boss while the add lived, as it would have been without the reduction (raw damage × the usual factor for armor, buffs and crits on this boss in this pull).
// w = aimed at the boss, s = on the side (area damage, hits that also reached another target, DoTs from before the phase), a = damage on everything else in the phase.
// Whoever tanks the boss at that moment (last or next swing within 3 s) is left out.
function shieldWaste(s) {
  const sh = s.sh; if (!sh || !sh.iv.length) return null; const iv = sh.iv.map(([a, b]) => [a, b ?? s.end]), inP = (t) => iv.find(([a, b]) => t >= a && t <= b), f = new Map(), out = new Map();
  for (const h of sh.hit) if (!inP(h.t) && h.raw > 0) for (const k of [h.phys + '|' + h.crit, '*|' + h.crit]) { const x = f.get(k) || [0, 0, 0]; x[0]++; x[1] += h.amt; x[2] += h.raw; f.set(k, x); }
  const fac = (h) => { for (const k of [h.phys + '|' + h.crit, '*|' + h.crit]) { const x = f.get(k); if (x && x[0] >= 20) return x[1] / x[2]; } return h.crit ? 2 : 1; };
  const tanks = (t, w) => { let last = null, next = null; for (const x of sh.sw) { if (x[0] <= t) last = x; else { next = x; break; } } return (last && last[1] === w) || (next && next[0] - t <= 3 && next[1] === w); };
  const also = new Map(); for (const [t, w, ab] of sh.oth) if (inP(t)) listOf(also, w + '|' + ab).push(t);
  const row = (w) => { let r = out.get(w); if (!r) { r = { w: 0, s: 0, a: 0, ab: new Map() }; out.set(w, r); } return r; };
  for (const [t, w, , amt] of sh.oth) if (inP(t)) row(w).a += amt;
  for (const h of sh.hit) { const ph = inP(h.t); if (!ph || tanks(h.t, h.w)) continue; const r = row(h.w), v = h.raw * fac(h);
    const old = h.dot ? !(sh.au.get(h.w + '|' + h.ab) || []).some(x => x >= ph[0] && x <= h.t) : (also.get(h.w + '|' + h.ab) || []).some(x => Math.abs(x - h.t) < 0.15);
    if (h.side || old) r.s += v; else { r.w += v; inc(r.ab, h.ab, v); } }
  return { iv, rows: out };
}
function uptimeW(debuffs, wins, ref, tankWins = null) {
  const per = new Map();
  for (const d of debuffs) { if (!wins.has(d[1])) continue; listOf(per, d[2]).push([...d.slice(0, 6), d[2]]); const g = DEBUFF_GROUP[d[2]]; if (g) listOf(per, g).push([d[0], d[1], g, d[3], d[4], d[5], d[2]]); }
  const sum = (m) => [...m.values()].reduce((a, w) => a + w.reduce((x, [c, d]) => x + d - c, 0), 0);
  const res = {};
  for (const [n, all] of per) {
    const W = tankWins && TANK_ONLY.has(n) ? tankWins : wins, total = sum(W);
    if (total <= 0) continue;
    let tot = 0, full = 0, first = null, five = null; const by = {};
    const tg = new Map(); for (const d of all) listOf(tg, d[1]).push(d);
    for (const [g, l] of tg) {
      const win = W.get(g); if (!win || !win.length) continue;
      const end = win[win.length - 1][1]; let on = null, fullOn = null, stacks = 0; const ion = [], ifull = [], act = new Set();
      for (const [tt, , , e, st, who, orig] of l) {
        if (who && e !== 'SPELL_AURA_REMOVED' && e !== 'SPELL_AURA_REMOVED_DOSE') by[who] = (by[who] || 0) + 1;
        if (e === 'SPELL_AURA_APPLIED') { act.add(orig); if (on === null) on = tt; stacks = 1; }
        else if ((e === 'SPELL_AURA_APPLIED_DOSE' || e === 'SPELL_AURA_REMOVED_DOSE') && st) stacks = st;
        else if (e === 'SPELL_AURA_REMOVED') { act.delete(orig); if (!act.size && on !== null) { ion.push([on, tt]); on = null; } stacks = 0; }
        if (SUNDER.has(n)) { if (stacks >= 5 && fullOn === null) { fullOn = tt; const r = Math.max(tt - ref, 0); if (five === null || r < five) five = r; } if (stacks < 5 && fullOn !== null) { ifull.push([fullOn, tt]); fullOn = null; } }
      }
      if (on !== null) ion.push([on, end]); if (fullOn !== null) ifull.push([fullOn, end]);
      tot += overlap(ion, win); full += overlap(ifull, win);
      const f = Math.max(l[0][0] - ref, 0); if (first === null || f < first) first = f;
    }
    res[n] = { up: Math.round(100 * tot / total), first: first == null ? null : Math.round(first * 10) / 10, by, ...(W !== wins ? { tw: Math.round(total) } : {}) };
    if (SUNDER.has(n)) { res[n].full = Math.round(100 * full / total); res[n].five = five == null ? null : Math.round(five * 10) / 10; }
  }
  return res;
}
function uptime(debuffs, boss, start, end) { return uptimeW(debuffs, new Map([[boss, [[start, end]]]]), start); }
const rnd2 = (o) => { const x = {}; for (const [k, v] of Object.entries(o || {})) x[k] = Math.round(v * 1000) / 1000; return x; };
function catAura(names, id) {
  const n = names.get(String(id)); if (!n) return [null, null];
  if (FLASK_RE.test(n)) return ['flask', n];
  if (ALC_RE.test(n)) return ['alcohol', n];
  if (n === 'Well Fed') return ['food', WELL_FED[id] ? `Well Fed (${WELL_FED[id]})` : n];
  if (DRINK_RE.test(n)) return ['food', n];
  if (WORLD_RE.test(n)) return ['world', n];
  if (SCROLL_NAMES.has(n)) return ['scroll', n];
  if (ELIXIR_RE.test(n)) return ['elixir', n];
  return [null, n];
}

function build(A) {
  const { segs, players, names, specCount, npcLast } = A;
  const pulls = []; const bossSeen = new Map();
  for (const s of segs) {
    if (s.kind === 'boss' && s.end - s.start < 1) continue; // the encounter started and ended in the same moment (seen at Council of Thorns): not a pull
    const dur = Math.max(s.end - s.start, 1);
    let dsum = 0; for (const v of s.dmg.values()) dsum += v;
    if (s.kind === 'trash') {
      if (dur < 8 || dsum < 20000) continue;
      let top = null, tv = -1; for (const [k, v] of s.npcTaken) if (v > tv) { tv = v; top = k; }
      s.name = top ? s.npcNames.get(top) : 'Trash';
    }
    let boss = null, bv = -1; for (const [k, v] of s.npcTaken) if (v > bv) { bv = v; boss = k; }
    const rows = new Map();
    const involved = new Set([...s.dmg.keys(), ...s.heal.keys(), ...s.taken.keys(), ...s.casts.keys()]);
    for (const g of involved) {
      if (!players.has(g)) continue;
      const aliveEnd = s.diedAt.get(g) ?? s.end, alive = Math.max(aliveEnd - s.start, 1);
      const cons = {};
      const ids = [...(s.auras.get(g) || []), ...((s.tracked && s.tracked.get(g)) || [])];
      for (const a of ids) { const [c, n] = catAura(names, a); if (c) { (cons[c] = cons[c] || []); if (!cons[c].includes(n)) cons[c].push(n); } }
      const buffs = [...new Set(ids.map(a => JUJU_BUFFS[a] || (A.CONS.cons[a] ? A.CONS.cons[a][0][0] : null)).filter(Boolean))]; if (s.chili && s.chili.has(g)) buffs.push('Dragonbreath Chili');
      // uptime while alive: on at the pull start (or when applied in the fight) until it ends, the player dies or the pull ends
      // a battle res brings the player back without his buffs: uptime stops at the first death
      const fd = (s.deaths.find(d => d.p === g) || {}).t, upEnd = fd != null ? Math.min(s.start + fd, aliveEnd) : aliveEnd, upAlive = Math.max(upEnd - s.start, 1);
      const bup = {}, cup = {}, evs = (s.auraEv && s.auraEv.get(g)) || [], start0 = new Set(ids.map(String));
      const span = (id) => { let on = start0.has(String(id)) ? s.start : null, tot = 0; for (const [t, a, ap] of evs) { if (String(a) !== String(id) || t > upEnd) continue; if (ap) { if (on == null) on = Math.max(t, s.start); } else if (on != null) { tot += Math.max(0, t - on); on = null; } } if (on != null) tot += Math.max(0, upEnd - on); return Math.min(1, tot / upAlive); };
      const seen = new Set([...start0, ...evs.map(e => String(e[1]))]);
      for (const a of seen) { const [c, n] = catAura(names, a), bn = JUJU_BUFFS[a] || (A.CONS.cons[a] ? A.CONS.cons[a][0][0] : null); if (!c && !bn) continue; const u = span(a);
        if (bn) bup[bn] = Math.max(bup[bn] || 0, u); if (c) cup[c] = Math.max(cup[c] || 0, u);
        if (u > 0 && bn && !buffs.includes(bn)) buffs.push(bn); if (u > 0 && c) { (cons[c] = cons[c] || []); if (!cons[c].includes(n)) cons[c].push(n); } }
      let wb = null; const gear = s.gear.get(g);
      if (gear && gear.length > 15) { const e = gear[15][2].split(','); if (e.length > 1 && e[1] && e[1] !== '0') wb = TEMP_ENCH[e[1]] || 'Weapon buff #' + e[1]; }
      const casts = s.casts.get(g) || [];
      const pots = casts.filter(([, sp]) => POTION_RE.test(sp)), engi = casts.filter(([, sp]) => ENGI_RE.test(sp));
      let cds = casts.filter(([, sp]) => BIG_CDS.has(sp) || A.trinkets.has(sp) || RACIALS.has(sp));
      for (const [pg, tt, sp] of s.pre || []) { if (pg !== g) continue;
        if (POTION_RE.test(sp)) pots.unshift([tt, sp]); else if (ENGI_RE.test(sp)) engi.unshift([tt, sp]); else if (BIG_CDS.has(sp) || A.trinkets.has(sp) || RACIALS.has(sp)) cds.unshift([tt, sp]); }
      cds = oneUse(cds, A.trinkets, A.trinketCd);
      const ab = s.takenAb.get(g) || new Map();
      const abTop = [...ab].sort((a, b) => b[1] - a[1]).slice(0, 25);
      rows.set(g, { dmg: s.dmg.get(g) || 0, heal: s.heal.get(g) || 0, taken: s.taken.get(g) || 0,
        act: Math.round(100 * Math.min(activity(s.active.get(g) || [], s.start, aliveEnd) / alive, 1)), alive: Math.round(alive * 10) / 10,
        cons, wb, pots, engi, cds, int: s.interrupts.get(g) || 0, disp: s.dispels.get(g) || 0,
        ab: abTop, prim: Object.fromEntries(abTop.map(([k]) => [k, Math.round((s.takenPrim.get(g) || new Map()).get(k) || 0)])), absrc: Object.fromEntries(abTop.map(([k]) => [k, s.abSrc.get(k) || ''])), melee: s.swing.get(g) || {},
        mtaken: s.meleeTaken.get(g) || 0, blocked: s.blocked.get(g) || 0, buffs, bup, cup, aliveS: upAlive, healAb: s.healAb.get(g) || new Map() });
    }
    let label = s.name;
    if (s.kind === 'boss') { bossSeen.set(s.name, (bossSeen.get(s.name) || 0) + 1); label = s.name + ' #' + bossSeen.get(s.name); }
    // per big add the player who took most of its swings
    const addTanks = new Set(); for (const m of (s.addSw || new Map()).values()) { const [g, n] = [...m].sort((a, b) => b[1] - a[1])[0]; if (n >= 10) addTanks.add(g); }
    pulls.push({ id: pulls.length, addTanks, touch: s.touch || [], op: s.op || [], opAuras: s.auras, kind: s.kind, name: s.name, label, kill: s.kill, zone: s.zone || '', startT: s.start, endT: s.end, start: clock(s.start),
      dur: Math.round(dur * 10) / 10, boss: boss ? s.npcNames.get(boss) : null,
      debuffs: !boss ? {} : BOSS_ACTIVE[s.npcNames.get(boss)] ? (s.actAt.has(boss) ? uptime(s.debuffs, boss, s.actAt.get(boss), Math.min(s.end, npcLast.get(boss) ?? s.end)) : {}) : uptime(s.debuffs, boss, s.start, Math.min(s.end, npcLast.get(boss) ?? s.end)),
      actDur: boss && BOSS_ACTIVE[s.npcNames.get(boss)] ? (s.actAt.has(boss) ? Math.round((Math.min(s.end, npcLast.get(boss) ?? s.end) - s.actAt.get(boss)) * 10) / 10 : 0) : null,
      // while the boss is shielded its debuffs do not matter: that time is left out of the uptimes
      ...(() => { const sw = boss && s.npcNames.get(boss) === s.name ? shieldWaste(s) : null; if (!sw) return {}; const end = Math.min(s.end, npcLast.get(boss) ?? s.end), win = []; let a = s.start;
        for (const [b, c] of sw.iv) { if (b > a) win.push([a, Math.min(b, end)]); a = Math.max(a, c); } if (a < end) win.push([a, end]);
        return { shield: sw, debuffs: uptimeW(s.debuffs, new Map([[boss, win]]), s.start), actDur: Math.round(10 * win.reduce((x, [c, d]) => x + d - c, 0)) / 10 }; })(),
      ...(BOSS_GROUP[s.name] ? (() => { const wins = new Map(); for (const [g, ts] of s.pres) { const w = presence(ts, s.end); if (w.length) wins.set(g, w); }
        const act = [...wins.values()].reduce((a, w) => a + w.reduce((x, [c, d]) => x + d - c, 0), 0);
        const sum = (m) => [...m.values()].reduce((a, w) => a + w.reduce((x, [c, d]) => x + d - c, 0), 0); const tw = new Map(); for (const [g, ts] of s.tankSw) { const w = presence(ts, s.end).map(([a, b]) => [Math.max(a - 2, s.start), b]); if (w.length) tw.set(g, w); }
        return { tankTime: sum(tw), debuffs: wins.size ? uptimeW(s.debuffs, wins, s.start, tw) : {}, actDur: Math.round(act * 10) / 10, boss: s.name }; })() : {}),
      ...(COUNCIL[s.name] ? (() => { const parts = councilParts(s); return parts.length ? { parts, debuffs: councilBest(parts), boss: s.name } : {}; })() : {}),
      deaths: s.deaths, rows, cc: s.cc.filter(x => players.has(x[0])), kicks: s.kicks, kickCasts: s.kickCasts, mana: s.mana, active: s.active, manaEv: s.manaEv, npcHp: s.npcHp, gear: s.gear, tk: s.tk, tkev: s.tkev, diedAt: s.diedAt, ff: s.ff, avHits: s.avHits, tal: s.tal, auraEv: s.auraEv, castsAll: s.casts, dd: s.dd, ddT: s.ddT, ddTl: s.ddTl, mt: s.mt, tsev: s.tsev, taunts: s.taunts, npcs: s.npcs });
  }
  // specs
  for (const [g, v] of players) {
    const sig = SPEC_SIG[v.cls] || {}; const sc = specCount.get(g) || new Map(); v.specscores = {};
    for (const [spec, spells] of Object.entries(sig)) v.specscores[spec] = spells.filter(x => (sc.get(x) || 0) >= 3).length * 1000 + spells.reduce((a, x) => a + (sc.get(x) || 0), 0);
  }
  return pulls;
}

function emitTk(out, pull, agg) {
  for (const [kk, per] of agg) { if (per.size < 2) continue; const [ability, source] = kk.split('|');
    for (const [tank, [a, h, d]] of per) out.push({ pull, ability, source, tank, attempts: a, hits: h, dmg: d, peratt: a ? Math.round(d / a) : 0, perhit: h ? Math.round(d / h) : 0, avoid: a ? Math.round(100 * (a - h) / a) : 0 }); }
}
// One row per enemy that a tank opened on: what he pressed, what did not land, his threat against the closest player and whom the enemy hit instead.
function openers(A, p, nm, tanks) {
  const ev = p.op; if (!ev.length || !tanks.size) return [];
  const tmap = (A.CONS && A.CONS.talents && A.CONS.talents.n) || {}, r1 = (x) => Math.round(x * 10) / 10;
  const talOf = (g) => { const k = p.tal && p.tal.get(g), m = {}; if (k) for (const x of k.matchAll(/\((\d+),\d+,(\d+)\)/g)) { const n = tmap[x[1]]; if (n) m[n[6]] = +x[2] / n[4]; } return m; };
  const tal = new Map(), T = (g) => { let x = tal.get(g); if (!x) tal.set(g, x = talOf(g)); return x; };
  const cls = (g) => (A.players.get(g) || {}).cls;
  // stance / form / Righteous Fury at that moment
  const aura = (g, t) => { const s = new Set((p.opAuras.get(g) || []).map(String)); for (const [at, id, on] of (p.auraEv.get(g) || [])) if (at - p.startT <= t) { if (on) s.add(String(id)); else s.delete(String(id)); } return s; };
  const mod = (g, t, school) => { const c = cls(g), a = aura(g, t), tk = tanks.has(nm(g)), tl = T(g); let m = 1;
    if (c === 'WARRIOR') { const def = a.has('71') || (tk && !a.has('2457') && !a.has('2458')); m *= def ? 1.8 * (1 + 0.15 * (tl.Defiance || 0)) : 0.8; }
    else if (c === 'ROGUE') m *= 0.71;
    else if (c === 'DRUID') { if (a.has('5487') || a.has('9634') || (tk && !a.has('768'))) m *= 2.15; else if (a.has('768')) m *= 0.71; }
    else if (c === 'PALADIN') { if (tk || a.has('25780')) /* the game does not list Righteous Fury at the pull: a tank has it on */ m *= 1.8 * (school & 2 ? 1.9 : 1); if (tl['Two-Handed Weapon Specialization'] && !tk) m *= 1 - 0.2 * tl['Two-Handed Weapon Specialization']; }
    for (const n in tl) if (THR_TAL[n] && (school & THR_TAL[n][1])) m *= 1 + THR_TAL[n][0] / 100 * tl[n];
    return m; };
  // threat per enemy and player over time
  const thr = new Map(), acts = new Map(), sw = new Map(), name = new Map(), melee = new Set(), ap = new Map(), rage = new Map(), open = [];
  const add = (mob, g, t, v) => { let m = thr.get(mob); if (!m) thr.set(mob, m = []); m.push([t, g, v]); };
  for (const [t, e, q] of ev) {
    const src = q[1], dst = q[5];
    if (!isP(src)) { name.set(src, q[2]); listOf(sw, src).push([t, dst]); continue; }
    if (dst && dst !== '0000000000000000') name.set(dst, q[6]);
    const g = src, me = nm(g), tk = tanks.has(me), sid = +q[9], sp = q[10];
    if (e === 'SPELL_CAST_SUCCESS') {
      if (+q[16] > 0) ap.set(g, +q[16]);
      const rg = q[22] === '1' ? +q[23] / 10 : null;
      let row = null; if (tk) { row = { t, sp, res: '', dmg: 0, thr: 0, rage: rg, dst }; listOf(acts, g).push(row); open.push([g, row]); }
      const c = THR_CAST[sid]; if (c && !isP(dst)) { const v = (c[0] + c[1] * (ap.get(g) || 0)) * (c[0] > 0 ? mod(g, t, 1) : 1); add(dst, g, t, v); if (row) row.thr += v; }
      if (tk && OP_TAUNT.has(sp)) { add(dst, g, t, 'taunt'); }
    } else if (e === 'SPELL_MISSED' || e === 'SWING_MISSED' || e === 'RANGE_MISSED') {
      const kind = e === 'SWING_MISSED' ? q[9] : q[12], sn = e === 'SWING_MISSED' ? 'Melee' : sp; if (e !== 'SWING_MISSED' && OP_PASSIVE.test(sn)) continue;
      if (kind === 'ABSORB') continue;
      const c = e !== 'SWING_MISSED' && THR_CAST[sid], m = thr.get(dst);
      if (m && (c || OP_TAUNT.has(sn))) { for (let i = m.length - 1; i >= 0 && t - m[i][0] < 1; i--) if (m[i][1] === g && (c ? typeof m[i][2] === 'number' : m[i][2] === 'taunt')) { m.splice(i, 1); break; } }
      if (tk) { const l = acts.get(g) || [], a = e !== 'SWING_MISSED' && [...l].reverse().find(x => x.sp === sn && t - x.t < 2 && !x.res); if (sn === 'Consecration') continue; if (a) { a.res = kind; a.rdst = dst; if (c) a.thr = 0; } else listOf(acts, g).push({ t, sp: sn, res: kind, dmg: 0, thr: 0, rage: null, dst, rdst: dst, auto: sn === 'Melee', bg: sn !== 'Melee' }); }
    } else if (e === 'SPELL_DAMAGE' || e === 'SWING_DAMAGE' || e === 'RANGE_DAMAGE' || e === 'SPELL_PERIODIC_DAMAGE') {
      const s = e === 'SWING_DAMAGE', amt = +q[s ? 28 : 31] || 0, sn = s ? 'Melee' : sp, sch = s ? 1 : (parseInt(q[11], 16) || 1);
      if (s) melee.add(g);
      const v = (amt * (THR_MUL[sn] ?? 1) + (e === 'SPELL_DAMAGE' && THR_FLAT[sid] || 0)) * mod(g, t, sch); add(dst, g, t, v);
      if (tk) { const l = acts.get(g) || [], a = !s && e === 'SPELL_DAMAGE' && [...l].reverse().find(x => x.sp === sn && t - x.t < 2); if (a) { a.dmg += amt; a.thr += v; } else listOf(acts, g).push({ t, sp: sn, res: '', dmg: amt, thr: v, rage: null, dst, auto: s, bg: !s }); }
    }
  }
  const out = [], enc = p.label.replace(/ #\d+.*$/, ''), names = BOSS_GROUP[enc] || COUNCIL[enc] || [enc];
  const first = new Map(); for (const [mob, l] of thr) first.set(mob, Math.min(...l.map(x => x[0]), ...(sw.get(mob) || []).map(x => x[0]), ...p.touch.filter(x => x[3] === mob).slice(0, 1).map(x => x[0] - p.startT)));
  const isBoss = (mob) => { const n = name.get(mob) || ''; return !!n && (names.includes(n) || n === p.boss || enc.includes(n)); };
  // the boss is not there from the start (Old Gloomlurker): the enemy the tank opens on instead is shown too
  let extra = null; if (![...first].some(([m, t]) => isBoss(m) && t < 3)) extra = ([...first].filter(([m, t]) => !isBoss(m) && t < 3 && (sw.get(m) || []).filter(x => tanks.has(nm(x[1]))).length >= 3).sort((a, b) => a[1] - b[1])[0] || [])[0];
  for (const [mob, l] of thr) {
    const n = name.get(mob) || '', swings = sw.get(mob) || [], who = new Map(); for (const [t, d] of swings) if (tanks.has(nm(d)) && t - first.get(mob) <= 8) inc(who, d);
    if (mob !== extra && (!isBoss(mob) || (names.length > 1 && !who.size))) continue;
    const t0 = first.get(mob); if (t0 > 15) continue; // joins the fight later
    // the tank of this enemy: who took most of its swings, else who has the most threat on it
    const sum = new Map(); for (const [, g, v] of l) if (typeof v === 'number') inc(sum, g, v);
    const tk = [...sum].filter(([g]) => tanks.has(nm(g))).sort((a, b) => ((who.get(b[0]) || 0) - (who.get(a[0]) || 0)) || b[1] - a[1])[0]; if (!tk || tk[1] < 500) continue;
    const T0 = tk[0], cur = new Map(), line = []; let worst = null, k = 0; l.sort((a, b) => a[0] - b[0]);
    for (let s = 1; s <= OPENER; s++) {
      for (; k < l.length && l[k][0] - t0 <= s; k++) { const [, g, v] = l[k]; if (v === 'taunt') cur.set(g, Math.max(0, ...cur.values())); else cur.set(g, Math.max(0, (cur.get(g) || 0) + v)); }
      const mine = cur.get(T0) || 0; let top = null; for (const [g, v] of cur) { if (tanks.has(nm(g)) || !nm(g)) continue; const lim = melee.has(g) ? 1.1 : 1.3; if (!top || v / lim > top[1] / top[2]) top = [nm(g), v, lim]; }
      line.push([Math.round(mine), top ? top[0] : '', top ? Math.round(top[1]) : 0, top ? top[2] : 0]);
    }
    const al = (acts.get(T0) || []).sort((a, b) => a.t - b.t);
    out.push({ pull: String(p.id), tank: nm(T0), mob: n, t0: r1(t0), line,
      acts: al.filter(a => !a.bg && (a.t >= 0 || a.dst === mob) && a.t - t0 > -2 && a.t - t0 <= OPENER).map(a => [r1(a.t - t0), a.sp, a.res && a.rdst === mob ? a.res : '', Math.round(a.dmg), Math.round(a.thr), a.rage == null ? null : Math.round(a.rage), a.dst === mob || !a.dst || a.dst === '0000000000000000' ? '' : (nm(a.dst) || name.get(a.dst) || '')]),
      sw: swings.filter(([t]) => t - t0 <= OPENER).map(([t, d]) => [r1(t - t0), nm(d) || '', tanks.has(nm(d)) ? 1 : 0]) });
  }
  return out;
}
function rowsOut(A, pulls) {
  const { players, castDur, castTimes } = A; const P = players; const nm = (g) => P.get(g).name;
  const out = { buffs: [], pulls: [], perf: [], deaths: [], deathhits: [], taken: [], avhits: [], dd: [], casts: [], tank: [], debuffs: [], events: [], cc: [], flags: [] };
  const NIGHT = 'night';
  // lowest boss HP of a wipe: the encounter's boss(es) by name (several bosses: average), else the enemy with the most HP
  const bossLow = (p) => { if (p.kind !== 'boss' || p.kill || !p.npcHp || !p.npcHp.size) return null; const enc = p.label.replace(/ #\d+.*$/, ''), names = BOSS_GROUP[enc] || COUNCIL[enc] || [enc];
    const ok = [...p.npcHp.values()].filter(o => o.max < 2147483647); if (!ok.length) return null; let l = ok.filter(o => names.includes(o.n)); if (!l.length) l = [ok.sort((a, b) => b.max - a.max)[0]];
    const by = new Map(); for (const o of l) by.set(o.n, Math.min(by.get(o.n) ?? 1, o.min)); const v = [...by.values()], r = 100 * v.reduce((a, x) => a + x, 0) / v.length; return r < 10 ? Math.round(r * 10) / 10 : Math.round(r); };
  const dbRow = (n, v) => ({ debuff: n, up: v.up, full: v.full ?? null, first: v.first, five: v.five ?? null, ...(v.on ? { on: v.on } : {}),
    by: Object.entries(v.by || {}).filter(([g]) => P.has(g)).map(([g, c]) => [nm(g), c]).sort((a, b) => b[1] - a[1]) });
  for (const p of pulls) { const lo = bossLow(p); out.pulls.push({ pull: String(p.id), label: p.label + (p.kind === 'trash' ? '' : (p.kill ? ' – Kill' : ' – Wipe' + (lo != null ? ` (${String(lo).replace('.', ',')} %)` : ''))), bossHp: lo, kind: p.kind, kill: p.kill,
    start: p.start, dur: p.dur, boss: p.boss || '', deaths: p.deaths.length, zone: p.zone, act: p.actDur ?? null, grp: !!BOSS_GROUP[p.boss], tt: p.tankTime != null ? Math.round(p.tankTime) : null, npcs: p.npcs ? [...p.npcs] : [],
    ...(p.shield ? { shield: p.shield.iv.map(([a, b]) => [Math.round(10 * (a - p.startT)) / 10, Math.round(10 * (b - p.startT)) / 10]) } : {}),
    ...(p.parts ? { parts: p.parts.map(x => ({ boss: x.boss, share: x.share, focus: x.focus, debuffs: Object.entries(x.debuffs).map(([n, v]) => dbRow(n, v)) })) } : {}) }); }
  const bossPulls = pulls.filter(p => p.kind === 'boss');
  out.pulls.unshift({ pull: NIGHT, label: 'Ganzer Abend – alle Boss-Pulls', kind: 'night', kill: null, start: pulls[0] ? pulls[0].start : '',
    dur: Math.round(bossPulls.reduce((a, p) => a + p.dur, 0) * 10) / 10, boss: '', deaths: bossPulls.reduce((a, p) => a + p.deaths.length, 0) });
  const role = (p, r, g) => { if (p.addTanks && p.addTanks.has(g)) return 'Tank'; let tot = 0; for (const x of p.rows.values()) for (const v of Object.values(x.melee)) tot += v; const mine = Object.values(r.melee).reduce((a, b) => a + b, 0);
    if (tot && mine / tot > 0.25 && mine > 20) return 'Tank'; if (r.heal > r.dmg) return 'Healer'; return 'DPS'; };
  const agg = new Map(), roles = new Map(), rolesB = new Map(); // rolesB: boss pulls only, they decide the role of the whole raid
  out.addTank = [];
  const AG = (g) => { let a = agg.get(g); if (!a) { a = { n: {}, c: { flask: new Map(), elixir: new Map(), food: new Map(), scroll: new Map(), world: new Map(), alcohol: new Map(), weapon: new Map(), taken: new Map() }, src: new Map(), boss: new Map() }; agg.set(g, a); } return a; };
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  for (const p of pulls) {
    const pid = String(p.id), dur = p.dur; const dead = new Map(); for (const d of p.deaths) inc(dead, d.p);
    for (const [g, r] of p.rows) {
      const rl = role(p, r, g); const rc = roles.get(g) || new Map(); inc(rc, rl); roles.set(g, rc);
      if (p.kind === 'boss') { const rb = rolesB.get(g) || new Map(); inc(rb, rl); rolesB.set(g, rb); if (p.addTanks && p.addTanks.has(g)) out.addTank.push({ pull: pid, player: nm(g) }); }
      const c = r.cons, el = c.elixir || [];
      const row = { pull: pid, player: nm(g), cls: P.get(g).cls || '?', spec: '', role: rl, dmg: r.dmg, dps: Math.round(r.dmg / dur), heal: r.heal, hps: Math.round(r.heal / dur),
        taken: r.taken, act: r.act, deaths: dead.get(g) || 0, flask: (c.flask || []).join(', '), elixirs: el.join(', '), food: (c.food || []).join(', '),
        alcohol: (c.alcohol || []).join(', '), scroll: (c.scroll || []).join(', '), world: (c.world || []).join(', '), weapon: r.wb || '',
        pots: r.pots.length, engi: r.engi.length, cds: r.cds.length, int: r.int, disp: r.disp, cc: 0, buffs: p.kind === 'boss' ? r.buffs.join('|') : '', ...(p.kind === 'boss' ? { bup: rnd2(r.bup), cup: rnd2(r.cup), alive: Math.round(r.aliveS) } : {}) };
      for (const k of ['flask', 'elixirs', 'food', 'alcohol', 'weapon']) row[{ flask: 'flaskpct', elixirs: 'elixpct', food: 'foodpct', alcohol: 'alcpct', weapon: 'wbpct' }[k]] = row[k] ? 100 : 0;
      out.perf.push(row);
      for (const [tt, sp0] of r.pots) { const sp = PRETTY[sp0] || sp0; out.events.push({ pull: pid, player: nm(g), kind: RUNE_HS.has(sp) ? 'Rune' : OTHER_POT.has(sp) ? 'Other' : 'Potion', spell: sp, t: tt }); }
      for (const [tt, sp] of r.engi) out.events.push({ pull: pid, player: nm(g), kind: 'Engineering', spell: sp, t: tt });
      for (const [tt, sp] of r.cds) { if (DROP.has(sp)) continue; out.events.push({ pull: pid, player: nm(g), kind: A.trinkets.has(sp) ? 'Trinket' : RACIALS.has(sp) ? 'Racial' : 'Cooldown', spell: sp, t: tt }); }
      // casts per ability on boss pulls (casts per minute vs. the best log of the spec, from Warcraft Logs)
      if (p.kind === 'boss' && A.pdbIv) { const u = []; for (const [k, iv] of A.pdbIv) { if (!k.startsWith(g + '|')) continue; let sum = 0; for (const [a, b] of iv) sum += Math.max(0, Math.min(b, p.endT) - Math.max(a, p.startT)); if (sum >= 1) u.push([k.slice(g.length + 1), Math.round(sum)]); }
        if (u.length) (out.up = out.up || []).push({ pull: pid, player: nm(g), u }); }
      if (p.kind !== 'boss' && p.castsAll) { const n = (p.castsAll.get(g) || []).filter(x => x[1] === 'Sunder Armor').length; if (n) (out.sunderTrash = out.sunderTrash || []).push({ pull: pid, player: nm(g), n }); out.sunderTrash = out.sunderTrash || []; }
      if (p.kind === 'boss' && p.castsAll && p.castsAll.get(g)) { const cm = new Map(); for (const [, sp] of p.castsAll.get(g)) cm.set(sp, (cm.get(sp) || 0) + 1); out.casts.push({ pull: pid, player: nm(g), c: [...cm] }); }
      { const w = p.shield && p.shield.rows.get(g); if (w) (out.waste = out.waste || []).push({ pull: pid, player: nm(g), w: Math.round(w.w), s: Math.round(w.s), a: Math.round(w.a), ab: [...w.ab].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, v]) => [n, Math.round(v)]) }); }
      if (p.dd && p.dd.get(g)) { const tgm = p.ddT.get(g) || new Map(), tl = p.ddTl && p.ddTl.get(g);
        out.dd.push({ pull: pid, player: nm(g), ab: [...p.dd.get(g)].map(([k, v]) => [k, ...v]), tg: [...tgm].sort((a, b) => b[1] - a[1]), ...(tl ? { tl: Array.from(tl, x => x || 0) } : {}), ...(p.mt && p.mt.get(g) ? { mt: p.mt.get(g) } : {}) }); }
      for (const [ab, l] of (p.avHits && p.avHits.get(g)) || []) out.avhits.push({ pull: pid, player: nm(g), ability: ab, hits: l });
      for (const [ab, v] of r.ab) out.taken.push({ pull: pid, player: nm(g), ability: ab, amount: v, prim: r.prim[ab] || 0, source: r.absrc[ab] || '', boss: p.kind === 'boss' ? p.name : 'Trash' });
      const m = r.melee;
      if (rl === 'Tank' || Object.values(m).reduce((a, b) => a + b, 0) > 30) {
        const swings = Object.entries(m).filter(([k]) => k !== 'block' && k !== 'crush').reduce((a, [, v]) => a + v, 0);
        const av = (m.dodge || 0) + (m.parry || 0) + (m.miss || 0);
        out.tank.push({ pull: pid, player: nm(g), role: rl, swings, hits: m.hit || 0, dodge: m.dodge || 0, parry: m.parry || 0, miss: m.miss || 0, block: m.block || 0, crush: m.crush || 0,
          avoid: swings ? Math.round(100 * av / swings) : 0, mitig: swings ? Math.round(100 * (av + (m.block || 0)) / swings) : 0, melee: r.mtaken, blocked: r.blocked, taken: r.taken });
      }
      if (p.kind === 'boss') {
        const a = AG(g), n = a.n;
        add(n, 'dmg', r.dmg); add(n, 'heal', r.heal); add(n, 'taken', r.taken); add(n, 'dur', dur); add(n, 'actw', r.act * r.alive); add(n, 'alive', r.alive);
        add(n, 'deaths', dead.get(g) || 0); add(n, 'pulls', 1); add(n, 'pots', r.pots.length); add(n, 'engi', r.engi.length); add(n, 'cds', r.cds.length);
        add(n, 'int', r.int); add(n, 'disp', r.disp); add(n, 'flask', c.flask ? 1 : 0); add(n, 'food', c.food ? 1 : 0); add(n, 'wb', r.wb ? 1 : 0);
        add(n, 'elix', el.length ? 1 : 0); add(n, 'alc', c.alcohol ? 1 : 0);
        for (const k of ['flask', 'food', 'scroll', 'world', 'alcohol']) for (const x of c[k] || []) inc(a.c[k], x);
        for (const x of el) inc(a.c.elixir, x); if (r.wb) inc(a.c.weapon, r.wb);
        for (const [ab, v] of r.ab) { inc(a.c.taken, ab, v); if (r.prim[ab]) inc(a.c.prim || (a.c.prim = new Map()), ab, r.prim[ab]); if (!a.src.has(ab)) a.src.set(ab, r.absrc[ab] || ''); if (!a.boss.has(ab)) a.boss.set(ab, p.name); }
      }
    }
    for (const [di, d] of p.deaths.entries()) {
      const last = d.last[d.last.length - 1]; const byab = new Map(); for (const x of d.last) inc(byab, x[1], x[2]);
      const tot10 = [...byab.values()].reduce((a, b) => a + b, 0);
      for (const x of d.heals || []) (out.deathheals = out.deathheals || []).push({ pull: pid, player: nm(d.p), death: d.t, dt: Math.round((x[0] - d.t) * 10) / 10, spell: x[1], amount: Math.round(x[2]), healer: x[3] });
      for (const x of d.casts || []) (out.deathcasts = out.deathcasts || []).push({ pull: pid, player: nm(d.p), death: d.t, dt: Math.round((x[0] - d.t) * 10) / 10, spell: x[1] });
      for (const x of d.last) out.deathhits.push({ pull: pid, player: nm(d.p), death: d.t, dt: Math.round((x[0] - d.t) * 10) / 10, ability: x[1], source: x[3] === 'nil' ? '' : x[3], amount: x[2], hp: x[4], ...(x[5] ? { prim: 1 } : {}) });
      out.deaths.push({ pull: pid, player: nm(d.p), t: d.t, killer: last ? last[1] : 'unknown', hit: last ? last[2] : 0, source: last && last[3] !== 'nil' ? last[3] : '', ...(last && last[5] ? { prim: 1 } : {}),
        dmg10: tot10, pct: Math.round(100 * d.t / p.dur), kill: p.kill, order: di + 1,
        top10: tot10 ? [...byab].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => k + ' ' + Math.round(100 * v / tot10) + '%').join(', ') : '' });
    }
    for (const [n, v] of Object.entries(p.debuffs)) out.debuffs.push({ pull: pid, ...dbRow(n, v) });
    // late kicks: other interrupts on the same target after a successful one, while the interrupted cast would still have been running
    // cast time from data/casttimes.json (Wowhead Forever), else from finished casts in this log, else 1 s
    // rowsOut runs once per selection (night, kills, wipes, trash) on the same pulls: start the late list fresh each time
    for (const k of p.kicks || []) k.tup[6] = [];
    for (const k of p.kicks || []) { const d = castDur.get(k.spell), med = castTimes[k.id] > 0 ? castTimes[k.id] : d && d.length ? d.slice().sort((a, b) => a - b)[d.length >> 1] : null;
      const end = k.start != null && med != null ? k.start + med : k.t + 1;
      const hits = new Set((p.kicks || []).filter(o => o !== k && o.dst === k.dst).map(o => o.who + '|' + Math.round(o.t * 2)));
      for (const c of p.kickCasts || []) if (c[3] === k.dst && c[1] !== k.who && c[0] >= k.t - 0.05 && c[0] <= end && !hits.has(c[1] + '|' + Math.round(c[0] * 2)) && P.has(c[1]))
        k.tup[6].push([nm(c[1]), c[2], Math.round((c[0] - k.t) * 10) / 10]); }
    for (const [g, kind, sp, tgt, what, tt, late] of p.cc) out.cc.push({ pull: pid, player: nm(g), kind, spell: sp, target: tgt, interrupted: what, t: tt, ...(late && late.length ? { late } : {}) });
  }
  // night rows
  for (const [g, a] of agg) {
    const n = a.n; const rc = [...(rolesB.get(g) || roles.get(g))].sort((x, y) => y[1] - x[1])[0][0];
    const top = (k) => [...a.c[k]].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([x, c]) => c < n.pulls ? `${x} (${c})` : x).join(', ');
    out.perf.push({ pull: NIGHT, player: nm(g), cls: P.get(g).cls || '?', spec: '', role: rc, dmg: n.dmg, dps: Math.round(n.dmg / n.dur), heal: n.heal, hps: Math.round(n.heal / n.dur),
      taken: n.taken, act: n.alive ? Math.round(n.actw / n.alive) : 0, deaths: n.deaths, flask: top('flask'), elixirs: top('elixir'), food: top('food'), alcohol: top('alcohol'),
      scroll: top('scroll'), world: top('world'), weapon: top('weapon'), pots: n.pots, engi: n.engi, cds: n.cds, int: n.int, disp: n.disp, cc: 0,
      flaskpct: Math.round(100 * n.flask / n.pulls), foodpct: Math.round(100 * n.food / n.pulls), wbpct: Math.round(100 * n.wb / n.pulls),
      elixpct: Math.round(100 * n.elix / n.pulls), alcpct: Math.round(100 * n.alc / n.pulls), npulls: n.pulls });
    for (const [ab, v] of [...a.c.taken].sort((x, y) => y[1] - x[1]).slice(0, 25)) out.taken.push({ pull: NIGHT, player: nm(g), ability: ab, amount: v, prim: Math.round((a.c.prim && a.c.prim.get(ab)) || 0), source: a.src.get(ab) || '', boss: a.boss.get(ab) || '' });
  }
  // specs from night role
  const specOf = new Map();
  for (const r of out.perf) if (r.pull === NIGHT) {
    const g = [...P].find(([, v]) => v.name === r.player)[0]; const sc = P.get(g).specscores || {}; const specs = Object.keys(sc);
    const ok = (s) => (HEAL_SPECS.has(s) === (r.role === 'Healer')) && (r.role !== 'Tank' || TANK_SPECS.has(s));
    const cand = specs.filter(ok).length ? specs.filter(ok) : specs; specOf.set(r.player, cand.sort((x, y) => sc[y] - sc[x])[0] || '');
  }
  // paladins: Holy Shock is a talent, so a damage paladin who casts it is the Holy Shock ("Shockadin") build, not Retribution.
  // (COMBATANT_INFO lists the talents only as node ids without names or tree, so the casts are the reliable sign.)
  for (const r of out.perf) if (r.pull === NIGHT && r.cls === 'PALADIN' && r.role === 'DPS') { const g = [...P].find(([, v]) => v.name === r.player)[0], sc = A.specCount.get(g);
    // talent node 105323 is Holy Shock (spell 1311606, from the game's TraitNode tables on wago.tools)
    const tl = A.talents && A.talents.get(g), hasHS = tl && tl.some(([id]) => id === 105323);
    if (hasHS || (sc && (sc.get('Holy Shock') || 0) >= 3)) specOf.set(r.player, 'Holy Shock'); }
  // talent points per tree (left / middle / right as in the talent window), from the node positions in data/talents.json
  const tmap = (A.CONS && A.CONS.talents && A.CONS.talents.n) || null;
  const split = (list) => { const t = [0, 0, 0]; for (const [id, rk] of list) { const x = tmap[id]; if (x) t[x[1]] += rk; } return t[0] + t[1] + t[2] ? t.join('/') : ''; };
  const parseT = (k) => [...k.matchAll(/\((\d+),\d+,(\d+)\)/g)].map(x => [+x[1], +x[2]]);
  // every talent set a player used (dual spec), most used first; boss-pull rows carry the set of that pull
  out.talents = {};
  if (tmap) { for (const [g, m] of A.talSeen || []) { if (!P.has(g)) continue; const sets = [...m].sort((a, b) => b[1].n - a[1].n);
      out.talents[nm(g)] = sets.map(([k, o]) => ({ k, t: split(o.list), nodes: o.list, pulls: pulls.filter(p => p.tal && p.tal.get(g) === k).map(p => String(p.id)) })); }
    for (const r of out.perf) { const sets = out.talents[r.player]; if (!sets || !sets.length) continue;
      if (r.pull === NIGHT) { r.tal = sets[0].t; if (sets.length > 1) r.talN = sets.length; }
      else { const i = sets.findIndex(x => x.pulls.includes(r.pull)); if (i >= 0) { r.tal = sets[i].t; r.talI = i; } } }
    for (const v of Object.values(out.talents)) for (const x of v) delete x.k; }
  // the spec is the tree with the most points (casts only when the log has no talents for the player); Holy Shock paladins stay as found above
  if (tmap) for (const r of out.perf) if (r.pull === NIGHT && r.tal && TREE_SPECS[r.cls] && specOf.get(r.player) !== 'Holy Shock') { const t = r.tal.split('/').map(Number), i = t.indexOf(Math.max(...t)); specOf.set(r.player, TREE_SPECS[r.cls][i]); }
  for (const r of out.perf) r.spec = specOf.get(r.player) || '';
  // cc counts
  const ccn = new Map(); const bossIds = new Set(bossPulls.map(p => String(p.id)));
  for (const c of out.cc) { inc(ccn, c.pull + '|' + c.player); if (bossIds.has(c.pull)) inc(ccn, NIGHT + '|' + c.player); }
  for (const r of out.perf) r.cc = ccn.get(r.pull + '|' + r.player) || 0;
  // night debuffs and tanks
  const durs = new Map(pulls.map(p => [String(p.id), p.actDur ?? p.dur])); const bt = bossPulls.reduce((a, p) => a + (p.actDur ?? p.dur), 0) || 1;
  const acc = new Map();
  const tdur = new Map(pulls.map(p => [String(p.id), p.tankTime ?? p.actDur ?? p.dur])), btT = bossPulls.reduce((a, p) => a + (p.tankTime ?? p.actDur ?? p.dur), 0) || 1;
  for (const r of out.debuffs) if (bossIds.has(r.pull)) { const a = acc.get(r.debuff) || [0, 0, {}]; a[0] += r.up * (TANK_ONLY.has(r.debuff) ? tdur : durs).get(r.pull); a[1] += (r.full || 0) * durs.get(r.pull); for (const [pl, c] of r.by || []) a[2][pl] = (a[2][pl] || 0) + c; acc.set(r.debuff, a); }
  for (const [n, a] of acc) out.debuffs.push({ pull: NIGHT, debuff: n, up: Math.round(a[0] / (TANK_ONLY.has(n) ? btT : bt)), full: SUNDER.has(n) ? Math.round(a[1] / bt) : null, first: null, by: Object.entries(a[2]).sort((x, y) => y[1] - x[1]) });
  // per boss pull and player: idle gaps of at least 2.5 s (activity timeline) and mana in % every 5 s
  out.timeline = []; out.manaSeries = [];
  { const raidN = new Set(out.perf.filter(r => r.pull === NIGHT).map(r => r.player)), died = A.diedAt || new Map();
    for (const bp of bossPulls) { if (bp.dur < 20) continue; const a = bp.startT, b = bp.endT;
      for (const [g, list] of bp.active || []) { if (!P.has(g) || !raidN.has(nm(g))) continue;
        const d = (died.get(g) || []).find(x => x >= a && x <= b), end = d ?? b;
        const iv = list.map(x => Array.isArray(x) ? x : [x, 1.5]).filter(([x]) => x >= a - 2 && x <= end).map(([x, l]) => [x, Math.min(x + l, end)]).sort((m, n) => m[0] - n[0]);
        const gaps = []; let last = a; for (const [x, y] of iv) { if (x - last >= 2.5) gaps.push([Math.round((last - a) * 10) / 10, Math.round((x - a) * 10) / 10]); last = Math.max(last, y); }
        if (end - last >= 2.5) gaps.push([Math.round((last - a) * 10) / 10, Math.round((end - a) * 10) / 10]);
        out.timeline.push({ pull: String(bp.id), player: nm(g), gaps, dead: d != null ? Math.round((d - a) * 10) / 10 : null, dur: Math.round((b - a) * 10) / 10 }); }
      for (const [g, sm] of bp.mana || []) { if (!P.has(g) || !raidN.has(nm(g))) continue; const l = sm.filter(x => x[0] >= a - 1 && x[0] <= b).sort((m, n) => m[0] - n[0]); if (l.length < 3) continue;
        const d = (died.get(g) || []).find(x => x >= a && x <= b), v = []; let i = 0, cur = l[0][1];
        for (let t = a; t <= b + 0.01; t += 5) { if (d != null && t > d) { v.push(null); continue; } while (i < l.length && l[i][0] <= t) cur = l[i++][1]; v.push(cur); }
        const marks = (bp.manaEv || []).filter(x => x[1] === g).map(x => [Math.round((x[0] - a) * 10) / 10, x[2], x[3] && P.has(x[3]) ? nm(x[3]) : '']);
        out.manaSeries.push({ pull: String(bp.id), player: nm(g), v, marks }); } } }
  // raid buffs: uptime on the players who got the buff in that pull (Thorns: on the tanks), until the player's death; Windfury Totem: 5 min per cast while its shaman lives
  { // one interval list per player and group: union of the auras of that group (Mark and Gift of the Wild together)
    const BI = new Map(); for (const [k, iv] of A.buffIv || []) { const [g, grp] = k.split('|'); const l = listOf(BI, g + '|' + grp); for (const x of iv) l.push(x.slice()); }
    for (const [k, l] of BI) { l.sort((m, n) => m[0] - n[0]); const u = []; for (const [x, y] of l) { if (u.length && x <= u[u.length - 1][1]) u[u.length - 1][1] = Math.max(u[u.length - 1][1], y); else u.push([x, y]); } BI.set(k, u); }
    const raidN = new Set(out.perf.filter(r => r.pull === NIGHT).map(r => r.player));
    const died = A.diedAt || new Map(), byN = new Map(), acc = new Map();
    const firstDeath = (g, a, b) => { const l = (died.get(g) || []).filter(x => x >= a && x <= b); return l.length ? Math.min(...l) : b; };
    const tanks = new Map(); for (const r of out.perf) if (r.role === 'Tank') listOf(tanks, String(r.pull)).push(r.player);
    for (const bp of bossPulls) { if (bp.dur < 20) continue; const a = bp.startT, b = bp.endT;
      const res = new Map();
      for (const [k, iv] of BI) { const [g, grp] = k.split('|'); if (!P.has(g) || !raidN.has(nm(g))) continue;
        if (grp === 'Thorns' && !(tanks.get(String(bp.id)) || []).includes(nm(g))) continue;
        const end = firstDeath(g, a, b), on = overlap(iv, [[a, end]]); if (on <= 0 && grp !== 'Thorns') continue;
        const r = res.get(grp) || [0, 0]; r[0] += on; r[1] += end - a; res.set(grp, r); }
      // tanks without any Thorns still count as eligible
      if (BI.size) for (const tn of tanks.get(String(bp.id)) || []) { const g = [...P].find(([, v]) => v.name === tn); if (!g) continue; const k = g[0] + '|Thorns';
        if (!BI.has(k) && [...BI.keys()].some(x => x.endsWith('|Thorns'))) { const r = res.get('Thorns') || [0, 0]; r[1] += firstDeath(g[0], a, b) - a; res.set('Thorns', r); } }
      if (A.wfCasts && A.wfCasts.length) { const iv = A.wfCasts.map(([t, g]) => [t, Math.min(t + 300, ...(died.get(g) || []).filter(x => x > t))]);
        // union of totem windows
        const u = []; for (const [x, y] of iv.sort((m, n) => m[0] - n[0])) { if (u.length && x <= u[u.length - 1][1]) u[u.length - 1][1] = Math.max(u[u.length - 1][1], y); else u.push([x, y]); }
        res.set('Windfury Totem', [overlap(u, [[a, b]]), b - a]); }
      for (const [grp, [on, tot]] of res) { if (tot <= 0) continue; out.buffs.push({ pull: String(bp.id), buff: grp, up: Math.round(100 * on / tot) });
        const c = acc.get(grp) || [0, 0]; c[0] += on; c[1] += tot; acc.set(grp, c); } }
    for (const [grp, l] of A.buffBy || []) { const m = new Map(); for (const g of l) if (P.has(g) && raidN.has(nm(g))) m.set(nm(g), (m.get(nm(g)) || 0) + 1); byN.set(grp, m); }
    if (A.wfCasts) { const m = new Map(); for (const [, g] of A.wfCasts) if (P.has(g) && raidN.has(nm(g))) m.set(nm(g), (m.get(nm(g)) || 0) + 1); byN.set('Windfury Totem', m); }
    for (const [grp, [on, tot]] of acc) out.buffs.push({ pull: NIGHT, buff: grp, up: Math.round(100 * on / tot), by: [...(byN.get(grp) || [])].sort((x, y) => y[1] - x[1]) });
    // only buffs that someone in the raid gave
    const given = new Set(out.buffs.filter(r => r.pull === NIGHT && r.by && r.by.length).map(r => r.buff)); out.buffs = out.buffs.filter(r => given.has(r.buff));
    out.buffs.sort((x, y) => BUFF_ORDER.indexOf(x.buff) - BUFF_ORDER.indexOf(y.buff)); }
  const tk = new Map();
  for (const r of out.tank) if (bossIds.has(r.pull) && r.role === 'Tank') { const c = tk.get(r.player) || {}; for (const k of ['swings', 'hits', 'dodge', 'parry', 'miss', 'block', 'crush', 'melee', 'blocked', 'taken']) c[k] = (c[k] || 0) + r[k]; tk.set(r.player, c); }
  for (const [pl, c] of tk) out.tank.push({ pull: NIGHT, player: pl, role: 'Tank', ...c, avoid: c.swings ? Math.round(100 * (c.dodge + c.parry + c.miss) / c.swings) : 0, mitig: c.swings ? Math.round(100 * (c.dodge + c.parry + c.miss + c.block) / c.swings) : 0 });
  // Blasted Lands buffs used for this raid: from one hour before the first boss pull (still running then) to the end of the last one
  { const t0 = bossPulls.length ? Math.min(...bossPulls.map(p => p.startT)) - 3600 : 0, t1 = bossPulls.length ? Math.max(...bossPulls.map(p => p.endT)) : 0; out.blasted = [];
    for (const [g, l] of A.blasted || []) { if (!P.has(g)) continue; const c = new Map(); for (const [t, id] of l) if (t >= t0 && t <= t1) inc(c, BLASTED[id]); if (c.size) out.blasted.push({ player: nm(g), items: [...c].sort((a, b) => b[1] - a[1]) }); } }
  // gold spent
  out.costs = [];
  const summ = (l) => { const c = new Map(), gold = new Map(); for (const u of l) { c.set(u[2], (c.get(u[2]) || 0) + 1); gold.set(u[2], (gold.get(u[2]) || 0) + u[3]); }
    const det = [...c.keys()].sort((x, y) => gold.get(y) - gold.get(x)); let tot = 0; for (const v of gold.values()) tot += v;
    return { gold: Math.round(tot / 1000) / 10, detail: det.map(n => `${c.get(n)}× ${n} (${(gold.get(n) / 10000).toFixed(1)} g)`).join(' · ') }; };
  for (const [g, l] of A.uses) { if (!P.has(g)) continue;
    for (const grp of ['cons', 'pot']) { const sel = l.filter(u => u[1] === grp); if (!sel.length) continue;
      out.costs.push({ pull: NIGHT, player: nm(g), grp, ...summ(sel) });
      for (const p of pulls) { const w = sel.filter(u => u[0] >= p.startT - PRE && u[0] <= p.endT); if (w.length) out.costs.push({ pull: String(p.id), player: nm(g), grp, ...summ(w) }); } } }
  // tanks on the same hits
  out.tankcmp = [];
  const tanks = new Set(out.perf.filter(r => r.pull === NIGHT && r.role === 'Tank').map(r => r.player));
  const tkNight = new Map();
  for (const p of bossPulls) {
    const per = new Map();
    for (const [k, v] of p.tk) { const [g, ab, src] = k.split('|'); if (!P.has(g) || !tanks.has(nm(g))) continue; const kk = ab + '|' + src;
      let o = per.get(kk); if (!o) { o = new Map(); per.set(kk, o); } o.set(nm(g), v);
      let n = tkNight.get(kk); if (!n) { n = new Map(); tkNight.set(kk, n); } const a = n.get(nm(g)) || [0, 0, 0]; for (let j = 0; j < 3; j++) a[j] += v[j]; n.set(nm(g), a); }
    emitTk(out.tankcmp, String(p.id), per);
  }
  emitTk(out.tankcmp, NIGHT, tkNight);
  // death risk of the tanks: 3-second spikes against max HP
  out.tankrisk = [];
  const MEL = new Set(['avoid', 'hit', 'crit', 'crush', 'block']);
  const risk = (g, list, sims) => {
    const H = A.maxhp.get(g); const all = list.flatMap(x => x.ev); if (!H || !all.length) return null;
    const w = []; for (const { ev, died } of list) { ev.sort((a, b) => a[0] - b[0]); let j = 0, k = 0, s = 0;
      for (let x = ev[0][0]; x <= ev[ev.length - 1][0] && x < died; x += 0.5) {
        while (k < ev.length && ev[k][0] < x + 3) { s += ev[k][1]; k++; } while (j < k && ev[j][0] < x) { s -= ev[j][1]; j++; }
        let m = false; for (let q = j; q < k; q++) if (MEL.has(ev[q][2])) { m = true; break; } if (m) w.push([s, k - j]); } }
    if (!w.length) return null;
    const mel = all.filter(x => MEL.has(x[2])), n = mel.length || 1, c = {}; for (const x of mel) c[x[2]] = (c[x[2]] || 0) + 1;
    const hits = mel.filter(x => x[2] === 'hit').map(x => x[1]), maxhit = Math.max(...all.map(x => x[1]));
    const share = (f) => Math.round(10000 * w.filter(x => x[0] >= f * H).length / w.length) / 100;
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pool = all.map(x => x[1]); let s75 = 0, s100 = 0;
    for (let i = 0; i < sims; i++) { const k = w[Math.floor(rnd() * w.length)][1]; let s = 0; for (let q = 0; q < k; q++) s += pool[Math.floor(rnd() * pool.length)]; if (s >= 0.75 * H) s75++; if (s >= H) s100++; }
    const p100 = s100 / sims;
    return { maxhp: H, attempts: mel.length, critpct: Math.round(10000 * (c.crit || 0) / n) / 100, crushpct: Math.round(10000 * (c.crush || 0) / n) / 100, blockpct: Math.round(1000 * (c.block || 0) / n) / 10,
      avghit: hits.length ? Math.round(hits.reduce((a, b) => a + b, 0) / hits.length) : 0, maxhit, maxhitpct: Math.round(100 * maxhit / H), max3: Math.round(100 * Math.max(...w.map(x => x[0])) / H),
      w50: share(0.5), w75: share(0.75), w100: share(1), m75: Math.round(100000 * s75 / sims) / 1000, m100: Math.round(100000 * p100) / 1000,
      per10: Math.round(1000 * (1 - Math.pow(1 - p100, 200))) / 10, windows: w.length };
  };
  for (const r of out.perf.filter(r => r.pull === NIGHT && r.role === 'Tank')) {
    const g = [...P].find(([, v]) => v.name === r.player)[0]; const lists = [];
    for (const p of bossPulls) { const ev = p.tkev.get(g); if (!ev || !ev.length) continue; const item = { ev, died: p.diedAt.get(g) ?? 1e18 }; lists.push(item);
      const x = risk(g, [item], 30000); if (x) out.tankrisk.push({ pull: String(p.id), tank: r.player, deaths: p.deaths.filter(d => d.p === g).length, ...x }); }
    const x = risk(g, lists, 200000); if (x) out.tankrisk.push({ pull: NIGHT, tank: r.player, deaths: bossPulls.reduce((a, p) => a + p.deaths.filter(d => d.p === g).length, 0), ...x });
  }
  // friendly fire
  // opener per boss pull and tank
  out.opener = []; for (const p of bossPulls) out.opener.push(...openers(A, p, (g) => P.has(g) ? nm(g) : null, new Set(out.perf.filter(r => (r.pull === String(p.id) || r.pull === NIGHT) && r.role === 'Tank').map(r => r.player))));
  // who touched the boss first: everyone up to the first tank, and the first other player after him
  out.firsthit = []; for (const p of bossPulls) { const enc = p.label.replace(/ #\d+.*$/, ''), names = BOSS_GROUP[enc] || COUNCIL[enc] || [enc], tk = new Set(out.perf.filter(r => (r.pull === String(p.id) || r.pull === NIGHT) && r.role === 'Tank').map(r => r.player)), seen = new Set(), l = [];
    const isB = (m) => !!m && (names.includes(m) || m === p.boss || enc.includes(m)), fb = p.touch.find(x => isB(x[4])), late = !fb || fb[0] - p.startT > 3; // the boss joins later: the first enemy of the encounter counts
    for (const [t, g, sp, , mob, pet] of p.touch) { if (!P.has(g) || (late ? t < p.startT - 0.5 : !isB(mob)) || seen.has(g)) continue; seen.add(g); l.push([t, nm(g), sp, mob, tk.has(nm(g)) ? 1 : 0, pet]); }
    l.sort((a, b) => a[0] - b[0]); if (!l.length) continue; const t0 = l[0][0], k = l.findIndex(x => x[4]); let end = k < 0 ? 4 : k + 1; while (end < l.length && k >= 0 && l[end][4]) end++;
    out.firsthit.push({ pull: String(p.id), hits: l.slice(0, Math.min(l.length, end + 1)).map(([t, n, sp, mob, a, pet]) => [Math.round((t - t0) * 100) / 100, n, sp, mob, a, pet]) }); }
  // tank swap raw data per boss pull (evaluated on the page, so the settings there apply)
  out.tankswap = bossPulls.map(p => ({ pull: String(p.id), ev: p.tsev.filter(e => e[4] === 'START' || P.has(e[1])).map(e => [Math.round(e[0] * 10) / 10, e[4] === 'START' ? '' : nm(e[1]), e[2], e[3], e[4]]), taunts: p.taunts.filter(e => P.has(e[1])).map(e => [Math.round(e[0] * 10) / 10, nm(e[1]), e[2]]) })).filter(x => x.ev.length || x.taunts.length);
  out.ff = [];
  const ffAgg = (pull, list) => { const m = new Map(); for (const [g, v, ab, amt, at] of list) { if (!P.has(g) || !P.has(v)) continue; const k = nm(g) + '|' + nm(v) + '|' + ab; const o = m.get(k) || { pull, culprit: nm(g), victim: nm(v), spell: ab, amount: 0, hits: 0, ...(pull !== NIGHT ? { at: [] } : {}) }; o.amount += amt; o.hits++; if (o.at && at != null) o.at.push([Math.round(at), Math.round(amt)]); m.set(k, o); }
    for (const o of m.values()) out.ff.push({ ...o, amount: Math.round(o.amount) }); };
  for (const p of bossPulls) ffAgg(String(p.id), p.ff);
  ffAgg(NIGHT, bossPulls.flatMap(p => p.ff));
  // healers
  out.heal = [];
  const healers = out.perf.filter(r => r.pull === NIGHT && r.role === 'Healer').map(r => r.player);
  const healRow = (pull, g, list, dur) => { const sp = new Map(); for (const m of list) for (const [k, v] of m) { const a = sp.get(k) || [0, 0, 0, 0]; for (let j = 0; j < 4; j++) a[j] += v[j]; sp.set(k, a); }
    let eff = 0, over = 0, absorb = 0; for (const v of sp.values()) { eff += v[0]; over += v[1]; absorb += v[2]; }
    return { pull, player: nm(g), eff, over, absorb, total: eff + absorb, dur: Math.round(dur), hps: Math.round((eff + absorb) / Math.max(dur, 1)), overpct: eff + over ? Math.round(100 * over / (eff + over)) : 0,
      spells: [...sp].sort((a, b) => (b[1][0] + b[1][2]) - (a[1][0] + a[1][2])).slice(0, 12).map(([k, v]) => [k, v[0], v[1], v[2], v[3]]) }; };
  for (const name of healers) { const g = [...P].find(([, v]) => v.name === name)[0]; const all = [];
    for (const p of bossPulls) { const r = p.rows.get(g); if (!r) continue; all.push(r.healAb); out.heal.push(healRow(String(p.id), g, [r.healAb], p.dur)); }
    out.heal.push(healRow(NIGHT, g, all, bossPulls.reduce((a, p) => a + p.dur, 0))); }
  // gear worn on boss pulls (swaps included)
  // trinkets per boss pull (to check type-specific trinkets against the creatures of that pull)
  out.trinketPulls = bossPulls.map(p => { const w = {}; for (const [g, gl] of p.gear) { if (!P.has(g)) continue; const t = [gl[12], gl[13]].filter(x => x && x[0] !== '0').map(x => x[0]); if (t.length) w[nm(g)] = t; } return { pull: String(p.id), w }; });
  out.gearPulls = {};
  for (const p of bossPulls) for (const [g, gl] of p.gear) { if (!P.has(g)) continue; const o = out.gearPulls[g] = out.gearPulls[g] || {};
    gl.forEach(([iid, , ench], idx) => { if (iid === '0') return; const k = idx + '|' + iid + '|' + String(ench).split(',')[0]; o[k] = (o[k] || 0) + 1; }); }
  // flags
  const windows = bossPulls.map(p => [p.startT, p.endT]); const raidStart = windows.length ? Math.min(...windows.map(w => w[0])) : 0;
  const possible = (cd) => { let n = 0, ready = raidStart; for (const [s0, e0] of windows) while (ready <= e0) { const use = Math.max(ready, s0); n++; ready = use + cd; } return n; };
  const pullStart = new Map(pulls.map(p => [String(p.id), p.startT]));
  const cd = { ...CD_SECS }, thr = new Set(THROUGHPUT), tcd = A.trinketCd || new Map();
  for (const [sp, s] of tcd) if (s) thr.add(sp);
  const used = new Map(), potPulls = new Map(), runeUse = new Map();
  for (const e of out.events) { if (!bossIds.has(e.pull)) continue;
    if (['Cooldown', 'Racial', 'Trinket'].includes(e.kind)) inc(used, e.player + '|' + e.spell);
    if (e.kind === 'Potion') { let s = potPulls.get(e.player); if (!s) { s = new Set(); potPulls.set(e.player, s); } s.add(e.pull); }
    if (e.spell === 'Demonic Rune' || e.spell === 'Dark Rune') inc(runeUse, e.player); }
  const gOf = new Map([...P].map(([g, v]) => [v.name, g]));
  const possibleFor = (pl, sp) => { if (!tcd.get(sp)) return possible(cd[sp]); const items = A.trinketItem.get(sp), g = gOf.get(pl);
    return trinketPossible(bossPulls.filter(p => { const gl = p.gear.get(g); if (!gl) return true; return [gl[12], gl[13]].some(x => x && items.has(x[0])); }).map(p => [p.startT, p.endT]), tcd.get(sp), sp); };
  for (const [k, n] of [...used].sort()) { const [pl, sp] = k.split('|'); if (!thr.has(sp) || sp === 'Reincarnation') continue; const ps = possibleFor(pl, sp);
    if (ps) (out.cdUse = out.cdUse || []).push({ player: pl, spell: sp, n, possible: ps });
    if (ps && n / ps < 0.6 && sp !== 'Luffa') out.flags.push({ player: pl, area: 'cd', item: sp, text: `${sp}: ${n} von möglichen ${ps} Nutzungen auf Boss-Pulls` }); }
  const nboss = bossPulls.length;
  for (const r of out.perf) if (r.pull === NIGHT) {
    // at least one potion per boss pull; a potion buff already up at the pull (pre-pull, e.g. Potion of Demon Slaying) counts too
    const pl = r.player, ps = potPulls.get(pl) || new Set();
    const pre = new Set(out.perf.filter(x => x.player === pl && bossIds.has(x.pull) && /Potion/.test(x.buffs || '')).map(x => x.pull));
    // pulls shorter than 20 s (instant wipes) don't count
    const longIds = new Set(bossPulls.filter(p => p.dur >= 20).map(p => String(p.id))), k = new Set([...ps, ...pre].map(String).filter(p => longIds.has(p))).size;
    if (k < longIds.size) { const got = new Set([...ps, ...pre].map(String)), miss = [...longIds].filter(id => !got.has(id)).map(id => (out.pulls.find(x => String(x.pull) === id) || {}).label || id);
      out.flags.push({ player: pl, area: 'cd', item: 'Potion', text: `Potion nur auf ${k} von ${longIds.size} Boss-Pulls (Pre-Pull zählt mit)`, list: miss, listLabel: 'Ohne Potion' }); }
    // healers: runes and mana potions only matter when mana is low; count the seconds under 50 % mana while one of them was ready
    if (r.role === 'Healer') { const g = gOf.get(pl), uses = out.events.filter(e => e.player === pl && (e.kind === 'Potion' || e.spell === 'Demonic Rune' || e.spell === 'Dark Rune')).map(e => [pullStart.get(String(e.pull)) + e.t, e.kind === 'Potion' && e.spell !== 'Demonic Rune' && e.spell !== 'Dark Rune' ? 'pot' : 'rune']);
      // walk the time under 50 % mana: every moment a rune or potion was off cooldown and not used within 10 s is one missed use (then it counts as used)
      let missed = 0, low = 0; const used = new Set(), mp = new Set();
      const virt = { rune: -1e18, pot: -1e18 };
      for (const bp of bossPulls) { if (bp.dur < 20) continue; const sm = ((bp.mana && bp.mana.get(g)) || []).filter(x => x[0] >= bp.startT && x[0] <= bp.endT).sort((a, b) => a[0] - b[0]);
        for (const [t, pct] of sm) { if (pct >= 50) continue; low++;
          for (const kk of ['rune', 'pot']) { const real = uses.filter(([u, x]) => x === kk && u <= t + 10 && u > t - 120);
            if (real.length) { for (const u of real) used.add(kk + u[0]); continue; }
            if (virt[kk] > t - 120) continue; virt[kk] = t; missed++; mp.add(bp.id); } } }
      (out.mana = out.mana || []).push({ player: pl, missed, used: used.size, low });
      if (missed >= 3 && missed > used.size) out.flags.push({ player: pl, area: 'cd', item: 'Rune', sub: missed < 6, text: `Wenig Mana nicht nachgelegt: unter 50 % Mana hätten ${missed}× Rune oder Mana Potion bereitgestanden, benutzt wurden ${used.size} (auf ${mp.size} Boss-Pull${mp.size === 1 ? '' : 's'})` }); }
    // flask, food, alcohol: uptime over all boss pulls while alive; weapon buff: share of pulls (its end is not in the log)
    const bpr = out.perf.filter(x => x.player === pl && x.cup), upc = (c) => { let w = 0, on = 0; for (const x of bpr) { const a = x.alive || 1; w += a; on += a * Math.min(1, x.cup[c] || 0); } return w ? Math.round(100 * on / w) : null; };
    for (const [f, label, c] of [['flaskpct', 'Flask', 'flask'], ['wbpct', 'Weapon Buff', null], ['foodpct', 'Food', 'food']]) { const u = c ? upc(c) : null;
      if (u != null ? u < 95 : r[f] < 95) out.flags.push({ player: pl, area: 'cons', item: label, text: u != null ? `${label}: nur ${u} % Uptime in den Boss-Kämpfen` : `${label} nur auf ${r[f]} % der Boss-Pulls` }); }
    { const u = upc('alcohol'); if (u != null ? u < 95 : r.alcpct < 95) out.flags.push({ player: pl, area: 'cons', item: 'Alkohol', sub: true, text: u != null ? `Alkohol: nur ${u} % Uptime in den Boss-Kämpfen` : `Alkohol nur auf ${r.alcpct} % der Boss-Pulls` }); }
  }
  out.trinketItems = {}; if (A.trinketItem) for (const [n, set] of A.trinketItem) out.trinketItems[n] = +[...set][0];
  return out;
}

let A = null;
// whole night plus "kills only": the night rows of a second pass over trash and kill pulls, stored as pull 'kills'
function rowsOutAll(A, pulls) {
  const out = rowsOut(A, pulls), bp = pulls.filter(p => p.kind === 'boss');
  let at = 1;
  if (bp.some(p => p.kill) && bp.some(p => !p.kill)) {
    for (const [id, label, keep] of [['kills', 'Ganzer Abend – nur Boss-Kills', p => p.kill], ['wipes', 'Ganzer Abend – nur Wipes', p => !p.kill]]) {
      const o2 = rowsOut(A, pulls.filter(p => p.kind !== 'boss' || keep(p)));
      merge(o2, id, label);
    }
  }
  // trash: the trash pulls treated as the "boss" pulls of a pass of their own
  const tp = pulls.filter(p => p.kind === 'trash');
  if (tp.length) merge(rowsOut(A, tp.map(p => ({ ...p, kind: 'boss', kill: true }))), 'trash', 'Ganzer Abend – nur Trash');
  return out;
  function merge(o2, id, label) {
      for (const [k, v] of Object.entries(o2)) { if (!Array.isArray(v) || ['pulls', 'flags', 'cdUse', 'mana'].includes(k) || !Array.isArray(out[k])) continue;
        for (const r of v) if (r && r.pull === 'night') out[k].push({ ...r, pull: id }); }
      const n2 = o2.pulls.find(p => p.pull === 'night'); out.pulls.splice(at++, 0, { ...n2, pull: id, label });
  }
}
// ---------- parts of a log (a file can hold several raids and dungeons) ----------
// Reads only the zone, encounter and version lines. Offsets are bytes in the file, so a part can be cut out with file.slice().
// One part = one instance with all visits to it (corpse runs, reloads); pulling a boss again that is already dead there starts a new part.
async function logParts(file) {
  const CH = 32 << 20, u8 = new TextDecoder(), one = new TextDecoder('latin1'), ev = []; let off = 0, last = '';
  const RX = /^(\d[^ ]* [\d:.]+)[^ ]*  (ZONE_CHANGE|ENCOUNTER_START|ENCOUNTER_END|COMBAT_LOG_VERSION),([^\r\n]*)/gm;
  while (off < file.size) {
    const buf = new Uint8Array(await file.slice(off, off + CH).arrayBuffer()); let n = buf.length;
    if (off + n < file.size) { const nl = buf.lastIndexOf(10); if (nl >= 0) n = nl + 1; }
    const s = one.decode(buf.subarray(0, n)); // one character per byte
    for (const m of s.matchAll(RX)) ev.push({ at: off + m.index, ts: m[1], ev: m[2], a: u8.decode(buf.subarray(m.index + m[0].length - m[3].length, m.index + m[0].length)) });
    const tail = s.slice(-20000).match(/^\d[^ ]* [\d:.]+/gm); if (tail) last = tail[tail.length - 1];
    off += n;
  }
  const visits = []; let v = null, ver = null, head = '';
  const close = (at, ts) => { if (v) { v.to = at; v.t1 = ts; } };
  for (const e of ev) {
    if (e.ev === 'COMBAT_LOG_VERSION') { ver = e; if (!head) head = e.a; continue; }
    if (e.ev === 'ZONE_CHANGE') {
      const m = e.a.match(/^(\d+),"(.*)",(\d+)/); if (!m) continue; const out = +m[1] <= 1; // 0 and 1 are the continents
      if (!v || v.id !== m[1]) { const st = ver && ver.ts.slice(0, -5) === e.ts.slice(0, -5) ? ver.at : e.at; close(st, e.ts); v = { id: m[1], out, from: st, t0: e.ts, names: [], diff: 0, enc: [] }; visits.push(v); }
      if (!/^UNKNOWN/.test(m[2])) v.names.push(m[2]); if (+m[3]) v.diff = +m[3];
    } else if (v) {
      const m = e.a.match(/^(\d+),"(.*)",(\d+),(\d+),(\d+)/); if (!m) continue;
      if (e.ev === 'ENCOUNTER_START') v.enc.push({ id: m[1], name: m[2], size: +m[4], kill: false });
      else { const x = v.enc[v.enc.length - 1]; if (x && x.id === m[1]) x.kill = m[5] === '1'; }
    }
  }
  close(file.size, last);
  const parts = [], cur = new Map();
  visits.forEach((x, i) => { if (x.out) return; let p = cur.get(x.id);
    if (!p || x.enc.some(e => p.dead.has(e.id))) { p = { dead: new Set(), v: [] }; cur.set(x.id, p); parts.push(p); }
    p.v.push(i); for (const e of x.enc) if (e.kill) p.dead.add(e.id); });
  return { head, parts: parts.map(p => { const vs = p.v.map(i => visits[i]), enc = vs.flatMap(x => x.enc), a = p.v[0], b = p.v[p.v.length - 1], cut = [];
    // the way back from the graveyard belongs to it, visits to other instances in between do not
    for (let i = a; i <= b; i++) { const x = visits[i]; if (!x.out && !p.v.includes(i)) continue; const l = cut[cut.length - 1]; if (l && l[1] === x.from) l[1] = x.to; else cut.push([x.from, x.to]); }
    return { name: vs.flatMap(x => x.names)[0] || 'Unbekannt', t0: vs[0].t0, t1: vs[vs.length - 1].t1, raid: Math.max(0, ...enc.map(e => e.size)) >= 10,
      bosses: new Set(enc.map(e => e.id)).size, kills: enc.filter(e => e.kill).length, wipes: enc.filter(e => !e.kill).length, bytes: cut.reduce((s, c) => s + c[1] - c[0], 0), cut }; })
    .filter(p => p.bosses || p.bytes > 1e6) };
}
if (typeof module !== 'undefined') module.exports = { analyse, build, rowsOut, rowsOutAll, logParts, trinketUses };
if (typeof self !== 'undefined') self.onmessage = async (msg) => {
  try {
    const d = msg.data;
    if (d.type === 'scan') { self.postMessage({ type: 'parts', res: await logParts(d.file) }); return; }
    if (d.type === 'file') {
      self.postMessage({ type: 'status', text: 'Lese Datei …', p: 0 });
      const text = await d.file.text();
      A = analyse(text, (p) => self.postMessage({ type: 'status', text: 'Werte aus …', p }), d.cons);
      // the gear's trinkets, so the page can look up their on-use spells
      const gear = {}; for (const s of A.segs) if (s.kind === 'boss') for (const [g, gl] of s.gear) gear[g] = gl;
      for (const [g, gl] of A.lastGear) if (!gear[g]) gear[g] = gl;
      A.gearRaw = gear;
      const itemIds = [...new Set(A.segs.filter(x => x.kind === 'boss').flatMap(x => [...x.gear.values()]).concat(Object.values(gear)).flatMap(gl => gl.filter((x, i) => i === 12 || i === 13).map(x => x[0])).filter(x => x !== '0'))];
      self.postMessage({ type: 'needTrinkets', itemIds });
    } else if (d.type === 'trinkets') {
      if (d.items) { d.pairs = d.items.flatMap(([iid, tip]) => trinketUses(tip).map(x => [iid, ...x])); d.spellIds = d.pairs.map(x => x[1]); }
      A.trinkets = new Set([...(d.names || []), ...(d.spellIds || []).map(id => A.names.get(String(id))).filter(Boolean)]);
      A.trinketCd = new Map(); A.trinketItem = new Map(); for (const [iid, sid, cd] of d.pairs || []) { const n = A.names.get(String(sid)); if (!n) continue; if (cd) A.trinketCd.set(n, cd); let x = A.trinketItem.get(n); if (!x) { x = new Set(); A.trinketItem.set(n, x); } x.add(String(iid)); }
      self.postMessage({ type: 'status', text: 'Baue Tabellen …', p: 1 });
      const pulls = build(A);
      const out = rowsOutAll(A, pulls);
      out.gearRaw = A.gearRaw;
      out.playersRaw = Object.fromEntries([...A.players].map(([g, v]) => [g, { name: v.name, cls: v.cls }]));
      const ids = Object.fromEntries(A.nameId); for (const [id, n] of A.names) if (!(n in ids) && /^\d+$/.test(id)) ids[n] = id;
      out.nameId = ids;
      self.postMessage({ type: 'done', out });
    }
  } catch (e) { self.postMessage({ type: 'error', text: String(e && e.stack || e) }); }
};
