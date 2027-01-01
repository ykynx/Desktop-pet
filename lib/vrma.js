'use strict';

const fs = require('node:fs');
const path = require('node:path');

const EVENTS = ['idle', 'greeting', 'spin', 'dance'];
const MAX_FILES = 12;

const EVENT_PATTERNS = [
  { event: 'greeting', re: /(greet|hello|wave|welcome|salut|bonjour|hey|(^|\s)hi(\s|$))/i },
  { event: 'spin', re: /(spin|twirl|whirl|turn|rotate)/i },
  { event: 'dance', re: /(dance|party|groove|disco|music)/i },
  { event: 'idle', re: /(idle|stand|wait|pose|breath|relax|calm|look|normal)/i }
];

function normalizeEventName(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim().toLowerCase();
  if (!clean) return '';
  if (EVENTS.includes(clean)) return clean;
  if (/^(greet|greeting|hello|hi|wave|welcome)$/.test(clean)) return 'greeting';
  if (/^(spin|twirl|turn|rotate)$/.test(clean)) return 'spin';
  if (/^(dance|dancing|party)$/.test(clean)) return 'dance';
  if (/^(idle|idleaction|stand|normal)$/.test(clean)) return 'idle';
  return '';
}

function classifyEvents(fileName) {
  const base = String(fileName || '')
    .replace(/\.vrma$/i, '')
    .replace(/[_\-.]+/g, ' ');
  const events = [];
  for (const { event, re } of EVENT_PATTERNS) {
    if (re.test(base) && !events.includes(event)) events.push(event);
  }
  if (!events.length) events.push('idle');
  return events;
}

function readEventMap(folder) {
  const map = new Map();
  const candidates = ['index.json', 'manifest.json', 'animations.json'];
  for (const name of candidates) {
    const file = path.join(folder, name);
    let parsed;
    try {
      if (!fs.existsSync(file)) continue;
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const source = Array.isArray(parsed) ? parsed : (parsed.animations || parsed.clips || parsed);
    if (Array.isArray(source)) {
      for (const item of source) {
        if (!item || typeof item !== 'object') continue;
        const fileName = typeof item.file === 'string' ? item.file : (typeof item.name === 'string' ? item.name : '');
        const rawEvents = Array.isArray(item.events) ? item.events : [item.event];
        const events = rawEvents.map(normalizeEventName).filter(Boolean);
        if (!fileName || !events.length) continue;
        const key = fileName.toLowerCase();
        const current = map.get(key) || [];
        map.set(key, Array.from(new Set(current.concat(events))));
      }
    } else if (source && typeof source === 'object') {
      for (const [key, value] of Object.entries(source)) {
        const event = normalizeEventName(key);
        if (!event) continue;
        const files = Array.isArray(value) ? value : [value];
        for (const fileName of files) {
          if (typeof fileName !== 'string' || !fileName) continue;
          const fileKey = fileName.toLowerCase();
          const current = map.get(fileKey) || [];
          if (!current.includes(event)) map.set(fileKey, current.concat(event));
        }
      }
    }
    break;
  }
  return map;
}

function listAnimations(folder) {
  let names = [];
  try {
    if (!folder || !fs.existsSync(folder)) return [];
    names = fs.readdirSync(folder).filter((name) => name.toLowerCase().endsWith('.vrma')).sort();
  } catch (error) {
    return [];
  }
  if (!names.length) return [];
  const eventMap = readEventMap(folder);
  return names.slice(0, MAX_FILES).map((file) => {
    const mapped = eventMap.get(file.toLowerCase());
    return { file, events: mapped && mapped.length ? mapped : classifyEvents(file) };
  });
}

module.exports = { EVENTS, MAX_FILES, normalizeEventName, classifyEvents, readEventMap, listAnimations };
