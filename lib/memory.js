'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_FACTS = 60;
const MAX_HISTORY = 24;

function emptyMemory() {
  return { facts: [], history: [] };
}

function loadMemory(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      facts: Array.isArray(parsed.facts) ? parsed.facts.filter((item) => typeof item === 'string').slice(-MAX_FACTS) : [],
      history: Array.isArray(parsed.history)
        ? parsed.history
            .filter((item) => item && typeof item.role === 'string' && typeof item.content === 'string')
            .slice(-MAX_HISTORY)
        : []
    };
  } catch (error) {
    return emptyMemory();
  }
}

function saveMemory(file, memory) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          facts: memory.facts.slice(-MAX_FACTS),
          history: memory.history.slice(-MAX_HISTORY)
        },
        null,
        2
      )
    );
    return true;
  } catch (error) {
    return false;
  }
}

function extractFacts(text) {
  const out = [];
  if (typeof text !== 'string') return out;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 400) return out;
  const patterns = [
    { re: /\b(?:my name is|i am called)\s+([A-Za-z][\w -]{1,30})/i, name: true },
    { re: /\b(?:i like|i love|i prefer|i enjoy)\s+([^.!?\n]{2,60})/i, name: false },
    { re: /\bremember (?:that )?([^.!?\n]{3,80})/i, name: false },
    { re: /(?:اسمي|انا اسمي|أنا اسمي)\s+([\u0600-\u06FFA-Za-z][\w\u0600-\u06FF -]{1,30})/i, name: true },
    { re: /(?:أحب|احب|أفضل|افضل)\s+([^.!?\n]{2,60})/i, name: false }
  ];
  for (const { re, name } of patterns) {
    const match = clean.match(re);
    if (!match || !match[1]) continue;
    const fact = match[1].trim().replace(/[.,!?]+$/, '');
    if (fact.length < 2) continue;
    const value = (name ? 'Name: ' : '') + fact;
    if (/password|passcode|token|secret|credit card|كلمة السر|بطاقة/i.test(value)) continue;
    if (!out.includes(value)) out.push(value.slice(0, 100));
  }
  return out;
}

function addFacts(memory, text) {
  for (const fact of extractFacts(text)) {
    const lower = fact.toLowerCase();
    if (!memory.facts.some((existing) => existing.toLowerCase() === lower)) {
      memory.facts.push(fact);
    }
  }
  if (memory.facts.length > MAX_FACTS) memory.facts = memory.facts.slice(-MAX_FACTS);
  return memory;
}

function memoryPrompt(memory) {
  if (!memory || !Array.isArray(memory.facts) || memory.facts.length === 0) return '';
  return `\nThings you remember about the user: ${memory.facts.slice(-20).join('; ')}. Use them naturally when relevant. Never ask for or store passwords, keys or financial details.`;
}

module.exports = { MAX_FACTS, MAX_HISTORY, emptyMemory, loadMemory, saveMemory, extractFacts, addFacts, memoryPrompt };
