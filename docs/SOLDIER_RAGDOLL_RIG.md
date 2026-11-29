# Soldier skeletal ragdoll

The siege army now uses `public/assets/soldier-rigged.glb`. The original static
asset (`public/assets/soldier.glb` and `new-character/soldier.glb`) is preserved
as the untouched source.

## Rig layout

The runtime model contains one textured skinned mesh (1,163 exported vertices,
575 triangles) and a 20-bone hierarchy: root, pelvis, spine, chest, neck, head,
and clavicle / upper-arm / forearm / hand / thigh / shin / foot chains on both
sides. All mesh vertices have normalized JOINTS_0 / WEIGHTS_0 skin data, with
up to two primary influences per vertex and smooth blending at the joints.

Every casualty receives 19 independent runtime joint states. Each joint has
its own angular impulse, spring stiffness, damping and rotation limits. The
blast drives the torso and limbs differently; the first ground impact adds a
secondary impulse, while air / ground / rest phases progressively damp the
motion. The existing whole-body blast trajectory, terrain support, body-rest
delay and fade-out remain in place.

Skinned troop instances are cloned with Three.js `SkeletonUtils.clone`, so
casualty poses never leak into surviving soldiers. Frustum culling is disabled
for the skinned mesh because the bind-pose bounds do not contain every ragdoll
pose.

## Rebuild the rig

With Blender 4.5.9 LTS available, run from the repository root:

```bash
blender -b -t 2 --python tools/build-soldier-rig.py -- \
  public/assets/soldier.glb \
  public/assets/soldier-rigged.glb \
  tools/soldier-rig-report.json
```

The build script preserves the source texture/materials, generates the armature
and smooth skin weights, exports GLB 2.0, and writes a validation report.
