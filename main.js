const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, protocol, screen, session, desktopCapturer, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_SCHEME = 'app';
const IDLE_SECONDS = 120;
const CPU_HIGH = 0.8;
const CPU_LOW = 0.7;
const CPU_SAMPLES = 3;
const POLL_MS = 2000;
const VIEW_WIDTH = 420;
const PANEL_WIDTH = 340;

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true }
  }
]);

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.vrm': 'model/gltf-binary',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream'
};

const DEFAULT_SETTINGS = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434/v1',
  model: 'llama3.2',
  language: 'ar',
  personality: ''
};

let mainWindow = null;
let tray = null;
let dragState = null;
let mouseIgnored = true;

const reactions = {
  sleep: true,
  dance: true,
  tired: true,
  wave: true
};

let idleTimer = null;
let isIdle = false;

let cpuTimer = null;
let isTired = false;
let cpuPrevious = null;
let cpuHighCount = 0;
let cpuLowCount = 0;

let chatHistory = [];
let chatBusy = false;

function registerAppProtocol() {
  const root = path.resolve(__dirname);

  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      let relativePath = decodeURIComponent(url.pathname);
      if (relativePath === '/' || relativePath === '') relativePath = '/index.html';

      const filePath = path.resolve(path.join(root, relativePath));
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      const data = await fs.promises.readFile(filePath);
      const mime = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      return new Response(data, { headers: { 'content-type': mime } });
    } catch (error) {
      return new Response('Not found', { status: 404 });
    }
  });
}

function send(channel, value) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, value);
  }
}

function createTrayIcon() {
  const size = 32;
  const buffer = Buffer.alloc(size * size * 4);
  const center = (size - 1) / 2;
  const radius = size * 0.42;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - center, y - center);
      const alpha = Math.max(0, Math.min(1, radius - distance + 0.5));
      if (alpha <= 0) continue;

      const index = (y * size + x) * 4;
      buffer[index] = 170;
      buffer[index + 1] = 120;
      buffer[index + 2] = 255;
      buffer[index + 3] = Math.round(alpha * 255);
    }
  }

  return nativeImage.createFromBitmap(buffer, { width: size, height: size });
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Reactions',
      submenu: [
        {
          label: 'Sleep when idle',
          type: 'checkbox',
          checked: reactions.sleep,
          click: (item) => setReaction('sleep', item.checked)
        },
        {
          label: 'Dance when audio plays',
          type: 'checkbox',
          checked: reactions.dance,
          click: (item) => setReaction('dance', item.checked)
        },
        {
          label: 'Tired look on high CPU',
          type: 'checkbox',
          checked: reactions.tired,
          click: (item) => setReaction('tired', item.checked)
        },
        {
          label: 'Wave on double-click',
          type: 'checkbox',
          checked: reactions.wave,
          click: (item) => setReaction('wave', item.checked)
        }
      ]
    },
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => app.quit()
    }
  ]);
}

function refreshTrayMenu() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function setReaction(name, enabled) {
  if (!(name in reactions)) return;
  reactions[name] = enabled;
  refreshTrayMenu();
  send('reaction', { name, enabled });

  if (name === 'sleep' && !enabled && isIdle) {
    isIdle = false;
    send('idle-state', false);
  }
  if (name === 'tired' && !enabled && isTired) {
    isTired = false;
    send('tired-state', false);
  }
  if (!reactions.tired) {
    cpuHighCount = 0;
    cpuLowCount = 0;
  }
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Desktop Companion');
  refreshTrayMenu();
}

function startIdleWatch() {
  if (idleTimer) return;
  idleTimer = setInterval(() => {
    const idle = reactions.sleep && powerMonitor.getSystemIdleTime() >= IDLE_SECONDS;
    if (idle !== isIdle) {
      isIdle = idle;
      send('idle-state', isIdle);
    }
  }, POLL_MS);
}

function readCpuTimes() {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    for (const type in cpu.times) total += cpu.times[type];
    idle += cpu.times.idle;
  }
  return { idle, total };
}

function startCpuWatch() {
  if (cpuTimer) return;
  cpuPrevious = readCpuTimes();
  cpuTimer = setInterval(() => {
    const current = readCpuTimes();
    const totalDelta = current.total - cpuPrevious.total;
    const idleDelta = current.idle - cpuPrevious.idle;
    cpuPrevious = current;
    if (totalDelta <= 0) return;

    const usage = 1 - idleDelta / totalDelta;

    if (usage > CPU_HIGH) {
      cpuHighCount++;
      cpuLowCount = 0;
    } else {
      cpuHighCount = 0;
      if (usage < CPU_LOW) cpuLowCount++;
    }

    let next = isTired;
    if (!isTired && cpuHighCount >= CPU_SAMPLES) next = true;
    if (isTired && cpuLowCount >= CPU_SAMPLES) next = false;
    if (!reactions.tired) next = false;

    if (next !== isTired) {
      isTired = next;
      send('tired-state', isTired);
    }
  }, POLL_MS);
}

function sendPaused(paused) {
  send('paused', paused);
}

function createWindow() {
  const width = VIEW_WIDTH;
  const height = 640;
  const area = screen.getPrimaryDisplay().workArea;

  mainWindow = new BrowserWindow({
    width,
    height,
    x: Math.round(area.x + area.width - width - 24),
    y: Math.round(area.y + area.height - height),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setIgnoreMouseEvents(true, { forward: true });
  mouseIgnored = true;

  mainWindow.loadURL(`${APP_SCHEME}://bundle/index.html`);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.showInactive();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    for (const [name, enabled] of Object.entries(reactions)) {
      send('reaction', { name, enabled });
    }
    send('idle-state', isIdle);
    send('tired-state', isTired);
  });

  mainWindow.on('hide', () => sendPaused(true));
  mainWindow.on('show', () => sendPaused(false));
  mainWindow.on('minimize', () => sendPaused(true));
  mainWindow.on('restore', () => sendPaused(false));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startDrag() {
  stopDrag();
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const startCursor = screen.getCursorScreenPoint();
  const [startX, startY] = mainWindow.getPosition();

  dragState = {
    timer: setInterval(() => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        stopDrag();
        return;
      }
      const cursor = screen.getCursorScreenPoint();
      mainWindow.setPosition(
        Math.round(startX + cursor.x - startCursor.x),
        Math.round(startY + cursor.y - startCursor.y)
      );
    }, 16)
  };
}

function stopDrag() {
  if (!dragState) return;
  clearInterval(dragState.timer);
  dragState = null;
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function keyFile() {
  return path.join(app.getPath('userData'), 'key.bin');
}

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch (error) {
    stored = {};
  }
  return {
    provider: ['ollama', 'lmstudio', 'cloud'].includes(stored.provider) ? stored.provider : DEFAULT_SETTINGS.provider,
    baseUrl: typeof stored.baseUrl === 'string' && stored.baseUrl ? stored.baseUrl : DEFAULT_SETTINGS.baseUrl,
    model: typeof stored.model === 'string' ? stored.model : DEFAULT_SETTINGS.model,
    language: ['ar', 'fr', 'en'].includes(stored.language) ? stored.language : DEFAULT_SETTINGS.language,
    personality: typeof stored.personality === 'string' ? stored.personality : ''
  };
}

function persistSettings(settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function hasSavedKey() {
  return fs.existsSync(keyFile());
}

function saveApiKey(apiKey) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('System encryption is not available on this PC.');
  }
  const encrypted = safeStorage.encryptString(apiKey).toString('base64');
  fs.writeFileSync(keyFile(), encrypted, 'utf8');
}

function readApiKey() {
  try {
    if (!fs.existsSync(keyFile())) return '';
    const base64 = fs.readFileSync(keyFile(), 'utf8').trim();
    if (!base64) return '';
    return safeStorage.decryptString(Buffer.from(base64, 'base64'));
  } catch (error) {
    return '';
  }
}

function removeApiKey() {
  try {
    fs.rmSync(keyFile(), { force: true });
  } catch (error) {
    // Ignore removal errors.
  }
}

function buildEndpoint(baseUrl) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function buildSystemPrompt(settings) {
  const languageName = { ar: 'Arabic', fr: 'French', en: 'English' }[settings.language] || 'English';
  let prompt = `You are a friendly 3D companion character living on the user's Windows desktop. Keep replies short and conversational, usually one to three sentences. Always reply in ${languageName}.`;
  if (settings.personality && settings.personality.trim()) {
    prompt += `\nPersonality: ${settings.personality.trim()}`;
  }
  return prompt;
}

ipcMain.handle('settings:get', () => {
  return { ...loadSettings(), hasKey: hasSavedKey() };
});

ipcMain.handle('settings:save', (_event, payload) => {
  const current = loadSettings();
  const provider = payload && ['ollama', 'lmstudio', 'cloud'].includes(payload.provider) ? payload.provider : current.provider;
  const rawBaseUrl = payload && typeof payload.baseUrl === 'string' ? payload.baseUrl.trim() : current.baseUrl;
  const baseUrl = (rawBaseUrl || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, '');
  const model = payload && typeof payload.model === 'string' ? payload.model.trim() : current.model;
  const language = payload && ['ar', 'fr', 'en'].includes(payload.language) ? payload.language : current.language;
  const personality = payload && typeof payload.personality === 'string' ? payload.personality : current.personality;

  try {
    persistSettings({ provider, baseUrl, model, language, personality });
    if (payload && payload.removeKey) removeApiKey();
    if (payload && typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
      saveApiKey(payload.apiKey.trim());
    }
    return { ok: true, hasKey: hasSavedKey() };
  } catch (error) {
    return { ok: false, error: error.message || 'Could not save settings.' };
  }
});

ipcMain.handle('chat:reset', () => {
  chatHistory = [];
  return { ok: true };
});

ipcMain.handle('chat:send', async (_event, text) => {
  const message = typeof text === 'string' ? text.trim() : '';
  if (!message) return { ok: false, error: 'Empty message.' };
  if (chatBusy) return { ok: false, error: 'A reply is still in progress.' };

  const settings = loadSettings();
  if (!settings.baseUrl) return { ok: false, error: 'Set the Base URL in Settings.' };
  if (!settings.model) return { ok: false, error: 'Set the Model name in Settings.' };

  const apiKey = readApiKey();
  if (settings.provider === 'cloud' && !apiKey) {
    return { ok: false, error: 'Add an API key in Settings for the cloud API.' };
  }

  const endpoint = buildEndpoint(settings.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const messages = [
    { role: 'system', content: buildSystemPrompt(settings) },
    ...chatHistory.slice(-16),
    { role: 'user', content: message }
  ];

  chatBusy = true;
  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: settings.model, messages, stream: true })
      });
    } catch (error) {
      return {
        ok: false,
        error: `Could not connect to ${settings.baseUrl}. Make sure the local server is running (Ollama or LM Studio).`
      };
    }

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 200);
      } catch (error) {
        detail = '';
      }
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: `The API key was rejected (HTTP ${response.status}). Check the key in Settings.` };
      }
      if (response.status === 404) {
        return { ok: false, error: 'Not found (HTTP 404). Check the Base URL and Model name.' };
      }
      return {
        ok: false,
        error: `AI server error (HTTP ${response.status}). ${detail}`.trim()
      };
    }

    let full = '';
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('text/event-stream') && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = false;

      while (!finished) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });

        let newlineIndex;
        while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newlineIndex).trim();
          buffer = buffer.slice(newlineIndex + 1);
          if (!line.startsWith('data:')) continue;

          const data = line.slice(5).trim();
          if (!data) continue;
          if (data === '[DONE]') {
            finished = true;
            break;
          }

          try {
            const json = JSON.parse(data);
            const choice = json.choices && json.choices[0];
            const delta = choice && (choice.delta || choice.message);
            const piece = delta && typeof delta.content === 'string' ? delta.content : '';
            if (piece) {
              full += piece;
              send('chat:chunk', piece);
            }
          } catch (error) {
            // Ignore malformed stream lines.
          }
        }
      }
    } else {
      try {
        const json = await response.json();
        const choice = json.choices && json.choices[0];
        const content = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
        if (content) {
          full = content;
          send('chat:chunk', content);
        }
      } catch (error) {
        full = '';
      }
    }

    if (!full) return { ok: false, error: 'The AI server returned an empty reply.' };

    chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: full });
    if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: 'The reply was interrupted. Please try again.' };
  } finally {
    chatBusy = false;
  }
});

ipcMain.on('set-ignore', (_event, ignore) => {
  const value = Boolean(ignore);
  if (value === mouseIgnored) return;
  mouseIgnored = value;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setIgnoreMouseEvents(value, { forward: true });
  }
});

ipcMain.on('drag:start', () => startDrag());
ipcMain.on('drag:end', () => stopDrag());

ipcMain.on('chat:window', (_event, open) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const rightEdge = bounds.x + bounds.width;
  const width = open ? VIEW_WIDTH + PANEL_WIDTH : VIEW_WIDTH;
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;

  let x = rightEdge - width;
  if (x < area.x) x = area.x;

  mainWindow.setBounds({ x, y: bounds.y, width, height: bounds.height });
});

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    registerAppProtocol();

    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
        .then((sources) => {
          if (sources.length > 0) {
            callback({ video: sources[0], audio: 'loopback' });
          } else {
            callback({});
          }
        })
        .catch(() => callback({}));
    });

    createWindow();
    createTray();
    startIdleWatch();
    startCpuWatch();

    powerMonitor.on('lock-screen', () => sendPaused(true));
    powerMonitor.on('unlock-screen', () => sendPaused(false));
    powerMonitor.on('suspend', () => sendPaused(true));
    powerMonitor.on('resume', () => sendPaused(false));
  });

  app.on('before-quit', () => stopDrag());
  app.on('window-all-closed', () => app.quit());
}
