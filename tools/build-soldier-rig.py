import bpy
import json
import math
import os
import sys
import traceback
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
source = args[0] if len(args) > 0 else '/home/user/cat-wizard/public/assets/soldier.glb'
output = args[1] if len(args) > 1 else '/home/user/cat-wizard/public/assets/soldier-rigged.glb'
report_path = args[2] if len(args) > 2 else '/home/user/cat-wizard/tools/soldier-rig-report.json'

# Start with a clean scene and import the real supplied GLB, preserving its UVs/materials.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=source)
meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and len(obj.data.vertices) > 100]
if len(meshes) != 1:
    raise RuntimeError(f'Expected one soldier mesh, found {len(meshes)}')
mesh = meshes[0]

# Bake the GLB scene's Y-up conversion into vertex positions, so the new Blender
# armature uses Blender's native Z-up coordinates with no inherited parent rotation.
world_matrix = mesh.matrix_world.copy()
mesh.data.transform(world_matrix)
mesh.parent = None
mesh.matrix_world = Matrix.Identity(4)
mesh.name = 'SoldierBody_Skinned'
mesh.data.name = 'SoldierBody_SkinnedMesh'
bpy.context.view_layer.update()

points = [vertex.co.copy() for vertex in mesh.data.vertices]
minimum = Vector(tuple(min(point[i] for point in points) for i in range(3)))
maximum = Vector(tuple(max(point[i] for point in points) for i in range(3)))
height = maximum.z - minimum.z
if not math.isfinite(height) or height < 1:
    raise RuntimeError(f'Soldier height axis is not Z-up after transform: {height}')
center_x = (minimum.x + maximum.x) * 0.5
center_y = (minimum.y + maximum.y) * 0.5
mesh.data.transform(Matrix.Translation(Vector((-center_x, -center_y, -minimum.z))))
mesh.data.update()

# Dimensions are generated relative to the measured soldier height, so the rig
# remains aligned even if the source asset is later replaced by a resized variant.
def z(v): return height * v
sx = height * 0.12
# Rig forward is local -Y; the body mesh's front/back remains unchanged.
bones = {
    'root': ((0, 0, z(0.035)), (0, 0, z(0.43)), None),
    'pelvis': ((0, 0, z(0.39)), (0, 0, z(0.49)), 'root'),
    'spine': ((0, 0, z(0.46)), (0, 0, z(0.65)), 'pelvis'),
    'chest': ((0, 0, z(0.63)), (0, 0, z(0.75)), 'spine'),
    'neck': ((0, 0, z(0.74)), (0, 0, z(0.83)), 'chest'),
    'head': ((0, 0, z(0.81)), (0, 0, z(0.965)), 'neck'),
}
for side, sign in (('L', -1), ('R', 1)):
    shoulder = sign * sx * 0.92
    elbow = sign * sx * 1.55
    wrist = sign * sx * 1.72
    hip = sign * sx * 0.58
    knee = sign * sx * 0.64
    ankle = sign * sx * 0.67
    bones[f'clavicle.{side}'] = ((0, 0, z(0.72)), (shoulder, 0, z(0.715)), 'chest')
    bones[f'upper_arm.{side}'] = ((shoulder, 0, z(0.715)), (elbow, 0, z(0.575)), f'clavicle.{side}')
    bones[f'forearm.{side}'] = ((elbow, 0, z(0.575)), (wrist, 0, z(0.445)), f'upper_arm.{side}')
    bones[f'hand.{side}'] = ((wrist, 0, z(0.445)), (sign * sx * 1.94, -height * 0.035, z(0.405)), f'forearm.{side}')
    bones[f'thigh.{side}'] = ((hip, 0, z(0.435)), (knee, 0, z(0.245)), 'pelvis')
    bones[f'shin.{side}'] = ((knee, 0, z(0.245)), (ankle, 0, z(0.055)), f'thigh.{side}')
    bones[f'foot.{side}'] = ((ankle, 0, z(0.055)), (ankle, -height * 0.085, z(0.035)), f'shin.{side}')

arm_data = bpy.data.armatures.new('Soldier_Ragdoll_Skeleton')
armature = bpy.data.objects.new('Soldier_Ragdoll_Skeleton', arm_data)
bpy.context.scene.collection.objects.link(armature)
bpy.context.view_layer.objects.active = armature
armature.select_set(True)
mesh.select_set(False)
arm_data.display_type = 'OCTAHEDRAL'
armature.show_in_front = True
bpy.ops.object.mode_set(mode='EDIT')
created = {}
for name, (head, tail, parent_name) in bones.items():
    bone = arm_data.edit_bones.new(name)
    bone.head = Vector(head)
    bone.tail = Vector(tail)
    bone.use_deform = name != 'root'
    if parent_name:
        bone.parent = created[parent_name]
        if name.startswith(('thigh.', 'clavicle.')):
            bone.use_connect = False
    created[name] = bone
bpy.ops.object.mode_set(mode='OBJECT')

# Smooth, bounded segment weights are used instead of heat weights because this
# source is one merged armour mesh with many disconnected low-poly islands.
# Every vertex receives up to four normalized bone influences.
weight_method = 'smooth-segment-weights'
mesh.parent = armature
mesh.matrix_parent_inverse = armature.matrix_world.inverted()
deform_bones = {name: values for name, values in bones.items() if name != 'root'}
segments = []
for name, (head, tail, parent_name) in deform_bones.items():
    a, b = Vector(head), Vector(tail)
    if name.startswith(('hand.', 'foot.')):
        radius = height * 0.11
    elif name.startswith(('upper_arm.', 'forearm.', 'thigh.', 'shin.')):
        radius = height * 0.145
    else:
        radius = height * 0.205
    segments.append((name, a, b, radius))
groups = {name: mesh.vertex_groups.new(name=name) for name, *_ in segments}
for vertex in mesh.data.vertices:
    point = vertex.co
    weights = []
    for name, a, b, radius in segments:
        ab = b - a
        denom = max(ab.length_squared, 1e-8)
        t = max(0.0, min(1.0, (point - a).dot(ab) / denom))
        distance = (point - (a + ab * t)).length
        value = math.exp(-((distance / radius) ** 2) * 1.05)
        weights.append((name, value, distance))
    weights.sort(key=lambda item: item[2])
    nearest = weights[:2]
    if not nearest:
        raise RuntimeError(f'No deform bone influence for vertex {vertex.index}')
    # Use Gaussian falloff while preventing vanishingly small weights from
    # dominating normalized values on distant surface vertices.
    selected = [(name, max(value, 0.0001)) for name, value, _ in nearest]
    total = sum(value for _, value in selected)
    for name, value in selected:
        groups[name].add([vertex.index], value / total, 'REPLACE')

# Ensure armature modifier and vertex groups are present exactly once.
modifiers = [modifier for modifier in mesh.modifiers if modifier.type == 'ARMATURE']
if not modifiers:
    modifier = mesh.modifiers.new('Soldier_Skeletal_Deformation', 'ARMATURE')
    modifier.object = armature
else:
    modifiers[0].object = armature
    for modifier in modifiers[1:]: mesh.modifiers.remove(modifier)

# Conservative deformation settings for a rigid low-poly armour asset.
armature.data.pose_position = 'POSE'
armature.show_in_front = False
mesh.parent = armature
mesh.matrix_parent_inverse = armature.matrix_world.inverted()

# Validate the rig before export.
if len(armature.data.bones) != len(bones):
    raise RuntimeError('Rig bone count mismatch')
if not mesh.vertex_groups:
    raise RuntimeError('Rig has no vertex groups')
weighted_vertices = sum(1 for vertex in mesh.data.vertices if len(vertex.groups) > 0)
if weighted_vertices != len(mesh.data.vertices):
    raise RuntimeError(f'Only {weighted_vertices}/{len(mesh.data.vertices)} vertices have skin weights')

# Add explicit extras on the exported mesh through Blender names, useful for runtime discovery.
mesh['ragdollRigVersion'] = 1
armature['ragdollRigVersion'] = 1
armature['ragdollBoneNames'] = json.dumps(list(bones.keys()))

bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True)
armature.select_set(True)
bpy.context.view_layer.objects.active = armature
os.makedirs(os.path.dirname(output), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=output,
    export_format='GLB',
    export_apply=False,
    export_skins=True,
    export_animations=False,
    export_materials='EXPORT',
    export_cameras=False,
    export_lights=False,
    export_yup=True
)
report = {
    'source': source,
    'output': output,
    'blenderVersion': bpy.app.version_string,
    'vertices': len(mesh.data.vertices),
    'triangles': sum(len(poly.vertices) - 2 for poly in mesh.data.polygons),
    'bones': list(bones.keys()),
    'boneCount': len(bones),
    'weightedVertices': weighted_vertices,
    'weightMethod': weight_method,
    'height': height,
    'dimensions': [float(v) for v in mesh.dimensions],
    'materials': [material.name for material in mesh.data.materials],
    'outputBytes': os.path.getsize(output)
}
with open(report_path, 'w') as stream:
    json.dump(report, stream, indent=2)
print('RIG_REPORT', json.dumps(report))
