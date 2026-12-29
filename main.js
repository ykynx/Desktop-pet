const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, protocol, screen, session, desktopCapturer } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_SCHEME = 'app';
const IDLE_SECONDS = 120;
const CPU_HIGH = 0.8;
const CPU_LOW = 0.7;
const CPU_SAMPLES = 3;
const POLL_MS = 2000;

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
  const width = 420;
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
