# Pixel Fighter

**A free pixel art fighting game that runs right in your browser – no download, no sign-up.**

### ▶ [Play now: skbenni.github.io/pixel-fight](https://skbenni.github.io/pixel-fight/)

![Pixel Fighter](social-preview.png)

Fight as a knight against ever stronger waves of monsters and mighty bosses. Pick upgrades after every wave, collect coins and spend them on skins in the shop.

## Features

- **Fast melee combat** – combos, block, parry, dash and an ultimate special attack
- **7 worlds** – Forest, Desert, Crypt, Swamp, Inferno, Storm Keep and Frost
- **7 bosses** – Slime King, Sand Worm, Lich, Toad King, Demon, Storm Knight and Frost Dragon, each with its own music
- **27 upgrades** in three rarities, rerollable with coins
- **Shop with 184 skins** – for the knight, enemies and bosses; buy them one by one or as Fire, Ice, Toxic, Shadow, Gold, Blood, Spirit and Candy packs
- **Interactive tutorial** before every new run (skippable from the pause menu)
- **Progress saving** – only with your consent
- **English and German**
- **Desktop and mobile** – mouse and keyboard on PC, touch controls on phones and tablets; installable as an app

## Screenshots

| Waves | Boss fight | Shop |
|---|---|---|
| ![Fighting a wave](screenshot-1.png) | ![Frost Dragon boss](screenshot-2.png) | ![Skin shop](screenshot-3.png) |

## Controls

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Move | A / D or arrow keys | ◀ ▶ |
| Jump | Space / W | JUMP |
| Attack | Left mouse button / J | HIT |
| Block | Right mouse button / K | BLOCK |
| Dash | E / Shift | DASH |
| Ultimate | Q | ULTI |
| Pause | Esc / P | II |

## Tech

Plain HTML5 canvas and vanilla JavaScript – no frameworks, no build step, no external assets.

- `game.js` – game logic, menus, shop, saving
- `sprites.js` – all pixel art, stored as palette strings
- `skins.js` – shop skins as palette swaps
- `sounds.js` – procedural chiptune music and sound effects (Web Audio API)

All art, music and sound effects are original and generated in code.

To run it locally, open `index.html` in a browser or serve the folder with any static web server.

---

🇩🇪 **Deutsch:** Pixel Fighter ist ein kostenloses Pixel-Art Kampfspiel direkt im Browser. Die Sprache lässt sich beim ersten Start auswählen und jederzeit in den Einstellungen ändern.
