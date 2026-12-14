"""
Convert the reusable-assets coastal terrain .blend files into lightweight,
web-ready GLB meshes + JPEG PBR textures for this simulator.

Run inside Blender (headless):
  blender -b -P tools/convert_coast_assets.py -- <reusable-assets/starbase_env> <output dir>

For each asset it keeps the LOD3 mesh, applies transforms, decimates it to a
budget of roughly 20-30k triangles, strips materials (the simulator assigns
its own PBR materials) and exports a single-node GLB with UVs + normals.
Diffuse maps are re-encoded from the source JPG; normal / roughness EXRs are
saved straight to PNG (no colour transform) and then resized into JPGs.
"""
import bpy, sys, os, subprocess, tempfile

args = sys.argv[sys.argv.index('--') + 1:]
src_root, out_dir = args[0], args[1]
os.makedirs(out_dir, exist_ok=True)

ASSETS = [
    ('coast_line_01', 'coast_line', 0.45),
    ('coastal_cliff_01', 'coastal_cliff', 0.45),
    ('coast_land_rocks_02', 'coast_land_rocks', 0.12),
]

for folder, prefix, ratio in ASSETS:
    src = os.path.join(src_root, folder, folder + '_1k.blend')
    bpy.ops.wm.open_mainfile(filepath=src)
    obj = None
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or not o.name.endswith('LOD3'):
            bpy.data.objects.remove(o, do_unlink=True)
        else:
            obj = o
    for o in list(bpy.data.objects):
        if o != obj:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if ratio < 1.0:
        mod = obj.modifiers.new('dec', 'DECIMATE')
        mod.ratio = ratio
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.clear()
    out_glb = os.path.join(out_dir, prefix + '.glb')
    bpy.ops.export_scene.gltf(
        filepath=out_glb, export_format='GLB', export_apply=True,
        export_materials='NONE', export_texcoords=True, export_normals=True, export_yup=True
    )
    print('GLB', out_glb, os.path.getsize(out_glb), 'polys', len(obj.data.polygons))

    tex_dir = os.path.join(src_root, folder, 'textures')

    def find(suffix):
        for f in os.listdir(tex_dir):
            if f.endswith(suffix):
                return os.path.join(tex_dir, f)
        return None

    # diffuse: source JPG → resized JPG (Pillow available in system python / fallback sips)
    diff = find('_diff_1k.jpg')
    if diff:
        dst = os.path.join(out_dir, prefix + '_diff.jpg')
        try:
            from PIL import Image
            Image.open(diff).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(dst, quality=82, optimize=True)
        except Exception:
            subprocess.run(['sips', '-Z', '1024', '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', diff, '--out', dst], check=True)
        print('TEX', dst, os.path.getsize(dst))

    for name, suffix, size, q in [('normal', '_nor_gl_1k.exr', 512, 84), ('rough', '_rough_1k.exr', 256, 80)]:
        fp = find(suffix)
        if not fp:
            continue
        img = bpy.data.images.load(fp)
        _ = img.pixels[0]          # force the EXR buffer to load before saving
        tmp_png = os.path.join(tempfile.gettempdir(), f'{prefix}_{name}.png')
        img.filepath_raw = tmp_png
        img.file_format = 'PNG'
        img.save()
        dst = os.path.join(out_dir, f'{prefix}_{name}.jpg')
        try:
            from PIL import Image
            Image.open(tmp_png).convert('RGB').resize((size, size), Image.LANCZOS).save(dst, quality=q, optimize=True)
        except Exception:
            subprocess.run(['sips', '-Z', str(size), '-s', 'format', 'jpeg', '-s', 'formatOptions', str(q), tmp_png, '--out', dst], check=True)
        os.remove(tmp_png)
        print('TEX', dst, os.path.getsize(dst))
