import argparse
import json
import math
import os
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector


def arguments():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--fbx", required=True)
    parser.add_argument("--texture", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--report", required=True)
    parser.add_argument("--preview-dir", required=True)
    return parser.parse_args(argv)


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.actions, bpy.data.materials, bpy.data.images, bpy.data.meshes, bpy.data.armatures):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def world_mesh_bounds(objects):
    points = []
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        if obj.type != "MESH":
            continue
        evaluated = obj.evaluated_get(depsgraph)
        for corner in evaluated.bound_box:
            points.append(evaluated.matrix_world @ Vector(corner))
    if not points:
        raise RuntimeError("FBX contains no mesh geometry.")
    minimum = Vector((
        min(point.x for point in points),
        min(point.y for point in points),
        min(point.z for point in points),
    ))
    maximum = Vector((
        max(point.x for point in points),
        max(point.y for point in points),
        max(point.z for point in points),
    ))
    return minimum, maximum


def bind_character_texture(texture_path):
    image = bpy.data.images.load(texture_path, check_existing=True)
    image.name = "NewWizard_BaseColor"
    image.colorspace_settings.name = "sRGB"
    image.pack()

    assigned = []
    for material in bpy.data.materials:
        if "bakepainting" not in material.name.lower():
            continue
        if material.name.lower().endswith(".001"):
            continue
        material.use_nodes = True
        nodes = material.node_tree.nodes
        principled = nodes.get("Principled BSDF")
        if principled is None:
            principled = nodes.new("ShaderNodeBsdfPrincipled")
            output = nodes.get("Material Output") or nodes.new("ShaderNodeOutputMaterial")
            material.node_tree.links.new(principled.outputs["BSDF"], output.inputs["Surface"])
        texture_node = next(
            (node for node in nodes if node.type == "TEX_IMAGE" and node.image is not None),
            None
        )
        if texture_node is None:
            texture_node = nodes.new("ShaderNodeTexImage")
        texture_node.image = image
        texture_node.interpolation = "Linear"
        texture_node.extension = "REPEAT"
        material.node_tree.links.new(texture_node.outputs["Color"], principled.inputs["Base Color"])

        # The supplied character base-color image is RGB, not RGBA. FBX import
        # can leave an unrelated transparency connection on Principled Alpha,
        # causing Blender's glTF exporter to mark this opaque material as BLEND.
        # Remove that stale connection; preserve real alpha only for RGBA input.
        alpha_socket = principled.inputs.get("Alpha")
        if alpha_socket:
            for link in list(alpha_socket.links):
                material.node_tree.links.remove(link)
            alpha_socket.default_value = 1.0
        if image.channels == 4 and alpha_socket:
            material.node_tree.links.new(texture_node.outputs["Alpha"], alpha_socket)
            if hasattr(material, "blend_method"):
                material.blend_method = "CLIP"
        elif hasattr(material, "blend_method"):
            material.blend_method = "OPAQUE"

        principled.inputs["Roughness"].default_value = 0.82
        assigned.append(material.name)

    if not assigned:
        raise RuntimeError("Could not locate the FBX BakePainting material to receive the supplied base-color texture.")
    return image, assigned


def parent_to_root(objects):
    roots = [obj for obj in objects if obj.parent is None]
    root = bpy.data.objects.new("NewWizardCharacterRoot", None)
    bpy.context.scene.collection.objects.link(root)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.2

    for obj in roots:
        original_world = obj.matrix_world.copy()
        obj.parent = root
        obj.matrix_parent_inverse = root.matrix_world.inverted()
        obj.matrix_world = original_world

    bpy.context.view_layer.update()
    minimum, maximum = world_mesh_bounds(objects)
    height = maximum.z - minimum.z
    if not math.isfinite(height) or height <= 0.05:
        raise RuntimeError(f"Invalid source character height: {height}")

    scale = 2.3 / height
    root.scale = (scale, scale, scale)
    root.location.z = -minimum.z * scale
    bpy.context.view_layer.update()
    return root, height, scale


def rotate_pose_bone_about_character_axis(armature, bone_name, world_axis, angle):
    pose_bone = armature.pose.bones.get(bone_name)
    rest_bone = armature.data.bones.get(bone_name)
    if pose_bone is None or rest_bone is None:
        return False

    armature_rotation = armature.matrix_world.to_3x3()
    axis_in_armature = (armature_rotation.inverted() @ Vector(world_axis)).normalized()
    delta_in_armature = Quaternion(axis_in_armature, angle)
    rest_rotation = rest_bone.matrix_local.to_quaternion()
    local_delta = rest_rotation.inverted() @ delta_in_armature @ rest_rotation

    pose_bone.rotation_mode = "QUATERNION"
    pose_bone.rotation_quaternion = local_delta @ pose_bone.rotation_quaternion
    return True


def set_arm_relax_pose(armature, amount_degrees, swing_degrees=0.0, left_swing=0.0, side_amounts=None):
    left_swing = math.radians(left_swing)
    side_amounts = side_amounts or {}

    for side, swing_value in (("L", left_swing), ("R", -left_swing)):
        amount = math.radians(float(side_amounts.get(side, amount_degrees)))
        shoulder = f"shoulder.{side}"
        upper_arm = f"upper_arm.{side}"
        bone = armature.data.bones.get(shoulder)
        if bone:
            side_sign = 1.0 if bone.head_local.x > 0 else -1.0
            rotate_pose_bone_about_character_axis(
                armature, shoulder, (0, 1, 0), side_sign * (amount * 0.45 + swing_value)
            )
        bone = armature.data.bones.get(upper_arm)
        if bone:
            side_sign = 1.0 if bone.head_local.x > 0 else -1.0
            rotate_pose_bone_about_character_axis(
                armature, upper_arm, (0, 1, 0), side_sign * (amount * 0.9 + swing_value)
            )


def find_staff_and_hand_side(meshes, armature):
    staff_objects = [
        obj for obj in meshes
        if any(token in obj.name.lower() for token in ("staff", "wand"))
    ]
    if not staff_objects:
        raise RuntimeError("The supplied character has no Staff/Wand mesh to attach to the rig.")

    primary_staff = next(
        (obj for obj in staff_objects if obj.name.lower().split(".")[0] == "staff"),
        staff_objects[0]
    )
    bounds = [Vector(corner) for corner in primary_staff.bound_box]
    local_center = sum(bounds, Vector((0.0, 0.0, 0.0))) / len(bounds)
    staff_center_world = primary_staff.matrix_world @ local_center

    distances = {}
    for side in ("L", "R"):
        hand = armature.pose.bones.get(f"hand.{side}")
        if hand is None:
            continue
        hand_head_world = armature.matrix_world @ hand.head
        distances[side] = (staff_center_world - hand_head_world).length

    if not distances:
        raise RuntimeError("The humanoid rig has no usable left or right hand bone.")
    hand_side = min(distances, key=distances.get)
    return staff_objects, primary_staff, hand_side, distances


def evaluated_palm_center(hand_meshes, armature, hand_side):
    hand_bone_name = f"hand.{hand_side}"
    depsgraph = bpy.context.evaluated_depsgraph_get()
    weighted_points = []
    total_weight = 0.0
    weighted_center = Vector((0.0, 0.0, 0.0))
    influenced_vertices = 0

    for hand_mesh in hand_meshes:
        vertex_group = hand_mesh.vertex_groups.get(hand_bone_name)
        if vertex_group is None:
            continue
        evaluated_object = hand_mesh.evaluated_get(depsgraph)
        evaluated_mesh = evaluated_object.to_mesh()
        try:
            source_vertices = hand_mesh.data.vertices
            for vertex in evaluated_mesh.vertices:
                source_vertex = source_vertices[vertex.index]
                weight = sum(
                    assignment.weight
                    for assignment in source_vertex.groups
                    if assignment.group == vertex_group.index
                )
                if weight < 0.05:
                    continue
                world_position = evaluated_object.matrix_world @ vertex.co
                weighted_center += world_position * weight
                total_weight += weight
                influenced_vertices += 1
        finally:
            evaluated_object.to_mesh_clear()

    if total_weight > 1e-6 and influenced_vertices >= 4:
        return weighted_center / total_weight, {
            "method": "evaluated-hand-mesh-weights",
            "vertex_count": influenced_vertices,
        }

    hand_pose = armature.pose.bones.get(hand_bone_name)
    if hand_pose is None:
        raise RuntimeError(f"Cannot locate palm geometry or bone {hand_bone_name}.")
    hand_head_world = armature.matrix_world @ hand_pose.head
    hand_tail_world = armature.matrix_world @ hand_pose.tail
    return hand_head_world.lerp(hand_tail_world, 0.46), {
        "method": "hand-bone-midpoint-fallback",
        "vertex_count": 0,
    }


def prop_long_axis_world(prop):
    local_bounds = [Vector(corner) for corner in prop.bound_box]
    local_min = Vector(tuple(min(point[i] for point in local_bounds) for i in range(3)))
    local_max = Vector(tuple(max(point[i] for point in local_bounds) for i in range(3)))
    local_size = local_max - local_min
    axis_index = max(range(3), key=lambda index: local_size[index])
    if local_size[axis_index] <= 1e-5:
        raise RuntimeError(f"{prop.name} has no measurable long axis.")
    local_axis = Vector((0.0, 0.0, 0.0))
    local_axis[axis_index] = 1.0
    return (prop.matrix_world.to_3x3() @ local_axis).normalized()


def curl_fingers_toward_prop_axis(armature, hand_meshes, prop, hand_side, curl_strength=1.0):
    # Curl each finger chain toward the long axis of the prop passing through
    # the palm. The same geometry-based grip works for the Staff shaft and the
    # Book spine, while each hand retains its own captured pose.
    palm_center, palm_source = evaluated_palm_center(hand_meshes, armature, hand_side)
    prop_axis = prop_long_axis_world(prop)
    chains = (
        (f"hand.{hand_side}.001", f"hand.{hand_side}.002", 34.0 * curl_strength, 42.0 * curl_strength),
        (f"hand.{hand_side}.003", f"hand.{hand_side}.004", 34.0 * curl_strength, 42.0 * curl_strength),
        (f"hand.{hand_side}.005", f"hand.{hand_side}.006", 34.0 * curl_strength, 42.0 * curl_strength),
        (f"hand.{hand_side}.007", f"hand.{hand_side}.008", 34.0 * curl_strength, 42.0 * curl_strength),
        (f"hand.{hand_side}.009", f"hand.{hand_side}.010", 28.0 * curl_strength, 36.0 * curl_strength),
    )
    applied = []

    for base_name, middle_name, base_degrees, middle_degrees in chains:
        base_bone = armature.pose.bones.get(base_name)
        middle_bone = armature.pose.bones.get(middle_name)
        if base_bone is None or middle_bone is None:
            continue

        base_head = armature.matrix_world @ base_bone.head
        base_tail = armature.matrix_world @ base_bone.tail
        base_direction = (base_tail - base_head).normalized()
        base_midpoint = base_head.lerp(base_tail, 0.55)
        base_axis_point = palm_center + prop_axis * (base_midpoint - palm_center).dot(prop_axis)
        base_target = base_axis_point - base_midpoint
        base_target -= base_direction * base_target.dot(base_direction)

        if base_target.length < 1e-4:
            continue
        base_rotation_axis = base_direction.cross(base_target.normalized())
        if base_rotation_axis.length < 1e-4:
            continue
        base_rotation_axis.normalize()
        rotate_pose_bone_about_character_axis(
            armature, base_name, base_rotation_axis, math.radians(base_degrees)
        )
        bpy.context.view_layer.update()

        middle_head = armature.matrix_world @ middle_bone.head
        middle_tail = armature.matrix_world @ middle_bone.tail
        middle_direction = (middle_tail - middle_head).normalized()
        middle_midpoint = middle_head.lerp(middle_tail, 0.55)
        middle_axis_point = palm_center + prop_axis * (middle_midpoint - palm_center).dot(prop_axis)
        middle_target = middle_axis_point - middle_midpoint
        middle_target -= middle_direction * middle_target.dot(middle_direction)

        if middle_target.length < 1e-4:
            continue
        middle_rotation_axis = middle_direction.cross(middle_target.normalized())
        if middle_rotation_axis.length < 1e-4:
            continue
        middle_rotation_axis.normalize()
        rotate_pose_bone_about_character_axis(
            armature, middle_name, middle_rotation_axis, math.radians(middle_degrees)
        )
        bpy.context.view_layer.update()

        applied.append({
            "base_bone": base_name,
            "middle_bone": middle_name,
            "base_curl_degrees": base_degrees,
            "middle_curl_degrees": middle_degrees,
        })

    if len(applied) < 4:
        raise RuntimeError(
            f"Could curl only {len(applied)} finger chains on hand.{hand_side}; expected at least four."
        )
    return {
        "hand_side": hand_side,
        "palm_target_source": palm_source,
        "prop_axis_world": [round(value, 5) for value in prop_axis],
        "prop": prop.name,
        "curl_strength": round(curl_strength, 3),
        "curled_chains": applied,
    }


def capture_hand_grip_pose(armature, hand_side):
    names = [f"hand.{hand_side}.{index:03d}" for index in range(1, 11)]
    rotations = {}
    for name in names:
        pose_bone = armature.pose.bones.get(name)
        if pose_bone is not None:
            rotations[name] = pose_bone.rotation_quaternion.copy()
    if len(rotations) < 8:
        raise RuntimeError(
            f"Only {len(rotations)} finger joints were captured on hand.{hand_side}; expected eight or more."
        )
    return rotations


def attach_staff_to_hand(staff_objects, primary_staff, hand_meshes, armature, hand_side, ground_height=0.035):
    hand_bone_name = f"hand.{hand_side}"
    hand_pose = armature.pose.bones.get(hand_bone_name)
    if hand_pose is None:
        raise RuntimeError(f"Cannot attach the Staff: bone {hand_bone_name} is missing.")

    # Align to the deformed palm mesh, not merely the wrist-bone origin. This
    # accounts for the hand mesh's real skin weights and the posed elbow.
    hand_grip_world, palm_source = evaluated_palm_center(hand_meshes, armature, hand_side)

    # Find the Staff's true long local axis, then align the palm with a point
    # along it that leaves the lower tip close to the floor.
    local_bounds = [Vector(corner) for corner in primary_staff.bound_box]
    local_min = Vector(tuple(min(point[i] for point in local_bounds) for i in range(3)))
    local_max = Vector(tuple(max(point[i] for point in local_bounds) for i in range(3)))
    local_size = local_max - local_min
    axis_index = max(range(3), key=lambda index: local_size[index])
    if local_size[axis_index] <= 1e-5:
        raise RuntimeError("The Staff mesh has no measurable long axis.")

    local_axis = Vector((0.0, 0.0, 0.0))
    local_axis[axis_index] = 1.0
    world_axis = primary_staff.matrix_world.to_3x3() @ local_axis
    if abs(world_axis.z) < 0.5:
        raise RuntimeError("The Staff long axis is not vertical enough for a grounded wizard hold.")

    if world_axis.z >= 0:
        local_bottom = local_min[axis_index]
        local_top = local_max[axis_index]
    else:
        local_bottom = local_max[axis_index]
        local_top = local_min[axis_index]

    vertical_span = abs(world_axis.z) * local_size[axis_index]
    if vertical_span <= 1e-4:
        raise RuntimeError("The Staff has an invalid vertical span.")

    grip_fraction = max(0.12, min(0.88, (hand_grip_world.z - ground_height) / vertical_span))
    local_grip = (local_min + local_max) * 0.5
    local_grip[axis_index] = local_bottom + (local_top - local_bottom) * grip_fraction
    current_grip_world = primary_staff.matrix_world @ local_grip
    translation_delta = hand_grip_world - current_grip_world

    attached_names = []
    for staff in staff_objects:
        target_world = staff.matrix_world.copy()
        target_world.translation += translation_delta
        staff.parent = armature
        staff.parent_type = "BONE"
        staff.parent_bone = hand_bone_name
        staff.matrix_parent_inverse = Matrix.Identity(4)
        staff.matrix_world = target_world
        attached_names.append(staff.name)

    bpy.context.view_layer.update()
    aligned_grip_world = primary_staff.matrix_world @ local_grip
    grip_error = (aligned_grip_world - hand_grip_world).length
    staff_bottom_world_z = min(
        (primary_staff.matrix_world @ Vector(corner)).z
        for corner in primary_staff.bound_box
    )
    if grip_error > 0.025:
        raise RuntimeError(
            f"Staff-to-hand alignment failed: {grip_error:.4f} m error at {hand_bone_name}."
        )

    return {
        "staff_objects": attached_names,
        "hand_bone": hand_bone_name,
        "palm_target_source": palm_source,
        "grip_fraction_from_bottom": round(grip_fraction, 4),
        "grip_error_m": round(grip_error, 5),
        "staff_bottom_world_z_m": round(staff_bottom_world_z, 4),
        "hand_grip_world": [round(value, 4) for value in hand_grip_world],
    }


def attach_book_to_hand(book_meshes, primary_book, hand_meshes, armature, hand_side):
    """
    Put the Book upright in the free hand: its long axis points up, its cover
    faces forward, and a long spine edge is aligned to the evaluated palm.
    Rotate around the grip point so the fingers stay exactly on the edge.
    """
    hand_bone_name = f"hand.{hand_side}"
    if armature.pose.bones.get(hand_bone_name) is None:
        raise RuntimeError(f"Cannot attach the Book: bone {hand_bone_name} is missing.")

    palm_center, palm_source = evaluated_palm_center(hand_meshes, armature, hand_side)
    local_bounds = [Vector(corner) for corner in primary_book.bound_box]
    local_min = Vector(tuple(min(point[i] for point in local_bounds) for i in range(3)))
    local_max = Vector(tuple(max(point[i] for point in local_bounds) for i in range(3)))
    local_size = local_max - local_min
    long_axis_index = max(range(3), key=lambda index: local_size[index])
    if local_size[long_axis_index] <= 1e-5:
        raise RuntimeError("The Book mesh has no measurable long axis.")

    # Grip the BACK long edge, not the cover-facing edge. Once the book is
    # turned upright with its cover facing -Y, this puts the palm behind the
    # cover and lets the fingers curl around the visible spine/edge.
    cross_axes = [index for index in range(3) if index != long_axis_index]
    thickness_axis_index = min(cross_axes, key=lambda index: local_size[index])
    width_axes = [index for index in cross_axes if index != thickness_axis_index]
    if len(width_axes) != 1:
        raise RuntimeError("Could not resolve the Book's width and thickness axes.")
    width_axis_index = width_axes[0]
    back_thickness_value = local_min[thickness_axis_index]
    candidates = []
    for width_side, width_value in (("min", local_min[width_axis_index]), ("max", local_max[width_axis_index])):
        local_start = local_min.copy()
        local_end = local_min.copy()
        local_start[long_axis_index] = local_min[long_axis_index]
        local_end[long_axis_index] = local_max[long_axis_index]
        local_start[thickness_axis_index] = back_thickness_value
        local_end[thickness_axis_index] = back_thickness_value
        local_start[width_axis_index] = width_value
        local_end[width_axis_index] = width_value

        world_start = primary_book.matrix_world @ local_start
        world_end = primary_book.matrix_world @ local_end
        edge_vector = world_end - world_start
        edge_length_sq = edge_vector.length_squared
        if edge_length_sq <= 1e-10:
            continue
        edge_t = max(0.0, min(1.0, (palm_center - world_start).dot(edge_vector) / edge_length_sq))
        closest_world = world_start + edge_vector * edge_t
        candidates.append({
            "distance": (palm_center - closest_world).length,
            "local_point": local_start.lerp(local_end, edge_t),
            "world_point": closest_world,
            "edge": f"back_{width_side}",
            "axis_world": edge_vector.normalized(),
        })

    if not candidates:
        raise RuntimeError("Could not resolve a usable long edge on the Book mesh.")
    selected = min(candidates, key=lambda candidate: candidate["distance"])
    translation_delta = palm_center - selected["world_point"]

    # The source FBX Book is lying almost flat. Reorient its long edge vertically
    # and its thin spine/face normal toward the front of the character (-Y).
    # First align the long axis, then roll around it until the cover faces forward.
    thickness_axis_index = min(range(3), key=lambda index: local_size[index])
    local_long_axis = Vector((0.0, 0.0, 0.0))
    local_long_axis[long_axis_index] = 1.0
    local_normal_axis = Vector((0.0, 0.0, 0.0))
    local_normal_axis[thickness_axis_index] = 1.0

    world_basis = primary_book.matrix_world.to_3x3()
    current_long_axis = (world_basis @ local_long_axis).normalized()
    current_normal = (world_basis @ local_normal_axis).normalized()
    target_long_axis = Vector((0.0, 0.0, -1.0))
    target_front_normal = Vector((0.0, -1.0, 0.0))

    align_long = current_long_axis.rotation_difference(target_long_axis)
    aligned_normal = align_long @ current_normal
    aligned_normal -= target_long_axis * aligned_normal.dot(target_long_axis)
    target_front_normal -= target_long_axis * target_front_normal.dot(target_long_axis)
    if aligned_normal.length < 1e-5 or target_front_normal.length < 1e-5:
        raise RuntimeError("Cannot orient the Book cover relative to its grip edge.")
    aligned_normal.normalize()
    target_front_normal.normalize()
    roll_angle = math.atan2(
        target_long_axis.dot(aligned_normal.cross(target_front_normal)),
        aligned_normal.dot(target_front_normal)
    )
    align_front = Quaternion(target_long_axis, roll_angle)
    book_rotation_delta = align_front @ align_long
    rotation_matrix = book_rotation_delta.to_matrix().to_4x4()
    rotate_around_grip = (
        Matrix.Translation(palm_center)
        @ rotation_matrix
        @ Matrix.Translation(-palm_center)
    )

    attached_names = []
    for book in book_meshes:
        target_world = book.matrix_world.copy()
        target_world.translation += translation_delta
        target_world = rotate_around_grip @ target_world
        book.parent = armature
        book.parent_type = "BONE"
        book.parent_bone = hand_bone_name
        book.matrix_parent_inverse = Matrix.Identity(4)
        book.matrix_world = target_world
        attached_names.append(book.name)

    bpy.context.view_layer.update()
    aligned_grip_world = primary_book.matrix_world @ selected["local_point"]
    grip_error = (aligned_grip_world - palm_center).length
    final_long_axis = (primary_book.matrix_world.to_3x3() @ local_long_axis).normalized()
    final_normal = (primary_book.matrix_world.to_3x3() @ local_normal_axis).normalized()
    vertical_alignment = abs(final_long_axis.dot(Vector((0.0, 0.0, 1.0))))
    front_alignment = final_normal.dot(Vector((0.0, -1.0, 0.0)))
    if grip_error > 0.025:
        raise RuntimeError(
            f"Book-to-hand alignment failed: {grip_error:.4f} m error at {hand_bone_name}."
        )
    if vertical_alignment < 0.97 or front_alignment < 0.97:
        raise RuntimeError(
            "Book orientation is invalid: vertical alignment "
            f"{vertical_alignment:.4f}, front alignment {front_alignment:.4f}."
        )
    for book in book_meshes:
        if book.parent != armature or book.parent_type != "BONE" or book.parent_bone != hand_bone_name:
            raise RuntimeError(f"{book.name} failed to attach to {hand_bone_name}.")

    return {
        "meshes": attached_names,
        "armature": armature.name,
        "hand_bone": hand_bone_name,
        "parent_type": "BONE",
        "palm_target_source": palm_source,
        "grip_edge": selected["edge"],
        "book_long_axis_world": [round(value, 5) for value in final_long_axis],
        "book_front_normal_world": [round(value, 5) for value in final_normal],
        "vertical_alignment": round(vertical_alignment, 5),
        "front_alignment": round(front_alignment, 5),
        "grip_distance_before_m": round(selected["distance"], 5),
        "grip_error_m": round(grip_error, 5),
        "palm_center_world": [round(value, 4) for value in palm_center],
        "upright_and_front_facing": True,
        "world_transform_adjusted": True,
    }


def set_bone_sway(armature, bone_name, axis, angle):
    if abs(angle) < 1e-8:
        return
    rotate_pose_bone_about_character_axis(armature, bone_name, axis, angle)


def reset_pose(armature):
    for pose_bone in armature.pose.bones:
        pose_bone.location = (0, 0, 0)
        pose_bone.scale = (1, 1, 1)
        pose_bone.rotation_mode = "QUATERNION"
        pose_bone.rotation_quaternion = (1, 0, 0, 0)


def key_pose(armature, root, frame, root_location, pose_values, hand_grip_pose):
    scene = bpy.context.scene
    scene.frame_set(frame)
    reset_pose(armature)
    root.location = root_location

    set_arm_relax_pose(
        armature,
        pose_values.get("arm_relax", 28.0),
        pose_values.get("arm_swing", 0.0),
        pose_values.get("left_swing", 0.0),
        pose_values.get("arm_relax_sides")
    )
    staff_side = pose_values.get("staff_side")
    staff_elbow_bend = float(pose_values.get("staff_elbow_bend", 42.0))
    book_side = pose_values.get("book_side")
    book_elbow_bend = float(pose_values.get("book_elbow_bend", 58.0))
    for held_side, elbow_bend in (
        (staff_side, staff_elbow_bend),
        (book_side, book_elbow_bend)
    ):
        if not held_side or abs(elbow_bend) <= 1e-4:
            continue
        upper_arm = armature.data.bones.get(f"upper_arm.{held_side}")
        side_sign = 1.0 if upper_arm and upper_arm.head_local.x > 0 else -1.0
        set_bone_sway(
            armature, f"forearm.{held_side}", (0, 1, 0),
            -side_sign * math.radians(elbow_bend)
        )
    set_bone_sway(armature, "spine.002", (1, 0, 0), math.radians(pose_values.get("spine_lean", 0.0)))
    set_bone_sway(armature, "spine.003", (0, 1, 0), math.radians(pose_values.get("spine_twist", 0.0)))
    set_bone_sway(armature, "spine.004", (1, 0, 0), math.radians(pose_values.get("head_tilt", 0.0)))

    # Finger curl is held consistently through Idle, Walk, Run, Cast and Hit.
    for bone_name, rotation in hand_grip_pose.items():
        pose_bone = armature.pose.bones.get(bone_name)
        if pose_bone is not None:
            pose_bone.rotation_mode = "QUATERNION"
            pose_bone.rotation_quaternion = rotation

    animated_bones = (
        "shoulder.L", "shoulder.R",
        "upper_arm.L", "upper_arm.R",
        "forearm.L", "forearm.R",
        "spine.002", "spine.003", "spine.004",
        *hand_grip_pose.keys(),
    )
    for bone_name in animated_bones:
        pose_bone = armature.pose.bones.get(bone_name)
        if pose_bone is not None:
            pose_bone.keyframe_insert(
                data_path="rotation_quaternion",
                frame=frame,
                group=pose_bone.name
            )


def add_action_track(obj, action, name, end_frame):
    animation_data = obj.animation_data_create()
    track = animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.name = name
    strip.action_frame_start = 1
    strip.action_frame_end = end_frame
    strip.frame_start = 1
    strip.blend_type = "REPLACE"
    strip.extrapolation = "NOTHING"
    animation_data.action = None
    return track


def build_animation(armature, root, name, fps, frames, hand_grip_pose, staff_side, book_side):
    frame_end = frames[-1][0]
    scene = bpy.context.scene
    scene.render.fps = fps
    scene.frame_start = 1
    scene.frame_end = frame_end
    for obj in (armature, root):
        if obj.animation_data:
            for existing_track in obj.animation_data.nla_tracks:
                existing_track.mute = True

    arm_action = bpy.data.actions.new(name=f"{name}_Rig")
    root_action = bpy.data.actions.new(name=f"{name}_Root")
    armature.animation_data_create()
    root.animation_data_create()
    armature.animation_data.action = arm_action
    root.animation_data.action = root_action

    base_root = root.location.copy()
    for frame, bob, values in frames:
        pose_values = dict(values)
        pose_values.setdefault("staff_side", staff_side)
        pose_values.setdefault("staff_elbow_bend", 42.0)
        pose_values.setdefault("book_side", book_side)
        pose_values.setdefault("book_elbow_bend", 58.0)
        key_pose(
            armature,
            root,
            frame,
            (base_root.x, base_root.y, base_root.z + bob),
            pose_values,
            hand_grip_pose
        )
        root.keyframe_insert(data_path="location", frame=frame, group="CharacterRoot")

    armature_track = add_action_track(armature, arm_action, name, frame_end)
    root_track = add_action_track(root, root_action, name, frame_end)
    # Keep actions isolated while authoring subsequent clips. The exporter
    # will combine matching track names from the root and skeleton per clip.
    armature_track.mute = True
    root_track.mute = True
    scene.frame_set(1)
    return frame_end


def build_animation_library(armature, root, staff_side, hand_grip_pose):
    fps = 30
    free_side = "R" if staff_side == "L" else "L"
    idle_arm_relax = {staff_side: 36.0, free_side: 58.0}
    clips = {
        "Idle": [
            (1, 0.000, {"arm_relax": 30, "arm_relax_sides": idle_arm_relax, "staff_side": staff_side, "staff_elbow_bend": 42.0, "spine_lean": 0.0, "spine_twist": -0.5, "head_tilt": 0.0}),
            (16, 0.012, {"arm_relax": 30, "arm_relax_sides": idle_arm_relax, "staff_side": staff_side, "staff_elbow_bend": 42.0, "spine_lean": 0.5, "spine_twist": 0.6, "head_tilt": -0.4}),
            (31, 0.000, {"arm_relax": 30, "arm_relax_sides": idle_arm_relax, "staff_side": staff_side, "staff_elbow_bend": 42.0, "spine_lean": 0.0, "spine_twist": -0.5, "head_tilt": 0.0}),
        ],
        "Walk": [
            (1, 0.000, {"arm_relax": 28, "arm_swing": -7, "spine_lean": 1.5, "spine_twist": -1.5}),
            (7, 0.045, {"arm_relax": 28, "arm_swing": 7, "spine_lean": 1.5, "spine_twist": 1.5}),
            (13, 0.000, {"arm_relax": 28, "arm_swing": -7, "spine_lean": 1.5, "spine_twist": -1.5}),
            (19, 0.045, {"arm_relax": 28, "arm_swing": 7, "spine_lean": 1.5, "spine_twist": 1.5}),
            (25, 0.000, {"arm_relax": 28, "arm_swing": -7, "spine_lean": 1.5, "spine_twist": -1.5}),
        ],
        "Run": [
            (1, 0.000, {"arm_relax": 31, "arm_swing": -15, "spine_lean": 4.0, "spine_twist": -2.0}),
            (5, 0.075, {"arm_relax": 31, "arm_swing": 15, "spine_lean": 4.0, "spine_twist": 2.0}),
            (9, 0.000, {"arm_relax": 31, "arm_swing": -15, "spine_lean": 4.0, "spine_twist": -2.0}),
            (13, 0.075, {"arm_relax": 31, "arm_swing": 15, "spine_lean": 4.0, "spine_twist": 2.0}),
            (17, 0.000, {"arm_relax": 31, "arm_swing": -15, "spine_lean": 4.0, "spine_twist": -2.0}),
        ],
        "Cast": [
            (1, 0.000, {"arm_relax": 30, "spine_lean": 0.0, "spine_twist": 0.0}),
            (7, 0.020, {"arm_relax": 20, "left_swing": 8, "spine_lean": -2.0, "spine_twist": -3.0}),
            (15, 0.035, {"arm_relax": 8, "left_swing": 16, "spine_lean": -3.5, "spine_twist": 2.0, "head_tilt": -2.0}),
            (23, 0.000, {"arm_relax": 18, "left_swing": 6, "spine_lean": -1.0, "spine_twist": 0.0}),
            (30, 0.000, {"arm_relax": 30, "spine_lean": 0.0, "spine_twist": 0.0}),
        ],
        "Hit": [
            (1, 0.000, {"arm_relax": 30, "spine_lean": 0.0, "spine_twist": 0.0}),
            (5, -0.035, {"arm_relax": 10, "arm_swing": -11, "spine_lean": 9.0, "spine_twist": -4.0, "head_tilt": 5.0}),
            (11, 0.000, {"arm_relax": 20, "arm_swing": 8, "spine_lean": -5.0, "spine_twist": 3.0, "head_tilt": -2.0}),
            (18, 0.000, {"arm_relax": 30, "spine_lean": 0.0, "spine_twist": 0.0}),
        ],
    }

    for obj in (armature, root):
        if obj.animation_data:
            obj.animation_data_clear()

    end_frames = {}
    for name, frames in clips.items():
        end_frames[name] = build_animation(
            armature, root, name, fps, frames, hand_grip_pose, staff_side, free_side
        )

    reset_pose(armature)
    root.location.z = 0
    bpy.context.scene.frame_set(1)
    for obj in (armature, root):
        for track in obj.animation_data.nla_tracks:
            track.mute = False
    return end_frames


def configure_preview(preview_dir, root):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 8
    scene.render.resolution_x = 900
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.world.color = (0.32, 0.36, 0.34)

    world = scene.world or bpy.data.worlds.new("CharacterPreviewWorld")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.38, 0.43, 0.42, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.55

    floor_mesh = bpy.data.meshes.new("PreviewFloorMesh")
    floor_mesh.from_pydata(
        [(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)],
        [],
        [(0, 1, 2, 3)]
    )
    floor = bpy.data.objects.new("PreviewFloor", floor_mesh)
    scene.collection.objects.link(floor)
    floor_mat = bpy.data.materials.new("PreviewFloorMaterial")
    floor_mat.diffuse_color = (0.24, 0.29, 0.27, 1)
    floor_mat.use_nodes = True
    floor_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.24, 0.29, 0.27, 1)
    floor.data.materials.append(floor_mat)

    def area_light(name, location, energy, size, color):
        light_data = bpy.data.lights.new(name, "AREA")
        light_data.energy = energy
        light_data.shape = "DISK"
        light_data.size = size
        light_data.color = color
        light = bpy.data.objects.new(name, light_data)
        scene.collection.objects.link(light)
        light.location = location
        direction = Vector((0, 0, 1.15)) - light.location
        light.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return light

    area_light("PreviewKey", (3.4, -4.4, 5.8), 520, 4.5, (1.0, 0.82, 0.64))
    area_light("PreviewFill", (-4.2, -2.4, 3.3), 280, 4.0, (0.62, 0.78, 1.0))
    area_light("PreviewRim", (2.0, 3.5, 4.2), 380, 3.0, (0.72, 1.0, 0.82))

    camera_data = bpy.data.cameras.new("CharacterPreviewCamera")
    camera = bpy.data.objects.new("CharacterPreviewCamera", camera_data)
    scene.collection.objects.link(camera)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 3.25
    scene.camera = camera

    target = Vector((0, 0, 1.12))
    distance = 6.0
    views = {
        "front": Vector((0, -distance, 1.5)),
        "threequarter": Vector((distance * 0.62, -distance * 0.78, 1.5)),
        "side": Vector((distance, 0, 1.5)),
        "back": Vector((0, distance, 1.5)),
    }
    os.makedirs(preview_dir, exist_ok=True)
    for name, offset in views.items():
        camera.location = target + offset
        camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(preview_dir, f"new-character-{name}.png")
        scene.frame_set(1)
        bpy.context.view_layer.update()
        bpy.ops.render.render(write_still=True)


def glb_json(path):
    data = Path(path).read_bytes()
    if data[:4] != b"glTF":
        raise RuntimeError("Exported file is not a GLB container.")
    version, total_length = struct.unpack_from("<II", data, 4)
    if version != 2 or total_length != len(data):
        raise RuntimeError("Invalid GLB header.")
    chunk_length, chunk_type = struct.unpack_from("<II", data, 12)
    if chunk_type != 0x4E4F534A:
        raise RuntimeError("GLB JSON chunk is missing.")
    return json.loads(data[20:20 + chunk_length].decode("utf-8").rstrip(" \t\r\n\0"))


def rigid_skin_mesh_to_bone(mesh, armature, bone_name):
    if mesh.type != "MESH":
        raise RuntimeError(f"{mesh.name} is not a mesh.")
    if armature.data.bones.get(bone_name) is None:
        raise RuntimeError(f"Cannot rigid-skin {mesh.name}: missing bone {bone_name}.")

    armature_modifiers = [
        modifier for modifier in mesh.modifiers
        if modifier.type == "ARMATURE" and modifier.object == armature
    ]
    if not armature_modifiers:
        raise RuntimeError(
            f"{mesh.name} has no Armature modifier targeting {armature.name}; refusing to export an unskinned hat."
        )

    # A hat is a rigid accessory, not a soft part of the torso. Its source FBX
    # had scattered low-weight influences on chest, breast and finger joints.
    # Give every vertex one normalized influence: the actual head bone.
    for group in list(mesh.vertex_groups):
        mesh.vertex_groups.remove(group)
    head_group = mesh.vertex_groups.new(name=bone_name)
    vertex_indices = list(range(len(mesh.data.vertices)))
    if not vertex_indices:
        raise RuntimeError(f"{mesh.name} has no vertices.")
    head_group.add(vertex_indices, 1.0, "REPLACE")

    for modifier in armature_modifiers:
        modifier.use_vertex_groups = True
        modifier.use_bone_envelopes = False
        modifier.use_deform_preserve_volume = False

    bpy.context.view_layer.update()
    invalid = []
    for vertex in mesh.data.vertices:
        assignments = [
            assignment for assignment in vertex.groups
            if mesh.vertex_groups[assignment.group].name == bone_name
        ]
        if len(assignments) != 1 or abs(assignments[0].weight - 1.0) > 1e-5:
            invalid.append(vertex.index)
            if len(invalid) >= 8:
                break
    if invalid:
        raise RuntimeError(f"{mesh.name} rigid head weights are invalid on vertices {invalid}.")

    return {
        "mesh": mesh.name,
        "armature": armature.name,
        "head_bone": bone_name,
        "vertices": len(mesh.data.vertices),
        "weight_mode": "single-bone rigid 1.0",
        "modifier_count": len(armature_modifiers),
    }


def attach_rigid_prop_to_bone(meshes, armature, bone_name):
    if armature.data.bones.get(bone_name) is None:
        raise RuntimeError(f"Cannot attach prop: rig is missing bone {bone_name}.")
    attached = []
    for mesh in meshes:
        if mesh.type != "MESH":
            raise RuntimeError(f"{mesh.name} is not a mesh.")
        world_transform = mesh.matrix_world.copy()
        mesh.parent = armature
        mesh.parent_type = "BONE"
        mesh.parent_bone = bone_name
        mesh.matrix_parent_inverse = Matrix.Identity(4)
        mesh.matrix_world = world_transform
        attached.append(mesh.name)

    bpy.context.view_layer.update()
    for mesh in meshes:
        if mesh.parent != armature or mesh.parent_type != "BONE" or mesh.parent_bone != bone_name:
            raise RuntimeError(f"{mesh.name} failed to attach to {bone_name}.")
    return {
        "meshes": attached,
        "armature": armature.name,
        "bone": bone_name,
        "parent_type": "BONE",
        "world_transform_preserved": True,
    }


def find_named_meshes(meshes, *tokens):
    tokens = tuple(token.lower() for token in tokens)
    found = [mesh for mesh in meshes if any(token in mesh.name.lower() for token in tokens)]
    if not found:
        raise RuntimeError(f"Required accessory mesh not found (looking for {tokens}).")
    return found


def audit_mesh_objects(meshes):
    records = []
    for obj in meshes:
        depsgraph = bpy.context.evaluated_depsgraph_get()
        evaluated = obj.evaluated_get(depsgraph)
        world_corners = [evaluated.matrix_world @ Vector(corner) for corner in evaluated.bound_box]
        minimum = [min(point[axis] for point in world_corners) for axis in range(3)]
        maximum = [max(point[axis] for point in world_corners) for axis in range(3)]

        group_counts = {group.index: {"name": group.name, "vertices": 0, "weight_sum": 0.0, "max_weight": 0.0}
                        for group in obj.vertex_groups}
        for vertex in obj.data.vertices:
            for assignment in vertex.groups:
                entry = group_counts.get(assignment.group)
                if entry is None or assignment.weight <= 1e-5:
                    continue
                entry["vertices"] += 1
                entry["weight_sum"] += assignment.weight
                entry["max_weight"] = max(entry["max_weight"], assignment.weight)

        groups = []
        for entry in group_counts.values():
            if entry["vertices"] == 0:
                continue
            groups.append({
                "name": entry["name"],
                "vertices": entry["vertices"],
                "weight_sum": round(entry["weight_sum"], 4),
                "max_weight": round(entry["max_weight"], 4),
            })

        records.append({
            "name": obj.name,
            "vertices": len(obj.data.vertices),
            "polygons": len(obj.data.polygons),
            "materials": [slot.material.name if slot.material else None for slot in obj.material_slots],
            "parent": obj.parent.name if obj.parent else None,
            "parent_type": obj.parent_type,
            "parent_bone": obj.parent_bone or None,
            "world_bounds_min": [round(value, 5) for value in minimum],
            "world_bounds_max": [round(value, 5) for value in maximum],
            "vertex_groups": groups,
        })
    return records



def normalize_opaque_rgb_glb_materials(path, material_names):
    """
    Remove erroneous BLEND mode from materials whose embedded base-color PNG
    is RGB-only. This is important for the wizard's intersecting Head and Hat
    meshes: transparent sorting with depthWrite disabled can make the head
    overdraw the hat as the camera moves, despite correct geometry and rigging.
    """
    source = Path(path).read_bytes()
    if source[:4] != b"glTF":
        raise RuntimeError("Cannot normalize materials: output is not a GLB.")
    version, total_length = struct.unpack_from("<II", source, 4)
    if version != 2 or total_length != len(source):
        raise RuntimeError("Cannot normalize materials: invalid GLB header.")

    chunks = []
    offset = 12
    document = None
    binary = None
    while offset + 8 <= len(source):
        length, chunk_type = struct.unpack_from("<II", source, offset)
        start = offset + 8
        end = start + length
        if end > len(source):
            raise RuntimeError("Cannot normalize materials: GLB chunk exceeds file bounds.")
        payload = source[start:end]
        chunks.append((chunk_type, payload))
        if chunk_type == 0x4E4F534A:
            document = json.loads(payload.decode("utf-8").rstrip(" \t\r\n\0"))
        elif chunk_type == 0x004E4942:
            binary = payload
        offset = end

    if document is None or binary is None:
        raise RuntimeError("Cannot normalize materials: missing GLB JSON or BIN chunk.")

    requested_names = set(material_names)
    updated = []
    textures = document.get("textures", [])
    images = document.get("images", [])
    views = document.get("bufferViews", [])

    for material in document.get("materials", []):
        if material.get("name") not in requested_names:
            continue
        pbr = material.get("pbrMetallicRoughness", {})
        base_texture = pbr.get("baseColorTexture", {})
        texture_index = base_texture.get("index")
        if texture_index is None or texture_index >= len(textures):
            raise RuntimeError(
                f"Material {material.get('name')} has no embedded base-color texture."
            )
        image_index = textures[texture_index].get("source")
        if image_index is None or image_index >= len(images):
            raise RuntimeError(
                f"Material {material.get('name')} has no embedded base-color image."
            )
        image = images[image_index]
        view_index = image.get("bufferView")
        if image.get("mimeType") != "image/png" or view_index is None or view_index >= len(views):
            raise RuntimeError(
                f"Material {material.get('name')} image is not an embedded PNG buffer view."
            )
        view = views[view_index]
        image_start = view.get("byteOffset", 0)
        image_end = image_start + view["byteLength"]
        png = binary[image_start:image_end]
        if len(png) < 26 or png[:8] != b"\x89PNG\r\n\x1a\n":
            raise RuntimeError(f"Material {material.get('name')} has an invalid PNG texture.")
        # PNG IHDR byte 25 is the colour type; 2 means RGB with no alpha channel.
        if png[25] != 2:
            raise RuntimeError(
                f"Material {material.get('name')} is not backed by an RGB-only PNG; "
                "refusing to strip genuine transparency."
            )

        material["alphaMode"] = "OPAQUE"
        material.pop("alphaCutoff", None)
        updated.append(material.get("name"))

    missing = requested_names.difference(updated)
    if missing:
        raise RuntimeError(f"Could not normalize expected opaque materials: {sorted(missing)}.")

    normalized_chunks = []
    for chunk_type, payload in chunks:
        if chunk_type == 0x4E4F534A:
            payload = json.dumps(
                document, ensure_ascii=False, separators=(",", ":")
            ).encode("utf-8")
            payload += b" " * ((-len(payload)) % 4)
        normalized_chunks.append((chunk_type, payload))

    total_length = 12 + sum(8 + len(payload) for _, payload in normalized_chunks)
    output = bytearray(b"glTF" + struct.pack("<II", 2, total_length))
    for chunk_type, payload in normalized_chunks:
        output.extend(struct.pack("<II", len(payload), chunk_type))
        output.extend(payload)
    Path(path).write_bytes(output)
    return updated

def main():
    args = arguments()
    fbx_path = os.path.abspath(args.fbx)
    texture_path = os.path.abspath(args.texture)
    output_path = os.path.abspath(args.output)
    report_path = os.path.abspath(args.report)
    preview_dir = os.path.abspath(args.preview_dir)

    if not os.path.isfile(fbx_path):
        raise FileNotFoundError(fbx_path)
    if not os.path.isfile(texture_path):
        raise FileNotFoundError(texture_path)

    reset_scene()
    # Blender 5 uses the native C++/ufbx importer by default. It avoids a
    # broken legacy Python importer in the packaged Ubuntu Blender 5.0.1 build.
    if hasattr(bpy.ops.wm, "fbx_import"):
        bpy.ops.wm.fbx_import(
            filepath=fbx_path,
            use_anim=False,
            use_custom_normals=True,
            use_custom_props=True,
            validate_meshes=True,
        )
    else:
        # Compatibility path for Blender versions without the native importer.
        bpy.ops.import_scene.fbx(filepath=fbx_path, use_anim=False)

    imported_objects = list(bpy.context.scene.objects)
    meshes = [obj for obj in imported_objects if obj.type == "MESH"]
    armatures = [obj for obj in imported_objects if obj.type == "ARMATURE"]
    if len(armatures) != 1:
        raise RuntimeError(f"Expected exactly one armature, found {len(armatures)}.")
    armature = armatures[0]
    if len(armature.data.bones) < 50:
        raise RuntimeError(f"Expected a usable humanoid skeleton, found {len(armature.data.bones)} bones.")

    image, textured_materials = bind_character_texture(texture_path)
    root, source_height, scale = parent_to_root(imported_objects)
    bpy.context.view_layer.update()

    # Resolve which hand is nearest the supplied staff before creating clips.
    staff_objects, primary_staff, staff_side, hand_distances = find_staff_and_hand_side(meshes, armature)
    free_side = "R" if staff_side == "L" else "L"
    book_elbow_bend = 58.0
    idle_arm_relax = {staff_side: 36.0, free_side: 36.0}

    # Raise and bend both held-prop arms into a deliberate carrying pose before
    # measuring the palms. The book hand must no longer dangle beside the hip.
    reset_pose(armature)
    set_arm_relax_pose(armature, 30, side_amounts=idle_arm_relax)
    for held_side, elbow_bend in ((staff_side, 42.0), (free_side, book_elbow_bend)):
        upper_arm = armature.data.bones.get(f"upper_arm.{held_side}")
        side_sign = 1.0 if upper_arm and upper_arm.head_local.x > 0 else -1.0
        set_bone_sway(
            armature, f"forearm.{held_side}", (0, 1, 0),
            -side_sign * math.radians(elbow_bend)
        )
    bpy.context.view_layer.update()
    hand_meshes = [
        obj for obj in meshes
        if obj.vertex_groups.get(f"hand.{staff_side}") is not None
    ]
    free_hand_meshes = [
        obj for obj in meshes
        if obj.vertex_groups.get(f"hand.{free_side}") is not None
    ]

    staff_finger_curl = curl_fingers_toward_prop_axis(
        armature, hand_meshes, primary_staff, staff_side
    )
    staff_grip_pose = capture_hand_grip_pose(armature, staff_side)
    bpy.context.view_layer.update()
    staff_attachment = attach_staff_to_hand(
        staff_objects, primary_staff, hand_meshes, armature, staff_side
    )

    # Rigidly skin the Hat to the head joint. It was originally parented
    # to the armature, but its FBX weights leaked onto chest, breast and finger
    # bones; that makes a rigid hat warp when the arms/torso animate.
    hat_meshes = find_named_meshes(meshes, "hat")
    hat_rigging = []
    for hat_mesh in hat_meshes:
        hat_rigging.append(rigid_skin_mesh_to_bone(hat_mesh, armature, "spine.006"))

    # The Book belongs in the hand opposite the Staff. Align one of its long
    # edges with the evaluated palm and parent it directly to the free hand;
    # then close that hand's fingers around the book edge in every clip.
    book_meshes = find_named_meshes(meshes, "book")
    primary_book = next(
        (obj for obj in book_meshes if obj.name.lower().split(".")[0] == "book"),
        book_meshes[0]
    )
    book_attachment = attach_book_to_hand(
        book_meshes, primary_book, free_hand_meshes, armature, free_side
    )
    # A thick closed book needs a firmer grasp than the narrow Staff shaft:
    # increase proximal and middle finger flexion so the fingertips wrap its spine.
    book_finger_curl = curl_fingers_toward_prop_axis(
        armature, free_hand_meshes, primary_book, free_side, curl_strength=1.7
    )
    book_grip_pose = capture_hand_grip_pose(armature, free_side)
    hand_grip_pose = {**staff_grip_pose, **book_grip_pose}

    # Generate all five clips with a separate stable grip on each prop.
    animation_end_frames = build_animation_library(
        armature, root, staff_side, hand_grip_pose
    )

    # Export only the character hierarchy; preview cameras and lights are added later.
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for obj in imported_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    exporter_properties = bpy.ops.export_scene.gltf.get_rna_type().properties
    allowed = {prop.identifier for prop in exporter_properties}
    options = {
        "filepath": output_path,
        "export_format": "GLB",
        "export_animations": True,
        "export_animation_mode": "NLA_TRACKS",
        "export_nla_strips": True,
        "export_force_sampling": True,
        "export_frame_step": 1,
        "export_skins": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_image_format": "AUTO",
        "export_apply": True,
        "export_yup": True,
        "export_cameras": False,
        "export_lights": False,
        "export_extras": True,
        "export_optimize_animation_size": True,
    }
    bpy.ops.export_scene.gltf(**{key: value for key, value in options.items() if key in allowed})

    # Ensure the RGB-only BakePainting material is truly opaque in glTF.
    # Otherwise transparent sorting can put the spherical Head over the Hat
    # depending on camera angle, even though their meshes do not move apart.
    opaque_materials = normalize_opaque_rgb_glb_materials(
        output_path, textured_materials
    )
    glb = glb_json(output_path)
    animation_names = sorted(animation.get("name", "") for animation in glb.get("animations", []))
    required = ["Idle", "Walk", "Run", "Cast", "Hit"]
    missing = [name for name in required if name not in animation_names]
    if missing:
        raise RuntimeError(f"GLB animation export missed required clips: {missing}; got {animation_names}")
    if not glb.get("skins"):
        raise RuntimeError("GLB has no skin/skeleton.")
    if not glb.get("images"):
        raise RuntimeError("GLB texture was not embedded.")

    # Fail the build unless the staff is exported as a child of the selected
    # hand joint, not as a detached prop below the character root.
    node_by_name = {node.get("name"): index for index, node in enumerate(glb.get("nodes", []))}
    staff_node_index = node_by_name.get(primary_staff.name)
    if staff_node_index is None:
        raise RuntimeError(f"Exported GLB is missing staff node {primary_staff.name}.")
    parent_by_node = {}
    for parent_index, node in enumerate(glb.get("nodes", [])):
        for child_index in node.get("children", []):
            parent_by_node[child_index] = parent_index
    parent_index = parent_by_node.get(staff_node_index)
    parent_name = glb["nodes"][parent_index].get("name") if parent_index is not None else None
    if parent_name != f"hand.{staff_side}":
        raise RuntimeError(
            f"Exported Staff parent is {parent_name!r}; expected hand.{staff_side}."
        )

    # Verify both accessories survive export with the intended rig hierarchy.
    node_by_name = {node.get("name"): index for index, node in enumerate(glb.get("nodes", []))}
    for hat_mesh in hat_meshes:
        hat_index = node_by_name.get(hat_mesh.name)
        if hat_index is None:
            raise RuntimeError(f"Exported GLB is missing Hat node {hat_mesh.name}.")
        hat_node = glb["nodes"][hat_index]
        if hat_node.get("skin") is None:
            raise RuntimeError(f"Exported Hat node {hat_mesh.name} has no skin.")
        hat_skin = glb["skins"][hat_node["skin"]]
        joint_names = [glb["nodes"][joint].get("name") for joint in hat_skin.get("joints", [])]
        if "spine.006" not in joint_names:
            raise RuntimeError("Exported Hat skin does not contain the head joint spine.006.")

    parent_by_node = {}
    for parent_index, node in enumerate(glb.get("nodes", [])):
        for child_index in node.get("children", []):
            parent_by_node[child_index] = parent_index
    for book_mesh in book_meshes:
        book_index = node_by_name.get(book_mesh.name)
        if book_index is None:
            raise RuntimeError(f"Exported GLB is missing Book node {book_mesh.name}.")
        book_parent = parent_by_node.get(book_index)
        book_parent_name = glb["nodes"][book_parent].get("name") if book_parent is not None else None
        if book_parent_name != f"hand.{free_side}":
            raise RuntimeError(
                f"Exported Book parent is {book_parent_name!r}; expected hand.{free_side}."
            )

    # Capture the Idle action in four directions for a visual audit.
    for obj in (armature, root):
        for track in obj.animation_data.nla_tracks:
            track.mute = track.name != "Idle"
    bpy.context.scene.frame_set(1)
    bpy.context.view_layer.update()
    report = {
        "source": {
            "fbx": os.path.basename(fbx_path),
            "source_height": source_height,
            "target_height_m": 2.3,
            "uniform_scale": scale,
            "mesh_count": len(meshes),
            "armature_count": len(armatures),
            "bone_count": len(armature.data.bones),
            "bone_names": sorted(bone.name for bone in armature.data.bones),
            "mesh_audit": audit_mesh_objects(meshes),
            "textured_materials": textured_materials,
            "texture": os.path.basename(texture_path),
        },
        "export": {
            "file": os.path.basename(output_path),
            "bytes": os.path.getsize(output_path),
            "glb_version": 2,
            "mesh_count": len(glb.get("meshes", [])),
            "node_count": len(glb.get("nodes", [])),
            "skin_count": len(glb.get("skins", [])),
            "animation_names": animation_names,
            "animation_sampler_count": sum(len(a.get("samplers", [])) for a in glb.get("animations", [])),
            "embedded_image_count": len(glb.get("images", [])),
            "material_alpha_modes": {
                material.get("name", f"Material_{index}"): material.get("alphaMode", "OPAQUE")
                for index, material in enumerate(glb.get("materials", []))
            },
            "opaque_materials_normalized": opaque_materials,
            "required_animation_names": required,
            "animation_end_frames": animation_end_frames,
        },
        "rigging": {
            "hat": hat_rigging,
            "book": book_attachment,
            "staff_attachment": staff_attachment,
            "staff_hand_distance_before_attachment_m": {
                side: round(distance, 4) for side, distance in hand_distances.items()
            },
            "exported_staff_parent": parent_name,
            "idle_arm_relax_degrees": idle_arm_relax,
            "staff_finger_curl": staff_finger_curl,
            "book_finger_curl": book_finger_curl,
            "animated_grip_joint_count": len(hand_grip_pose),
        },
        "blender_version": bpy.app.version_string,
        "notes": [
            "The supplied FBX contains a rig but no source animation clips.",
            "Idle, Walk, Run, Cast and Hit were authored as procedural skeletal clips.",
            "Idle uses a deliberately asymmetric resting stance: the staff arm is relaxed but angled down, and the free arm hangs lower.",
            "The Staff mesh is bone-parented to the nearest humanoid hand and its grip point is aligned to the evaluated palm mesh.",
            "The Book is held in the hand opposite the Staff: its long edge meets the palm, its long axis is upright, and its cover faces forward.",
            "Both prop-holding arms use a bent-elbow carry pose in all five clips, while both hands retain their captured finger grips.",
            "Staff fingers keep a relaxed shaft grip; the book hand uses a stronger 1.7x finger curl to wrap around the thick spine in every animation clip.",
            "The Hat is rigidly weighted 100% to the head joint spine.006 to prevent deformation from unrelated torso/arm weights.",
            "The Book is bone-parented directly to the free hand, with its long grip edge aligned to the evaluated palm and finger chains curled around it.",
            "Base-color image from the ZIP was rebound to the FBX BakePainting material and embedded in the GLB.",
            "RGB-only character materials are exported as OPAQUE so transparent object sorting cannot make the Head overdraw the Hat.",
        ],
    }
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w", encoding="utf-8") as file:
        json.dump(report, file, indent=2)
    print(json.dumps(report, indent=2))

    # CPU Cycles preview is independent of headless EGL/OpenGL support.
    configure_preview(preview_dir, root)


if __name__ == "__main__":
    main()
