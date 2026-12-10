#!/usr/bin/env node
// Rebuild app/prebuilt/*.o — the runtime and standard-cell objects the canvas link consumes.
// Two passes must be byte-identical. Requires @yowasp/clang (same build the page links with).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runClang } from '@yowasp/clang';
import { builtinCellUnits } from './app/netlist.js';
import { compileObject, objectKey, runtimeUnitFromSource } from './app/circuit-build.js';

const root = dirname(fileURLToPath(import.meta.url));
const repo = dirname(root);
const outDir = join(root, 'app', 'prebuilt');

const cellUnits = builtinCellUnits();
const sources = {
  'circuit-rt.cpp': readFileSync(join(root, 'app/circuit-rt.cpp'), 'utf8'),
};
for (const unit of cellUnits) {
  for (const name of unit.includes) {
    sources[name] = readFileSync(join(root, 'app/cells', name), 'utf8');
  }
}

const env = {
  runClang,
  headers: JSON.parse(readFileSync(join(root, 'app/systemc-vfs.json'), 'utf8')),
  include: JSON.parse(readFileSync(join(repo, 'wasi-include.json'), 'utf8')),
  libs: {},
  sources,
};

const units = [runtimeUnitFromSource(sources['circuit-rt.cpp']), ...cellUnits];
const only = process.argv.slice(2);

async function buildAll() {
  const built = [];
  for (const unit of units) {
    if (only.length && !only.includes(unit.id)) continue;
    const key = await objectKey(unit, sources);
    const started = Date.now();
    const { outName, bytes } = await compileObject(env, unit);
    console.log(`${unit.id} ${outName} ${(bytes.byteLength / 1024).toFixed(1)} KB ${Date.now() - started} ms`);
    built.push({ id: unit.id, file: outName, key, bytes });
  }
  return built;
}

const first = await buildAll();
const second = await buildAll();
if (first.length !== second.length) throw new Error('pass length mismatch');
for (let i = 0; i < first.length; i++) {
  const a = Buffer.from(first[i].bytes);
  const b = Buffer.from(second[i].bytes);
  if (first[i].key !== second[i].key || !a.equals(b)) {
    throw new Error('not reproducible: ' + first[i].id);
  }
}

if (only.length) {
  console.log('check only, not written:', first.map((item) => item.id).join(' '));
} else {
  mkdirSync(outDir, { recursive: true });
  const manifest = { units: {} };
  let total = 0;
  for (const item of first) {
    writeFileSync(join(outDir, item.file), Buffer.from(item.bytes));
    manifest.units[item.id] = { file: item.file, key: item.key };
    total += item.bytes.byteLength;
  }
  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`wrote ${first.length} objects, ${(total / 1024 / 1024).toFixed(2)} MB`);
}
