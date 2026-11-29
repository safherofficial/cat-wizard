# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a third-person fantasy playground starring the rigged frog wizard. Its spell controls follow a hold-to-gather, release-to-cast loop: choose a spell, aim at a target, hold to build power, then release. The world slows while a spell is charging.

## Current build — Three.js browser edition

Frog Wizard now runs natively in the browser on **Three.js 0.187.0** with **Vite 8.4.0**. Unity is no longer used for the game runtime or browser build.

- A hand-painted meadow arena with a winding dirt path, river, swaying 3D grass, wildflowers, trees, cottage, windmill, standing stones, fireflies and a floating spell core.
- The main character is the supplied green-robed wizard, loaded from the local 2.9 MB `public/assets/new-character.glb`. The GLB contains seven meshes, one 55-joint skin, an embedded 2048×2048 base-color texture and five clips: Idle, Walk, Run, Cast and Hit. The runtime normalizes the model to 2.3 metres, grounds its pivot and enables mesh shadows. The model is served locally with the game, so it no longer depends on the previous external character host.
- Desktop movement with WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to orbit the follow camera.
- Desktop movement with WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to orbit the follow camera.
- Touch movement on the left side and hold-to-charge spell casting on the right side.
- Five selectable spells: use keys 1–5, the mouse wheel, or the spell buttons in the side panel.
- Hold the cast pointer to gather power; a quick tap starts at one-third power, and a 1.1-second charge reaches full strength. Release to cast at the pointer target.
- World time slows to 15% while a spell is charging and eases back over 250 ms after release or cancellation.
- Fireball, Thunderbolt, Frost, Gravity and Chaos effects with batched, procedural particle VFX powered by three.quarks (MIT): layered embers, electric sparks, icy bursts, a gravity vortex and prismatic Chaos energy.
- All new spell VFX textures and shaders are generated locally at runtime; no paid assets, asset subscriptions or remote effect services are required.
- Destructible crates, barrels, vases and stone props with knockback and debris.
- No combat enemies: the meadow is a free-play destruction playground with 12 breakable props.
- Responsive browser HUD and fullscreen mode.

## Main character source and runtime asset

The current protagonist is the green-robed wizard supplied in `new-character/6-Final.zip`. The FBX includes a 55-bone armature but no source animation clips. The conversion script `tools/build-new-character.py` rebinds the supplied `Mesh_Base_Color.PNG` texture and creates five restrained procedural skeletal clips (Idle, Walk, Run, Cast and Hit) before exporting a self-contained glTF 2.0 binary at `public/assets/new-character.glb`.

The runtime GLB is approximately 2.9 MB, contains seven meshes, one 55-joint skin and one embedded PNG texture. The character is normalized to 2.3 metres and loaded locally through Three.js `GLTFLoader`; it no longer depends on the previous external character host.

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

GitHub Actions runs gameplay logic tests, builds the static site and publishes it to GitHub Pages on every push to `main`. Enable **Settings → Pages → Build and deployment → Source → GitHub Actions** on the repository for the first publication.

Expected URL: https://safherofficial.github.io/cat-wizard/

## Repository structure

```text
src/
  main.js           Three.js scene, spell input, combat and runtime loop
  spell-casting.js  charge curve and spell selection helpers
  style.css         responsive browser shell and HUD
tests/
  spell-casting.test.js  hold-to-charge and selection checks
docs/
  THREEJS.md        development, gameplay and deployment notes
.github/workflows/
  web.yml           tests, build and GitHub Pages deployment
```

## Verification boundary

The project includes executable Node tests and a Vite production build workflow. Passing those checks validates spell-charge logic and static bundling; it does not replace a real browser playtest for graphics, controls, device performance or balancing.
