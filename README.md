# Raid Breakdown – WoW Forever

A raid analysis for **World of Warcraft: Forever** combat logs that runs completely in the browser. Pick your `WoWCombatLog-*.txt` and the page reads it locally; nothing is uploaded.

Turn on **Advanced Combat Logging** in game (Settings → Network) so buffs, gear and enchants are in the log.

## What it shows

- Performance per player: DPS, HPS, damage taken, activity, deaths, potions, cooldowns, interrupts and stuns, dispels
- Consumables at pull (flasks incl. the new Forever flasks, elixirs, food, alcohol, weapon buffs) with uptime and gold spent
- Potions, engineering, racials, trinkets and cooldowns grouped by shared cooldown, with gold spent
- Interrupts and stuns per player and target
- Deaths with the last 10 seconds of damage
- Damage taken per ability, with your own list of avoidable abilities (kept in your browser, export/import as JSON)
- Tanks: avoidance, blocks, crushing blows, and a comparison of tanks on the same hits
- Gear: missing and suboptimal enchants, best enchant per spec, cost in gold

Tooltips and icons come from [Wowhead](https://www.wowhead.com/forever). Enchant data, stat weights and auction prices come from Naowh Forever and Destroza Upgrades.

## Files

- `index.html`, `style.css`, `app.js` – the page
- `parser.js` – reads the log in a Web Worker
- `data/` – enchants, stat weights, consumable prices

## Guild raids

Raids in the `raids/` folder are listed on the start page for everyone. To add one:

1. Open the page, pick the combat log under "Eigenes Log ansehen".
2. Click "Als Raid-Datei speichern" and save the `raid-YYYY-MM-DD-Zone.json` file.
3. Upload that file to the `raids/` folder on github.com (Add file → Upload files).

Logs that visitors pick themselves stay in their browser and are never added to the page.
