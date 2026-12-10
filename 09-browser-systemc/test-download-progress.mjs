import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadTotal, formatBytes, progressView } from './app/download-progress.js';

assert.equal(formatBytes(0), '0 Б');
assert.equal(formatBytes(1023), '1023 Б');
assert.equal(formatBytes(1024), '1,0 КБ');
assert.equal(formatBytes(74467624), '71,0 МБ');

assert.equal(downloadTotal(new Headers({ 'content-length': '74467624' })), 74467624);
assert.equal(
  downloadTotal(new Headers({ 'content-encoding': 'identity', 'content-length': '1000' })),
  1000,
);
assert.equal(downloadTotal(new Headers({ 'content-encoding': 'br', 'content-length': '17087183' })), null);
assert.equal(downloadTotal(new Headers({ 'content-encoding': 'gzip', 'content-length': '22694336' })), null);
assert.equal(downloadTotal(new Headers({ 'content-length': '0' })), null);
assert.equal(downloadTotal(new Headers()), null);

const percent = progressView(70, 100, '⏳ Загрузка артефактов...');
assert.equal(percent.mode, 'determinate');
assert.equal(percent.percent, 70);
assert.equal(percent.detail, '70%');
assert.equal(percent.done, false);

const done = progressView(100, 100, '✅ LLVM загружен');
assert.equal(done.mode, 'determinate');
assert.equal(done.done, true);

const known = progressView(30000000, 74467624, 'LLVM · 1/4 · llvm.core.wasm', { bytes: true });
assert.equal(known.mode, 'determinate');
assert.equal(known.done, false);
assert.equal(Math.round(known.percent), 40);
assert.match(known.detail, /МБ \/ .*МБ · 40%/);

const unknown = progressView(18000000, 0, 'LLVM · 2/4 · llvm.core2.wasm', {
  bytes: true,
  indeterminate: true,
});
assert.equal(unknown.mode, 'indeterminate');
assert.equal(unknown.percent, null);
assert.equal(unknown.done, false);
assert.match(unknown.detail, /^загружено /);
assert.doesNotMatch(unknown.detail, /%/);

const forced = progressView(10, 100, 'LLVM', { bytes: true, indeterminate: true });
assert.equal(forced.mode, 'indeterminate');

const waiting = progressView(0, 0, 'LLVM', { bytes: true, indeterminate: true });
assert.equal(waiting.mode, 'indeterminate');
assert.equal(waiting.detail, 'загрузка…');

const root = dirname(fileURLToPath(import.meta.url));
const toolchain = readFileSync(join(root, 'app/toolchain.js'), 'utf8');
assert.match(toolchain, /cache\.put\(LLVM_BASE \+ chunk, response\.clone\(\)\)/);
assert.match(toolchain, /response\.body\.getReader\(\)/);
assert.doesNotMatch(toolchain, /25_000_000/);
assert.doesNotMatch(toolchain, /method:\s*'HEAD'/);

const compiler = readFileSync(join(root, 'app/compiler.js'), 'utf8');
assert.match(compiler, /import \{ prefetchLLVM \} from '\.\/toolchain\.js'/);
assert.doesNotMatch(compiler, /async function prefetchLLVM/);
assert.doesNotMatch(compiler, /25_000_000/);

const html = readFileSync(join(root, 'app/index.html'), 'utf8');
assert.match(html, /id="download-progress"/);

console.log('download progress ok');
