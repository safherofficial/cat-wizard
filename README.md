# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a first-person fantasy playground. Only the wizard's staff and spellbook are visible. Draw a closed Fireball circle over the target on screen; the projectile aims at the centre of the glyph. The world slows while the glyph is being drawn.

## Current build — Three.js browser edition

Frog Wizard runs natively in the browser on **Three.js 0.187.0** with **Vite 8.4.0**. Unity is not used for the game runtime or browser build.

- A hand-painted meadow arena with a winding dirt path, river, swaying 3D grass, wildflowers, trees, cottage, windmill, standing stones, fireflies and a floating spell core.
- The original rigged wizard asset remains in `public/assets/new-character.glb` for the third-person model path, but the current first-person mode does not download or animate it. The POV uses a lightweight staff-and-spellbook viewmodel attached directly to the camera.
- Desktop first-person movement with WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to look around.
- Touch movement on the left side; draw the Fireball circle with one finger on the right side.
- Fireball is the only active spell. Hold the left mouse button, draw a complete closed circle around the intended target on screen, then release to cast at the fitted glyph centre. A live target marker and ballistic arc preview show where the spell will travel. The pointer stroke is rendered at display speed while only the 3D scene slows down. A short click, straight line or incomplete circle is rejected.
- Fireball launches from the staff toward the nearest visible surface under the glyph-centre camera ray. Gravity compensation keeps the projectile on that target; swept collisions stop it at the first prop, tree, rock, landmark or ground impact.
- World time slows to 15% during glyph drawing and eases back over 250 ms after release or cancellation.
- Fireball has layered procedural flames, embers, a moving particle trail and an impact burst. VFX textures are generated locally at runtime; no paid assets or remote effect services are required.
- A large storybook medieval castle beyond the river, built from 11 independently destructible sections: four towers, curtain walls, a gatehouse and a central keep. Fireballs can breach individual sections; stone chunks burst outward when a section collapses.
- Destructible crates, barrels, vases and stone props with knockback, fire damage and debris.
- No combat enemies: the meadow is a free-play destruction playground with 23 breakable targets across the clearing and castle.
- Responsive browser HUD and fullscreen mode.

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
