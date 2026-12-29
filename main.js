const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, protocol, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_SCHEME = 'app';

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

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Desktop Companion');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Exit',
        click: () => app.quit()
      }
    ])
  );
}

function sendPaused(paused) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('paused', paused);
  }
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
    createWindow();
    createTray();

    powerMonitor.on('lock-screen', () => sendPaused(true));
    powerMonitor.on('unlock-screen', () => sendPaused(false));
    powerMonitor.on('suspend', () => sendPaused(true));
    powerMonitor.on('resume', () => sendPaused(false));
  });

  app.on('before-quit', () => stopDrag());
  app.on('window-all-closed', () => app.quit());
}
