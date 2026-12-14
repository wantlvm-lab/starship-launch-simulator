"""
Re-export the reusable Starship / Super Heavy GLBs with separate articulated
nodes so the simulator can animate flaps, grid fins and nozzle gimbal.

Run inside Blender (headless):
  blender -b -P tools/split_vehicle_glb.py -- <starship-assets-models-dir> <vendor/models-dir>

Input : starship-v3-ship.glb / starship-v3-booster.glb (uchusen-rockets, CC BY 4.0)
Output: same filenames with extra named child nodes, materials/textures kept.

Ship extra nodes   : flap-fwd-r / flap-fwd-l / flap-aft-r / flap-aft-l
Booster extra nodes: fin-px / fin-nx / fin-py / fin-ny (grid fins, origin at hinge)
                     nozzle-c0..c2 (centre 3 Raptor bells, origin at gimbal pivot)
"""
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
src_dir, out_dir = args[0], args[1]
os.makedirs(out_dir, exist_ok=True)


def load_single(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    obj = [o for o in bpy.data.objects if o.type == 'MESH'][0]
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def components(obj):
    """Connected vertex components -> list of polygon-index lists + stats."""
    me = obj.data
    adj = {i: set() for i in range(len(me.vertices))}
    for e in me.edges:
        a, b = e.vertices
        adj[a].add(b); adj[b].add(a)
    # map vertex -> polygons
    vpolys = {i: [] for i in range(len(me.vertices))}
    for p in me.polygons:
        for v in p.vertices:
            vpolys[v].append(p.index)
    seen = set()
    comps = []
    for v in range(len(me.vertices)):
        if v in seen:
            continue
        stack = [v]; seen.add(v); verts = []
        while stack:
            c = stack.pop(); verts.append(c)
            for n in adj[c]:
                if n not in seen:
                    seen.add(n); stack.append(n)
        polys = set()
        for vv in verts:
            polys.update(vpolys[vv])
        comps.append({'verts': verts, 'polys': sorted(polys)})
    return comps


def comp_info(obj, comp):
    me = obj.data
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    mats = {}
    for v in comp['verts']:
        co = me.vertices[v].co
        for i in range(3):
            mn[i] = min(mn[i], co[i]); mx[i] = max(mx[i], co[i])
    for pi in comp['polys']:
        p = me.polygons[pi]
        name = me.materials[p.material_index].name if me.materials else '?'
        mats[name] = mats.get(name, 0) + 1
    return {
        'n': len(comp['verts']), 'min': mn, 'max': mx,
        'c': (mn + mx) * 0.5, 'mats': mats
    }


def normalize_mat_name(n):
    return n.split('.')[0].lower()


def separate_by_polys(obj, poly_groups, prefix, hinge_fn):
    """Split obj into base + one object per group. poly_groups: {name: set(polys)}.
    Each part is built from an independent mesh copy (bmesh face deletion), so
    face indices never shift between groups."""
    import bmesh
    names = [n for n, ps in poly_groups.items() if ps]
    src_me = obj.data
    coll = obj.users_collection[0]

    def subset(keep):
        me = src_me.copy()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        drop = [f for f in bm.faces if f.index not in keep]
        if drop:
            bmesh.ops.delete(bm, geom=drop, context='FACES')
        bm.to_mesh(me)
        bm.free()
        me.update()
        return me

    for name in names:
        polys = poly_groups[name]
        me = subset(set(polys))
        o = bpy.data.objects.new(name, me)
        coll.objects.link(o)
        hinge = Vector(hinge_fn(name))
        me.transform(Matrix.Translation(-hinge))
        o.location = hinge
        print('PART', prefix, name, 'polys', len(me.polygons), 'verts', len(me.vertices), 'hinge', [round(x, 2) for x in hinge])

    # base mesh = everything that was not assigned to a group
    assigned = set().union(*[poly_groups[n] for n in names]) if names else set()
    keep_base = set(range(len(src_me.polygons))) - assigned
    base_me = subset(keep_base)
    obj.data = base_me
    obj.name = prefix
    # remove the now-unused copied source mesh datablock
    try:
        if src_me.users == 0:
            bpy.data.meshes.remove(src_me)
    except Exception:
        pass
    return obj


def export(out_path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=out_path, export_format='GLB', use_selection=False,
        export_apply=True, export_yup=True, export_materials='EXPORT',
        export_texcoords=True, export_normals=True, export_animations=False,
        export_skins=False, export_morph=False
    )
    print('WROTE', out_path, os.path.getsize(out_path))


# ============================== SHIP ==============================
def build_ship(src, out):
    obj = load_single(src)
    comps = components(obj)
    infos = [comp_info(obj, c) for c in comps]
    groups = {'flap-fwd-r': set(), 'flap-fwd-l': set(), 'flap-aft-r': set(), 'flap-aft-l': set()}
    for comp, inf in zip(comps, infos):
        mn, mx, c = inf['min'], inf['max'], inf['c']
        # forward flaps (nose canards, z 41.5..48.2, |x| > 3.2)
        if mn.z > 41.4 and mx.z < 48.3 and abs(c.x) > 3.2 and mx.y < 4.0 and mx.x < 9 and mx.x > -9:
            # exclude body strips spanning y across the centerline
            if not (mn.x < 0.5 and mx.x > -0.5):
                groups['flap-fwd-r' if c.x > 0 else 'flap-fwd-l'].update(comp['polys'])
                continue
        # aft flaps (main surface x 5.48..8.1 + top tiles up to x 5.49, z < 14)
        max_ax = max(abs(mn.x), abs(mx.x))
        if abs(c.x) > 4.3 and mx.z < 14.0 and max_ax > 5.4 and abs(c.y) < 1.5:
            groups['flap-aft-r' if c.x > 0 else 'flap-aft-l'].update(comp['polys'])
            continue
    hinges = {
        'flap-fwd-r': (4.4, 1.2, 44.8), 'flap-fwd-l': (-4.4, 1.2, 44.8),
        'flap-aft-r': (4.6, 0.0, 6.0),  'flap-aft-l': (-4.6, 0.0, 6.0),
    }
    split_polys = set().union(*groups.values())
    print('SHIP groups polys', {k: len(v) for k, v in groups.items()}, 'total polys', len(obj.data.polygons))
    separate_by_polys(obj, groups, 'ship', lambda n: hinges[n])
    export(out)


# ============================= BOOSTER =============================
BOOSTER_CENTER_ENGINES = [
    (math.cos(math.radians(a)) * 0.76, -math.sin(math.radians(a)) * 0.76, a)  # Blender (x, y) from glTF (x, z)
    for a in (90, 210, 330)
]


def build_booster(src, out):
    obj = load_single(src)
    comps = components(obj)
    infos = [comp_info(obj, c) for c in comps]
    groups = {'fin-px': set(), 'fin-nx': set(), 'fin-py': set(), 'fin-ny': set(),
              'nozzle-c0': set(), 'nozzle-c1': set(), 'nozzle-c2': set()}
    for comp, inf in zip(comps, infos):
        mats = {normalize_mat_name(m) for m in inf['mats']}
        c = inf['c']
        # grid fins: materials fin / fin-dark
        if mats & {'fin', 'fin-dark'}:
            if abs(c.x) > abs(c.y):
                groups['fin-px' if c.x > 0 else 'fin-nx'].update(comp['polys'])
            else:
                groups['fin-py' if c.y > 0 else 'fin-ny'].update(comp['polys'])
            continue
        # centre 3 engine bells & plumbing: engine materials near the axis
        if mats <= {'bell', 'engine-metal', 'engine-pale', 'steel', 'dark', 'soot'} and (mats & {'bell', 'engine-metal', 'engine-pale'}):
            if c.z < 4.0:
                best, bd = None, 1e9
                for ei, (ex, ey, _a) in enumerate(BOOSTER_CENTER_ENGINES):
                    d = math.hypot(c.x - ex, c.y - ey)
                    if d < bd: bd, best = d, ei
                if bd < 1.35:
                    groups[f'nozzle-c{best}'].update(comp['polys'])
                    continue
    hinges = {
        'fin-px': (4.3, 0.0, 65.05), 'fin-nx': (-4.3, 0.0, 65.05),
        'fin-py': (0.0, 4.3, 65.05), 'fin-ny': (0.0, -4.3, 65.05),
    }
    for ei, (ex, ey, _a) in enumerate(BOOSTER_CENTER_ENGINES):
        hinges[f'nozzle-c{ei}'] = (ex, ey, 2.2)
    print('BOOSTER groups polys', {k: len(v) for k, v in groups.items()}, 'total polys', len(obj.data.polygons))
    separate_by_polys(obj, groups, 'booster', lambda n: hinges[n])
    export(out)


build_ship(os.path.join(src_dir, 'starship-v3-ship.glb'), os.path.join(out_dir, 'starship-v3-ship.glb'))
build_booster(os.path.join(src_dir, 'starship-v3-booster.glb'), os.path.join(out_dir, 'starship-v3-booster.glb'))
