"""Build one low-poly 3D crowd chunk (48 figures, 4 rows x 12) and export GLB.

Run headless from repo root:
    blender --background --python tools/blender/make_crowd.py

Outputs:
    assets/crowd/crowd_chunk.glb       (merged mesh, glTF Y-up)
    /tmp/opencode/crowd_preview2.png   (front preview render)

Coordinate / orientation notes
------------------------------
Blender is Z-up: +X right, +Y back (away from a front-view camera), +Z up.
The glTF exporter (export_yup=True) maps Blender -> glTF/Three as
    three_x = blender_x, three_y = blender_z, three_z = -blender_y
The grandstand sits north of the track in Three (negative Z), so spectators
must look toward +Z in Three. +Z in Three is -Y in Blender, therefore every
figure here FACES -Y in Blender (shoe toes, cap brims toward -Y; ponytails
and hair mass toward +Y/back).

Rows: feet at Blender z=0 for row 0; each higher row is +2.1 in Blender Y
(back) and +1.05 in Blender Z (up). After conversion that is Three
z = 0 / -2.1 / -4.2 / -6.3 and y = +0 / +1.05 / +2.1 / +3.15 relative to
the chunk origin, matching grandstand tier tops in arenaScene.js. Chunk
origin is therefore placed at stand-local (x offset, y=1.15, z=0) in Three.

Deterministic: all randomness comes from random.Random(SEED).
"""
import math
import os
import random
from collections import Counter

import bpy
from mathutils import Vector

SEED = 20261211
rng = random.Random(SEED)

# ---------------------------------------------------------------- output paths
try:
    ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
except NameError:  # __file__ unset in some embedded contexts; run from repo root
    ROOT = os.getcwd()
GLB_PATH = os.path.join(ROOT, "assets", "crowd", "crowd_chunk.glb")
PREVIEW_PATH = "/tmp/opencode/crowd_preview2.png"

# ---------------------------------------------------------------- clear scene
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
for block in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
    for item in list(block):
        if item.users == 0:
            block.remove(item)

# ---------------------------------------------------------------- materials
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def make_mat(name, hex_color, roughness=0.85):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    r, g, b = (int(hex_color[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
    bsdf.inputs["Base Color"].default_value = (_lin(r), _lin(g), _lin(b), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    # Workbench SOLID/MATERIAL preview uses diffuse_color, not Principled.
    mat.diffuse_color = (r, g, b, 1.0)
    return mat


SKIN = [make_mat(f"skin{i}", c, 0.7) for i, c in enumerate(
    ["#ffd9b3", "#f2c9a4", "#e8b08a", "#c68642", "#8a5a34"])]
HAIR = [make_mat(f"hair{i}", c, 0.9) for i, c in enumerate(
    ["#17110c", "#3a2718", "#e3bc55", "#aab2bf"])]
CLOTH_HEX = {
    "red": "#f03a2e", "blue": "#2f7bff", "teal": "#00b8b0", "yellow": "#ffc919",
    "white": "#f7f7f7", "orange": "#ff6a12", "green": "#35c24a",
    "navy": "#3150b8", "dark": "#39404a", "pink": "#ff7fb0",
}
CLOTH = {k: make_mat(f"cloth_{k}", v, 0.9) for k, v in CLOTH_HEX.items()}
# 5 skin + 4 hair + 10 cloth = 19 materials total (modest, shared by all figures)
assert len(SKIN) + len(HAIR) + len(CLOTH) < 20

# ---------------------------------------------------------------- part helpers
PARTS = []


def _finish(obj, mat, scale=None, rot_euler=None):
    if rot_euler is not None:
        obj.rotation_euler = rot_euler
    if scale is not None:
        obj.scale = scale
    if mat is not None:
        obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    PARTS.append(obj)
    return obj


def sphere(center, radii, mat, segments=8, rings=6):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=rings, radius=1.0, location=center)
    return _finish(bpy.context.active_object, mat, scale=radii)


def vcone(center, r_bottom, r_top, depth, mat, scale_xy=(1.0, 1.0), vertices=10):
    """Tapered vertical cylinder (torso / bands). scale_xy flattens depth in Y."""
    bpy.ops.mesh.primitive_cone_add(
        vertices=vertices, radius1=r_bottom, radius2=r_top, depth=depth,
        location=center)
    return _finish(bpy.context.active_object, mat,
                   scale=(scale_xy[0], scale_xy[1], 1.0))


def tube(p1, p2, radius, mat, radius2=None):
    """Cylinder/cone limb between two world points."""
    p1, p2 = Vector(p1), Vector(p2)
    direction = p2 - p1
    length = direction.length
    bpy.ops.mesh.primitive_cone_add(
        vertices=7, radius1=radius, radius2=radius if radius2 is None else radius2,
        depth=length, location=(p1 + p2) / 2)
    obj = bpy.context.active_object
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.normalized().to_track_quat("Z", "Y")
    return _finish(obj, mat)


def box(center, dims, mat, rot_euler=None):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center)
    return _finish(bpy.context.active_object, mat, scale=dims, rot_euler=rot_euler)


# ---------------------------------------------------------------- figure builder
def build_figure(origin, variant, pose, skin, hair_mat, hair_style,
                 top_mat, bottom_mat, accent_mat):
    """One stylized ~1.9m human at `origin` (feet centre), facing Blender -Y.

    top_mat    : shirt / tank / swim colour (torso for clothed variants,
                 bikini bands for the swim variant)
    bottom_mat : jeans / shorts colour (unused for swim: top_mat is the swim set)
    accent_mat : cap colour (tank variant) else None
    """
    # 1.12x v1 scale (plus jitter) so figures register at track distance
    s = rng.uniform(0.95, 1.05) * 1.12
    female = variant in ("tee_shorts", "bikini")

    def P(x, y, z):
        return origin + Vector((x * s, y * s, z * s))

    shoulder_x = 0.20 if female else 0.215
    hip_x = 0.095

    # --- torso (tapered, flattened front-to-back) ---
    if variant == "bikini":
        torso_mat = skin
        r_bot, r_top = 0.145, 0.175          # slimmer waist, smooth chest taper
        torso_scale = (0.95, 0.72)
    elif variant == "tee_jeans":
        torso_mat, r_bot, r_top, torso_scale = top_mat, 0.16, 0.185, (1.05, 0.72)
    elif variant == "tank_cap":
        torso_mat, r_bot, r_top, torso_scale = top_mat, 0.155, 0.18, (1.05, 0.72)
    else:  # tee_shorts
        torso_mat, r_bot, r_top, torso_scale = top_mat, 0.15, 0.175, (0.98, 0.72)
    vcone(P(0, 0, 1.15), r_bot * s, r_top * s, 0.62 * s, torso_mat,
          scale_xy=torso_scale)

    # --- pelvis / bottoms (tapered band, not a sphere: avoids a bulging seat) ---
    if variant == "bikini":
        # hip band in swim colour (matching the top band)
        vcone(P(0, 0, 0.89), 0.172 * s, 0.162 * s, 0.20 * s, top_mat,
              scale_xy=torso_scale)
        # bikini top: a smooth band around the chest, midriff left bare skin
        vcone(P(0, 0, 1.30), 0.180 * s, 0.192 * s, 0.14 * s, top_mat,
              scale_xy=torso_scale)
    else:
        r_bot, r_top = (0.175, 0.168) if female else (0.168, 0.162)
        vcone(P(0, 0, 0.86), r_bot * s, r_top * s, 0.24 * s, bottom_mat,
              scale_xy=(0.98, 0.70) if female else (1.02, 0.70))

    # --- neck + head (plain mannequin, no face detail at crowd distance) ---
    vcone(P(0, 0, 1.475), 0.05 * s, 0.045 * s, 0.15 * s, skin, vertices=8)
    head_c = P(0, 0, 1.585)
    sphere(head_c, (0.115 * s, 0.108 * s, 0.128 * s), skin)

    def hair_cap():
        # sphere pushed up/back so the face (front, -Y) stays clear of hair
        sphere(P(0, 0.028, 1.618), (0.122 * s, 0.115 * s, 0.126 * s), hair_mat)

    if hair_style == "short":
        hair_cap()
    elif hair_style == "bun":
        hair_cap()
        sphere(P(0, 0.095, 1.705), (0.052 * s,) * 3, hair_mat)
    elif hair_style == "ponytail":
        hair_cap()
        tube(P(0, 0.10, 1.64), P(0.02, 0.17, 1.40), 0.04 * s, hair_mat,
             radius2=0.032 * s)
        sphere(P(0.02, 0.17, 1.40), (0.042 * s,) * 3, hair_mat)
    elif hair_style == "cap":
        hair_cap()  # hair visible at back/sides under the cap
        sphere(P(0, 0.012, 1.645), (0.127 * s, 0.12 * s, 0.09 * s), accent_mat)
        # brim toward the front (-Y), tilted slightly down
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=12, radius=0.095 * s, depth=0.024 * s,
            location=P(0, -0.135, 1.63))
        _finish(bpy.context.active_object, accent_mat,
                scale=(1.05, 1.5, 1.0), rot_euler=(0.22, 0, 0))
    # "bald": no hair parts

    # --- arms ---
    sleeve_mat = top_mat if variant in ("tee_jeans", "tee_shorts") else skin
    # pose -> (left elbow, left hand, right elbow, right hand); +X/-X are sides
    down_l = ((-0.26, -0.03, 1.13), (-0.28, -0.07, 0.84))
    down_r = ((0.26, -0.03, 1.13), (0.28, -0.07, 0.84))
    up_l = ((-0.31, -0.02, 1.70), (-0.34, -0.06, 1.98))
    up_r = ((0.31, -0.02, 1.70), (0.34, -0.06, 1.98))
    if pose == "cheer":
        sides = (up_l, up_r)
    elif pose == "wave":
        sides = (up_l, down_r) if rng.random() < 0.5 else (down_l, up_r)
    else:
        sides = (down_l, down_r)

    for side_sign, (elbow, hand) in zip((-1, 1), sides):
        shoulder = P(side_sign * shoulder_x, 0, 1.42)
        elbow_p = P(*elbow)
        sphere(shoulder, (0.068 * s,) * 3, sleeve_mat)
        if variant in ("tee_jeans", "tee_shorts"):
            # short sleeve: shirt colour over the top half of the upper arm only
            mid_upper = shoulder.lerp(elbow_p, 0.45)
            tube(shoulder, mid_upper, 0.062 * s, top_mat)
            tube(mid_upper, elbow_p, 0.054 * s, skin)
        else:
            tube(shoulder, elbow_p, 0.058 * s, skin)
        tube(elbow_p, P(*hand), 0.048 * s, skin)
        sphere(P(*hand), (0.05 * s,) * 3, skin)

    # --- legs + feet ---
    for side_sign in (-1, 1):
        hip = P(side_sign * hip_x, 0, 0.88)
        knee = P(side_sign * 0.105, -0.005, 0.46)
        ankle = P(side_sign * 0.105, 0, 0.07)
        if variant == "tee_jeans":
            tube(hip, knee, 0.075 * s, bottom_mat)
            tube(knee, ankle, 0.062 * s, bottom_mat)
        elif variant in ("tee_shorts", "tank_cap"):
            mid_thigh = P(side_sign * 0.10, 0, 0.64)
            tube(hip, mid_thigh, 0.085 * s, bottom_mat)
            tube(mid_thigh, knee, 0.064 * s, skin)
            tube(knee, ankle, 0.056 * s, skin)
        else:  # bikini: bare legs
            tube(hip, knee, 0.072 * s, skin)
            tube(knee, ankle, 0.06 * s, skin)
        if variant == "bikini":
            sphere(P(side_sign * 0.105, -0.04, 0.03),
                   (0.045 * s, 0.09 * s, 0.03 * s), skin)
        else:  # shoe, toe toward -Y (front)
            box(P(side_sign * 0.105, -0.04, 0.035),
                (0.085 * s, 0.21 * s, 0.06 * s), CLOTH["dark"])


# ---------------------------------------------------------------- build crowd
ROWS, COLS = 4, 12
ROW_DY, ROW_DZ, COL_DX = 2.1, 1.05, 2.0  # Blender: back +Y, up +Z per row

# Swimwear is 16/48 figures (one third of the chunk, up from 9/36 in v1);
# its saturated red/yellow/teal bands are what reads at track distance.
variants = (["tee_jeans"] * 10 + ["tee_shorts"] * 12 +
            ["tank_cap"] * 10 + ["bikini"] * 16)  # 48 total, shuffled
rng.shuffle(variants)

TEE_COLOURS = ["red", "blue", "orange", "yellow", "green", "pink", "teal", "white"]
SHORT_COLOURS = ["dark", "navy", "red", "blue"]
TANK_COLOURS = ["white", "red", "teal", "yellow", "blue", "orange", "pink"]
SWIM_COLOURS = ["red", "yellow", "teal"]

counts = Counter()
idx = 0
for row in range(ROWS):
    for col in range(COLS):
        variant = variants[idx]
        idx += 1
        counts[variant] += 1
        skin = rng.choice(SKIN)
        hair_mat = rng.choice(HAIR)
        pose = rng.choices(["down", "cheer", "wave"], weights=[45, 30, 25])[0]
        counts[f"pose_{pose}"] += 1

        if variant == "tee_jeans":
            top = CLOTH[rng.choice(TEE_COLOURS)]
            bottom, accent = CLOTH["navy"], None
            hair_style = rng.choices(["short", "bald"], weights=[4, 1])[0]
        elif variant == "tee_shorts":
            top = CLOTH[rng.choice(TEE_COLOURS)]
            bottom = CLOTH[rng.choice(SHORT_COLOURS)]
            accent = None
            hair_style = rng.choices(
                ["bun", "ponytail", "short", "bald"], weights=[3, 3, 3, 1])[0]
        elif variant == "tank_cap":
            top = CLOTH[rng.choice(TANK_COLOURS)]
            bottom = CLOTH[rng.choice(SHORT_COLOURS)]
            accent = CLOTH[rng.choice(TANK_COLOURS)]
            hair_style = "cap"
        else:  # bikini two-piece swimwear
            top = CLOTH[rng.choice(SWIM_COLOURS)]
            bottom = accent = None
            hair_style = rng.choices(
                ["bun", "ponytail", "short", "bald"], weights=[3, 3, 3, 1])[0]
        counts[f"hair_{hair_style}"] += 1

        origin = Vector((
            -11.0 + col * COL_DX + rng.uniform(-0.25, 0.25),
            row * ROW_DY + rng.uniform(-0.12, 0.12),
            row * ROW_DZ,
        ))
        build_figure(origin, variant, pose, skin, hair_mat, hair_style,
                     top, bottom, accent)

print(f"CROWD figures={ROWS * COLS} variants={dict(counts)}")
print(f"CROWD parts={len(PARTS)}")

# ---------------------------------------------------------------- join + export
bpy.ops.object.select_all(action="DESELECT")
for obj in PARTS:
    obj.select_set(True)
bpy.context.view_layer.objects.active = PARTS[0]
bpy.ops.object.join()
chunk = bpy.context.view_layer.objects.active
chunk.name = "CrowdChunk"
chunk.data.name = "CrowdChunk"
# Smooth within each primitive shell (shared verts -> small GLB) while keeping
# hard edges where surfaces meet at a sharp angle (caps, shoe boxes, ...).
try:
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
except Exception as e:
    print(f"CROWD shade_smooth_by_angle skipped: {e}")
print(f"CROWD dims={tuple(round(d, 2) for d in chunk.dimensions)} "
      f"materials={len(bpy.data.materials)} "
      f"material_names={[m.name for m in bpy.data.materials]}")

os.makedirs(os.path.dirname(GLB_PATH), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=GLB_PATH, export_format="GLB",
    export_apply=True, export_yup=True,
    export_texcoords=False, export_tangents=False)
print(f"CROWD exported {GLB_PATH} bytes={os.path.getsize(GLB_PATH)}")

# ---------------------------------------------------------------- preview render
# (added AFTER export, so camera/stand plinth never reach the GLB)
stand_mat = make_mat("preview_stand", "#2c3646", 0.9)
for i in range(ROWS):  # stepped tier plinths the rows stand on (Blender coords)
    top_z = i * ROW_DZ
    height = top_z + 1.05
    bpy.ops.mesh.primitive_cube_add(
        size=1.0, location=(0, i * ROW_DY, top_z - height / 2))
    obj = bpy.context.active_object
    obj.scale = (26, 2.2, height)
    obj.data.materials.append(stand_mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bpy.ops.object.camera_add(location=(6, -21, 5))
cam = bpy.context.active_object
cam.data.lens = 31
look_target = Vector((0, 3.15, 1.55))
cam.rotation_euler = (look_target - Vector(cam.location)).to_track_quat("-Z", "Y").to_euler()
bpy.context.scene.camera = cam

bpy.ops.object.light_add(type="SUN", location=(5, -10, 15))
sun = bpy.context.active_object
sun.data.energy = 3
sun.rotation_euler = (Vector((0, 2, 1)) - Vector(sun.location)).to_track_quat("-Z", "Y").to_euler()

scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.filepath = PREVIEW_PATH
os.makedirs(os.path.dirname(PREVIEW_PATH), exist_ok=True)

rendered = False
for engine in ("BLENDER_WORKBENCH", "BLENDER_EEVEE_NEXT", "CYCLES"):
    try:
        scene.render.engine = engine
        if engine == "BLENDER_WORKBENCH":
            try:
                scene.display.shading.color_type = "MATERIAL"
                scene.display.shading.light = "STUDIO"
            except Exception as e:  # pragma: no cover - version differences
                print(f"CROWD workbench shading setup skipped: {e}")
        if engine == "CYCLES":
            scene.cycles.samples = 16
            scene.cycles.use_denoising = True
        bpy.ops.render.render(write_still=True)
        if os.path.exists(PREVIEW_PATH):
            print(f"CROWD preview rendered with {engine}")
            rendered = True
            break
    except Exception as e:
        print(f"CROWD preview engine {engine} failed: {e}")
print(f"CROWD_DONE glb={GLB_PATH} preview={PREVIEW_PATH} rendered={rendered}")
