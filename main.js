const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, protocol, screen, session, desktopCapturer, safeStorage, shell, Notification, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const memoryStore = require('./lib/memory.js');
const vrmaStore = require('./lib/vrma.js');
const sitMath = require('./lib/sit-math.js');
const { WindowSitter } = require('./lib/window-sitter.js');
const mousePlayMath = require('./lib/mouse-play.js');
const alarmStore = require('./lib/alarms.js');
const dualWindows = require('./lib/dual.js');

const APP_SCHEME = 'app';
const IDLE_SECONDS = 120;
const CPU_HIGH = 0.8;
const CPU_LOW = 0.7;
const CPU_SAMPLES = 3;
const POLL_MS = 2000;
const VIEW_WIDTH = 420;
const VIEW_HEIGHT = 640;
const PANEL_WIDTH = 340;
const SCALE_MIN = 0.6;
const SCALE_MAX = 1.6;

const DEFAULT_APPS_TEXT = [
  'Notepad = notepad.exe',
  'Calculator = calc.exe',
  'Paint = mspaint.exe',
  'Explorer = explorer.exe',
  'Edge = C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].join('\n');

const PROVIDERS = ['chatgpt', 'claude', 'gemini', 'ollama', 'lmstudio', 'custom'];
const PROVIDER_LABELS = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  custom: 'Custom'
};

function normalizePerfMode(value) {
  if (value === true) return 'low';
  if (value === false || value === undefined || value === null) return 'balanced';
  return ['low', 'balanced', 'high'].includes(value) ? value : 'balanced';
}

function normalizeProvider(value) {
  if (value === 'cloud') return 'chatgpt';
  return PROVIDERS.includes(value) ? value : DEFAULT_SETTINGS.provider;
}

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
  '.vrma': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4'
};

const DEFAULT_SETTINGS = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434/v1',
  model: 'llama3.2',
  language: 'en',
  personality: '',
  appsText: DEFAULT_APPS_TEXT,
  scale: 1,
  startWithWindows: false,
  vrmPath: '',
  welcomed: false
};

let mainWindow = null;
let welcomeWindow = null;
let secondWindow = null;
let secondWindowCharacterId = '';
let speakerWindow = null;
let speakerTimer = null;
let secondDropTimer = null;
let secondWalkTimer = null;
let tray = null;
let dragState = null;
let mouseIgnored = true;
const SIT_PREWARM_DELAY = 7000;
let sitter = null;
let sitTarget = null;
let sitDropSeq = 0;
let sitErrorLogged = false;
const MOUSE_PLAY_MAX_MS = 15000;
const MOUSE_PLAY_SPEED = 320;
const MOUSE_PLAY_TOLERANCE = 6;
let mousePlay = null;
let alarms = [];
let alarmTimer = null;
let currentAlarmRing = null;
const pendingAlarmQueue = [];

let uiScale = 1;
let chatPanelOpen = false;
let fullscreenActive = false;
let fullscreenBusy = false;
let fullscreenTimer = null;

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
let chatMemory = { facts: [], history: [] };
let chatBusy = false;
let proactiveSentAt = Date.now();

function memoryFile() {
  return path.join(app.getPath('userData'), 'memory.json');
}

function persistMemory() {
  chatMemory.history = chatHistory.slice(-20);
  memoryStore.saveMemory(memoryFile(), chatMemory);
}

function rememberFromTurn(userText) {
  try {
    if (!loadSettings().memoryEnabled) return;
    memoryStore.addFacts(chatMemory, userText);
    persistMemory();
  } catch (error) {
    // Memory must never break chatting.
  }
}
let chatAbort = null;
let chatStopRequested = false;
const CHAT_IDLE_TIMEOUT_MS = 30000;

const pendingConfirms = new Map();
let confirmSeq = 1;
const activeTimers = new Set();

function registerAppProtocol() {
  const root = path.resolve(__dirname);

  protocol.handle(APP_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      let relativePath = decodeURIComponent(url.pathname);
      if (relativePath === '/' || relativePath === '') relativePath = '/index.html';

      if (relativePath === '/user-character.vrm') {
        const vrmPath = loadSettings().vrmPath;
        if (!vrmPath || !fs.existsSync(vrmPath)) {
          return new Response('Not found', { status: 404 });
        }
        const userData = await fs.promises.readFile(vrmPath);
        return new Response(userData, { headers: { 'content-type': 'model/gltf-binary' } });
      }

      if (relativePath.startsWith('/characters/app/') || relativePath.startsWith('/characters/user/')) {
        const isApp = relativePath.startsWith('/characters/app/');
        const name = decodeURIComponent(relativePath.slice(isApp ? 16 : 17));
        if (!/^[A-Za-z0-9 _.-]+\.vrm$/i.test(name) || name.includes('..')) {
          return new Response('Forbidden', { status: 403 });
        }
        const baseDir = isApp
          ? path.join(__dirname, 'assets', 'characters')
          : path.join(app.getPath('userData'), 'characters');
        const characterFile = path.join(baseDir, name);
        if (!fs.existsSync(characterFile)) {
          return new Response('Not found', { status: 404 });
        }
        const characterData = await fs.promises.readFile(characterFile);
        return new Response(characterData, { headers: { 'content-type': 'model/gltf-binary' } });
      }

      const filePath = path.resolve(path.join(root, relativePath));
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }

      const data = await fs.promises.readFile(filePath);
      const mime = MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      return new Response(data, { headers: { 'content-type': mime } });
    } catch (error) {
      writeLog(`404 ${request.url} ${error && error.message ? error.message : ''}`);
      return new Response('Not found', { status: 404 });
    }
  });
}

function isTrustedSender(event) {
  const sender = event && event.sender;
  if (!sender) return false;
  if (mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents) return true;
  if (secondWindow && !secondWindow.isDestroyed() && sender === secondWindow.webContents) return true;
  if (welcomeWindow && !welcomeWindow.isDestroyed() && sender === welcomeWindow.webContents) return true;
  return false;
}

function send(channel, value) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, value);
  }
}

function appWindows() {
  const list = [];
  if (mainWindow && !mainWindow.isDestroyed()) list.push(mainWindow);
  if (secondWindow && !secondWindow.isDestroyed()) list.push(secondWindow);
  return list;
}

function broadcast(channel, value) {
  for (const win of appWindows()) {
    try {
      win.webContents.send(channel, value);
    } catch (error) {
      // Ignore send errors.
    }
  }
}

function windowFromSender(event) {
  const sender = event && event.sender;
  if (sender && mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents) return mainWindow;
  if (sender && secondWindow && !secondWindow.isDestroyed() && sender === secondWindow.webContents) return secondWindow;
  return mainWindow;
}

function broadcastMultiMode() {
  broadcast('multi-window', { enabled: Boolean(secondWindow && !secondWindow.isDestroyed()) });
}

function sendSharedState(win) {
  if (!win || win.isDestroyed()) return;
  const wc = win.webContents;
  for (const [name, enabled] of Object.entries(reactions)) {
    wc.send('reaction', { name, enabled });
  }
  wc.send('idle-state', isIdle);
  wc.send('tired-state', isTired);
  wc.send('fullscreen', fullscreenActive);
  wc.send('scale-changed', uiScale);
  wc.send('multi-window', { enabled: Boolean(secondWindow && !secondWindow.isDestroyed()) });
  if (win === mainWindow) wc.send('window-sit', windowSitPayload());
}

function windowSitPayload() {
  return { sitting: Boolean(sitTarget), edgeFraction: sitMath.SIT_EDGE_OVERLAP_RATIO };
}

function claimSpeaker(win) {
  if (!win || win.isDestroyed()) return false;
  if (speakerWindow && speakerWindow !== win && !speakerWindow.isDestroyed()) return false;
  speakerWindow = win;
  if (speakerTimer) clearTimeout(speakerTimer);
  speakerTimer = setTimeout(() => {
    speakerWindow = null;
    speakerTimer = null;
  }, 45000);
  return true;
}

function releaseSpeaker(win) {
  if (!win || speakerWindow !== win) return;
  speakerWindow = null;
  if (speakerTimer) {
    clearTimeout(speakerTimer);
    speakerTimer = null;
  }
}

function writeLog(line) {
  try {
    const file = path.join(app.getPath('userData'), 'renderer-console.log');
    try {
      if (fs.statSync(file).size > 512 * 1024) fs.writeFileSync(file, '');
    } catch (error) {
      // File does not exist yet.
    }
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`);
  } catch (error) {
    // Ignore logging errors.
  }
}

function createTrayIcon() {
  try {
    const iconPath = path.join(__dirname, 'assets', 'icon.png');
    if (fs.existsSync(iconPath)) {
      const image = nativeImage.createFromPath(iconPath);
      if (!image.isEmpty()) return image.resize({ width: 16, height: 16 });
    }
  } catch (error) {
    // Fall back to the drawn icon.
  }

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
      label: 'Show',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.setAlwaysOnTop(true, 'screen-saver');
        }
      }
    },
    { type: 'separator' },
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
      label: 'Check for updates',
      click: () => checkForUpdates(true)
    },
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => quitWithBye()
    }
  ]);
}

let manualUpdateCheck = false;

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('update-not-available', () => {
    if (!manualUpdateCheck) return;
    manualUpdateCheck = false;
    dialog.showMessageBox({
      type: 'info',
      title: 'Desktop Companion',
      message: 'You are up to date.',
      detail: `Current version: ${app.getVersion()}`
    });
  });

  autoUpdater.on('update-downloaded', async (info) => {
    manualUpdateCheck = false;
    const version = info && info.version ? info.version : 'new';
    const result = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Install now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Desktop Companion update',
      message: `Update ${version} is ready to install.`,
      detail: 'Install now and restart the app?'
    });
    if (result.response === 0) {
      setImmediate(() => autoUpdater.quitAndInstall());
    }
  });

  autoUpdater.on('error', (error) => {
    if (!manualUpdateCheck) return;
    manualUpdateCheck = false;
    dialog.showMessageBox({
      type: 'warning',
      title: 'Desktop Companion',
      message: 'Could not check for updates.',
      detail: error && error.message ? error.message : String(error)
    });
  });
}

function checkForUpdates(manual) {
  if (!app.isPackaged) {
    dialog.showMessageBox({
      type: 'info',
      title: 'Desktop Companion',
      message: 'Auto updates work in the installed app.',
      detail: 'This is a development copy.'
    });
    return;
  }
  manualUpdateCheck = Boolean(manual);
  autoUpdater.checkForUpdates().catch((error) => {
    if (!manualUpdateCheck) return;
    manualUpdateCheck = false;
    dialog.showMessageBox({
      type: 'warning',
      title: 'Desktop Companion',
      message: 'Could not check for updates.',
      detail: error && error.message ? error.message : String(error)
    });
  });
}

function refreshTrayMenu() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

function setReaction(name, enabled) {
  if (!(name in reactions)) return;
  reactions[name] = enabled;
  refreshTrayMenu();
  broadcast('reaction', { name, enabled });

  if (name === 'sleep' && !enabled && isIdle) {
    isIdle = false;
    broadcast('idle-state', false);
  }
  if (name === 'tired' && !enabled && isTired) {
    isTired = false;
    broadcast('tired-state', false);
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
      broadcast('idle-state', isIdle);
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
      broadcast('tired-state', isTired);
    }
  }, POLL_MS);
}

function sendPaused(paused) {
  send('paused', paused);
}

function viewSize(scale) {
  return {
    width: Math.round(VIEW_WIDTH * scale),
    height: Math.round(VIEW_HEIGHT * scale)
  };
}

function createWindow() {
  const size = viewSize(uiScale);
  const width = size.width;
  const height = size.height;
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
    icon: path.join(__dirname, 'assets', 'icon.png'),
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

  mainWindow.loadURL(`${APP_SCHEME}://bundle/index.html?perf=${encodeURIComponent(loadSettings().perfMode)}`);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.showInactive();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    sendSharedState(mainWindow);
    if (currentAlarmRing) send('alarm-ring', currentAlarmRing);
  });

  mainWindow.webContents.on('console-message', (...args) => {
    try {
      let message = '';
      if (args[0] && typeof args[0] === 'object' && typeof args[0].message === 'string') {
        message = args[0].message;
      } else if (typeof args[1] === 'string' && typeof args[2] === 'string') {
        message = args[2];
      } else if (typeof args[1] === 'string') {
        message = args[1];
      }
      if (message) {
        writeLog(`console: ${message}`);
      }
    } catch (error) {
      // Ignore logging errors.
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    try {
      const line = `[${new Date().toISOString()}] did-fail-load ${errorCode} ${errorDescription} ${validatedURL}\n`;
      fs.appendFileSync(path.join(app.getPath('userData'), 'renderer-console.log'), line);
    } catch (error) {
      // Ignore logging errors.
    }
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    try {
      const line = `[${new Date().toISOString()}] preload-error ${preloadPath} ${error && error.message}\n`;
      fs.appendFileSync(path.join(app.getPath('userData'), 'renderer-console.log'), line);
    } catch (error) {
      // Ignore logging errors.
    }
  });

  mainWindow.on('hide', () => {
    if (mousePlay) stopMousePlay('stop');
    sendPaused(true);
  });
  mainWindow.on('show', () => sendPaused(false));
  mainWindow.on('minimize', () => sendPaused(true));
  mainWindow.on('restore', () => sendPaused(false));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function secondWindowUrl() {
  const settings = loadSettings();
  return `${APP_SCHEME}://bundle/index.html?perf=${encodeURIComponent(settings.perfMode)}&secondary=1`;
}

function createSecondWindow() {
  if (secondWindow && !secondWindow.isDestroyed()) return;
  const settings = loadSettings();
  const size = viewSize(uiScale);
  const characters = listCharacters();
  let secondId = settings.secondCharacter || 'default';
  if (secondId !== 'default' && !characters.some((item) => item.id === secondId)) secondId = 'default';
  const area = screen.getPrimaryDisplay().workArea;
  const mainBounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : null;
  const place = dualWindows.placeSecondWindow({ workArea: area, mainBounds, width: size.width, height: size.height });
  secondWindow = new BrowserWindow({
    width: size.width,
    height: size.height,
    x: place.x,
    y: place.y,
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
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  secondWindowCharacterId = secondId;
  secondWindow.setAlwaysOnTop(true, 'screen-saver');
  secondWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  secondWindow.setIgnoreMouseEvents(true, { forward: true });
  secondWindow.loadURL(secondWindowUrl());
  secondWindow.once('ready-to-show', () => {
    if (secondWindow && !secondWindow.isDestroyed()) secondWindow.showInactive();
  });
  secondWindow.webContents.on('did-finish-load', () => {
    sendSharedState(secondWindow);
  });
  secondWindow.on('closed', () => {
    if (speakerWindow === secondWindow) releaseSpeaker(secondWindow);
    secondWindow = null;
    secondWindowCharacterId = '';
    broadcastMultiMode();
  });
  broadcastMultiMode();
}

function destroySecondWindow() {
  if (secondWindow && !secondWindow.isDestroyed()) {
    const win = secondWindow;
    secondWindow = null;
    secondWindowCharacterId = '';
    if (speakerWindow === win) releaseSpeaker(win);
    try {
      win.destroy();
    } catch (error) {
      // Ignore.
    }
  }
  broadcastMultiMode();
}

function syncSecondWindow() {
  const settings = loadSettings();
  const enabled = settings.secondCharacterEnabled === true;
  if (!enabled) {
    if (secondWindow && !secondWindow.isDestroyed()) destroySecondWindow();
    else broadcastMultiMode();
    return;
  }
  let secondId = settings.secondCharacter || 'default';
  if (secondId !== 'default' && !listCharacters().some((item) => item.id === secondId)) secondId = 'default';
  if (!secondWindow || secondWindow.isDestroyed()) {
    createSecondWindow();
    return;
  }
  if (secondWindowCharacterId !== secondId) {
    secondWindowCharacterId = secondId;
    try {
      secondWindow.webContents.send('load-character', characterUrl(secondId));
    } catch (error) {
      // Ignore.
    }
  }
}

function dropSecondToTaskbar() {
  if (!secondWindow || secondWindow.isDestroyed()) return;
  if (secondDropTimer) {
    clearInterval(secondDropTimer);
    secondDropTimer = null;
  }
  if (secondWalkTimer) {
    clearInterval(secondWalkTimer);
    secondWalkTimer = null;
  }
  const startBounds = secondWindow.getBounds();
  const area = screen.getDisplayMatching(startBounds).workArea;
  const targetY = sitMath.dropTargetY(area, startBounds.height);
  if (startBounds.y >= targetY - 2) return;
  const distance = targetY - startBounds.y;
  const duration = Math.max(160, Math.min(450, Math.sqrt(distance) * 18));
  const startTime = Date.now();
  secondDropTimer = setInterval(() => {
    if (!secondWindow || secondWindow.isDestroyed()) {
      clearInterval(secondDropTimer);
      secondDropTimer = null;
      return;
    }
    const progress = Math.min(1, (Date.now() - startTime) / duration);
    const y = Math.round(startBounds.y + distance * progress * progress);
    const bounds = secondWindow.getBounds();
    secondWindow.setBounds({ x: bounds.x, y, width: bounds.width, height: bounds.height });
    if (progress >= 1) {
      clearInterval(secondDropTimer);
      secondDropTimer = null;
    }
  }, 16);
}

function createWelcomeWindow() {
  welcomeWindow = new BrowserWindow({
    width: 520,
    height: 640,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: 'Welcome',
    backgroundColor: '#141420',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  welcomeWindow.setMenuBarVisibility(false);
  welcomeWindow.setAlwaysOnTop(true, 'screen-saver');
  welcomeWindow.loadURL(`${APP_SCHEME}://bundle/welcome.html`);

  welcomeWindow.once('ready-to-show', () => {
    if (welcomeWindow) welcomeWindow.show();
  });

  welcomeWindow.on('closed', () => {
    welcomeWindow = null;
    const current = loadSettings();
    if (!current.welcomed) {
      persistSettings({ ...current, welcomed: true });
    }
  });
}

function getSitter() {
  if (process.platform !== 'win32') return null;
  if (!sitter) {
    sitter = new WindowSitter({
      scriptPath: path.join(__dirname, 'lib', 'win-sitter.ps1'),
      onEvent: handleSitterEvent,
      onExit: handleSitterExit,
      log: (line) => writeLog(`sit: ${line}`)
    });
  }
  return sitter;
}

function prewarmSitter() {
  if (process.platform !== 'win32') return;
  if (!loadSettings().sitOnWindows) return;
  const instance = getSitter();
  if (!instance || instance.isReady()) return;
  instance.start().catch((error) => {
    if (!sitErrorLogged) {
      sitErrorLogged = true;
      writeLog(`sit helper start failed: ${error && error.message ? error.message : error}`);
    }
  });
}

function physicalToDipRect(rect) {
  if (!rect || !(rect.right > rect.left) || !(rect.bottom > rect.top)) return null;
  try {
    const dip = screen.screenToDipRect(null, {
      x: rect.left,
      y: rect.top,
      width: rect.right - rect.left,
      height: rect.bottom - rect.top
    });
    if (!dip || !Number.isFinite(dip.x) || !Number.isFinite(dip.y) || !(dip.width > 0) || !(dip.height > 0)) return null;
    return { x: dip.x, y: dip.y, width: dip.width, height: dip.height };
  } catch (error) {
    return null;
  }
}

function stopDropAnimation() {
  if (dropTimer) {
    clearInterval(dropTimer);
    dropTimer = null;
  }
}

function stopWalkAnimation() {
  if (walkTimer) {
    clearInterval(walkTimer);
    walkTimer = null;
  }
}

function detachSit() {
  const hadTarget = Boolean(sitTarget);
  sitTarget = null;
  if (sitter) sitter.detach();
  if (hadTarget) send('window-sit', windowSitPayload());
  return hadTarget;
}

function attachSit(hwnd, targetRect) {
  if (!mainWindow || mainWindow.isDestroyed() || !targetRect) return false;
  const bounds = mainWindow.getBounds();
  const size = viewSize(uiScale);
  const overlap = sitMath.edgeOverlap(bounds.height);
  const nextBounds = sitMath.sitBounds(bounds, size.width, targetRect, undefined, overlap);
  if (!nextBounds) return false;
  stopDropAnimation();
  stopWalkAnimation();
  sitTarget = { hwnd, rect: targetRect };
  mainWindow.setBounds(nextBounds);
  const instance = getSitter();
  if (instance) instance.attach(hwnd);
  send('window-sit', windowSitPayload());
  return true;
}

function moveSitTarget(nextRect) {
  if (!mainWindow || mainWindow.isDestroyed() || !sitTarget || !nextRect) return;
  const bounds = mainWindow.getBounds();
  const size = viewSize(uiScale);
  const overlap = sitMath.edgeOverlap(bounds.height);
  const nextBounds = sitMath.followBounds(bounds, size.width, nextRect, sitTarget.rect, undefined, overlap);
  if (!nextBounds) return;
  sitTarget.rect = nextRect;
  stopWalkAnimation();
  mainWindow.setBounds(nextBounds);
}

function handleSitterEvent(message) {
  if (!message || !sitTarget || message.hwnd !== sitTarget.hwnd) return;
  if (message.type === 'move' && message.rect) {
    const nextRect = physicalToDipRect(message.rect);
    if (nextRect) moveSitTarget(nextRect);
    return;
  }
  if (message.type === 'minimized' || message.type === 'maximized' || message.type === 'gone' || message.type === 'hidden') {
    detachSit();
    dropToTaskbar();
  }
}

function handleSitterExit() {
  const wasSitting = Boolean(sitTarget);
  sitTarget = null;
  if (wasSitting) {
    send('window-sit', windowSitPayload());
    dropToTaskbar();
  }
}

function dropToTaskbar() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopDropAnimation();
  const startBounds = mainWindow.getBounds();
  const display = screen.getDisplayMatching(startBounds);
  const area = display.workArea;
  const targetY = sitMath.dropTargetY(area, startBounds.height);
  if (startBounds.y >= targetY - 2) return;
  const distance = targetY - startBounds.y;
  const duration = Math.max(160, Math.min(450, Math.sqrt(distance) * 18));
  const startTime = Date.now();
  dropTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      clearInterval(dropTimer);
      dropTimer = null;
      return;
    }
    const progress = Math.min(1, (Date.now() - startTime) / duration);
    const y = Math.round(startBounds.y + distance * progress * progress);
    const bounds = mainWindow.getBounds();
    mainWindow.setBounds({ x: bounds.x, y, width: bounds.width, height: bounds.height });
    if (progress >= 1) {
      clearInterval(dropTimer);
      dropTimer = null;
    }
  }, 16);
}

async function handleWindowDrop() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  stopDropAnimation();
  if (sitTarget) detachSit();
  const seq = ++sitDropSeq;
  try {
    if (process.platform === 'win32' && loadSettings().sitOnWindows && mainWindow.isVisible()) {
      const instance = getSitter();
      if (instance && instance.isReady()) {
        const bounds = mainWindow.getBounds();
        const size = viewSize(uiScale);
        const viewDip = sitMath.viewRectFromBounds(bounds, size.width);
        const physicalView = screen.dipToScreenRect(null, {
          x: viewDip.x,
          y: viewDip.y,
          width: viewDip.width,
          height: viewDip.height
        });
        const display = screen.getDisplayMatching(bounds);
        const snapPx = sitMath.snapPixelTolerance(display.scaleFactor);
        const result = await instance.probe(
          {
            left: physicalView.x,
            top: physicalView.y,
            right: physicalView.x + physicalView.width,
            bottom: physicalView.y + physicalView.height,
            snapPx,
            selfPid: process.pid
          },
          700
        );
        if (!mainWindow || mainWindow.isDestroyed() || seq !== sitDropSeq) return;
        if (result && result.hwnd) {
          const targetRect = physicalToDipRect(result);
          if (targetRect && attachSit(result.hwnd, targetRect)) return;
        }
      } else if (instance) {
        instance.start().catch(() => {});
      }
    }
  } catch (error) {
    writeLog(`sit probe failed: ${error && error.message ? error.message : error}`);
  }
  if (seq !== sitDropSeq) return;
  dropToTaskbar();
}

function sendPointerToWindow(win, cursor) {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const viewWidth = Math.round(VIEW_WIDTH * uiScale);
  const viewHeight = Math.round(VIEW_HEIGHT * uiScale);
  const left = bounds.x + bounds.width - viewWidth;
  let nx = ((cursor.x - left) / viewWidth) * 2 - 1;
  let ny = -(((cursor.y - bounds.y) / viewHeight) * 2 - 1);
  nx = Math.max(-1, Math.min(1, nx));
  ny = Math.max(-1, Math.min(1, ny));
  const key = `${nx.toFixed(2)},${ny.toFixed(2)}`;
  if (key !== lastCursorSentByWindow.get(win.id)) {
    lastCursorSentByWindow.set(win.id, key);
    win.webContents.send('global-pointer', { x: nx, y: ny });
  }
}

function stopMousePlay(phase) {
  if (!mousePlay) return;
  clearInterval(mousePlay.timer);
  mousePlay = null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    // Never leave her window capturing clicks after mouse play.
    mouseIgnored = true;
    try {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } catch (error) {
      // Ignore.
    }
  }
  send('mouse-play', { phase: phase || 'stop' });
}

function mousePlayTick() {
  if (!mousePlay) return;
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible() || fullscreenActive) {
    stopMousePlay('stop');
    return;
  }
  const now = Date.now();
  if (now - mousePlay.startedAt >= MOUSE_PLAY_MAX_MS) {
    stopMousePlay('stop');
    return;
  }
  try {
    const bounds = mainWindow.getBounds();
    const size = viewSize(uiScale);
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const target = mousePlayMath.chooseTarget({
      bounds,
      cursor,
      displayBounds: display.bounds,
      viewWidth: size.width,
      viewHeight: size.height
    });
    if (!target) {
      stopMousePlay('stop');
      return;
    }
    const dx = target.x - bounds.x;
    const dy = target.y - bounds.y;
    if (Math.hypot(dx, dy) <= MOUSE_PLAY_TOLERANCE) {
      mainWindow.setBounds({ x: target.x, y: target.y, width: bounds.width, height: bounds.height });
      stopMousePlay('reached');
      return;
    }
    const dt = Math.min(0.08, Math.max(0.008, (now - mousePlay.lastTime) / 1000));
    mousePlay.lastTime = now;
    const speed = MOUSE_PLAY_SPEED * Math.max(0.8, Math.min(1.4, uiScale));
    const step = mousePlayMath.stepToward(bounds, target, speed, dt);
    if (!step) {
      stopMousePlay('stop');
      return;
    }
    const nextBounds = { x: step.x, y: step.y, width: bounds.width, height: bounds.height };
    mainWindow.setBounds(nextBounds);
    sendPointerToWindow(mainWindow, cursor);
  } catch (error) {
    stopMousePlay('stop');
  }
}

function startMousePlay() {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return { ok: false, reason: 'hidden' };
  if (dragState || fullscreenActive) return { ok: false, reason: 'busy' };
  if (!loadSettings().mousePlay) return { ok: false, reason: 'off' };
  if (mousePlay) return { ok: true };
  stopDrag();
  stopDropAnimation();
  stopWalkAnimation();
  if (sitTarget) detachSit();
  sitDropSeq++;
  mousePlay = { timer: null, startedAt: Date.now(), lastTime: Date.now() };
  mouseIgnored = true;
  try {
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } catch (error) {
    // Ignore.
  }
  send('mouse-play', { phase: 'start' });
  mousePlay.timer = setInterval(mousePlayTick, 33);
  mousePlayTick();
  return { ok: true };
}

function startDrag(targetWin) {
  const win = targetWin && !targetWin.isDestroyed() ? targetWin : mainWindow;
  stopDrag();
  if (!win || win.isDestroyed()) return;
  const isPrimary = win === mainWindow;
  if (isPrimary) {
    if (mousePlay) stopMousePlay('stop');
    sitDropSeq++;
    stopDropAnimation();
    stopWalkAnimation();
    if (sitTarget) detachSit();
    if (process.platform === 'win32' && loadSettings().sitOnWindows) prewarmSitter();
  } else {
    if (secondDropTimer) {
      clearInterval(secondDropTimer);
      secondDropTimer = null;
    }
    if (secondWalkTimer) {
      clearInterval(secondWalkTimer);
      secondWalkTimer = null;
    }
  }

  const startCursor = screen.getCursorScreenPoint();
  const [startX, startY] = win.getPosition();

  dragState = {
    win,
    timer: setInterval(() => {
      if (!dragState || dragState.win !== win || win.isDestroyed()) {
        stopDrag();
        return;
      }
      const cursor = screen.getCursorScreenPoint();
      win.setPosition(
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

function alarmsFile() {
  return path.join(app.getPath('userData'), 'alarms.json');
}

function publicAlarms() {
  return alarms.map((alarm) => ({
    id: alarm.id,
    time: alarm.time,
    label: alarm.label,
    repeatDaily: alarm.repeatDaily === true,
    enabled: alarm.enabled !== false,
    snoozeUntil: alarm.snoozeUntil || 0,
    nextAt: alarm.nextAt || 0
  }));
}

function persistAlarms() {
  try {
    alarmStore.saveAlarms(alarmsFile(), alarms);
  } catch (error) {
    writeLog(`alarms save failed: ${error && error.message ? error.message : error}`);
  }
}

function loadAlarmsFromDisk() {
  alarms = alarmStore.loadAlarms(alarmsFile());
  const now = Date.now();
  for (const alarm of alarms) {
    alarm.nextAt = alarmStore.computeNextAt(alarm, now);
  }
}

function endAlarmRing(id, snoozed) {
  if (!currentAlarmRing) return;
  if (id && currentAlarmRing.id !== id) return;
  const endedId = currentAlarmRing.id;
  currentAlarmRing = null;
  send('alarm-stop', { id: endedId, snoozed: Boolean(snoozed) });
  setTimeout(ringNextAlarm, 400);
}

function ringNextAlarm() {
  if (currentAlarmRing || !pendingAlarmQueue.length) return;
  currentAlarmRing = pendingAlarmQueue.shift();
  if (mousePlay) stopMousePlay('stop');
  stopWalkAnimation();
  stopDropAnimation();
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    try {
      mainWindow.showInactive();
    } catch (error) {
      // Ignore.
    }
  }
  send('alarm-ring', currentAlarmRing);
  try {
    if (Notification.isSupported()) {
      new Notification({ title: 'Alarm', body: `${currentAlarmRing.time} ${currentAlarmRing.label}`.trim() }).show();
    }
  } catch (error) {
    // Ignore notification errors.
  }
}

function checkAlarms() {
  if (!alarms.length) return;
  const now = Date.now();
  const due = alarmStore.dueAlarms(alarms, now);
  if (!due.length) return;
  for (const alarm of due) {
    alarmStore.markFired(alarm, now);
    pendingAlarmQueue.push({ id: alarm.id, time: alarm.time, label: alarm.label, repeatDaily: alarm.repeatDaily === true });
  }
  persistAlarms();
  ringNextAlarm();
}

function startAlarmWatch() {
  if (alarmTimer) return;
  alarmTimer = setInterval(checkAlarms, 10000);
  setTimeout(checkAlarms, 1200);
}

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function keyFile(provider) {
  return path.join(app.getPath('userData'), `key-${provider}.bin`);
}

function legacyKeyFile() {
  return path.join(app.getPath('userData'), 'key.bin');
}

function clampScale(value) {
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, value));
}

function loadSettings() {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch (error) {
    stored = {};
  }
  return {
    provider: normalizeProvider(stored.provider),
    baseUrl: typeof stored.baseUrl === 'string' && stored.baseUrl ? stored.baseUrl : DEFAULT_SETTINGS.baseUrl,
    model: typeof stored.model === 'string' ? stored.model : DEFAULT_SETTINGS.model,
    language: ['ar', 'fr', 'en'].includes(stored.language) ? stored.language : DEFAULT_SETTINGS.language,
    personality: typeof stored.personality === 'string' ? stored.personality : '',
    appsText: typeof stored.appsText === 'string' ? stored.appsText : DEFAULT_APPS_TEXT,
    scale: Number.isFinite(stored.scale) ? clampScale(stored.scale) : DEFAULT_SETTINGS.scale,
    startWithWindows: stored.startWithWindows === true,
    vrmPath: typeof stored.vrmPath === 'string' && stored.vrmPath.toLowerCase().endsWith('.vrm') ? stored.vrmPath : '',
    welcomed: stored.welcomed === true,
    voiceEnabled: stored.voiceEnabled !== false,
    voiceVolume: Number.isFinite(stored.voiceVolume) ? Math.min(1, Math.max(0, stored.voiceVolume)) : 1,
    morningGreeting: stored.morningGreeting !== false,
    waterReminders: stored.waterReminders !== false,
    breakReminders: stored.breakReminders !== false,
    nightSleepy: stored.nightSleepy !== false,
    activeCharacter: typeof stored.activeCharacter === 'string' ? stored.activeCharacter : '',
    clipVolume: Number.isFinite(stored.clipVolume) ? Math.min(1, Math.max(0, stored.clipVolume)) : 0.9,
    clipMuted: stored.clipMuted === true,
    talkLess: stored.talkLess === true,
    sitOnWindows: stored.sitOnWindows !== false,
    mousePlay: stored.mousePlay !== false,
    danceToMusic: stored.danceToMusic !== false,
    secondCharacterEnabled: stored.secondCharacterEnabled === true,
    secondCharacter: typeof stored.secondCharacter === 'string' ? stored.secondCharacter : '',
    perfMode: normalizePerfMode(stored.perfMode),
    memoryEnabled: stored.memoryEnabled !== false,
    proactiveEnabled: stored.proactiveEnabled === true,
    proactiveMinutes: Number.isFinite(stored.proactiveMinutes) ? Math.min(120, Math.max(5, Math.round(stored.proactiveMinutes))) : 15,
    voiceProfiles: sanitizeVoiceProfiles(stored.voiceProfiles)
  };
}

function sanitizeVoiceProfiles(value) {
  const result = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const key of Object.keys(value).slice(0, 50)) {
    const item = value[key];
    if (!item || typeof item !== 'object') continue;
    result[String(key)] = {
      voiceURI: typeof item.voiceURI === 'string' ? item.voiceURI.slice(0, 300) : '',
      pitch: Number.isFinite(item.pitch) ? Math.min(2, Math.max(0, item.pitch)) : 1,
      rate: Number.isFinite(item.rate) ? Math.min(2, Math.max(0.5, item.rate)) : 1
    };
  }
  return result;
}

function persistSettings(settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function hasSavedKey(provider) {
  if (fs.existsSync(keyFile(provider))) return true;
  return provider === 'chatgpt' && fs.existsSync(legacyKeyFile());
}

function keyStatus() {
  const status = {};
  for (const provider of PROVIDERS) {
    status[provider] = hasSavedKey(provider);
  }
  return status;
}

function saveApiKey(provider, apiKey) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('System encryption is not available on this PC.');
  }
  const encrypted = safeStorage.encryptString(apiKey).toString('base64');
  fs.writeFileSync(keyFile(provider), encrypted, 'utf8');
}

function readApiKey(provider) {
  try {
    let file = keyFile(provider);
    if (!fs.existsSync(file) && provider === 'chatgpt' && fs.existsSync(legacyKeyFile())) {
      file = legacyKeyFile();
    }
    if (!fs.existsSync(file)) return '';
    const base64 = fs.readFileSync(file, 'utf8').trim();
    if (!base64) return '';
    return safeStorage.decryptString(Buffer.from(base64, 'base64'));
  } catch (error) {
    return '';
  }
}

function removeApiKey(provider) {
  try {
    fs.rmSync(keyFile(provider), { force: true });
    if (provider === 'chatgpt') fs.rmSync(legacyKeyFile(), { force: true });
  } catch (error) {
    // Ignore removal errors.
  }
}

function applyLoginItem(enabled) {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: [] });
    } else {
      app.setLoginItemSettings({ openAtLogin: enabled });
    }
  } catch (error) {
    // Ignore login item errors.
  }
}

function applyWindowScale(scale) {
  uiScale = clampScale(scale);
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const bounds = mainWindow.getBounds();
  const rightEdge = bounds.x + bounds.width;
  const bottomEdge = bounds.y + bounds.height;
  const size = viewSize(uiScale);
  const width = size.width + (chatPanelOpen ? PANEL_WIDTH : 0);
  const height = size.height;
  resizeSecondWindow(size);
  if (sitTarget) {
    const overlap = sitMath.edgeOverlap(height);
    const next = sitMath.sitBounds({ x: Math.round(rightEdge - width), y: Math.round(bottomEdge - height), width, height }, size.width, sitTarget.rect, undefined, overlap);
    if (next) {
      mainWindow.setBounds(next);
      broadcast('scale-changed', uiScale);
      return;
    }
  }
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;

  let x = rightEdge - width;
  let y = bottomEdge - height;
  if (x < area.x) x = area.x;
  if (y < area.y) y = area.y;
  if (x + width > area.x + area.width) x = area.x + area.width - width;
  if (y + height > area.y + area.height) y = area.y + area.height - height;

  mainWindow.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
  broadcast('scale-changed', uiScale);
}

function resizeSecondWindow(size) {
  if (!secondWindow || secondWindow.isDestroyed()) return;
  const sb = secondWindow.getBounds();
  const area = screen.getDisplayMatching(sb).workArea;
  const next = dualWindows.resizeKeepBottom(sb, size.width, size.height, area);
  secondWindow.setBounds(next);
}

function buildEndpoint(baseUrl) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function parseApps(appsText) {
  const result = [];
  const lines = String(appsText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const name = line.slice(0, eq).trim();
    let target = line.slice(eq + 1).trim();
    if (target.startsWith('"') && target.endsWith('"') && target.length > 1) {
      target = target.slice(1, -1);
    }
    if (name && target) result.push({ name, target });
  }
  return result;
}

function buildSystemPrompt(settings) {
  const languageName = { ar: 'Arabic', fr: 'French', en: 'English' }[settings.language] || 'English';
  const appNames = parseApps(settings.appsText).map((item) => item.name).join(', ') || '(none)';
  let prompt = `You are a friendly 3D companion character living on the user's Windows desktop. Keep replies short and conversational, usually one to three sentences. Always reply in ${languageName}.`;
  if (settings.personality && settings.personality.trim()) {
    prompt += `\nPersonality: ${settings.personality.trim()}`;
  }
  prompt += `\n\nYou can control the PC only by returning one of these JSON actions. If the user asks you to do one of them, reply with ONLY one raw JSON object and nothing else (no markdown, no explanation):\n`;
  prompt += `{"action":"open_app","app":"NAME"}\n`;
  prompt += `{"action":"open_website","url":"https://example.com"}\n`;
  prompt += `{"action":"volume","direction":"up","steps":5}\n`;
  prompt += `{"action":"media_play_pause"}\n`;
  prompt += `{"action":"set_timer","seconds":300,"label":"tea"}\n`;
  prompt += `{"action":"take_screenshot"}\n`;
  prompt += `{"action":"lock_pc"}\n`;
  prompt += `Allowed app names: ${appNames}.\nNever invent other actions. If the user is just chatting, reply normally in ${languageName}.`;
  return prompt;
}

function formatDuration(seconds) {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  if (seconds < 3600) {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${minutes} minute${minutes === 1 ? '' : 's'}${rest ? ` ${rest} second${rest === 1 ? '' : 's'}` : ''}`;
  }
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}${minutes ? ` ${minutes} minute${minutes === 1 ? '' : 's'}` : ''}`;
}

function keyTapScript(vk, times) {
  const csharp = 'using System; using System.Runtime.InteropServices; public static class CompanionKeys { [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo); public static void Tap(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); } }';
  return `Add-Type -TypeDefinition '${csharp}'\n1..${times} | ForEach-Object { [CompanionKeys]::Tap(${vk}); Start-Sleep -Milliseconds 60 }`;
}

function foregroundFullscreenScript() {
  const csharp = 'using System; using System.Runtime.InteropServices; using System.Text; public static class FsCheck { [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; } [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r); [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i); [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int n); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n); public static string Check() { IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return "0"; StringBuilder sb = new StringBuilder(256); GetClassName(h, sb, 256); string cls = sb.ToString(); if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Windows.UI.Core.CoreWindow" || cls == "Chrome_WidgetWin_1") return "0"; RECT r; if (!GetWindowRect(h, out r)) return "0"; int w = GetSystemMetrics(0); int ht = GetSystemMetrics(1); if (!(r.L <= 0 && r.T <= 0 && r.R >= w && r.B >= ht)) return "0"; int style = GetWindowLong(h, -16); if ((style & 0x00C00000) == 0x00C00000) return "0"; return "1"; } }';
  return `Add-Type -TypeDefinition '${csharp}'\n[FsCheck]::Check()`;
}

function runPowerShell(script) {
  return new Promise((resolve) => {
    let child;
    try {
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        windowsHide: true,
        stdio: 'ignore',
        shell: false
      });
    } catch (error) {
      resolve(false);
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch (error) {
        // Ignore kill errors.
      }
      resolve(false);
    }, 10000);

    child.on('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

function runPowerShellCapture(script) {
  return new Promise((resolve) => {
    let child;
    try {
      const encoded = Buffer.from(script, 'utf16le').toString('base64');
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        shell: false
      });
    } catch (error) {
      resolve('');
      return;
    }

    let output = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch (error) {
        // Ignore kill errors.
      }
      resolve(output.trim());
    }, 8000);

    child.stdout.on('data', (data) => {
      output += data.toString();
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve('');
    });
    child.on('exit', () => {
      clearTimeout(timer);
      resolve(output.trim());
    });
  });
}

function startFullscreenWatch() {
  if (fullscreenTimer) return;

  const check = () => {
    if (fullscreenBusy) return;
    if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
    fullscreenBusy = true;
    runPowerShellCapture(foregroundFullscreenScript())
      .then((output) => {
        fullscreenBusy = false;
        const next = output === '1';
        if (next !== fullscreenActive) {
          fullscreenActive = next;
          broadcast('fullscreen', fullscreenActive);
        }
      })
      .catch(() => {
        fullscreenBusy = false;
      });
  };

  fullscreenTimer = setInterval(check, 60000);
  setTimeout(check, 25000);
}

async function takeScreenshot() {
  try {
    const display = screen.getPrimaryDisplay();
    const scale = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(display.size.width * scale),
        height: Math.round(display.size.height * scale)
      }
    });
    const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) return null;

    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const folder = app.getPath('pictures');
    const file = path.join(folder, `CompanionScreenshot-${stamp}.png`);
    fs.writeFileSync(file, source.thumbnail.toPNG());
    return file;
  } catch (error) {
    return null;
  }
}

function validateAction(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const action = obj.action;

  if (action === 'open_app') {
    const appName = typeof obj.app === 'string' ? obj.app.trim() : '';
    if (!appName || appName.length > 60) return null;
    return { type: 'open_app', appName, needsConfirm: true, confirmText: `Open ${appName}?` };
  }

  if (action === 'open_website') {
    const raw = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!raw || raw.length > 2000) return null;
    let candidate = raw;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) candidate = `https://${candidate}`;
    let url;
    try {
      url = new URL(candidate);
    } catch (error) {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    return {
      type: 'open_website',
      url: url.toString(),
      host: url.hostname,
      needsConfirm: true,
      confirmText: `Open website ${url.hostname}?`
    };
  }

  if (action === 'volume') {
    const direction = obj.direction;
    if (direction !== 'up' && direction !== 'down' && direction !== 'mute') return null;
    let steps = 5;
    if (Number.isFinite(obj.steps)) steps = Math.round(obj.steps);
    steps = Math.max(1, Math.min(25, steps));
    return { type: 'volume', direction, steps };
  }

  if (action === 'media_play_pause') {
    return { type: 'media_play_pause' };
  }

  if (action === 'set_timer') {
    const seconds = Math.round(Number(obj.seconds));
    if (!Number.isFinite(seconds) || seconds < 1 || seconds > 86400) return null;
    let label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 60) : '';
    if (!label) label = 'Timer';
    return { type: 'set_timer', seconds, label };
  }

  if (action === 'take_screenshot') {
    return { type: 'take_screenshot' };
  }

  if (action === 'lock_pc') {
    return { type: 'lock_pc', needsConfirm: true, confirmText: 'Lock the PC?' };
  }

  return null;
}

function parseAiJson(text) {
  let trimmed = String(text || '').trim();
  if (trimmed.startsWith('```')) {
    trimmed = trimmed.replace(/^```[a-zA-Z0-9_-]*\s*/, '');
    trimmed = trimmed.replace(/```\s*$/, '').trim();
  }
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  if (trimmed.length > 1000) return null;
  try {
    return JSON.parse(trimmed);
  } catch (error) {
    return null;
  }
}

function extractMessageText(json) {
  if (!json || typeof json !== 'object') return '';
  const choice = json.choices && json.choices[0];
  const message = choice && (choice.message || choice.delta);
  if (message && typeof message.content === 'string' && message.content) return message.content;
  const candidate = json.candidates && json.candidates[0];
  if (candidate && candidate.content && Array.isArray(candidate.content.parts)) {
    return candidate.content.parts.map((part) => (part && typeof part.text === 'string' ? part.text : '')).join('');
  }
  return '';
}

function parseKeywordCommand(input) {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().replace(/[.!?؟]+$/g, '').trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  if (/^(screenshot|take a screenshot|take screenshot|screen shot|capture (the )?screen|screenshot please|لقطة|لقطة شاشة|خذ لقطة|صور الشاشة|capture d'écran)$/i.test(cleaned)) {
    return { type: 'take_screenshot' };
  }

  if (/^(lock|lock pc|lock computer|lock the pc|lock the computer|lock screen|lock the screen|قفل|اقفل|اقفل الجهاز|اقفل الكمبيوتر|قفل الجهاز|قفل الكمبيوتر|قفل الشاشة|verrouille|verrouiller|verrouille le pc|verrouiller le pc|verrouille l'ordinateur|verrouiller l'ordinateur)$/i.test(cleaned)) {
    return { type: 'lock_pc', needsConfirm: true, confirmText: 'Lock the PC?' };
  }

  if (/^(play|pause|play pause|play\/pause|play music|pause music|music play|music pause|lecture|pause musique|lecture pause|شغل الموسيقى|شغل الاغنية|شغل الأغنية|وقف الموسيقى|ايقاف الموسيقى|إيقاف الموسيقى)$/i.test(cleaned)) {
    return { type: 'media_play_pause' };
  }

  if (/^(volume up|louder|increase volume|turn (it )?up|turn volume up|ارفع الصوت|علي الصوت|زود الصوت|volume \+)$/i.test(cleaned)) {
    return { type: 'volume', direction: 'up', steps: 5 };
  }
  if (/^(volume down|quieter|decrease volume|turn (it )?down|turn volume down|اخفض الصوت|نزل الصوت|وطي الصوت|volume -)$/i.test(cleaned)) {
    return { type: 'volume', direction: 'down', steps: 5 };
  }
  if (/^(mute|unmute|toggle mute|كتم|اكتم|كتم الصوت|muet)$/i.test(cleaned)) {
    return { type: 'volume', direction: 'mute', steps: 1 };
  }

  const timerMatch = lower.match(/^(?:set (?:a )?timer|timer|minuteur|مؤقت|تايمر|نبهني بعد|ذكرني بعد)\s*(?:for|بعد|dans)?\s*(\d+)\s*([a-z\u0600-\u06FF]*)/i);
  if (timerMatch) {
    const value = parseInt(timerMatch[1], 10);
    const unit = (timerMatch[2] || '').toLowerCase();
    let multiplier = 1;
    if (unit.startsWith('h') || unit.startsWith('heure') || unit.includes('ساع')) multiplier = 3600;
    else if (unit.startsWith('m') || unit.includes('دقيق') || unit.includes('دقائق')) multiplier = 60;
    const seconds = value * multiplier;
    if (seconds >= 1 && seconds <= 86400) {
      return { type: 'set_timer', seconds, label: 'Timer' };
    }
  }

  const siteMatch = cleaned.match(/^(?:open|visit|go to|ouvre|ouvrir|visite|افتح|زور)\s+(?:(?:the\s+)?(?:website|site|le site|موقع)\s+)?((?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?)$/i);
  if (siteMatch) {
    return validateAction({ action: 'open_website', url: siteMatch[1] });
  }

  const appMatch = cleaned.match(/^(?:open|launch|start|run|ouvre|ouvrir|lance|lancer|افتح|شغل)\s+(.+)$/i);
  if (appMatch) {
    const wanted = appMatch[1].trim().toLowerCase();
    const apps = parseApps(loadSettings().appsText);
    const app = apps.find((item) => item.name.toLowerCase() === wanted);
    if (app) return validateAction({ action: 'open_app', app: app.name });
  }

  return null;
}

async function executeAction(action) {
  try {
    if (action.type === 'open_app') {
      if (!action.target) {
        send('pc:message', `The entry for ${action.appName} is not valid.`);
        return;
      }
      const child = spawn(action.target, [], { detached: true, stdio: 'ignore', shell: false });
      child.on('error', (error) => send('pc:message', `Could not open ${action.appName}: ${error.message}`));
      child.once('spawn', () => send('pc:message', `Opened ${action.appName}.`));
      child.unref();
      return;
    }

    if (action.type === 'open_website') {
      await shell.openExternal(action.url);
      send('pc:message', `Opened ${action.host} in your browser.`);
      return;
    }

    if (action.type === 'volume') {
      if (action.direction === 'mute') {
        const ok = await runPowerShell(keyTapScript(173, 1));
        send('pc:message', ok ? 'Mute toggled.' : 'Could not change the volume (PowerShell failed).');
      } else {
        const vk = action.direction === 'up' ? 175 : 174;
        const ok = await runPowerShell(keyTapScript(vk, action.steps));
        if (ok) send('pc:message', action.direction === 'up' ? 'Volume up.' : 'Volume down.');
        else send('pc:message', 'Could not change the volume (PowerShell failed).');
      }
      return;
    }

    if (action.type === 'media_play_pause') {
      const ok = await runPowerShell(keyTapScript(179, 1));
      send('pc:message', ok ? 'Play/Pause sent.' : 'Could not send Play/Pause (PowerShell failed).');
      return;
    }

    if (action.type === 'set_timer') {
      const handle = setTimeout(() => {
        activeTimers.delete(handle);
        try {
          if (Notification.isSupported()) {
            new Notification({ title: 'Timer', body: action.label }).show();
          }
        } catch (error) {
          // Ignore notification errors.
        }
        send('timer-done', { label: action.label });
        send('pc:message', `Timer finished: ${action.label}`);
      }, action.seconds * 1000);
      activeTimers.add(handle);
      send('pc:message', `Timer set for ${formatDuration(action.seconds)}.`);
      return;
    }

    if (action.type === 'take_screenshot') {
      const file = await takeScreenshot();
      if (file) send('pc:message', `Screenshot saved: ${file}`);
      else send('pc:message', 'Could not take a screenshot.');
      return;
    }

    if (action.type === 'lock_pc') {
      send('pc:message', 'Locking the PC.');
      spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { detached: true, stdio: 'ignore' }).unref();
      return;
    }
  } catch (error) {
    send('pc:message', `Action failed: ${error.message || 'unknown error'}`);
  }
}

function resolveAppAction(action) {
  if (action.type !== 'open_app') return action;
  const apps = parseApps(loadSettings().appsText);
  const found = apps.find((item) => item.name.toLowerCase() === action.appName.toLowerCase());
  if (!found) {
    send('pc:message', `App "${action.appName}" is not in your allowed apps list.`);
    return null;
  }
  const target = found.target;
  const isPath = /[\\/]/.test(target) || /^[a-zA-Z]:/.test(target);
  if (isPath) {
    if (!fs.existsSync(target)) {
      send('pc:message', `Could not find ${found.name} at: ${target}`);
      return null;
    }
  } else if (!/^[A-Za-z0-9._ -]+\.exe$/i.test(target)) {
    send('pc:message', `The entry for ${found.name} is not a valid .exe path or name.`);
    return null;
  }
  return { type: 'open_app', appName: found.name, target, needsConfirm: true, confirmText: `Open ${found.name}?` };
}

async function runAction(action) {
  const resolved = resolveAppAction(action);
  if (!resolved) return;

  if (resolved.needsConfirm) {
    const id = confirmSeq++;
    pendingConfirms.set(id, resolved);
    send('pc:confirm', { id, text: resolved.confirmText });
    return;
  }
  await executeAction(resolved);
}

ipcMain.handle('settings:get', () => {
  const settings = loadSettings();
  return {
    ...settings,
    hasKey: hasSavedKey(settings.provider),
    keyStatus: keyStatus(),
    hasCustomVrm: Boolean(settings.vrmPath && fs.existsSync(settings.vrmPath)),
    customVrmName: settings.vrmPath ? path.basename(settings.vrmPath) : ''
  };
});

ipcMain.handle('settings:save', (event, payload) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  const current = loadSettings();
  const provider = payload && PROVIDERS.includes(normalizeProvider(payload.provider)) ? normalizeProvider(payload.provider) : current.provider;
  const rawBaseUrl = payload && typeof payload.baseUrl === 'string' ? payload.baseUrl.trim() : current.baseUrl;
  const baseUrl = (rawBaseUrl || DEFAULT_SETTINGS.baseUrl).replace(/\/+$/, '');
  const model = payload && typeof payload.model === 'string' ? payload.model.trim() : current.model;
  const language = payload && ['ar', 'fr', 'en'].includes(payload.language) ? payload.language : current.language;
  const personality = payload && typeof payload.personality === 'string' ? payload.personality : current.personality;
  const appsText = payload && typeof payload.appsText === 'string' ? payload.appsText : current.appsText;
  const startWithWindows = payload && typeof payload.startWithWindows === 'boolean' ? payload.startWithWindows : current.startWithWindows;
  const scale = payload && Number.isFinite(payload.scale) ? clampScale(payload.scale) : current.scale;
  const welcomed = payload && typeof payload.welcomed === 'boolean' ? payload.welcomed : current.welcomed;
  let vrmPath = current.vrmPath;
  if (payload && typeof payload.vrmPath === 'string') {
    const candidate = payload.vrmPath.trim();
    vrmPath = candidate && candidate.toLowerCase().endsWith('.vrm') && fs.existsSync(candidate) ? candidate : '';
  }
  const voiceEnabled = payload && typeof payload.voiceEnabled === 'boolean' ? payload.voiceEnabled : current.voiceEnabled;
  const voiceVolume = payload && Number.isFinite(payload.voiceVolume) ? Math.min(1, Math.max(0, payload.voiceVolume)) : current.voiceVolume;
  const morningGreeting = payload && typeof payload.morningGreeting === 'boolean' ? payload.morningGreeting : current.morningGreeting;
  const waterReminders = payload && typeof payload.waterReminders === 'boolean' ? payload.waterReminders : current.waterReminders;
  const breakReminders = payload && typeof payload.breakReminders === 'boolean' ? payload.breakReminders : current.breakReminders;
  const nightSleepy = payload && typeof payload.nightSleepy === 'boolean' ? payload.nightSleepy : current.nightSleepy;
  const activeCharacter = payload && typeof payload.activeCharacter === 'string' ? payload.activeCharacter : current.activeCharacter;
  const clipVolume = payload && Number.isFinite(payload.clipVolume) ? Math.min(1, Math.max(0, payload.clipVolume)) : current.clipVolume;
  const clipMuted = payload && typeof payload.clipMuted === 'boolean' ? payload.clipMuted : current.clipMuted;
  const talkLess = payload && typeof payload.talkLess === 'boolean' ? payload.talkLess : current.talkLess;
  const sitOnWindows = payload && typeof payload.sitOnWindows === 'boolean' ? payload.sitOnWindows : current.sitOnWindows;
  const mousePlayEnabled = payload && typeof payload.mousePlay === 'boolean' ? payload.mousePlay : current.mousePlay;
  const danceToMusicEnabled = payload && typeof payload.danceToMusic === 'boolean' ? payload.danceToMusic : current.danceToMusic;
  const secondCharacterEnabled = payload && typeof payload.secondCharacterEnabled === 'boolean' ? payload.secondCharacterEnabled : current.secondCharacterEnabled === true;
  const secondCharacter = payload && typeof payload.secondCharacter === 'string' && payload.secondCharacter ? payload.secondCharacter : current.secondCharacter;
  const perfMode = payload && payload.perfMode !== undefined ? normalizePerfMode(payload.perfMode) : current.perfMode;
  const memoryEnabled = payload && typeof payload.memoryEnabled === 'boolean' ? payload.memoryEnabled : current.memoryEnabled;
  const proactiveEnabled = payload && typeof payload.proactiveEnabled === 'boolean' ? payload.proactiveEnabled : current.proactiveEnabled;
  const proactiveMinutes = payload && Number.isFinite(payload.proactiveMinutes) ? Math.min(120, Math.max(5, Math.round(payload.proactiveMinutes))) : current.proactiveMinutes;
  const voiceProfiles = payload && payload.voiceProfiles && typeof payload.voiceProfiles === 'object'
    ? sanitizeVoiceProfiles(payload.voiceProfiles)
    : current.voiceProfiles;

  try {
    persistSettings({
      provider,
      baseUrl,
      model,
      language,
      personality,
      appsText,
      startWithWindows,
      scale,
      vrmPath,
      welcomed,
      voiceEnabled,
      voiceVolume,
      morningGreeting,
      waterReminders,
      breakReminders,
      nightSleepy,
      activeCharacter,
      clipVolume,
      clipMuted,
      talkLess,
      sitOnWindows,
      mousePlay: mousePlayEnabled,
      danceToMusic: danceToMusicEnabled,
      secondCharacterEnabled,
      secondCharacter,
      perfMode,
      memoryEnabled,
      proactiveEnabled,
      proactiveMinutes,
      voiceProfiles
    });
    if (payload && payload.removeKey) removeApiKey(provider);
    if (payload && typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
      saveApiKey(provider, payload.apiKey.trim());
    }
    applyLoginItem(startWithWindows);
    if (scale !== uiScale) applyWindowScale(scale);
    if (!sitOnWindows) {
      if (sitTarget) {
        detachSit();
        dropToTaskbar();
      }
    } else if (process.platform === 'win32') {
      setTimeout(prewarmSitter, 400);
    }
    if (!mousePlayEnabled && mousePlay) stopMousePlay('stop');
    if (perfMode !== current.perfMode) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(`${APP_SCHEME}://bundle/index.html?perf=${encodeURIComponent(perfMode)}`);
        }
        if (secondWindow && !secondWindow.isDestroyed()) {
          secondWindow.loadURL(`${APP_SCHEME}://bundle/index.html?perf=${encodeURIComponent(perfMode)}&secondary=1`);
        }
      }, 250);
    }
    syncSecondWindow();
    return { ok: true, hasKey: hasSavedKey(provider), keyStatus: keyStatus() };
  } catch (error) {
    return { ok: false, error: error.message || 'Could not save settings.' };
  }
});

ipcMain.handle('vrm:choose', async () => {
  const owner = welcomeWindow && !welcomeWindow.isDestroyed() ? welcomeWindow : mainWindow;
  const options = {
    title: 'Choose a VRM model',
    filters: [{ name: 'VRM model', extensions: ['vrm'] }],
    properties: ['openFile']
  };
  let result;
  try {
    result = owner && !owner.isDestroyed() ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
  } catch (error) {
    return { ok: false, error: 'Could not open the file dialog.' };
  }
  if (result.canceled || !result.filePaths.length) return { ok: false };
  const file = result.filePaths[0];
  if (!file.toLowerCase().endsWith('.vrm') || !fs.existsSync(file)) {
    return { ok: false, error: 'Please choose a .vrm file.' };
  }
  try {
    const dir = path.join(app.getPath('userData'), 'characters');
    fs.mkdirSync(dir, { recursive: true });
    const baseName = path.basename(file).replace(/[^A-Za-z0-9 _.-]/g, '_');
    const name = baseName.toLowerCase().endsWith('.vrm') ? baseName : `${baseName}.vrm`;
    fs.copyFileSync(file, path.join(dir, name));
    const settings = loadSettings();
    persistSettings({ ...settings, activeCharacter: `user:${name}`, vrmPath: '' });
    return { ok: true, path: file, name, url: `./characters/user/${encodeURIComponent(name)}` };
  } catch (error) {
    return { ok: false, error: error.message || 'Could not copy the file.' };
  }
});

function listCharacters() {
  const result = [{ id: 'default', name: 'Default' }];
  const add = (dir, prefix) => {
    try {
      if (!fs.existsSync(dir)) return;
      for (const file of fs.readdirSync(dir)) {
        if (file.toLowerCase().endsWith('.vrm')) {
          result.push({ id: `${prefix}:${file}`, name: file.replace(/\.vrm$/i, '') });
        }
      }
    } catch (error) {
      // Ignore folder errors.
    }
  };
  add(path.join(__dirname, 'assets', 'characters'), 'app');
  add(path.join(app.getPath('userData'), 'characters'), 'user');
  return result;
}

function characterUrl(id) {
  if (!id || id === 'default') return './assets/character.vrm';
  const index = id.indexOf(':');
  if (index < 0) return './assets/character.vrm';
  const prefix = id.slice(0, index);
  const file = id.slice(index + 1);
  if (!/^[A-Za-z0-9 _.-]+\.vrm$/i.test(file) || file.includes('..')) return './assets/character.vrm';
  if (prefix === 'app') return `./characters/app/${encodeURIComponent(file)}`;
  if (prefix === 'user') return `./characters/user/${encodeURIComponent(file)}`;
  return './assets/character.vrm';
}

ipcMain.handle('characters:list', () => {
  const settings = loadSettings();
  const characters = listCharacters();
  let active = settings.activeCharacter;
  let url = './assets/character.vrm';
  if (active && active !== 'default') {
    const exists = characters.some((item) => item.id === active);
    if (exists) {
      url = characterUrl(active);
    } else {
      active = 'default';
    }
  } else if (!active && settings.vrmPath && fs.existsSync(settings.vrmPath)) {
    active = 'legacy';
    url = './user-character.vrm';
  }
  let secondActive = settings.secondCharacter || 'default';
  if (secondActive !== 'default' && !characters.some((item) => item.id === secondActive)) secondActive = 'default';
  return {
    characters,
    active,
    url,
    secondEnabled: settings.secondCharacterEnabled === true,
    secondActive,
    secondUrl: characterUrl(secondActive)
  };
});

ipcMain.handle('characters:select', (event, id, role) => {
  if (!isTrustedSender(event)) return { ok: false };
  const valid = typeof id === 'string' && listCharacters().some((item) => item.id === id);
  if (!valid) return { ok: false };
  const settings = loadSettings();
  if (role === 'second') {
    persistSettings({ ...settings, secondCharacter: id });
    if (secondWindow && !secondWindow.isDestroyed()) {
      secondWindowCharacterId = id;
      try {
        secondWindow.webContents.send('load-character', characterUrl(id));
      } catch (error) {
        // Ignore.
      }
    }
    return { ok: true, url: characterUrl(id) };
  }
  persistSettings({ ...settings, activeCharacter: id, vrmPath: '' });
  return { ok: true, url: characterUrl(id) };
});

ipcMain.handle('characters:second', (event, payload) => {
  if (!isTrustedSender(event)) return { ok: false };
  const current = loadSettings();
  const enabled = payload && typeof payload.enabled === 'boolean' ? payload.enabled : current.secondCharacterEnabled === true;
  let id = payload && typeof payload.id === 'string' && payload.id ? payload.id : current.secondCharacter;
  if (!id || (id !== 'default' && !listCharacters().some((item) => item.id === id))) id = 'default';
  persistSettings({ ...current, secondCharacterEnabled: enabled, secondCharacter: id });
  syncSecondWindow();
  return {
    ok: true,
    enabled,
    active: id,
    url: characterUrl(id)
  };
});

ipcMain.handle('welcome:finish', (_event, payload) => {
  const current = loadSettings();
  const startWithWindows = payload && typeof payload.startWithWindows === 'boolean' ? payload.startWithWindows : current.startWithWindows;
  const scale = payload && Number.isFinite(payload.scale) ? clampScale(payload.scale) : current.scale;
  persistSettings({ ...current, startWithWindows, scale, welcomed: true });
  applyLoginItem(startWithWindows);
  if (scale !== uiScale) applyWindowScale(scale);
  if (welcomeWindow && !welcomeWindow.isDestroyed()) welcomeWindow.close();
  return { ok: true };
});

ipcMain.handle('chat:reset', () => {
  chatHistory = [];
  persistMemory();
  return { ok: true };
});

ipcMain.handle('memory:get', () => {
  return { enabled: loadSettings().memoryEnabled, facts: chatMemory.facts.slice() };
});

ipcMain.handle('memory:delete', (_event, fact) => {
  if (typeof fact !== 'string') return { ok: false };
  chatMemory.facts = chatMemory.facts.filter((item) => item !== fact);
  persistMemory();
  return { ok: true, facts: chatMemory.facts.slice() };
});

ipcMain.handle('memory:clear', () => {
  chatMemory.facts = [];
  chatHistory = [];
  persistMemory();
  return { ok: true, facts: [] };
});

ipcMain.handle('pc:keyword', async (event, text) => {
  if (!isTrustedSender(event)) return { handled: false };
  const action = parseKeywordCommand(text);
  if (!action) return { handled: false };
  await runAction(action);
  return { handled: true };
});

ipcMain.handle('pc:request', async (event, rawAction) => {
  if (!isTrustedSender(event)) return { ok: false };
  const validated = validateAction(rawAction);
  if (!validated) return { ok: false };
  await runAction(validated);
  return { ok: true };
});

ipcMain.handle('pc:confirm-respond', async (event, id, ok) => {
  if (!isTrustedSender(event)) return { ok: false };
  const action = pendingConfirms.get(id);
  pendingConfirms.delete(id);
  if (!action) return { ok: false };
  if (ok) await executeAction(action);
  else send('pc:message', 'Cancelled.');
  return { ok: true };
});

ipcMain.handle('chat:send', async (event, text) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.' };
  const message = typeof text === 'string' ? text.trim() : '';
  if (!message) return { ok: false, error: 'Empty message.' };
  if (chatBusy) return { ok: false, error: 'A reply is still in progress.' };

  const settings = loadSettings();
  if (!settings.baseUrl) return { ok: false, error: 'Set the Base URL in Settings.' };
  if (!settings.model) return { ok: false, error: 'Set the Model name in Settings.' };

  const apiKey = readApiKey(settings.provider);
  const needsKey = ['chatgpt', 'claude', 'gemini'].includes(settings.provider);
  if (needsKey && !apiKey) {
    return { ok: false, error: `Add an API key in Settings for ${PROVIDER_LABELS[settings.provider]}.` };
  }

  const endpoint = buildEndpoint(settings.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    if (settings.provider === 'claude' || /anthropic/i.test(settings.baseUrl)) {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    }
    if (settings.provider === 'gemini' || /googleapis\.com/i.test(settings.baseUrl)) {
      headers['x-goog-api-key'] = apiKey;
    }
  }

  writeLog(`chat request provider=${settings.provider} model=${settings.model} url=${endpoint}`);

  let systemPrompt = buildSystemPrompt(settings);
  if (settings.memoryEnabled) systemPrompt += memoryStore.memoryPrompt(chatMemory);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...chatHistory.slice(-16),
    { role: 'user', content: message }
  ];

  chatBusy = true;
  chatStopRequested = false;
  let full = '';
  const controller = new AbortController();
  chatAbort = controller;
  let idleTimer = null;
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => controller.abort(), CHAT_IDLE_TIMEOUT_MS);
  };
  armIdle();
  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: settings.model, messages, stream: true }),
        signal: controller.signal
      });
    } catch (error) {
      if (chatStopRequested) return { ok: true, stopped: true, text: '' };
      if (controller.signal.aborted) {
        return { ok: false, error: 'The reply timed out after 30 seconds. Please try again.' };
      }
      return {
        ok: false,
        error: `Could not connect to ${settings.baseUrl}. Make sure the local server is running (Ollama or LM Studio). (${error && error.message ? error.message : 'network error'})`
      };
    }
    armIdle();

    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 400);
      } catch (error) {
        detail = '';
      }
      writeLog(`chat error status=${response.status} body=${detail.slice(0, 300)}`);
      let serverMessage = detail;
      try {
        const parsed = JSON.parse(detail);
        serverMessage = (parsed && parsed.error && (parsed.error.message || parsed.error.status || parsed.error)) || parsed.message || detail;
        if (typeof serverMessage !== 'string') serverMessage = JSON.stringify(serverMessage);
      } catch (error) {
        // Keep the raw text.
      }
      serverMessage = String(serverMessage || '').slice(0, 180).replace(/\s+/g, ' ').trim();
      const lowerDetail = detail.toLowerCase();
      const providerLabel = PROVIDER_LABELS[settings.provider] || 'AI';
      const isLocalProvider = ['ollama', 'lmstudio', 'custom'].includes(settings.provider);
      const noCredit = !isLocalProvider && (response.status === 402 || lowerDetail.includes('quota') || lowerDetail.includes('credit') || lowerDetail.includes('billing') || lowerDetail.includes('insufficient') || lowerDetail.includes('balance') || lowerDetail.includes('exceeded'));
      if (noCredit) {
        return { ok: false, error: `No credit or quota left on your ${providerLabel} account (HTTP ${response.status}). ${serverMessage}`.trim() };
      }
      if (response.status === 401 || response.status === 403) {
        return { ok: false, error: `The API key was rejected (HTTP ${response.status}). ${serverMessage} Check the ${providerLabel} key in Settings.`.trim() };
      }
      if (response.status === 429) {
        if (isLocalProvider) {
          return { ok: false, error: `The ${providerLabel} server is busy (HTTP 429). Wait a moment and try again. ${serverMessage}`.trim() };
        }
        return { ok: false, error: `The ${providerLabel} server is busy or rate limited (HTTP 429). ${serverMessage}`.trim() };
      }
      if (response.status === 404) {
        return { ok: false, error: `Not found (HTTP 404). Check the Base URL and Model name. ${serverMessage}`.trim() };
      }
      return {
        ok: false,
        error: `AI server error (HTTP ${response.status}). ${serverMessage}`.trim()
      };
    }

    full = '';
    let streamed = false;
    let holding = false;
    let decided = false;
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
        armIdle();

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
              if (!decided) {
                const start = full.trimStart();
                if (start.length > 0) {
                  decided = true;
                  holding = start.startsWith('{') || start.startsWith('`');
                }
              }
              if (decided && !holding) {
                send('chat:chunk', piece);
                streamed = true;
              }
            }
          } catch (error) {
            // Ignore malformed stream lines.
          }
        }
      }

      if (buffer.trim().startsWith('data:')) {
        const tailData = buffer.trim().slice(5).trim();
        if (tailData && tailData !== '[DONE]') {
          try {
            const json = JSON.parse(tailData);
            const choice = json.choices && json.choices[0];
            const delta = choice && (choice.delta || choice.message);
            const piece = delta && typeof delta.content === 'string' ? delta.content : '';
            if (piece) {
              full += piece;
              if (!decided) {
                const start = full.trimStart();
                if (start.length > 0) {
                  decided = true;
                  holding = start.startsWith('{') || start.startsWith('`');
                }
              }
              if (decided && !holding) {
                send('chat:chunk', piece);
                streamed = true;
              }
            }
          } catch (error) {
            // Ignore malformed trailing line.
          }
        }
      }
    } else {
      try {
        const json = await response.json();
        full = extractMessageText(json);
      } catch (error) {
        full = '';
      }
    }

    writeLog(`chat stream done textLength=${full.length} contentType=${contentType}`);

    if (!full) {
      try {
        const retry = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model: settings.model, messages, stream: false }),
          signal: controller.signal
        });
        if (retry.ok) {
          const retryJson = await retry.json();
          const retryText = extractMessageText(retryJson);
          writeLog(`chat retry ok length=${retryText.length}`);
          if (retryText) {
            full = retryText;
            send('chat:chunk', full);
            streamed = true;
          }
        } else {
          let retryBody = '';
          try {
            retryBody = (await retry.text()).slice(0, 300);
          } catch (error) {
            retryBody = '';
          }
          writeLog(`chat retry status=${retry.status} body=${retryBody}`);
        }
      } catch (retryError) {
        writeLog(`chat retry failed ${retryError && retryError.message ? retryError.message : retryError}`);
      }
    }

    if (!full) return { ok: false, error: 'The AI server returned an empty reply. Check the Model name and the provider key.' };

    const trimmed = full.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('`')) {
      const candidate = parseAiJson(full);
      if (candidate && validateAction(candidate)) {
        chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: full });
        if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);
        rememberFromTurn(message);
        return { ok: true, action: candidate };
      }
    }

    if (!streamed) send('chat:chunk', full);

    chatHistory.push({ role: 'user', content: message }, { role: 'assistant', content: full });
    if (chatHistory.length > 20) chatHistory = chatHistory.slice(-20);
    rememberFromTurn(message);
    return { ok: true, text: full };
  } catch (error) {
    if (chatStopRequested) return { ok: true, stopped: true, text: full };
    if (controller.signal.aborted) {
      return { ok: false, error: 'The reply timed out after 30 seconds. Please try again.' };
    }
    return { ok: false, error: `The reply was interrupted: ${error && error.message ? error.message : 'network error'}` };
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    chatAbort = null;
    chatStopRequested = false;
    chatBusy = false;
  }
});

ipcMain.on('chat:stop', () => {
  if (!chatBusy || !chatAbort) return;
  chatStopRequested = true;
  try {
    chatAbort.abort();
  } catch (error) {
    // Ignore abort errors.
  }
});

ipcMain.on('set-ignore', (event, ignore) => {
  const win = windowFromSender(event);
  if (!win || win.isDestroyed()) return;
  let value = Boolean(ignore);
  if (mousePlay && win === mainWindow) value = true;
  if (win === mainWindow) {
    if (value === mouseIgnored) return;
    mouseIgnored = value;
  }
  try {
    win.setIgnoreMouseEvents(value, { forward: true });
  } catch (error) {
    // Ignore.
  }
});

ipcMain.on('drag:start', (event) => startDrag(windowFromSender(event)));
ipcMain.on('drag:end', () => stopDrag());

ipcMain.on('speak:claim', (event) => {
  let granted = false;
  try {
    const win = windowFromSender(event);
    granted = Boolean(win) && isTrustedSender(event) && claimSpeaker(win);
  } catch (error) {
    granted = false;
  }
  event.returnValue = granted;
});

ipcMain.on('speak:release', (event) => {
  try {
    releaseSpeaker(windowFromSender(event));
  } catch (error) {
    // Ignore.
  }
});

ipcMain.handle('system:usage', () => {
  try {
    const metrics = app.getAppMetrics();
    let cpu = 0;
    let memoryKB = 0;
    for (const item of metrics) {
      const percent = item && item.cpu && Number.isFinite(item.cpu.percentCPUUsage) ? item.cpu.percentCPUUsage : 0;
      const memory = item && item.memory && Number.isFinite(item.memory.workingSetSize) ? item.memory.workingSetSize : 0;
      cpu += Math.max(0, percent);
      memoryKB += Math.max(0, memory);
    }
    return {
      ok: true,
      cpu: Math.round(cpu * 10) / 10,
      memoryMB: Math.round(memoryKB / 1024),
      processes: metrics.length
    };
  } catch (error) {
    return { ok: false, cpu: 0, memoryMB: 0, processes: 0 };
  }
});

ipcMain.handle('mouse-play:start', (event) => {
  if (!isTrustedSender(event)) return { ok: false };
  if (windowFromSender(event) !== mainWindow) return { ok: false, reason: 'busy' };
  return startMousePlay();
});

ipcMain.handle('alarms:list', (event) => {
  if (!isTrustedSender(event)) return { ok: false, alarms: [] };
  return { ok: true, alarms: publicAlarms(), ringing: currentAlarmRing ? { ...currentAlarmRing } : null };
});

ipcMain.handle('alarms:add', (event, payload) => {
  if (!isTrustedSender(event)) return { ok: false, error: 'Untrusted sender.', alarms: publicAlarms() };
  const result = alarmStore.addAlarm(alarms, payload || {}, Date.now());
  if (!result.ok) return { ok: false, error: result.error, alarms: publicAlarms() };
  persistAlarms();
  return { ok: true, alarms: publicAlarms() };
});

ipcMain.handle('alarms:delete', (event, id) => {
  if (!isTrustedSender(event)) return { ok: false, alarms: publicAlarms() };
  if (typeof id !== 'string' || !alarmStore.removeAlarm(alarms, id)) return { ok: false, alarms: publicAlarms() };
  persistAlarms();
  return { ok: true, alarms: publicAlarms() };
});

ipcMain.handle('alarm:stop', (event, id) => {
  if (!isTrustedSender(event)) return { ok: false };
  endAlarmRing(typeof id === 'string' ? id : '', false);
  return { ok: true };
});

ipcMain.handle('alarm:snooze', (event, id) => {
  if (!isTrustedSender(event)) return { ok: false };
  const alarmId = typeof id === 'string' ? id : '';
  const alarm = alarmStore.findAlarm(alarms, alarmId);
  if (alarm) {
    alarmStore.snoozeAlarm(alarm, Date.now());
    persistAlarms();
  }
  endAlarmRing(alarmId, true);
  return { ok: true };
});

ipcMain.on('window:hide', (event) => {
  if (windowFromSender(event) !== mainWindow) return;
  if (mousePlay) stopMousePlay('stop');
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
});

ipcMain.on('app:quit', () => quitWithBye());

let walkTimer = null;

function walkWindow(win, payload) {
  if (!win || win.isDestroyed() || !payload) return;
  const isPrimary = win === mainWindow;
  if (isPrimary) {
    if (walkTimer) {
      clearInterval(walkTimer);
      walkTimer = null;
    }
  } else if (secondWalkTimer) {
    clearInterval(secondWalkTimer);
    secondWalkTimer = null;
  }
  const dx = Number(payload.dx) || 0;
  const duration = Math.max(800, Math.min(12000, Number(payload.duration) || 3000));
  const startBounds = win.getBounds();
  const display = screen.getDisplayMatching(startBounds);
  const area = display.workArea;
  const sitRange = isPrimary && sitTarget ? sitMath.walkRange(startBounds, viewSize(uiScale).width, sitTarget.rect) : null;
  const minX = sitRange ? sitRange.minX : area.x;
  const maxX = sitRange ? sitRange.maxX : area.x + area.width - startBounds.width;
  const targetX = Math.max(minX, Math.min(maxX, Math.round(startBounds.x + dx)));
  if (targetX === startBounds.x) {
    try {
      win.webContents.send('alive:walk-done');
    } catch (error) {
      // Ignore.
    }
    return;
  }
  const startTime = Date.now();
  const timer = setInterval(() => {
    if (!win || win.isDestroyed()) {
      clearInterval(timer);
      if (isPrimary) walkTimer = null;
      else secondWalkTimer = null;
      return;
    }
    const progress = Math.min(1, (Date.now() - startTime) / duration);
    const x = Math.round(startBounds.x + (targetX - startBounds.x) * progress);
    const bounds = win.getBounds();
    win.setBounds({ x, y: bounds.y, width: bounds.width, height: bounds.height });
    if (progress >= 1) {
      clearInterval(timer);
      if (isPrimary) walkTimer = null;
      else secondWalkTimer = null;
      try {
        win.webContents.send('alive:walk-done');
      } catch (error) {
        // Ignore.
      }
    }
  }, 16);
  if (isPrimary) walkTimer = timer;
  else secondWalkTimer = timer;
}

ipcMain.on('alive:walk', (event, payload) => {
  walkWindow(windowFromSender(event), payload);
});

let dropTimer = null;

ipcMain.on('window:drop', (event) => {
  const win = windowFromSender(event);
  if (win === secondWindow) dropSecondToTaskbar();
  else handleWindowDrop();
});

ipcMain.handle('animations:list', () => {
  try {
    return vrmaStore.listAnimations(path.join(__dirname, 'assets', 'animations'));
  } catch (error) {
    return [];
  }
});

ipcMain.handle('voices:list', () => {
  try {
    const folder = path.join(__dirname, 'assets', 'voices');
    if (!fs.existsSync(folder)) return { clips: [] };
    const names = fs.readdirSync(folder);
    const media = names.filter((name) => /\.(wav|mp3|ogg|m4a)$/i.test(name)).sort();
    let manifest = {};
    const mergeManifest = (parsed) => {
      if (!parsed) return;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const key = item.file || item.name || item.audio || item.id;
          const text = item.text || item.line || item.subtitle || item.caption;
          if (typeof key === 'string' && typeof text === 'string') manifest[key] = text;
        }
        return;
      }
      if (typeof parsed === 'object') {
        for (const key of Object.keys(parsed)) {
          const value = parsed[key];
          if (typeof value === 'string') manifest[key] = value;
          else if (value && typeof value === 'object' && typeof value.text === 'string') manifest[key] = value.text;
        }
      }
    };
    for (const name of names) {
      if (!/(^|_)(index|manifest).*\.json$/i.test(name)) continue;
      try {
        mergeManifest(JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')));
      } catch (error) {
        // Ignore broken index files.
      }
    }
    for (const name of names) {
      if (!/(lines|subtitles).*\.txt$/i.test(name)) continue;
      try {
        for (const rawLine of fs.readFileSync(path.join(folder, name), 'utf8').split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line) continue;
          const sep = line.indexOf('|');
          if (sep > 0) {
            const key = line.slice(0, sep).trim();
            const text = line.slice(sep + 1).trim();
            manifest[key] = text;
            manifest[key.replace(/\.(wav|mp3|ogg|m4a)$/i, '')] = text;
          }
        }
      } catch (error) {
        // Ignore optional subtitle files.
      }
    }
    const clips = media.map((file) => {
      const base = file.replace(/\.(wav|mp3|ogg|m4a)$/i, '');
      const stripped = base.replace(/__(voices\d*|v\d+)$/i, '');
      const ext = file.slice(base.length);
      const text = manifest[file] || manifest[base] || manifest[stripped] || manifest[`${stripped}${ext}`] || '';
      return { file, text: typeof text === 'string' ? text : '' };
    });
    return { clips };
  } catch (error) {
    return { clips: [] };
  }
});

let quittingWithBye = false;

function quitWithBye() {
  if (quittingWithBye) return;
  quittingWithBye = true;
  send('play-clip', { group: 'bye' });
  setTimeout(() => app.quit(), 1300);
}

let cursorTimer = null;
let lastCursorSentByWindow = new Map();

let dailyTimer = null;
let lastGreetingDate = '';
let lastFoodDate = '';
let lastWaterAt = Date.now();
let lastBreakAt = Date.now();

function startDailyWatch() {
  if (dailyTimer) return;
  const check = () => {
    try {
      const settings = loadSettings();
      const now = new Date();
      const dateKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      const hour = now.getHours();
      if (settings.morningGreeting && hour >= 5 && hour < 12 && lastGreetingDate !== dateKey) {
        lastGreetingDate = dateKey;
        send('daily:message', { kind: 'morning' });
      }
      const idle = powerMonitor.getSystemIdleTime();
      if (idle < 300) {
        const current = Date.now();
        if (settings.waterReminders && current - lastWaterAt >= 60 * 60 * 1000) {
          lastWaterAt = current;
          send('daily:message', { kind: 'water' });
        }
        if (settings.breakReminders && current - lastBreakAt >= 45 * 60 * 1000) {
          lastBreakAt = current;
          send('daily:message', { kind: 'break' });
        }
        if (settings.waterReminders && hour >= 12 && hour < 14 && lastFoodDate !== dateKey) {
          lastFoodDate = dateKey;
          send('daily:message', { kind: 'food' });
        }
        if (settings.proactiveEnabled && current - proactiveSentAt >= settings.proactiveMinutes * 60 * 1000) {
          proactiveSentAt = current;
          send('proactive', {});
        }
      }
    } catch (error) {
      // Ignore daily check errors.
    }
  };
  dailyTimer = setInterval(check, 60000);
  setTimeout(check, 6000);
}

function startCursorWatch() {
  if (cursorTimer) return;
  cursorTimer = setInterval(() => {
    try {
      const cursor = screen.getCursorScreenPoint();
      for (const win of appWindows()) {
        if (win.isVisible()) sendPointerToWindow(win, cursor);
      }
    } catch (error) {
      // Ignore cursor errors.
    }
  }, 200);
}

ipcMain.on('chat:window', (_event, open) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  chatPanelOpen = Boolean(open);

  const bounds = mainWindow.getBounds();
  const rightEdge = bounds.x + bounds.width;
  const bottomEdge = bounds.y + bounds.height;
  const size = viewSize(uiScale);
  const width = size.width + (chatPanelOpen ? PANEL_WIDTH : 0);
  const height = size.height;
  if (sitTarget) {
    const overlap = sitMath.edgeOverlap(height);
    const next = sitMath.sitBounds({ x: Math.round(rightEdge - width), y: Math.round(bottomEdge - height), width, height }, size.width, sitTarget.rect, undefined, overlap);
    if (next) {
      mainWindow.setBounds(next);
      return;
    }
  }
  const display = screen.getDisplayMatching(bounds);
  const area = display.workArea;

  let x = rightEdge - width;
  let y = bottomEdge - height;
  if (x < area.x) x = area.x;
  if (y < area.y) y = area.y;
  if (x + width > area.x + area.width) x = area.x + area.width - width;
  if (y + height > area.y + area.height) y = area.y + area.height - height;

  mainWindow.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
});

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    app.setAppUserModelId('com.desktopcompanion.app');
    registerAppProtocol();
    setupAutoUpdater();
    chatMemory = memoryStore.loadMemory(memoryFile());
    chatHistory = Array.isArray(chatMemory.history) ? chatMemory.history.slice(-16) : [];
    loadAlarmsFromDisk();

    const startupSettings = loadSettings();
    uiScale = startupSettings.scale;
    applyLoginItem(startupSettings.startWithWindows);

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
    setTimeout(syncSecondWindow, 900);
    setTimeout(startIdleWatch, 4000);
    setTimeout(startCpuWatch, 5000);
    setTimeout(startFullscreenWatch, 22000);
    setTimeout(startCursorWatch, 3000);
    setTimeout(startDailyWatch, 8000);
    setTimeout(startAlarmWatch, 3000);
    setTimeout(prewarmSitter, SIT_PREWARM_DELAY);
    setTimeout(() => checkForUpdates(false), 12000);
    screen.on('display-metrics-changed', () => {
      if (sitTarget) {
        detachSit();
        dropToTaskbar();
      }
    });
    screen.on('display-removed', () => {
      if (sitTarget) {
        detachSit();
        dropToTaskbar();
      }
    });

    if (!startupSettings.welcomed) {
      createWelcomeWindow();
    }

    powerMonitor.on('lock-screen', () => {
      broadcast('paused', true);
      broadcast('fullscreen', true);
    });
    powerMonitor.on('unlock-screen', () => {
      broadcast('paused', false);
      broadcast('fullscreen', fullscreenActive);
    });
    powerMonitor.on('suspend', () => {
      broadcast('paused', true);
      broadcast('fullscreen', true);
    });
    powerMonitor.on('resume', () => {
      broadcast('paused', false);
      broadcast('fullscreen', fullscreenActive);
    });
  });

  app.on('before-quit', () => {
    stopDrag();
    stopMousePlay('stop');
    sitTarget = null;
    if (sitter) sitter.stop();
    if (speakerTimer) clearTimeout(speakerTimer);
    for (const handle of activeTimers) clearTimeout(handle);
    activeTimers.clear();
    if (fullscreenTimer) clearInterval(fullscreenTimer);
    if (cursorTimer) clearInterval(cursorTimer);
    if (walkTimer) clearInterval(walkTimer);
    if (secondWalkTimer) clearInterval(secondWalkTimer);
    if (secondDropTimer) clearInterval(secondDropTimer);
    if (dropTimer) clearInterval(dropTimer);
    if (dailyTimer) clearInterval(dailyTimer);
    if (alarmTimer) clearInterval(alarmTimer);
  });
  app.on('window-all-closed', () => app.quit());
}
