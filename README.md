# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a top-down fantasy adventure prototype starring the rigged frog wizard. Its defining mechanic is gesture-cast magic: draw one continuous symbol with the mouse, touchscreen, or pen; the world slows while the stroke is being drawn; release to cast.

## Current build — Three.js browser edition

Frog Wizard now runs natively in the browser on **Three.js 0.187.0** with **Vite 8.4.0**. Unity is no longer used for the game runtime or browser build.

- A hand-painted meadow arena with a winding dirt path, river, swaying 3D grass, wildflowers, trees, cottage, windmill, standing stones, fireflies and a floating spell core.
- The main character is the supplied green-robed wizard, loaded from the local 2.9 MB `public/assets/new-character.glb`. The GLB contains seven meshes, one 55-joint skin, an embedded 2048×2048 base-color texture and five clips: Idle, Walk, Run, Cast and Hit. The runtime normalizes the model to 2.3 metres, grounds its pivot and enables mesh shadows. The model is served locally with the game, so it no longer depends on the previous external character host.
- Desktop movement with WASD or arrow keys relative to camera facing; hold Shift to run. Hold the right mouse button and drag to orbit the follow camera.
- Touch movement on the left side and independent spell drawing on the right side.
- Five normalized one-stroke gesture templates with forward/reverse recognition and rejection of short or straight strokes.
- World time slows to 15% during drawing and eases back over 250 ms after release.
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

GitHub Actions runs gesture tests, builds the static site and publishes it to GitHub Pages on every push to `main`. Enable **Settings → Pages → Build and deployment → Source → GitHub Actions** on the repository for the first publication.

Expected URL: https://safherofficial.github.io/cat-wizard/

## Repository structure

```text
src/
  main.js           Three.js scene, controls, combat and runtime loop
  gesture.js        one-stroke recognizer and spell templates
  style.css         responsive browser shell and HUD
tests/
  gesture.test.js   gesture classification checks
docs/
  THREEJS.md        development, gameplay and deployment notes
.github/workflows/
  web.yml           tests, build and GitHub Pages deployment
```

## Verification boundary

The project includes executable Node tests and a Vite production build workflow. Passing those checks validates gesture logic and static bundling; it does not replace a real browser playtest for graphics, controls, device performance or balancing.
