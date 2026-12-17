#!/usr/bin/env node
/**
 * Copies the decoders the twin's model loader needs from the installed three.js
 * into the web app's public folder, so compressed GLB files (Draco geometry,
 * KTX2 / Basis textures) open without reaching for a CDN:
 *
 *   apps/web/public/twin/draco/   draco_wasm_wrapper.js, draco_decoder.wasm
 *   apps/web/public/twin/basis/   basis_transcoder.js, basis_transcoder.wasm
 *
 * The copies are kept in the repository. Run this again after three.js is
 * upgraded:  node scripts/twin-decoders.mjs   (--check only compares)
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, 'apps', 'web');
// three does not export its package.json: its main file sits in build/, one folder below the package
const three = join(dirname(createRequire(join(web, 'package.json')).resolve('three')), '..');
const libs = join(three, 'examples', 'jsm', 'libs');
const files = [
  ['draco/gltf/draco_wasm_wrapper.js', 'draco/draco_wasm_wrapper.js'],
  ['draco/gltf/draco_decoder.wasm', 'draco/draco_decoder.wasm'],
  ['basis/basis_transcoder.js', 'basis/basis_transcoder.js'],
  ['basis/basis_transcoder.wasm', 'basis/basis_transcoder.wasm'],
];
const check = process.argv.includes('--check');
let same = true;
for (const [from, to] of files) {
  const src = join(libs, from); const dst = join(web, 'public', 'twin', to);
  if (check) {
    const ok = existsSync(dst) && readFileSync(dst).equals(readFileSync(src));
    console.log(`${ok ? 'same     ' : 'DIFFERENT'}  apps/web/public/twin/${to}`);
    same &&= ok;
  } else {
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    console.log(`apps/web/public/twin/${to}`);
  }
}
const version = JSON.parse(readFileSync(join(three, 'package.json'), 'utf8')).version;
console.log(`three.js ${version}`);
process.exit(same ? 0 : 1);
