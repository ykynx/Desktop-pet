const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'app-screenshots');
const preloadPath = path.join(__dirname, 'screens-preload.js');
const BACKDROP = 'html, body { background: #202534 !important; }';

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.vrm': 'model/gltf-binary',
  '.vrma': 'model/gltf-binary'
};

app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((request, response) => {
      try {
        const url = new URL(request.url, 'http://127.0.0.1');
        let pathname = decodeURIComponent(url.pathname);
        if (pathname === '/') pathname = '/index.html';
        const filePath = path.resolve(root, `.${pathname}`);
        if (filePath !== root && !filePath.startsWith(root + path.sep)) {
          response.writeHead(403);
          response.end('Forbidden');
          return;
        }
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
          response.writeHead(404);
          response.end('Not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        response.writeHead(200, {
          'content-type': MIME_TYPES[ext] || 'application/octet-stream',
          'cache-control': 'no-store'
        });
        fs.createReadStream(filePath).pipe(response);
      } catch (error) {
        response.writeHead(500);
        response.end('Server error');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await check();
    if (value) return value;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

function analyzeImage(image) {
  if (!image || image.isEmpty()) return { ok: false, empty: true, width: 0, height: 0, stddev: 0, colors: 0 };
  const size = image.getSize();
  const bitmap = image.toBitmap();
  if (!bitmap || bitmap.length < 16) return { ok: false, empty: true, width: size.width, height: size.height, stddev: 0, colors: 0 };
  const step = Math.max(4, Math.floor(bitmap.length / 40000 / 4) * 4);
  let count = 0;
  let sum = 0;
  let sumSq = 0;
  const colors = new Set();
  for (let i = 0; i + 3 < bitmap.length; i += step) {
    const b = bitmap[i];
    const g = bitmap[i + 1];
    const r = bitmap[i + 2];
    const lum = 0.114 * b + 0.587 * g + 0.299 * r;
    sum += lum;
    sumSq += lum * lum;
    count++;
    if (colors.size < 4000) colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }
  const mean = count ? sum / count : 0;
  const variance = count ? Math.max(0, sumSq / count - mean * mean) : 0;
  return {
    ok: true,
    empty: false,
    width: size.width,
    height: size.height,
    stddev: Math.round(Math.sqrt(variance) * 100) / 100,
    colors: colors.size,
    bytes: bitmap.length
  };
}

async function run() {
  const lines = [];
  let failed = false;
  const check = (name, ok, detail) => {
    const line = `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`;
    lines.push(line);
    console.log(line);
    if (!ok) failed = true;
  };

  fs.mkdirSync(outDir, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  let win = null;
  let secondWin = null;

  ipcMain.on('screen-chat', (event, open) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (!senderWin || senderWin.isDestroyed()) return;
    const [currentWidth, currentHeight] = senderWin.getSize();
    const targetWidth = open ? 760 : 420;
    if (currentWidth !== targetWidth) senderWin.setSize(targetWidth, currentHeight);
  });

  const setBackdrop = (targetWin) => targetWin.webContents.insertCSS(BACKDROP).catch(() => {});

  const shot = async (targetWin, name, expected) => {
    const image = await targetWin.webContents.capturePage();
    const file = path.join(outDir, `${name}.png`);
    if (!image.isEmpty()) fs.writeFileSync(file, image.toPNG());
    const stats = analyzeImage(image);
    const sizeOk = stats.width >= 400 && stats.height >= 600;
    const contentOk = !stats.empty && stats.stddev >= 2.5 && stats.colors >= 8;
    const ok = sizeOk && contentOk && (!expected || expected(stats));
    check(
      `Screenshot ${name}.png is rendered`,
      ok,
      `${stats.width}x${stats.height}, stddev ${stats.stddev}, ${stats.colors} colours${stats.empty ? ', EMPTY' : ''}`
    );
    return stats;
  };

  try {
    win = new BrowserWindow({
      width: 420,
      height: 640,
      x: 20,
      y: 20,
      show: true,
      frame: false,
      skipTaskbar: true,
      backgroundColor: '#202534',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });
    await win.loadURL(`${baseUrl}/index.html?perf=balanced`);
    await waitFor(
      () => win.webContents.executeJavaScript('Boolean(window.__companionTestApi) && window.__companionTestApi().loaded'),
      60000,
      'character load'
    );
    await setBackdrop(win);
    await sleep(800);

    const api = () => win.webContents.executeJavaScript('window.__companionTestApi()');
    const dispatch = (name, init) =>
      win.webContents.executeJavaScript(
        `window.dispatchEvent(new MouseEvent(${JSON.stringify(name)}, ${JSON.stringify({ bubbles: true, cancelable: true, button: 0, ...init })})); true`
      );
    const moveTo = async (x, y) => {
      await dispatch('mousemove', { clientX: x, clientY: y });
      await sleep(140);
    };
    const clickAt = async (x, y) => {
      await moveTo(x, y);
      await dispatch('mousedown', { clientX: x, clientY: y, screenX: x, screenY: y });
      await sleep(40);
      await dispatch('mouseup', { clientX: x, clientY: y, screenX: x, screenY: y });
      await sleep(450);
    };
    const bodyPoint = async () => {
      const r = (await api()).rect;
      for (const frac of [0.55, 0.45, 0.62, 0.35]) {
        const point = { x: r.left + r.width * 0.5, y: r.top + r.height * frac };
        await moveTo(point.x, point.y);
        if ((await api()).zone === 'body') return point;
      }
      return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.55 };
    };

    // 1. Idle character view
    const initial = await api();
    const messageHidden = await win.webContents.executeJavaScript('document.getElementById("message").style.display === "none"');
    check('character loads without an error overlay', initial.loaded === true && messageHidden === true, `loaded=${initial.loaded}`);
    await shot(win, 'app-idle', (stats) => stats.colors > 20);

    // 1b. Poses: floor sit, window-edge sit and sleep stay whole inside the window
    const exec = (code) => win.webContents.executeJavaScript(code);
    const standingState = await api();
    const posePoints = (state) =>
      ['head', 'hips', 'leftHand', 'rightHand', 'leftKnee', 'rightKnee', 'leftFoot', 'rightFoot']
        .map((key) => state.points[key])
        .filter(Boolean);
    const insideWindow = (state) => {
      const r = state.rect;
      const pts = posePoints(state);
      if (pts.length < 6) return false;
      return pts.every((pt) => pt.x >= r.left && pt.x <= r.left + r.width && pt.y >= r.top && pt.y <= r.top + r.height);
    };
    const waitWeights = async (condition, timeoutMs, label) => {
      await waitFor(() => exec(`(() => { const s = window.__companionTestApi(); return ${condition}; })()`), timeoutMs, label);
      return api();
    };

    await exec('window.__companionTestControl.forceFloorSit(6); true');
    const floorSit = await waitWeights('s.floorSitWeight > 0.85 && s.windowSitWeight < 0.05 && s.sleepWeight < 0.05', 4000, 'floor sit pose');
    const floorRect = floorSit.rect;
    const floorKneeOffset = floorSit.points.leftKnee ? floorSit.points.leftKnee.x - floorSit.points.hips.x : 0;
    const floorKneeOffsetRight = floorSit.points.rightKnee ? floorSit.points.rightKnee.x - floorSit.points.hips.x : 0;
    check(
      'floor sit sits on the ground with legs folded to one side',
      floorSit.floorSitWeight > 0.85 &&
        insideWindow(floorSit) &&
        floorSit.points.hips.y > floorRect.top + floorRect.height * 0.8 &&
        floorSit.points.head.y < floorSit.points.hips.y - floorRect.height * 0.2 &&
        floorKneeOffset > floorRect.width * 0.1 &&
        floorKneeOffsetRight > floorRect.width * 0.1,
      `hipsY=${Math.round(floorSit.points.hips.y)} kneeDx=${Math.round(floorKneeOffset)}/${Math.round(floorKneeOffsetRight)}`
    );
    await shot(win, 'app-sit');
    await exec('window.__companionTestControl.forceFloorSit(0); true');
    await waitWeights('s.floorSitWeight < 0.08', 4000, 'floor sit settle');

    await exec('window.__companionTestControl.setWindowSit({ sitting: true, edgeFraction: 0.36 }); true');
    const edgeSit = await waitWeights('s.windowSitWeight > 0.85', 4000, 'window sit pose');
    const edgeRect = edgeSit.rect;
    const edgeLineY = edgeRect.top + (1 - edgeSit.windowSitEdgeFraction) * edgeRect.height;
    const edgeFeetInside =
      Boolean(edgeSit.points.leftFoot) &&
      Boolean(edgeSit.points.rightFoot) &&
      edgeSit.points.leftFoot.y > edgeSit.points.hips.y + edgeRect.height * 0.2 &&
      edgeSit.points.rightFoot.y > edgeSit.points.hips.y + edgeRect.height * 0.2 &&
      edgeSit.points.leftFoot.y <= edgeRect.top + edgeRect.height - 2 &&
      edgeSit.points.rightFoot.y <= edgeRect.top + edgeRect.height - 2;
    check(
      'window sit rests on the edge with legs dangling inside the window',
      edgeSit.windowSitWeight > 0.85 &&
        insideWindow(edgeSit) &&
        Math.abs(edgeSit.points.hips.y - edgeLineY) < edgeRect.height * 0.06 &&
        edgeFeetInside &&
        edgeSit.points.head.y < edgeSit.points.hips.y - edgeRect.height * 0.2,
      `hipsY=${Math.round(edgeSit.points.hips.y)} edgeY=${Math.round(edgeLineY)} footY=${edgeSit.points.leftFoot ? Math.round(edgeSit.points.leftFoot.y) : 'none'}`
    );
    await shot(win, 'app-window-sit');
    await exec('window.__companionTestControl.setWindowSit({ sitting: false, edgeFraction: 0.36 }); true');
    await waitWeights('s.windowSitWeight < 0.08', 4000, 'window sit settle');

    await exec('window.__companionTestControl.forceSleep(6); true');
    const sleepState = await waitWeights('s.sleepWeight > 0.85 && s.zzzVisible === true', 5000, 'sleep pose');
    const sleepRect = sleepState.rect;
    const zzzBox = await exec(
      '(() => { const el = document.getElementById("zzz"); if (!el) return null; const r = el.getBoundingClientRect(); return { hidden: el.classList.contains("hidden"), left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: window.innerWidth, height: window.innerHeight }; })()'
    );
    const zzzInside = Boolean(zzzBox) && !zzzBox.hidden && zzzBox.left >= 0 && zzzBox.top >= 0 && zzzBox.right <= zzzBox.width && zzzBox.bottom <= zzzBox.height;
    const tiltDelta = Math.abs(sleepState.headRoll - standingState.headRoll);
    const sleepKneeOffset = sleepState.points.leftKnee ? Math.abs(sleepState.points.leftKnee.x - sleepState.points.hips.x) : 999;
    check(
      'sleep has a tilted head, relaxed body, Zzz and stays inside the window',
      sleepState.sleepWeight > 0.85 &&
        sleepState.zzzVisible === true &&
        zzzInside &&
        insideWindow(sleepState) &&
        sleepState.points.hips.y > sleepRect.top + sleepRect.height * 0.8 &&
        tiltDelta > 0.2 &&
        sleepKneeOffset < sleepRect.width * 0.14,
      `tilt=${tiltDelta.toFixed(2)} zzz=${zzzInside} kneeDx=${Math.round(sleepKneeOffset)}`
    );
    await shot(win, 'app-sleep');
    await exec('window.__companionTestControl.wake(); window.__companionTestControl.forceSleep(0); true');
    await waitWeights('s.sleepWeight < 0.08 && s.floorSitWeight < 0.08 && s.windowSitWeight < 0.08', 5000, 'wake up');

    // 2. Chat panel via a single click on her
    const body = await bodyPoint();
    await clickAt(body.x, body.y);
    await waitFor(
      () => win.webContents.executeJavaScript('!document.getElementById("panel").classList.contains("hidden") && document.getElementById("settingsView").classList.contains("hidden")'),
      5000,
      'chat panel'
    );
    await sleep(300);
    const chatOpen = await win.webContents.executeJavaScript('!document.getElementById("chatView").classList.contains("hidden") && Boolean(document.getElementById("chatInput"))');
    check('single click opens the chat panel', chatOpen === true);
    await shot(win, 'app-chat');

    // 3. Settings and CPU/RAM usage report
    await win.webContents.executeJavaScript('document.getElementById("openSettings").click(); true');
    await waitFor(() => win.webContents.executeJavaScript('!document.getElementById("settingsView").classList.contains("hidden")'), 5000, 'settings view');
    await sleep(500);
    const settingsState = await win.webContents.executeJavaScript(
      '({ provider: document.getElementById("provider").value, usage: document.getElementById("usageStatus").textContent, scale: document.getElementById("scaleSlider").value })'
    );
    check('settings view shows provider and usage', settingsState.provider === 'ollama' && /CPU:\s*3\.5%/.test(settingsState.usage) && /RAM:\s*312 MB/.test(settingsState.usage), `usage="${settingsState.usage}"`);
    await shot(win, 'app-settings');
    await win.webContents.executeJavaScript('document.getElementById("usageStatus").scrollIntoView({ block: "center" }); true');
    await sleep(250);
    const usageVisible = await win.webContents.executeJavaScript(
      '(() => { const r = document.getElementById("usageStatus").getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0; })()'
    );
    check('CPU and RAM line is visible in the settings view', usageVisible === true);
    await shot(win, 'app-settings-usage');

    await win.webContents.executeJavaScript('document.getElementById("settingsBack").click(); true');
    await sleep(200);

    // 4. Characters panel with second character controls
    await win.webContents.executeJavaScript('document.querySelector("#buttonMenu [data-action=\\"characters\\"]").click(); true');
    await waitFor(() => win.webContents.executeJavaScript('!document.getElementById("charactersView").classList.contains("hidden")'), 5000, 'characters view');
    await sleep(400);
    const charsState = await win.webContents.executeJavaScript(
      '({ primary: document.getElementById("charactersList").querySelectorAll("button").length, secondary: document.getElementById("secondCharactersList").querySelectorAll("button").length, secondCheckbox: Boolean(document.getElementById("secondCharacterEnabled")), secondChecked: document.getElementById("secondCharacterEnabled").checked })'
    );
    check(
      'characters panel lists characters and the second character option',
      charsState.primary === 3 && charsState.secondary === 3 && charsState.secondCheckbox === true && charsState.secondChecked === false,
      `primary=${charsState.primary} secondary=${charsState.secondary}`
    );
    await shot(win, 'app-characters');

    await win.webContents.executeJavaScript('document.getElementById("charactersClose").click(); true');
    await sleep(200);
    await win.webContents.executeJavaScript('document.getElementById("closeChat").click(); true');
    await waitFor(() => win.webContents.executeJavaScript('window.__companionTestApi().panelHidden === true'), 5000, 'chat close');
    await sleep(300);
    const sizeAfterClose = win.getSize();
    check('closing the chat returns to the single-column window', sizeAfterClose[0] === 420, `width=${sizeAfterClose[0]}`);

    // 5. Alarm banner
    await win.webContents.executeJavaScript('window.__alarmRingCallback({ id: "a1", time: "07:30", label: "Wake up" }); true');
    await sleep(400);
    const alarmState = await api();
    const alarmDom = await win.webContents.executeJavaScript(
      '({ visible: !document.getElementById("alarmBanner").classList.contains("hidden"), label: document.getElementById("alarmLabel").textContent, time: document.getElementById("alarmTimeLabel").textContent, wave: window.__companionTestApi().waveUntil > window.__companionTestApi().elapsed })'
    );
    check('alarm banner appears and she waves', alarmState.alarmRinging === true && alarmDom.visible === true && alarmDom.label === 'Wake up' && alarmDom.time === '07:30' && alarmDom.wave === true, `label=${alarmDom.label} time=${alarmDom.time}`);
    await shot(win, 'app-alarm');
    await win.webContents.executeJavaScript('document.getElementById("alarmStopBtn").click(); true');
    await sleep(300);
    const alarmStopped = await win.webContents.executeJavaScript('window.__companionTestApi().alarmRinging === false && document.getElementById("alarmBanner").classList.contains("hidden")');
    check('alarm Stop hides the banner', alarmStopped === true);

    // 6. Right-click button menu
    const menuPoint = await bodyPoint();
    await dispatch('contextmenu', { clientX: menuPoint.x, clientY: menuPoint.y, button: 2 });
    await sleep(250);
    const menuState = await win.webContents.executeJavaScript(
      '({ visible: !document.getElementById("buttonMenu").classList.contains("hidden"), buttons: document.querySelectorAll("#buttonMenu .menu-grid button").length, hasAlarm: Boolean(document.querySelector("#buttonMenu [data-action=\\"alarms\\"]")), hasMouse: Boolean(document.querySelector("#buttonMenu [data-action=\\"mouse\\"]")) })'
    );
    check('right-click opens the button menu', menuState.visible === true && menuState.buttons >= 12 && menuState.hasAlarm && menuState.hasMouse, `buttons=${menuState.buttons}`);
    await shot(win, 'app-menu');
    await win.webContents.executeJavaScript('window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); true');
    await sleep(200);
    const menuClosed = await win.webContents.executeJavaScript('document.getElementById("buttonMenu").classList.contains("hidden")');
    check('Escape closes the button menu', menuClosed === true);

    // 7. Optional second character window
    secondWin = new BrowserWindow({
      width: 420,
      height: 640,
      x: 60,
      y: 60,
      show: true,
      frame: false,
      skipTaskbar: true,
      backgroundColor: '#202534',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });
    await secondWin.loadURL(`${baseUrl}/index.html?secondary=1&perf=balanced`);
    await waitFor(
      () => secondWin.webContents.executeJavaScript('Boolean(window.__companionTestApi) && window.__companionTestApi().loaded'),
      60000,
      'secondary character load'
    );
    await setBackdrop(secondWin);
    await sleep(700);
    const secondaryState = await secondWin.webContents.executeJavaScript('window.__companionTestApi()');
    const secondaryMenuHidden = await secondWin.webContents.executeJavaScript(
      '["chat", "settings", "characters", "exit"].every((a) => document.querySelector(`#buttonMenu [data-action="${a}"]`).classList.contains("hidden"))'
    );
    check(
      'second character window loads without the chat panel',
      secondaryState.loaded === true && secondaryState.panelHidden === true && secondaryMenuHidden === true,
      `loaded=${secondaryState.loaded} panelHidden=${secondaryState.panelHidden}`
    );
    await shot(secondWin, 'app-secondary');
  } catch (error) {
    failed = true;
    const message = `CRASH ${error && error.message ? error.message : String(error)}`;
    lines.push(message);
    console.log(message);
  } finally {
    try {
      server.close();
    } catch (error) {
      // Ignore.
    }
    try {
      if (secondWin && !secondWin.isDestroyed()) secondWin.destroy();
    } catch (error) {
      // Ignore.
    }
    try {
      if (win && !win.isDestroyed()) win.destroy();
    } catch (error) {
      // Ignore.
    }
  }

  fs.writeFileSync(path.join(outDir, 'report.txt'), `${lines.join('\n')}\n`);
  console.log(failed ? 'app screenshot verification failed' : 'app screenshot verification passed');
  return failed ? 1 : 0;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await run();
  } catch (error) {
    console.error('Screenshot verification crashed:', error && error.stack ? error.stack : String(error));
  }
  app.exit(code);
});

setTimeout(() => {
  console.error('Screenshot verification watchdog timed out');
  app.exit(1);
}, 220000);
