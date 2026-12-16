# Makes ../game/hero.glb in Blender: a figure modelled, rigged, weighted and animated there, and
# written by Blender's own glTF exporter. The spec asks for "a character model and its animations
# made in another 3D tool"; this is that tool and that file's whole origin.
#
#   python -m venv env && env/bin/pip install bpy==5.3.1     (Blender as a Python module)
#   env/bin/python proof/standard/blender/hero.py
#
# The bone names and clip names (idle, run, jump) are the ones the game's scenes use. The figure
# faces Blender's -Y, which the exporter turns into glTF's +Z, as the game expects. Vertices are
# weighted by Blender's automatic weights (heat), so a vertex near a joint follows two bones.
import math
import os

import bpy

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game', 'hero.glb')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30

MATERIALS = {
    'shirt': ((0.13, 0.55, 0.62, 1), 0.7), 'pants': ((0.16, 0.2, 0.36, 1), 0.8), 'boots': ((0.28, 0.17, 0.1, 1), 0.6),
    'skin': ((0.93, 0.74, 0.6, 1), 0.6), 'eyes': ((0.05, 0.05, 0.08, 1), 0.3), 'hat': ((0.85, 0.3, 0.2, 1), 0.7), 'pack': ((0.55, 0.4, 0.2, 1), 0.8),
}
mats = {}
for name, (color, rough) in MATERIALS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = color
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = 0
    mats[name] = m

parts = []


def part(obj, material, bevel=0.0):
    """Gives a new primitive its material, softens its edges and keeps it for the join."""
    obj.data.materials.append(mats[material])
    if bevel:
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth() if bevel else None
    parts.append(obj)
    return obj


def box(center, size, material, bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center)
    o = bpy.context.active_object
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return part(o, material, bevel)


def rod(center, radius, depth, material, verts=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=center)
    o = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    return part(o, material)


# Blender: z up, the figure looks along -y. Feet on z = 0, about 1.98 tall like the figure it replaces.
for side in (1, -1):
    x = 0.13 * side
    rod((x, 0, 0.47), 0.09, 0.86, 'pants')                     # leg
    box((x, -0.05, 0.04), (0.17, 0.3, 0.08), 'boots', 0.02)    # boot
    rod((0.33 * side, 0, 1.26), 0.06, 0.62, 'shirt')           # arm
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.065, location=(0.33 * side, 0, 0.9), segments=12, ring_count=6)
    bpy.ops.object.shade_smooth()
    part(bpy.context.active_object, 'skin')                    # hand
box((0, 0, 1.23), (0.52, 0.28, 0.66), 'shirt', 0.06)            # torso
box((0, 0.2, 1.22), (0.4, 0.12, 0.45), 'pack', 0.03)            # pack on the back (+y)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.18, location=(0, 0, 1.75), segments=16, ring_count=8)
bpy.ops.object.shade_smooth()
part(bpy.context.active_object, 'skin')                         # head
box((0, -0.165, 1.77), (0.24, 0.04, 0.05), 'eyes', 0.01)       # eyes, on the front (-y)
bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.21, radius2=0.08, depth=0.18, location=(0, 0, 1.94))
bpy.ops.object.shade_smooth()
part(bpy.context.active_object, 'hat')                          # hat

bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.active_object
body.name = 'body'

# The rig: the same seven bones, each from its joint toward the next.
bpy.ops.object.armature_add(location=(0, 0, 0))
rig = bpy.context.active_object
rig.name = 'hero'
bpy.ops.object.mode_set(mode='EDIT')
eb = rig.data.edit_bones
eb.remove(eb[0])
BONES = [  # name, parent, head, tail
    ('hips', None, (0, 0, 0.95), (0, 0, 1.1)),
    ('torso', 'hips', (0, 0, 1.1), (0, 0, 1.55)),
    ('head', 'torso', (0, 0, 1.6), (0, 0, 1.98)),
    ('arm_l', 'torso', (0.33, 0, 1.55), (0.33, 0, 0.86)),
    ('arm_r', 'torso', (-0.33, 0, 1.55), (-0.33, 0, 0.86)),
    ('leg_l', 'hips', (0.13, 0, 0.9), (0.13, 0, 0.05)),
    ('leg_r', 'hips', (-0.13, 0, 0.9), (-0.13, 0, 0.05)),
]
for name, parent, head, tail in BONES:
    b = eb.new(name)
    b.head, b.tail = head, tail
    if parent:
        b.parent = eb[parent]
bpy.ops.object.mode_set(mode='OBJECT')

# Weights by Blender's heat method.
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# Heat does not reach parts that stand apart from a bone (boots below the leg's end, hands, the
# hat): those follow one bone wholly, by their material and side.
OWN = {'boots': 'leg', 'eyes': 'head', 'hat': 'head'}
groups = {g.name: g for g in body.vertex_groups}
mesh = body.data
owner = {}
for poly in mesh.polygons:
    name = mesh.materials[poly.material_index].name
    for v in poly.vertices:
        x = mesh.vertices[v].co.x
        if name in OWN:
            bone = OWN[name] if OWN[name] == 'head' else ('leg_l' if x > 0 else 'leg_r')
        elif name == 'skin' and mesh.vertices[v].co.z < 1.0:
            bone = 'arm_l' if x > 0 else 'arm_r'  # a hand
        else:
            continue
        owner[v] = bone
for v, bone in owner.items():
    for g in groups.values():
        g.remove([v])
    groups[bone].add([v], 1.0, 'REPLACE')

# Three actions, each kept on its own NLA track so the exporter writes each as an animation.
bpy.ops.object.mode_set(mode='POSE')
pose = rig.pose.bones
for b in pose:
    b.rotation_mode = 'XYZ'


def key(frame, angles):
    """angles: bone -> (x, y, z) degrees; every bone not named is at rest."""
    for b in pose:
        b.rotation_euler = [math.radians(a) for a in angles.get(b.name, (0, 0, 0))]
        b.location = (0, 0, 0)
        b.keyframe_insert('rotation_euler', frame=frame)
        b.keyframe_insert('location', frame=frame)
    if 'lift' in angles:
        pose['hips'].location = (0, angles['lift'], 0)  # bone space: y runs along the bone, up
        pose['hips'].keyframe_insert('location', frame=frame)


def action(name, frames):
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for frame, angles in frames:
        key(frame, angles)
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(frames[0][0]), act)
    rig.animation_data.action = None


# Bones point along their length; x turns a leg or an arm forward and back.
action('idle', [
    (1, {'torso': (0, 0, 0), 'head': (0, 0, 0), 'arm_l': (0, 0, -4), 'arm_r': (0, 0, 4)}),
    (31, {'torso': (3, 0, 0), 'head': (-4, 0, 0), 'arm_l': (0, 0, -8), 'arm_r': (0, 0, 8), 'lift': -0.02}),
    (61, {'torso': (0, 0, 0), 'head': (0, 0, 0), 'arm_l': (0, 0, -4), 'arm_r': (0, 0, 4)}),
])
action('run', [
    (1, {'leg_l': (-28, 0, 0), 'leg_r': (28, 0, 0), 'arm_l': (35, 0, 0), 'arm_r': (-35, 0, 0), 'torso': (8, 0, 0)}),
    (6, {'leg_l': (0, 0, 0), 'leg_r': (0, 0, 0), 'arm_l': (0, 0, 0), 'arm_r': (0, 0, 0), 'torso': (8, 0, 0), 'lift': 0.06}),
    (11, {'leg_l': (28, 0, 0), 'leg_r': (-28, 0, 0), 'arm_l': (-35, 0, 0), 'arm_r': (35, 0, 0), 'torso': (8, 0, 0)}),
    (16, {'leg_l': (0, 0, 0), 'leg_r': (0, 0, 0), 'arm_l': (0, 0, 0), 'arm_r': (0, 0, 0), 'torso': (8, 0, 0), 'lift': 0.06}),
    (21, {'leg_l': (-28, 0, 0), 'leg_r': (28, 0, 0), 'arm_l': (35, 0, 0), 'arm_r': (-35, 0, 0), 'torso': (8, 0, 0)}),
])
action('jump', [
    (1, {'leg_l': (-30, 0, 0), 'leg_r': (12, 0, 0), 'arm_l': (0, 0, -150), 'arm_r': (0, 0, 150), 'torso': (-5, 0, 0)}),
    (11, {'leg_l': (-30, 0, 0), 'leg_r': (12, 0, 0), 'arm_l': (0, 0, -150), 'arm_r': (0, 0, 150), 'torso': (-5, 0, 0)}),
])
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=True, export_animation_mode='NLA_TRACKS',
    export_skins=True, export_yup=True, export_apply=False, export_materials='EXPORT', export_extras=False,
)
print('wrote', os.path.normpath(OUT))
