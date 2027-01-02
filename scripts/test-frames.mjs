import { FPS_TABLE, fpsFor } from '../lib/frames.js';

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

assert(fpsFor({ perfLevel: 'balanced', twoUp: false, idle: false }) === 30, 'single balanced active fps');
assert(fpsFor({ perfLevel: 'balanced', twoUp: false, idle: true }) === 15, 'single balanced idle fps');
assert(fpsFor({ perfLevel: 'low', twoUp: false, idle: false }) === 20, 'single low active fps');
assert(fpsFor({ perfLevel: 'low', twoUp: false, idle: true }) === 12, 'single low idle fps');
assert(fpsFor({ perfLevel: 'balanced', twoUp: true, idle: false }) === 22, 'two characters lower active fps');
assert(fpsFor({ perfLevel: 'balanced', twoUp: true, idle: true }) === 10, 'two characters lower idle fps');
assert(fpsFor({ perfLevel: 'low', twoUp: true, idle: false }) === 15, 'two characters low active fps');
assert(fpsFor({ perfLevel: 'low', twoUp: true, idle: true }) === 9, 'two characters low idle fps');
assert(fpsFor({ perfLevel: 'high', twoUp: false, idle: false }) === 30, 'high uses the balanced fps table');
assert(fpsFor({ perfLevel: 'unknown', twoUp: true, idle: false }) === 22, 'unknown perf falls back to balanced');
for (const mode of ['single', 'dual']) {
  for (const perf of ['low', 'balanced']) {
    assert(FPS_TABLE[mode][perf].active > FPS_TABLE[mode][perf].idle, `${mode}/${perf} active is above idle`);
    assert(FPS_TABLE.dual[perf].active < FPS_TABLE.single[perf].active, `${perf} dual active is lower than single`);
    assert(FPS_TABLE.dual[perf].idle < FPS_TABLE.single[perf].idle, `${perf} dual idle is lower than single`);
  }
}

console.log('frame tests passed');
