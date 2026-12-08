// From an installed debug HAP on a running HarmonyOS emulator. Node >= 18.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

const qa = path.resolve(__dirname, '..');
const hdc = process.env.HDC || 'hdc';
const target = process.env.MEAL_EMULATOR || '127.0.0.1:5555';
const devicePort = Number(process.env.MEAL_PORT || 39229);
const pkg = 'com.example.oneday';
const backend = path.resolve(qa, '../backend');
const output = path.join(qa, 'app-delivery-evidence', 'live');
const records = [];
const steps = [];
let serverProcess, serverPort, gateway, mapping;

function device(...args) {
  const result = execFileSync(hdc, ['-t', target, ...args], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  if (/\[Fail\]|\[E\]|error: failed/i.test(result)) throw Error(result);
  return result;
}
async function startBackend() {
  const child = spawn(process.execPath, [path.join(backend, 'server.cjs')], {
    env: { ...process.env, PORT: '0' }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  serverProcess = child;
  const [line] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw Error('backend startup'); })]);
  serverPort = Number(String(line).match(/127\.0\.0\.1:(\d+)/)[1]);
}
async function stopBackend() {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  const exited = once(serverProcess, 'exit');
  serverProcess.kill();
  await exited;
  serverProcess = undefined;
}
async function trace(req, res) {
  let body = '';
  for await (const chunk of req) body += chunk;
  const row = { method: req.method, path: req.url, body: body ? JSON.parse(body) : null };
  records.push(row);
  // Local observation proxy. Forward successful responses byte-for-byte from backend/server.cjs.
  const upstream = http.request({ hostname: '127.0.0.1', port: serverPort, path: req.url, method: req.method,
    headers: body ? { 'Content-Type': 'application/json' } : {} }, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => {
      const payload = Buffer.concat(chunks);
      row.status = response.statusCode;
      row.response = JSON.parse(payload);
      res.writeHead(row.status, { 'Content-Type': 'application/json' }).end(payload);
    });
  });
  upstream.on('error', error => { row.upstreamError = error.code; res.destroy(); });
  upstream.end(body);
}
function launch(...extra) {
  device('shell', 'aa', 'force-stop', pkg);
  device('shell', 'aa', 'start', '-a', 'EntryAbility', '-b', pkg, '--pi', 'mealPort', String(devicePort), ...extra);
}
function readUi() {
  const remote = '/data/local/tmp/oneday-live-verification.json';
  device('shell', 'uitest', 'dumpLayout', '-b', pkg, '-p', remote);
  const root = JSON.parse(device('shell', 'cat', remote));
  const nodes = [];
  function visit(node) { nodes.push(node.attributes); (node.children || []).forEach(visit); }
  visit(root);
  return nodes;
}
async function screen(...expected) {
  const until = Date.now() + 12000;
  let nodes = [];
  do {
    await delay(180);
    try { nodes = readUi(); } catch { continue; }
    const texts = nodes.map(n => (n.text || '').replace(/\s+/g, ' '));
    if (expected.every(text => texts.includes(text))) return nodes;
  } while (Date.now() < until);
  throw Error(`Expected ${expected.join(' / ')}. Screen: ${nodes.map(n => n.text).filter(Boolean).join(' / ')}`);
}
function tap(nodes, id) {
  const node = nodes.find(n => n.id === id);
  assert.ok(node, id);
  const [x1,y1,x2,y2] = node.bounds.match(/\d+/g).map(Number);
  device('shell', 'uitest', 'uiInput', 'click', String(Math.floor((x1+x2)/2)), String(Math.floor((y1+y2)/2)));
}
function save(step, nodes) {
  steps.push({ step, texts: nodes.map(n => n.text).filter(Boolean) });
  console.log(`PASS ${step}`);
}
async function run() {
  assert.match(device('shell', 'param', 'get', 'const.product.model'), /emulator/i);
  await startBackend();
  await stopBackend(); // Retain the address of the stopped upstream for a genuine connection refusal.
  gateway = http.createServer((req,res) => trace(req,res).catch(() => res.destroy()));
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const hostPort = gateway.address().port;
  assert.match(device('rport', `tcp:${devicePort}`, `tcp:${hostPort}`), /success|result:OK/i);
  mapping = `tcp:${devicePort} tcp:${hostPort}`;
  launch();
  tap(await screen('今天吃什么'), 'meal-hub');
  let nodes = await screen('菜谱加载失败，请检查服务后重试', '重新加载菜谱');
  assert.ok(!nodes.some(n => n.id === 'dish-tomato-egg'));
  save('GET failed with service stopped', nodes);
  await startBackend();
  tap(nodes, 'retry-recipes');
  nodes = await screen('番茄炒蛋','番茄豆腐汤'); save('GET retry loads recipes', nodes);
  tap(nodes,'dish-tomato-egg'); nodes = await screen('一人份 · 已选 1 道');
  tap(nodes,'generate-list'); nodes = await screen('鸡蛋 2 个','番茄 2 个','已买 0 / 2');
  tap(nodes,'grocery-鸡蛋-个'); nodes = await screen('已买 1 / 2');
  tap(nodes,'grocery-番茄-个'); nodes = await screen('已买 2 / 2');
  tap(nodes,'edit-selection'); nodes = await screen('一人份 · 已选 1 道');
  tap(nodes,'dish-tomato-tofu-soup'); nodes = await screen('一人份 · 已选 2 道');
  await stopBackend();
  tap(nodes,'generate-list'); nodes = await screen('清单生成失败，已保留选菜，请重试','重新生成清单','一人份 · 已选 2 道');
  assert.ok(!nodes.some(n => n.id === 'progress')); save('POST failure retains selection', nodes);
  await startBackend();
  tap(nodes,'generate-list'); nodes = await screen('番茄 3 个','鸡蛋 2 个','豆腐 1 块','已买 1 / 3');
  save('POST retry retains egg, resets increased tomato', nodes);
  const baseline = require(path.join(backend,'samples/02-two-dishes.response.json')).body;
  assert.deepEqual(records.at(-1).response, baseline);
  assert.deepEqual(records.at(-1).body, { recipeIds: ['tomato-egg','tomato-tofu-soup'] });
  assert.ok(records.some(r => r.method === 'GET' && r.path === '/recipes' && r.status === 200));
  assert.ok(records.some(r => r.method === 'GET' && r.upstreamError));
  assert.ok(records.some(r => r.method === 'POST' && r.upstreamError));
  // The remaining checked item must be the egg, not the increased tomato.
  tap(nodes,'grocery-鸡蛋-个'); nodes = await screen('已买 0 / 3');
  const count = records.length;
  await stopBackend();
  launch('--pi','mealOffline','1');
  tap(await screen('今天吃什么'), 'meal-hub');
  nodes = await screen('离线菜谱','已买 0 / 3');
  tap(nodes,'edit-selection'); nodes=await screen('一人份 · 已选 2 道');
  tap(nodes,'dish-tomato-egg'); nodes=await screen('一人份 · 已选 1 道');
  tap(nodes,'dish-tomato-tofu-soup');
  nodes = await screen('离线菜谱','番茄炒蛋'); tap(nodes,'dish-tomato-egg'); nodes=await screen('一人份 · 已选 1 道');
  tap(nodes,'generate-list'); nodes=await screen('番茄 2 个','鸡蛋 2 个','已买 0 / 2');
  tap(nodes,'grocery-鸡蛋-个'); nodes=await screen('已买 1 / 2');
  tap(nodes,'edit-selection'); nodes=await screen('一人份 · 已选 1 道','离线菜谱');
  assert.equal(records.length, count); save('explicit offline session with zero requests', nodes);
}
run().then(() => {
  fs.mkdirSync(output,{recursive:true});
  fs.writeFileSync(path.join(output,'emulator.json'), JSON.stringify({ at:new Date().toISOString(), target, records, steps },null,2)+'\n');
}).catch(err => { console.error(err); process.exitCode=1; }).finally(async () => {
  await stopBackend();
  if (mapping && gateway) device('fport','rm',...mapping.split(' '));
  if (gateway) gateway.close();
});
