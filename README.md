# Frog Wizard

**A little magic. A lot of attitude.**

Frog Wizard is a first-person fantasy siege playground. The wizard stands on a natural high point of the supplied landscape and looks down across two opposing armies. Draw a closed Fireball circle over the battlefield; the projectile aims at the centre of the glyph. The world slows while the glyph is being drawn.

## The only world map: The Hills

The game world is rendered from the original `new-character/the_hills.glb` asset. The same GLB is served at `public/assets/the_hills.glb` for the browser build.

There is no procedural meadow, generated valley, synthetic terrain mesh, streamed terrain chunk, generated forest, tree scatter, rock scatter, artificial overlook ridge or fallback map. The game does not substitute a different ground when the GLB is missing: the loading screen remains in an error state and asks for a retry.

The original mesh triangles are sampled into a compact height-query grid for gameplay only. The grid is not rendered and does not create another map. Soldier grounding, mage movement, ragdolls, Fireball impacts, debris and the castle foundation all read ground height from The Hills GLB.

The siege remains covered by the loading screen until the Hills map, rigged soldier model, golden staff and spellbook have all downloaded, parsed, fitted and attached. The renderer then compiles the scene shaders and warms the visible GPU resources before enabling gameplay. A failed required asset blocks startup and exposes a retry action rather than silently starting with fallback content. The third-person player rig is intentionally not downloaded in the current first-person mode because it is not rendered.

At load time, a placement solver searches the imported landscape for a continuous, relatively level valley with a clear approach and a higher natural overlook. It moves the existing siege formation as one unit so the established army spacing and castle relationship remain intact. The wizard starts on the selected natural high ground, facing the enemy lines, and can reposition within a small radius without walking down into the armies.

## Battlefield

- **160 allied soldiers** form the blue attacking force.
- **250 defenders** form three compact red battalions: 84 infantry, 83 spearmen and 83 archers.
- Four destructible defensive assets reinforce the enemy line: two archer towers, a field ballista and a reinforced barricade.
- The castle is a **12-part destructible structure**: its foundation and approach, four towers, five wall sections, a gatehouse and a central keep. Fireball blasts deal amplified masonry damage and collapse sections into physical rubble; a focused siege can bring down the entire castle.
- Fireball casualties are resolved from each living soldier's world position and the actual impact point. The blast can eliminate both enemy and allied troops; friendly fire matters.
- The siege succeeds only after at least **100 of the original 250 defenders** have been eliminated and the surviving allied force is stronger than the remaining defenders plus surviving defensive-structure value.
- When all three valid Fireball casts have resolved, the battle verdict appears. Surviving allied troops advance after a victory or retreat after a defeat.

## Controls and magic

- Desktop movement uses WASD or arrow keys relative to camera facing; hold Shift to run.
- Hold the right mouse button and drag to look around.
- Touch movement is on the left; draw the Fireball circle with one finger on the right.
- The Fireball glyph is drawn by holding the left mouse button, tracing a complete closed circle around the target, then releasing. A live target marker and ballistic trajectory preview show the projected impact.
- During glyph drawing the 3D world slows to 15%; time eases back over 250 ms after release or cancellation.
- Fireball has layered procedural flames, embers, a moving particle trail and impact burst. These are spell effects, not a second map or terrain system.

## First-person staff and spellbook

The procedural wand and book have been replaced by the supplied `golden_daim_staff.glb` and `the_paladins_big_book_of_spells.glb`. Both are served from `public/assets/`, loaded asynchronously, and normalized to the first-person hand mounts. The Fireball charge effect is attached to the new staff's measured tip, so its visual origin and projectile launch point stay aligned while the staff sways.

## Main character source and runtime asset

The current protagonist is the green-robed wizard supplied in `new-character/6-Final.zip`. The conversion script `tools/build-new-character.py` creates the runtime skeletal clips (Idle, Walk, Run, Cast and Hit) before exporting a self-contained glTF 2.0 binary at `public/assets/new-character.glb`.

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

## Verification boundary

Node tests cover the source GLB, imported terrain sampling, battlefield placement, glyph recognition, trajectory math, swept collision, fire mechanics and VFX configuration. The production build workflow validates bundling; neither replaces a real browser playtest for final map composition, aiming feel, graphics or device performance.
