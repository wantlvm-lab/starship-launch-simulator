#!/usr/bin/env node
/**
 * Build a fully self-contained single HTML file:
 *  - bundles src/main.js + Three.js + addons with esbuild (IIFE, minified)
 *  - inlines CSS and web fonts as data URIs
 *  - removes the import map and module <script> tags
 * Output: ./starship-launch-simulator.html (also copied to ./dist/index.html)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.build');
fs.mkdirSync(tmpDir, { recursive: true });

const candidates = [
  process.env.ESBUILD_BIN,
  path.join(root, 'tools', 'bin', 'esbuild'),
  '/tmp/tools/esbuild',
  'esbuild'
].filter(Boolean);
const esbuild = candidates.find(c => c === 'esbuild' || fs.existsSync(c));
if (!esbuild) {
  console.error('esbuild binary not found. Install esbuild or set ESBUILD_BIN.');
  process.exit(1);
}

const jsOut = path.join(tmpDir, 'app.js');
execFileSync(esbuild, [
  'src/main.js', '--bundle', '--format=iife', '--minify', '--target=es2020',
  '--alias:three=./vendor/three.module.js',
  '--legal-comments=none',
  '--outfile=' + jsOut
], { cwd: root, stdio: 'inherit' });

let js = fs.readFileSync(jsOut, 'utf8');

// ---- inline reusable binary assets (GLB vehicles + NASA Earth textures) as data URIs ----
const INLINE_ASSETS = [
  ['./vendor/models/starship-v3-ship.glb', 'model/gltf-binary'],
  ['./vendor/models/starship-v3-booster.glb', 'model/gltf-binary'],
  ['./vendor/earth/earth_day.jpg', 'image/jpeg'],
  ['./vendor/earth/earth_clouds.jpg', 'image/jpeg'],
  ['./vendor/earth/earth_night.jpg', 'image/jpeg'],
  ['./vendor/earth/earth_spec.jpg', 'image/jpeg'],
  ['./vendor/ocean/ocean_normal.jpg', 'image/jpeg'],
  ['./vendor/ocean/ocean_detail.jpg', 'image/jpeg'],
  ['./vendor/ocean/ocean_foam.jpg', 'image/jpeg'],
  ['./vendor/coast/beach_diffuse.jpg', 'image/jpeg'],
  ['./vendor/coast/beach_normal.jpg', 'image/jpeg'],
  ['./vendor/coast/beach_rough.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_line.glb', 'model/gltf-binary'],
  ['./vendor/coast/coastal_cliff.glb', 'model/gltf-binary'],
  ['./vendor/coast/coast_land_rocks.glb', 'model/gltf-binary'],
  ['./vendor/coast/coast_line_diff.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_line_normal.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_line_rough.jpg', 'image/jpeg'],
  ['./vendor/coast/coastal_cliff_diff.jpg', 'image/jpeg'],
  ['./vendor/coast/coastal_cliff_normal.jpg', 'image/jpeg'],
  ['./vendor/coast/coastal_cliff_rough.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_land_rocks_diff.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_land_rocks_normal.jpg', 'image/jpeg'],
  ['./vendor/coast/coast_land_rocks_rough.jpg', 'image/jpeg']
];
let embedded = 0;
for (const [rel, mime] of INLINE_ASSETS) {
  const fp = path.join(root, rel);
  if (!fs.existsSync(fp)) { console.warn('missing asset', rel); continue; }
  if (!js.includes(rel)) { console.warn('asset url not referenced in bundle:', rel); continue; }
  const b64 = fs.readFileSync(fp).toString('base64');
  js = js.split(rel).join(`data:${mime};base64,${b64}`);
  embedded++;
}
console.log(`inlined ${embedded}/${INLINE_ASSETS.length} binary assets`);

// make absolutely sure an accidental closing script tag inside the bundle can't break the inline script
js = js.replace(/<\/script/gi, '<\\/script');

let css = fs.readFileSync(path.join(root, 'src', 'styles.css'), 'utf8');
css = css.replace(/url\(['"]?\.\.\/vendor\/fonts\/([^'")]+)['"]?\)/g, (m, file) => {
  const fp = path.join(root, 'vendor', 'fonts', file);
  if (!fs.existsSync(fp)) { console.warn('missing font', file); return m; }
  return `url(data:font/woff2;base64,${fs.readFileSync(fp).toString('base64')})`;
});

let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/i, '');
html = html.replace(/<link rel="stylesheet" href="\.\/src\/styles\.css">/i, () => `<style>\n${css}\n</style>`);
html = html.replace(/<script type="module" src="\.\/src\/main\.js"><\/script>/i, () => `<script>\n${js}\n</script>`);

if (html.includes('./src/main.js') || html.includes('importmap')) {
  console.warn('warning: build may still reference external module files');
}

const outFile = path.join(root, 'starship-launch-simulator.html');
fs.writeFileSync(outFile, html);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'index.html'), html);
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log(`built ${path.relative(root, outFile)} (${(html.length / 1024).toFixed(0)} KB)`);
