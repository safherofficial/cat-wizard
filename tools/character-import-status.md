# New main character import

The new wizard package is being converted on this feature branch. The source FBX and texture remain in `new-character/`; the generated runtime GLB will be placed in `public/assets/new-character.glb` after the Blender build and validation workflow succeeds.

Latest conversion attempt uses the current feature-branch build script.

The conversion script now uses Blender's native FBX importer (ufbx) on Blender 5.

Clip packaging now uses one NLA track per required game animation.
