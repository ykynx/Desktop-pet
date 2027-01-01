import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const memory = require('../lib/memory.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-memory-'));
const file = path.join(tmpDir, 'memory.json');

const first = memory.emptyMemory();
memory.addFacts(first, 'My name is Sara. I love green tea.');
assert(first.facts.length >= 2, 'extracts facts from text');
memory.addFacts(first, 'my name is sara');
assert(first.facts.filter((fact) => /sara/i.test(fact)).length === 1, 'does not duplicate facts');
memory.addFacts(first, 'remember my password is 1234');
assert(!first.facts.some((fact) => /1234/.test(fact)), 'skips sensitive facts');

first.history.push({ role: 'user', content: 'hello' });
assert(memory.saveMemory(file, first), 'saves memory');

const second = memory.loadMemory(file);
assert(second.facts.length === first.facts.length, 'loads saved facts');
assert(second.history.length === 1, 'loads saved history');
assert(memory.memoryPrompt(second).includes('Sara'), 'memory prompt includes facts');
assert(memory.loadMemory(path.join(tmpDir, 'missing.json')).facts.length === 0, 'missing file returns empty memory');

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('memory tests passed');
