/**
 * Headless Chrome: the live page builds one project and shows AND(1,1)=1.
 * Serves the repo with cross-origin isolation so the pthread wasm can start.
 */
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.map': 'application/json',
};

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!path.startsWith(root)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    if (statSync(path).isDirectory()) {
      res.writeHead(302, { location: url.pathname.replace(/\/$/, '') + '/index.html' });
      res.end();
      return;
    }
    const body = readFileSync(path);
    res.writeHead(200, {
      'content-type': types[extname(path)] || 'application/octet-stream',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'credentialless',
      'cross-origin-resource-policy': 'cross-origin',
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('missing');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const page = `http://127.0.0.1:${port}/09-browser-systemc/app/index.html`;
const chrome = spawn('google-chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--window-size=1400,900',
  '--remote-debugging-port=9222', page,
], { stdio: 'ignore' });

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

let wsUrl = null;
for (let i = 0; i < 40 && !wsUrl; i++) {
  await sleep(250);
  try {
    const tabs = await (await fetch('http://127.0.0.1:9222/json/list')).json();
    wsUrl = tabs.find((tab) => tab.type === 'page' && tab.url.includes('index.html'))?.webSocketDebuggerUrl;
  } catch { /* chrome still starting */ }
}
if (!wsUrl) {
  chrome.kill();
  server.close();
  throw new Error('chrome did not expose the page');
}

const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve);
  ws.addEventListener('error', reject);
});
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  }
});
function cdp(method, params, timeoutMs = 20000) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('cdp timeout ' + method));
    }, timeoutMs);
    pending.set(id, (message) => {
      clearTimeout(timer);
      resolve(message);
    });
  });
}

async function evaluate(expression, timeoutMs = 20000) {
  const reply = await cdp('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs + 5000);
  if (reply.result?.exceptionDetails) {
    const details = reply.result.exceptionDetails;
    throw new Error(details.text + ' ' + (details.exception?.description || ''));
  }
  return reply.result?.result?.value;
}

console.log('page', page);
const started = Date.now();
let booted = false;
while (Date.now() - started < 30000) {
  booted = await evaluate('Boolean(window.__sysc)');
  if (booted) break;
  await sleep(200);
}
if (!booted) throw new Error('app did not boot');
console.log('booted in', Date.now() - started, 'ms');

const gesture = await evaluate(`(() => {
  const { sim, viz } = window.__sysc;
  const statusOf = () => document.getElementById('status-text').textContent;
  sim.running = true;
  sim._emit('step', { cycle: 2, time: 10 });
  const whileRunning = statusOf();
  sim._emit('error', new Error('шум'));
  const afterNoise = statusOf();
  sim.running = false;
  sim._emit('error', new Error('сбой'));
  const afterStop = statusOf();
  sim.running = true;
  sim._emit('step', { cycle: 3, time: 15 });
  const recovered = statusOf();
  sim.running = false;

  const placed = [];
  for (let i = 0; i < 3; i++) {
    const el = viz.addElement('AND');
    const view = viz.elementViews.get(el.uid);
    placed.push({ x: view.x, y: view.y, width: view.width, height: view.height });
  }
  const overlap = (a, b) => a.x < b.x + b.width + 28 && a.x + a.width + 28 > b.x
    && a.y < b.y + b.height + 28 && a.y + a.height + 28 > b.y;
  for (const view of [...viz.elementViews.values()]) view.cell.remove();

  const source = viz.addElement('AND', 80, 120);
  const target = viz.addElement('OR', 380, 120);
  const sourceView = viz.elementViews.get(source.uid);
  const targetView = viz.elementViews.get(target.uid);
  const magnet = (view, group, port) => {
    const root = viz.paper.findViewByModel(view.cell).el;
    return [...root.querySelectorAll('[port-group="' + group + '"]')].find((item) => item.getAttribute('port') === port && item.getAttribute('magnet') !== 'false');
  };
  const out = magnet(sourceView, 'out', 'y').getBoundingClientRect();
  const input = magnet(targetView, 'in', 'a').getBoundingClientRect();
  const body = viz.paper.findViewByModel(sourceView.cell).el.querySelector('[joint-selector="body"]').getBoundingClientRect();
  return {
    whileRunning, afterNoise, afterStop, recovered, placed,
    overlap: overlap(placed[0], placed[1]) || overlap(placed[1], placed[2]) || overlap(placed[0], placed[2]),
    secondToTheRight: placed[1].x > placed[0].x + placed[0].width / 2,
    from: { x: body.right - 6, y: out.y + out.height / 2 },
    to: { x: input.x + input.width / 2, y: input.y + input.height / 2 },
  };
})()`);

async function mouse(type, x, y) {
  await cdp('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  });
}
await mouse('mouseMoved', gesture.from.x, gesture.from.y);
await mouse('mousePressed', gesture.from.x, gesture.from.y);
for (let i = 1; i <= 6; i++) {
  await mouse(
    'mouseMoved',
    gesture.from.x + (gesture.to.x - gesture.from.x) * (i / 6),
    gesture.from.y + (gesture.to.y - gesture.from.y) * (i / 6),
  );
}
await mouse('mouseReleased', gesture.to.x, gesture.to.y);
await sleep(150);
const dragged = await evaluate('window.__sysc.viz.engine.connections.length');
if (gesture.whileRunning !== '▶ Симуляция запущена' || gesture.recovered !== '▶ Симуляция запущена'
  || gesture.afterNoise !== '▶ Симуляция запущена' || gesture.afterStop !== 'Ошибка симуляции'
  || gesture.overlap || !gesture.secondToTheRight || dragged !== 1) {
  console.log('gesture failed', JSON.stringify({ dragged, gesture }));
  chrome.kill();
  server.close();
  process.exit(1);
}
await evaluate(`(() => { for (const view of [...window.__sysc.viz.elementViews.values()]) view.cell.remove(); })()`);

const result = await evaluate(`(async () => {
  const { sim, viz } = window.__sysc;
  const vcc = viz.addElement('VCC', 40, 40);
  const and = viz.addElement('AND', 240, 40);
  const vccView = viz.elementViews.get(vcc.uid);
  const andView = viz.elementViews.get(and.uid);
  viz.graph.addCell(viz._makeLink(vccView.cell, 'y', andView.cell, 'a'));
  viz.graph.addCell(viz._makeLink(vccView.cell, 'y', andView.cell, 'b'));
  const sample = await sim.rebuild();
  return {
    y: and.outputs.y,
    a: and.inputs.a,
    b: and.inputs.b,
    wires: sim.connections.length,
    status: sample && sample.status,
    time: sim.time,
    text: document.getElementById('signals-list')?.textContent || '',
  };
})()`, 240000);
console.log('browser result', JSON.stringify({ ...result, dragged, gesture }), 'after', Date.now() - started, 'ms');
ws.close();
chrome.kill();
server.close();
if (!result || result.y !== 1 || result.a !== 1 || result.wires !== 2) process.exit(1);
if (gesture.whileRunning !== '▶ Симуляция запущена' || gesture.recovered !== '▶ Симуляция запущена') process.exit(1);
if (gesture.afterNoise !== '▶ Симуляция запущена' || gesture.afterStop !== 'Ошибка симуляции') process.exit(1);
if (gesture.overlap || !gesture.secondToTheRight || dragged !== 1) process.exit(1);
console.log('browser test passed');
