# Asset Attribution

Unofficial educational explainer. Not affiliated with SpaceX. Vehicle names used descriptively.

## 3D vehicles

Painted Starship / Super Heavy meshes via [uchusen-rockets](https://github.com/johnmorrisdotca/uchusen-rockets):

- Super Heavy: derived from “SpaceX Starship Superheavy V3” by **Ijsz23**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Starship: derived from “SpaceX Starship Block 3” by **Clarence365**, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Package modifications (logo removal, rescale, part split): uchusen-rockets, MIT for code-made meshes

The vented hot-staging ring, engine plumes, cameras, and lighting in this project are original Blender Python.

The vehicle GLBs in `vendor/models/` were re-exported from the same reusable assets with separate articulated child nodes (ship flaps, booster grid fins and centre-3 nozzle bells) by `tools/split_vehicle_glb.py`; materials and attribution are unchanged.

## Earth and sky

- Land / shallow water / shaded topography: NASA Visible Earth *Blue Marble* (R. Stöckli) — public domain
  https://visibleearth.nasa.gov/images/57752/blue-marble-land-surface-shallow-water-and-shaded-topography
- Cloud mosaic: NASA Visible Earth *Blue Marble Clouds* — public domain
  https://visibleearth.nasa.gov/images/57747/blue-marble-clouds
- Star background: NASA SVS *Deep Star Maps 2020* (Ernie Wright) — public domain
  https://svs.gsfc.nasa.gov/4851

## Materials

- Brushed stainless: ambientCG [Metal 009](https://ambientcg.com/a/Metal009), CC0 1.0
- Daytime sky: [Poly Haven `kloofendal_48d_partly_cloudy`](https://polyhaven.com/a/kloofendal_48d_partly_cloudy), CC0 1.0
- Shoreline sand PBR (diffuse / normal / roughness): [Poly Haven `aerial_beach_01`](https://polyhaven.com/a/aerial_beach_01), CC0 1.0 — reused from `reusable-assets/starbase_env/aerial_beach_01`, web-optimized copies in `vendor/coast/`.
- Coastal terrain models and PBR maps, all Poly Haven CC0 1.0, reused from `reusable-assets/starbase_env/`:
  - `coast_line_01` — `vendor/coast/coast_line.glb` + `coast_line_diff.jpg` / `_normal.jpg` / `_rough.jpg`
  - `coastal_cliff_01` — `vendor/coast/coastal_cliff.glb` + `coastal_cliff_diff.jpg` / `_normal.jpg` / `_rough.jpg`
  - `coast_land_rocks_02` — `vendor/coast/coast_land_rocks.glb` + `coast_land_rocks_diff.jpg` / `_normal.jpg` / `_rough.jpg`
  - Converted offline by `tools/convert_coast_assets.py` (LOD3 mesh decimated and exported as GLB; diffuse maps re-encoded; EXR normal / roughness maps saved to JPEG at reduced sizes).
- Local ocean normal / swell / foam maps (`vendor/ocean/ocean_normal.jpg`, `ocean_detail.jpg`, `ocean_foam.jpg`): original work generated offline by `tools/make_ocean_assets.mjs` (periodic directional wave spectrum + periodic value-noise foam field); no third-party source.

## Ocean / shoreline notes

- The reusable-assets library contains no dedicated animated ocean / water texture: `starbase_env/aerial_beach_01` is an aerial sand/beach PBR set (used for the coastline), `coast_line_01` / `coastal_cliff_01` / `coast_land_rocks_02` are coastal terrain meshes (now integrated around the shoreline), and the high-resolution ocean imagery available is the NASA Blue Marble / `earth_8k` Earth map (used on the globe and ocean mask).

## Earth 8K texture set (`earth_8k/`)

- `earth_8k/earth_day_8k.jpg`, `earth_clouds_8k.jpg`, `earth_night_8k.jpg`, `earth_spec_8k.tif`
  NASA Visible Earth / Blue Marble (public domain). Web-optimized copies used by this simulator live in `vendor/earth/`.
- Atmospheric limb, city-light blending, cloud lighting and ocean glint are original GLSL in `src/three/environment.js`.

## Notes

- The GLB files in `vendor/models/` are copied from the reusable-assets library (`starship/assets/models/`), originating from the uchusen-rockets package (see above attribution).
- This is an unofficial educational / demo simulator and is not affiliated with SpaceX.
