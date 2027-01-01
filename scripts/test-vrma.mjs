import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const vrma = require('../lib/vrma.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

function same(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

assert(same(vrma.classifyEvents('Idle.vrma'), ['idle']), 'classifies Idle.vrma as idle');
assert(same(vrma.classifyEvents('Greeting_01.vrma'), ['greeting']), 'classifies Greeting_01.vrma as greeting');
assert(same(vrma.classifyEvents('hello.vrma'), ['greeting']), 'classifies hello.vrma as greeting');
assert(same(vrma.classifyEvents('Wave.vrma'), ['greeting']), 'classifies Wave.vrma as greeting');
assert(same(vrma.classifyEvents('Spin_Turn.vrma'), ['spin']), 'classifies Spin_Turn.vrma as spin');
assert(same(vrma.classifyEvents('Dance01.vrma'), ['dance']), 'classifies Dance01.vrma as dance');
assert(same(vrma.classifyEvents('Mystery.vrma'), ['idle']), 'unknown names fall back to idle');
assert(vrma.normalizeEventName('hello') === 'greeting', 'maps hello to greeting');
assert(vrma.normalizeEventName('twirl') === 'spin', 'maps twirl to spin');
assert(vrma.normalizeEventName('dancing') === 'dance', 'maps dancing to dance');
assert(vrma.normalizeEventName('nope') === '', 'rejects unknown events');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-vrma-'));
fs.writeFileSync(path.join(tmpDir, 'Idle.vrma'), 'x');
fs.writeFileSync(path.join(tmpDir, 'Dance.vrma'), 'x');
fs.writeFileSync(path.join(tmpDir, 'Custom.vrma'), 'x');
fs.writeFileSync(path.join(tmpDir, 'notes.txt'), 'ignored');
fs.writeFileSync(
  path.join(tmpDir, 'index.json'),
  JSON.stringify({ greeting: ['Custom.vrma'], dance: 'Dance.vrma' })
);

const list = vrma.listAnimations(tmpDir);
assert(list.length === 3, 'lists only .vrma files');
const custom = list.find((item) => item.file === 'Custom.vrma');
assert(custom && same(custom.events, ['greeting']), 'index.json maps Custom.vrma to greeting');
const idle = list.find((item) => item.file === 'Idle.vrma');
assert(idle && same(idle.events, ['idle']), 'unmapped file is classified by name');
assert(vrma.listAnimations(path.join(tmpDir, 'missing')).length === 0, 'missing folder returns empty list');

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('vrma tests passed');
