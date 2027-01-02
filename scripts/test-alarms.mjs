import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const alarms = require('../lib/alarms.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

// Time parsing
assert(alarms.parseTime('07:30').hours === 7 && alarms.parseTime('07:30').minutes === 30, 'parses HH:MM');
assert(alarms.parseTime('23:59') !== null, 'accepts late times');
assert(alarms.parseTime('24:00') === null, 'rejects 24:00');
assert(alarms.parseTime('7:30') === null, 'rejects single digit hour');
assert(alarms.parseTime('nope') === null, 'rejects junk');
assert(alarms.normalizeTime('7:30') === '' && alarms.normalizeTime('07:30') === '07:30', 'normalizes valid times');

// Next occurrences
const now = new Date(2026, 0, 15, 6, 0, 0, 0).getTime();
assert(alarms.nextOccurrence('07:30', now) === new Date(2026, 0, 15, 7, 30, 0, 0).getTime(), 'same day when time is later');
assert(alarms.nextOccurrence('05:00', now) === new Date(2026, 0, 16, 5, 0, 0, 0).getTime(), 'next day when time passed');
assert(alarms.nextOccurrence('06:00', now) === new Date(2026, 0, 16, 6, 0, 0, 0).getTime(), 'next day at the exact current minute');
assert(alarms.nextOccurrence('bad', now) === 0, 'bad time has no occurrence');
assert(alarms.nextOccurrence('10:00', new Date(2026, 11, 31, 11, 0, 0, 0).getTime()) === new Date(2027, 0, 1, 10, 0, 0, 0).getTime(), 'rolls over the year');

// NextAt with snooze and disabled alarms
const snoozed = { id: 'x', time: '07:00', label: 'Tea', repeatDaily: false, enabled: true, snoozeUntil: now + 300000 };
assert(alarms.computeNextAt(snoozed, now) === now + 300000, 'snooze overrides the daily time');
assert(alarms.computeNextAt({ ...snoozed, snoozeUntil: now - 1 }, now) === alarms.nextOccurrence('07:00', now), 'old snooze falls back to the alarm time');
assert(alarms.computeNextAt({ ...snoozed, enabled: false }, now) === 0, 'disabled alarm has no next time');

// Adding and removing
const list = [];
const added = alarms.addAlarm(list, { time: '06:45', label: 'Gym', repeatDaily: true }, now, { id: 'id1' });
assert(added.ok && list.length === 1, 'adds an alarm');
assert(added.alarm.id === 'id1' && added.alarm.time === '06:45' && added.alarm.label === 'Gym' && added.alarm.repeatDaily === true, 'stores the alarm fields');
assert(added.alarm.nextAt === new Date(2026, 0, 15, 6, 45, 0, 0).getTime(), 'computes the first ring time');
const second = alarms.addAlarm(list, { time: '08:00' }, now);
assert(second.ok && second.alarm.label === 'Alarm' && second.alarm.repeatDaily === false, 'defaults label and repeat');
assert(second.alarm.id !== 'id1', 'generates unique ids');
assert(alarms.addAlarm(list, { time: '99:99' }, now).ok === false, 'rejects invalid times');
const longLabel = alarms.addAlarm(list, { time: '09:00', label: 'x'.repeat(100) }, now);
assert(longLabel.alarm.label.length === 60, 'limits label length');
for (let i = 0; i < alarms.MAX_ALARMS; i++) alarms.addAlarm(list, { time: '10:00', label: `A${i}` }, now);
assert(list.length === alarms.MAX_ALARMS, 'stops at the max alarm count');
assert(alarms.addAlarm(list, { time: '11:00' }, now).ok === false, 'rejects above the max');
assert(alarms.removeAlarm(list, 'id1') === true && alarms.findAlarm(list, 'id1') === null, 'removes an alarm');
assert(alarms.removeAlarm(list, 'missing') === false, 'missing removal is false');

// Firing, repeating and snoozing
const daily = { id: 'd', time: '07:00', label: 'Wake', repeatDaily: true, enabled: true, snoozeUntil: 0, nextAt: now };
alarms.markFired(daily, now);
assert(daily.enabled === true && daily.nextAt === alarms.nextOccurrence('07:00', now) && daily.snoozeUntil === 0, 'daily alarm repeats the next day');
const once = { id: 'o', time: '07:00', label: 'Once', repeatDaily: false, enabled: true, snoozeUntil: 0, nextAt: now };
alarms.markFired(once, now);
assert(once.enabled === false && once.nextAt === 0, 'one-shot alarm disables after firing');
alarms.snoozeAlarm(once, now);
assert(once.enabled === true && once.snoozeUntil === now + alarms.SNOOZE_MS && once.nextAt === now + alarms.SNOOZE_MS, 'snooze is 5 minutes and re-enables');
const custom = { id: 'c', time: '07:00', label: 'C', repeatDaily: true, enabled: true, snoozeUntil: 0, nextAt: now };
alarms.snoozeAlarm(custom, now, 10);
assert(custom.snoozeUntil === now + 600000, 'custom snooze minutes');

// Due alarms
const due = [
  { id: '1', enabled: true, nextAt: now - 1, time: '07:00' },
  { id: '2', enabled: true, nextAt: now + 1000, time: '07:01' },
  { id: '3', enabled: false, nextAt: now - 1, time: '07:02' },
  { id: '4', enabled: true, nextAt: 0, time: '07:03' }
];
const picked = alarms.dueAlarms(due, now);
assert(picked.length === 1 && picked[0].id === '1', 'only due enabled alarms fire');

// Saving and loading across restarts
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-alarms-'));
const file = path.join(tmpDir, 'alarms.json');
const saved = [
  { id: 'a', time: '07:30', label: 'Wake up', repeatDaily: true, enabled: true, snoozeUntil: now + 1000 },
  { id: 'b', time: '12:00', label: 'Lunch', repeatDaily: false, enabled: false, snoozeUntil: 0 }
];
assert(alarms.saveAlarms(file, saved) === true, 'saves alarms');
const loaded = alarms.loadAlarms(file);
assert(loaded.length === 2 && loaded[0].time === '07:30' && loaded[0].label === 'Wake up' && loaded[0].repeatDaily === true, 'loads saved alarms');
assert(loaded[0].snoozeUntil === now + 1000, 'keeps snooze time across restarts');
assert(loaded[1].enabled === false && loaded[1].repeatDaily === false, 'keeps one-shot state');
assert(alarms.loadAlarms(path.join(tmpDir, 'missing.json')).length === 0, 'missing file returns empty list');
fs.writeFileSync(file, JSON.stringify([{ id: 'bad', time: 'oops' }, { id: 'ok', time: '08:00', label: 'Ok' }, null]));
const cleaned = alarms.loadAlarms(file);
assert(cleaned.length === 1 && cleaned[0].id === 'ok', 'drops invalid saved entries');
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('alarm tests passed');
