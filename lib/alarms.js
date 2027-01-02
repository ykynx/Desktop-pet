'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_ALARMS = 24;
const SNOOZE_MS = 5 * 60 * 1000;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTime(value) {
  if (typeof value !== 'string') return null;
  const match = TIME_RE.exec(value.trim());
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

function normalizeTime(value) {
  const parsed = parseTime(value);
  if (!parsed) return '';
  return `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`;
}

function normalizeAlarm(item) {
  if (!item || typeof item !== 'object') return null;
  const time = normalizeTime(item.time);
  if (!time) return null;
  const id = typeof item.id === 'string' && item.id ? item.id.slice(0, 80) : '';
  if (!id) return null;
  const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim().slice(0, 60) : 'Alarm';
  const repeatDaily = item.repeatDaily === true;
  const enabled = item.enabled !== false;
  const snoozeUntil = Number.isFinite(item.snoozeUntil) && item.snoozeUntil > 0 ? Math.round(item.snoozeUntil) : 0;
  return { id, time, label, repeatDaily, enabled, snoozeUntil };
}

function nextOccurrence(time, now) {
  const parsed = parseTime(time);
  if (!parsed) return 0;
  const base = new Date(Number.isFinite(now) ? now : Date.now());
  const target = new Date(base.getFullYear(), base.getMonth(), base.getDate(), parsed.hours, parsed.minutes, 0, 0);
  if (target.getTime() <= base.getTime()) target.setDate(target.getDate() + 1);
  return target.getTime();
}

function computeNextAt(alarm, now) {
  if (!alarm || alarm.enabled === false) return 0;
  const current = Number.isFinite(now) ? now : Date.now();
  if (Number.isFinite(alarm.snoozeUntil) && alarm.snoozeUntil > current) return Math.round(alarm.snoozeUntil);
  return nextOccurrence(alarm.time, current);
}

function makeId(now) {
  return `a${Math.round(Number.isFinite(now) ? now : Date.now()).toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function addAlarm(alarms, input, now, options = {}) {
  if (!Array.isArray(alarms)) return { ok: false, error: 'Alarm list is unavailable.' };
  if (alarms.length >= MAX_ALARMS) return { ok: false, error: `You can keep up to ${MAX_ALARMS} alarms.` };
  const time = normalizeTime(input && input.time);
  if (!time) return { ok: false, error: 'Choose a valid time (HH:MM).' };
  const current = Number.isFinite(now) ? now : Date.now();
  const rawLabel = input && typeof input.label === 'string' ? input.label.trim() : '';
  const label = rawLabel ? rawLabel.slice(0, 60) : 'Alarm';
  let id = typeof options.id === 'string' && options.id ? options.id : makeId(current);
  while (alarms.some((alarm) => alarm && alarm.id === id)) id = makeId(current + Math.floor(Math.random() * 1000));
  const alarm = {
    id,
    time,
    label,
    repeatDaily: Boolean(input && input.repeatDaily === true),
    enabled: true,
    snoozeUntil: 0,
    nextAt: 0
  };
  alarm.nextAt = computeNextAt(alarm, current);
  alarms.push(alarm);
  return { ok: true, alarm };
}

function removeAlarm(alarms, id) {
  if (!Array.isArray(alarms) || typeof id !== 'string' || !id) return false;
  const index = alarms.findIndex((alarm) => alarm && alarm.id === id);
  if (index < 0) return false;
  alarms.splice(index, 1);
  return true;
}

function findAlarm(alarms, id) {
  if (!Array.isArray(alarms) || typeof id !== 'string' || !id) return null;
  return alarms.find((alarm) => alarm && alarm.id === id) || null;
}

function markFired(alarm, now) {
  if (!alarm) return alarm;
  const current = Number.isFinite(now) ? now : Date.now();
  alarm.snoozeUntil = 0;
  if (alarm.repeatDaily === true) {
    alarm.enabled = true;
    alarm.nextAt = nextOccurrence(alarm.time, current);
  } else {
    alarm.enabled = false;
    alarm.nextAt = 0;
  }
  return alarm;
}

function snoozeAlarm(alarm, now, minutes) {
  if (!alarm) return alarm;
  const current = Number.isFinite(now) ? now : Date.now();
  const ms = (Number.isFinite(minutes) && minutes > 0 ? minutes : 5) * 60000;
  alarm.enabled = true;
  alarm.snoozeUntil = Math.round(current + ms);
  alarm.nextAt = alarm.snoozeUntil;
  return alarm;
}

function dueAlarms(alarms, now) {
  if (!Array.isArray(alarms)) return [];
  const current = Number.isFinite(now) ? now : Date.now();
  return alarms.filter((alarm) => alarm && alarm.enabled !== false && Number.isFinite(alarm.nextAt) && alarm.nextAt > 0 && alarm.nextAt <= current);
}

function loadAlarms(file) {
  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return [];
  }
  const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.alarms) ? parsed.alarms : []);
  return list.map(normalizeAlarm).filter(Boolean).slice(0, MAX_ALARMS);
}

function saveAlarms(file, alarms) {
  const list = (Array.isArray(alarms) ? alarms : [])
    .map(normalizeAlarm)
    .filter(Boolean)
    .slice(0, MAX_ALARMS)
    .map((alarm) => ({
      id: alarm.id,
      time: alarm.time,
      label: alarm.label,
      repeatDaily: alarm.repeatDaily === true,
      enabled: alarm.enabled !== false,
      snoozeUntil: alarm.snoozeUntil || 0
    }));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list, null, 2));
  return true;
}

module.exports = {
  MAX_ALARMS,
  SNOOZE_MS,
  parseTime,
  normalizeTime,
  normalizeAlarm,
  nextOccurrence,
  computeNextAt,
  addAlarm,
  removeAlarm,
  findAlarm,
  markFired,
  snoozeAlarm,
  dueAlarms,
  loadAlarms,
  saveAlarms
};
