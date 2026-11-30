# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a first-person fantasy playground. Only the wizard's staff and spellbook are visible. Draw a closed Fireball circle over the target on screen; the projectile aims at the centre of the glyph. The world slows while the glyph is being drawn.

## Current build — Three.js browser edition

Frog Wizard runs natively in the browser on **Three.js 0.187.0** with **Vite 8.4.0**. Unity is not used for the game runtime or browser build.

- The wizard starts high on a mountain ridge, looking steeply down over the full battlefield rather than standing level with the armies. The allied formation occupies the nearer valley approach; the 32 defenders are deployed farther forward, directly between the wizard's army and the castle gate.
- The distant storybook castle sits behind the enemy ranks, with a descending green basin, rocky ridges and scattered woodland framing the siege.
- Four destructible defensive assets reinforce the enemy line: two archer towers, a field ballista and a reinforced barricade. Their remaining defensive value is tracked live.
- The castle remains an 11-section destructible landmark: four towers, curtain walls, a gatehouse and a central keep. Fireballs can damage and collapse individual sections.
- The mission is deliberately constrained to **three valid Fireball casts**. A short click, straight line or incomplete circle is rejected and does not spend a charge. A completed glyph launches the Fireball and consumes one charge, even if it misses.
- Fireball casualties are resolved from each living soldier's world position and the actual impact point. The blast can eliminate both enemy and allied troops; direct hits and tightly packed formations are dangerous, so friendly fire matters.
- The siege succeeds only after at least **13 of the original 32 defenders** have been eliminated and the surviving allied force is numerically stronger than the remaining defenders plus surviving defensive-structure value. Otherwise the assault is repulsed.
- When the third projectile has resolved, the battle verdict appears. Surviving allied troops advance toward the castle after a victory or retreat toward the overlook after a defeat.
- Desktop movement uses WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to look around. Touch movement is on the left; draw the Fireball circle with one finger on the right.
- The Fireball glyph is drawn by holding the left mouse button, tracing a complete closed circle around the target, then releasing. A live target marker and ballistic trajectory preview show the projected impact. The pointer stroke remains at display speed while the 3D scene slows to 15%; time eases back over 250 ms after release or cancellation.
- Fireball has layered procedural flames, embers, a moving particle trail and impact burst. VFX textures are generated locally at runtime; no paid assets or remote effect services are required.
- Responsive browser HUD and fullscreen mode.

## World map and battlefield landscape

The environment uses `new-character/the_hills.glb` as its shared map and siege-battlefield landscape asset. The same Git blob is exposed at `public/assets/the_hills.glb`, so Vite includes it in the browser build without maintaining a second copy of the binary. At runtime, `src/hills-world.js` fits the imported scene to the existing `600 × 405 metre siege-map footprint.

The procedural battlefield heightfield remains the authority for movement, formations, projectile impacts and collision while the imported landscape is visually validated in the browser. If the GLB cannot be loaded, the existing procedural battlefield remains available.

## First-person staff and spellbook assets

The old procedural wand and book have been replaced by the supplied `golden_daim_staff.glb` and `the_paladins_big_book_of_spells.glb`. Both are served from `public/assets/`, loaded asynchronously, and normalized to the first-person hand mounts without editing their original source meshes or textures. The Fireball charge effect is attached to the new staff's measured tip, so its visual origin and projectile launch point stay aligned while the staff sways.

## Main character source and runtime asset

The current protagonist is the green-robed wizard supplied in `new-character/6-Final.zip`. The FBX includes a 55-bone armature. The conversion script `tools/build-new-character.py` creates the runtime skeletal clips (Idle, Walk, Run, Cast and Hit) before exporting a self-contained glTF 2.0 binary at `public/assets/new-character.glb`.

**Asset rights:** the uploaded source package did not include a license or attribution file. The repository does not make any claim that the model is public domain or otherwise cleared for redistribution. Confirm the source asset's usage rights before distributing the game publicly.

## Run locally

```bash
npm install
npm run dev
```

## Verify and build

```bash
npm test
npm run build
npm run preview
```

Vite writes the deployable static site into `dist/`.

Third-party notices and MIT license texts for Three.js and three.quarks are recorded in `THIRD_PARTY_NOTICES.md`.

## Browser deployment

GitHub Actions runs gameplay logic tests, builds the static site and publishes it to GitHub Pages on every push to `main`.

Production URL: https://safherofficial.github.io/cat-wizard/

## Repository structure

```text
src/
  main.js                 Three.js scene, glyph input, projectile and runtime loop
  gesture.js              closed-circle Fireball glyph recognition
  fireball-trajectory.js  launch angle, ballistic path and swept collision math
  fireball-visual.js      instanced flame shell and ember animation
  spell-vfx.js            procedural Fireball burst and flight trail
  style.css               responsive browser shell and HUD
tests/
  fireball-trajectory.test.js
  gesture.test.js
  fireball-mechanics.test.js
.github/workflows/
  web.yml                 tests, build and GitHub Pages deployment
```

## Verification boundary

Node tests cover glyph recognition, trajectory math, swept collision, fire mechanics and VFX configuration. The production build workflow validates bundling; neither replaces a real browser playtest for aiming feel, graphics, device performance or collision tuning.
