"""Bake one pose of the rigged Quaternius "Man" GLB to a static mesh.

Run headless from repo root:
    blender --background --python tools/blender/bake_man.py

Reads  assets/web/crowd/3746be88-6799-4817-929b-6bc067c47caa.glb  (CC0, asset #3
in ASSETS.md — skinned, 11 animations, FBX x100 node scales) and writes:
    assets/web/crowd/man_clapping_static.glb
    assets/web/crowd/man_idle_static.glb

For each pose: assign the action, pose at ~40% of its frame range, bake the
Armature modifier into the mesh (evaluated-depsgraph fallback), delete the
armature/empties/all actions, then normalize in world space — uniform scale
so height is 1.70 m, feet at z=0, centred in x/y, transforms reset to
identity — and export a plain GLB with no skins and no animations.
"""
import os

import bpy
from mathutils import Matrix, Vector

SRC_NAME = "3746be88-6799-4817-929b-6bc067c47caa.glb"


def find_root():
    # __file__ may be relative and Blender's cwd handling varies; walk up
    # from both the script path and cwd until the source GLB is found.
    starts = []
    try:
        starts.append(os.path.dirname(os.path.abspath(__file__)))
    except NameError:
        pass
    starts.append(os.getcwd())
    for start in starts:
        d = start
        while True:
            if os.path.exists(os.path.join(d, "assets", "web", "crowd", SRC_NAME)):
                return d
            parent = os.path.dirname(d)
            if parent == d:
                break
            d = parent
    return starts[0]


ROOT = find_root()
SRC = os.path.join(ROOT, "assets", "web", "crowd", SRC_NAME)
assert os.path.exists(SRC), f"source GLB not found: {SRC}"
print(f"ROOT {ROOT}\nSRC {SRC}")
TARGET_HEIGHT = 1.70
POSES = (("HumanArmature|Man_Clapping", "man_clapping_static.glb"),
         ("HumanArmature|Man_Idle", "man_idle_static.glb"))


def action_frame_range(act):
    try:
        fr = act.frame_range
        return int(fr[0]), int(fr[1])
    except Exception:
        frames = []
        for layer in act.layers:
            for strip in layer.strips:
                bag = getattr(strip, "channelbag", None)
                fcurves = bag.fcurves if bag else strip.fcurves
                for fc in fcurves:
                    frames.extend(kp.co.x for kp in fc.keyframe_points)
        return int(min(frames)), int(max(frames))


def world_bbox(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    eo = obj.evaluated_get(dg)
    em = eo.to_mesh()
    pts = [eo.matrix_world @ v.co for v in em.vertices]
    eo.to_mesh_clear()
    mn = Vector((min(p[i] for p in pts) for i in range(3)))
    mx = Vector((max(p[i] for p in pts) for i in range(3)))
    return mn, mx, pts


def bake_posed_mesh(mesh_obj):
    """Apply the Armature modifier; fall back to evaluated-mesh replacement."""
    bpy.context.view_layer.objects.active = mesh_obj
    mesh_obj.select_set(True)
    arm_mods = [m for m in mesh_obj.modifiers if m.type == 'ARMATURE']
    try:
        for mod in arm_mods:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        if any(m.type == 'ARMATURE' for m in mesh_obj.modifiers):
            raise RuntimeError("armature modifier still present after apply")
        print("  BAKE: modifier_apply OK")
    except Exception as exc:
        print(f"  BAKE: modifier_apply failed ({exc!r}); using evaluated mesh")
        dg = bpy.context.evaluated_depsgraph_get()
        eo = mesh_obj.evaluated_get(dg)
        old_mesh = mesh_obj.data
        mats = list(old_mesh.materials)
        new_mesh = eo.to_mesh()
        if not new_mesh.materials and mats:
            for mat in mats:
                new_mesh.materials.append(mat)
        mesh_obj.data = new_mesh
        mesh_obj.modifiers.clear()
        bpy.data.meshes.remove(old_mesh)


def export_pose(action_name, out_name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)

    # Drop the importer-spawned Icosphere helper (not present in the GLB).
    for obj in list(bpy.context.scene.objects):
        if obj.name.startswith('Icosphere'):
            bpy.data.objects.remove(obj, do_unlink=True)

    arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    mesh_obj = next(o for o in bpy.context.scene.objects
                    if o.type == 'MESH' and o.name == 'BaseHuman')

    act = bpy.data.actions[action_name]
    f0, f1 = action_frame_range(act)
    frame = int(round(f0 + 0.40 * (f1 - f0)))
    print(f"POSE {action_name}: frames {f0}..{f1} -> frame {frame}")

    anim = arm.animation_data_create()
    anim.action = act
    # Blender 4.4+/5.x slotted actions: bind a slot if assignment left none.
    if getattr(anim, "action_slot", None) is None and getattr(act, "slots", None):
        try:
            anim.action_slot = act.slots[0]
        except Exception:
            pass
    bpy.context.scene.frame_set(frame)
    bpy.context.view_layer.update()

    mn, mx, _ = world_bbox(mesh_obj)
    size = mx - mn
    print(f"  posed bbox size={[round(v, 3) for v in size]} "
          f"min={[round(v, 3) for v in mn]} max={[round(v, 3) for v in mx]}")

    bake_posed_mesh(mesh_obj)

    # World-space vertices of the baked mesh, then normalize + reset transform.
    mw = mesh_obj.matrix_world.copy()
    verts = [mw @ v.co for v in mesh_obj.data.vertices]
    mn = Vector((min(p[i] for p in verts) for i in range(3)))
    mx = Vector((max(p[i] for p in verts) for i in range(3)))
    height = mx.z - mn.z
    scale = TARGET_HEIGHT / height
    off = Vector((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z))
    print(f"  normalize: height {height:.3f} -> {TARGET_HEIGHT} (x{scale:.4f}), "
          f"offset={[round(v, 3) for v in off]}")

    mesh_obj.parent = None
    mesh_obj.matrix_world = Matrix.Identity(4)
    for v, p in zip(mesh_obj.data.vertices, verts):
        v.co = (p + off) * scale
    mesh_obj.data.update()

    # Remove armature, empties, helper meshes and every action so the
    # exported GLB carries no skins, bones or animations.
    for obj in list(bpy.context.scene.objects):
        if obj is not mesh_obj:
            bpy.data.objects.remove(obj, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    mesh_obj.name = out_name[:-4]
    mesh_obj.data.name = out_name[:-4]
    bpy.context.view_layer.objects.active = mesh_obj
    mesh_obj.select_set(True)

    mn2, mx2, _ = world_bbox(mesh_obj)
    print(f"  final bbox min={[round(v, 3) for v in mn2]} "
          f"max={[round(v, 3) for v in mx2]} "
          f"size={[round(v, 3) for v in (mx2 - mn2)]}")
    print(f"  tris={sum(len(p.vertices) - 2 for p in mesh_obj.data.polygons)} "
          f"verts={len(mesh_obj.data.vertices)} "
          f"materials={[m.name if m else None for m in mesh_obj.data.materials]}")

    out_path = os.path.join(ROOT, "assets", "web", "crowd", out_name)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format='GLB',
                              export_animations=False, export_apply=False,
                              export_yup=True)
    print(f"WROTE {out_path} ({os.path.getsize(out_path)} bytes)")


for action_name, out_name in POSES:
    export_pose(action_name, out_name)
