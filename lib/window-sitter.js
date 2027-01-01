'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');

class WindowSitter {
  constructor(options = {}) {
    this.scriptPath = options.scriptPath || '';
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this.onExit = typeof options.onExit === 'function' ? options.onExit : () => {};
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.proc = null;
    this.rl = null;
    this.ready = false;
    this.exited = true;
    this.pending = new Map();
    this.startWaiters = [];
    this.nextId = 1;
    this.startTimer = null;
  }

  isReady() {
    return Boolean(this.proc) && this.ready && !this.exited;
  }

  start() {
    if (this.isReady()) return Promise.resolve();
    if (this.proc && !this.exited) {
      return new Promise((resolve, reject) => this.startWaiters.push({ resolve, reject }));
    }
    if (!this.scriptPath) return Promise.reject(new Error('helper script path missing'));
    this.exited = false;
    this.ready = false;
    let child;
    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], shell: false }
      );
    } catch (error) {
      this.exited = true;
      return Promise.reject(error);
    }
    this.proc = child;
    this.rl = readline.createInterface({ input: child.stdout });
    this.rl.on('line', (line) => this._handleLine(line));
    const readyPromise = new Promise((resolve, reject) => this.startWaiters.push({ resolve, reject }));
    this.startTimer = setTimeout(() => {
      if (!this.ready) this._finishStartWaiters(new Error('helper start timeout'));
    }, 15000);
    child.on('error', (error) => this._handleExit(error));
    child.on('exit', (code) => this._handleExit(new Error(`helper exited (${code})`)));
    return readyPromise;
  }

  _finishStartWaiters(error) {
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    const waiters = this.startWaiters.splice(0, this.startWaiters.length);
    for (const waiter of waiters) {
      if (error) waiter.reject(error);
      else waiter.resolve();
    }
  }

  _handleLine(rawLine) {
    const line = String(rawLine || '').trim();
    if (!line) return;
    if (line === 'READY') {
      this.ready = true;
      this._finishStartWaiters(null);
      return;
    }
    if (line === 'PONG') return;
    const parts = line.split(/\s+/);
    const command = parts[0];
    if (command === 'PROBE') {
      const id = parts[1];
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (parts[2] !== '1') {
        entry.resolve(null);
        return;
      }
      const hwnd = Number(parts[3]);
      const left = Number(parts[4]);
      const top = Number(parts[5]);
      const right = Number(parts[6]);
      const bottom = Number(parts[7]);
      if (!Number.isFinite(hwnd) || hwnd <= 0 || ![left, top, right, bottom].every(Number.isFinite)) {
        entry.resolve(null);
        return;
      }
      entry.resolve({ hwnd, left, top, right, bottom });
      return;
    }
    if (command === 'EVENT') {
      const hwnd = Number(parts[1]);
      const type = parts[2] || '';
      if (!Number.isFinite(hwnd) || hwnd <= 0 || !type) return;
      const event = { hwnd, type };
      if (type === 'move' && parts.length >= 7) {
        const left = Number(parts[3]);
        const top = Number(parts[4]);
        const right = Number(parts[5]);
        const bottom = Number(parts[6]);
        if (![left, top, right, bottom].every(Number.isFinite)) return;
        event.rect = { left, top, right, bottom };
      }
      try {
        this.onEvent(event);
      } catch (error) {
        this.log(`event handler error: ${error && error.message ? error.message : error}`);
      }
      return;
    }
    this.log(line);
  }

  _handleExit(error) {
    if (this.exited && !this.proc) return;
    this.exited = true;
    this.ready = false;
    if (this.rl) {
      try {
        this.rl.close();
      } catch (rlError) {
        // Ignore.
      }
      this.rl = null;
    }
    const child = this.proc;
    this.proc = null;
    if (child) {
      try {
        child.kill();
      } catch (killError) {
        // Ignore.
      }
    }
    if (this.startWaiters.length) this._finishStartWaiters(error || new Error('helper stopped'));
    for (const [, entry] of this.pending) {
      try {
        entry.resolve(null);
      } catch (entryError) {
        // Ignore.
      }
    }
    this.pending.clear();
    try {
      this.onExit(error || null);
    } catch (exitError) {
      // Ignore.
    }
  }

  _send(line) {
    if (!this.proc || this.exited) return false;
    try {
      this.proc.stdin.write(`${line}\n`);
      return true;
    } catch (error) {
      return false;
    }
  }

  probe(options, timeoutMs) {
    if (!this.isReady() || !options) return Promise.resolve(null);
    const id = this.nextId++;
    const waitMs = Number.isFinite(timeoutMs) ? timeoutMs : 900;
    return new Promise((resolve) => {
      let timer = null;
      const entry = {
        resolve: (value) => {
          if (timer) clearTimeout(timer);
          resolve(value);
        }
      };
      timer = setTimeout(() => {
        if (this.pending.get(String(id)) === entry) this.pending.delete(String(id));
        resolve(null);
      }, waitMs);
      this.pending.set(String(id), entry);
      const ok = this._send(
        `PROBE ${id} ${Math.round(options.left)} ${Math.round(options.top)} ${Math.round(options.right)} ${Math.round(options.bottom)} ${Math.round(options.snapPx)} ${Math.round(options.selfPid)}`
      );
      if (!ok) {
        this.pending.delete(String(id));
        clearTimeout(timer);
        resolve(null);
      }
    });
  }

  attach(hwnd) {
    return this._send(`ATTACH ${Math.round(hwnd)}`);
  }

  detach() {
    return this._send('DETACH');
  }

  stop() {
    if (!this.proc) return;
    this._send('QUIT');
    const child = this.proc;
    setTimeout(() => {
      try {
        if (child && !child.killed) child.kill();
      } catch (error) {
        // Ignore.
      }
    }, 800);
  }
}

module.exports = { WindowSitter };
