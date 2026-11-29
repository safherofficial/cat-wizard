# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a first-person fantasy playground. Only the wizard's staff and spellbook are visible. Draw a closed Fireball circle over the target on screen; the projectile aims at the centre of the glyph. The world slows while the glyph is being drawn.

## Current build — Three.js browser edition

Frog Wizard runs natively in the browser on **Three.js 0.187.0** with **Vite 8.4.0**. Unity is not used for the game runtime or browser build.

- A hand-painted meadow arena with a winding dirt path, river, swaying 3D grass, wildflowers, trees, cottage, windmill, standing stones, fireflies and a floating spell core.
- The main character is the supplied green-robed wizard, loaded from the local 2.9 MB `public/assets/new-character.glb`. The GLB contains seven meshes, one 55-joint skin and the Idle, Walk, Run, Cast and Hit clips. The runtime normalizes the model to 2.3 metres and grounds its pivot.
- Desktop first-person movement with WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to look around.
- Touch movement on the left side; draw the Fireball circle with one finger on the right side.
- Fireball is the only active spell. Hold the left mouse button, draw a complete closed circle around the intended target on screen, then release to cast at the glyph centre. A short click, straight line or incomplete circle is rejected.
- The projectile launches along the character's forward direction. Its elevation is calibrated by camera pitch; it follows a gravity arc and stops at the first collision with a destructible prop, tree, rock, landmark or terrain.
- World time slows to 15% during glyph drawing and eases back over 250 ms after release or cancellation.
- Fireball has layered procedural flames, embers, a moving particle trail and an impact burst. VFX textures are generated locally at runtime; no paid assets or remote effect services are required.
- Destructible crates, barrels, vases and stone props with knockback, fire damage and debris.
- No combat enemies: the meadow is a free-play destruction playground with 12 breakable props.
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
