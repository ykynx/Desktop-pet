const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const reportFile = path.join(root, 'zones-test-report.txt');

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

async function run() {
  const server = await startServer();
  const port = server.address().port;
  const win = new BrowserWindow({
    width: 420,
    height: 640,
    x: 40,
    y: 40,
    show: true,
    frame: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'zones-preload.js'),
      contextIsolation: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });
  win.webContents.on('console-message', (...args) => {
    const first = args[0];
    let message = '';
    if (first && typeof first === 'object' && typeof first.message === 'string') message = first.message;
    else if (typeof args[2] === 'string') message = args[2];
    if (message) console.log('[page]', message);
  });

  const lines = [];
  let failed = false;
  const check = (name, ok, detail) => {
    const line = `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`;
    lines.push(line);
    console.log(line);
    if (!ok) failed = true;
  };

  try {
    await win.loadURL(`http://127.0.0.1:${port}/index.html`);
    await waitFor(
      () => win.webContents.executeJavaScript('Boolean(window.__companionTestApi) && window.__companionTestApi().loaded'),
      60000,
      'character load'
    );
    await sleep(600);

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
      await sleep(420);
    };
    const closeChat = async () => {
      await win.webContents.executeJavaScript('document.getElementById("closeChat").click(); true');
      await sleep(160);
    };

    const rect = (await api()).rect;
    const pointIn = (nx, ny) => ({
      x: rect.left + (nx + 1) * 0.5 * rect.width,
      y: rect.top + (1 - (ny + 1) * 0.5) * rect.height
    });

    // Character is loaded and procedural idle is running.
    const initial = await api();
    check('character loaded', initial.loaded === true);
    check('chat panel starts closed', initial.panelHidden === true);

    // Zones under the pointer: hand, head, body.
    const handPoint = initial.points.rightHand || initial.points.leftHand;
    const handWorks = Boolean(handPoint);
    if (handWorks) {
      await moveTo(handPoint.x, handPoint.y);
      const hover = await api();
      check('hand zone hovers as hand', hover.zone === 'hand', `zone=${hover.zone} side=${hover.handSide}`);
    } else {
      check('hand zone hovers as hand', false, 'no hand point projected');
    }

    const headPoint = initial.points.head || pointIn(0, 0.62);
    await moveTo(headPoint.x, headPoint.y);
    const headHover = await api();
    check('head zone hovers as head', headHover.zone === 'head', `zone=${headHover.zone}`);

    let bodyPoint = null;
    let bodyHover = null;
    for (const ny of [0.15, 0, -0.15, -0.3]) {
      const candidate = pointIn(0, ny);
      await moveTo(candidate.x, candidate.y);
      const hover = await api();
      if (hover.zone === 'body') {
        bodyPoint = candidate;
        bodyHover = hover;
        break;
      }
    }
    if (!bodyPoint) {
      bodyPoint = pointIn(0, -0.2);
      bodyHover = await api();
    }
    check('body zone hovers as body', Boolean(bodyHover) && bodyHover.zone === 'body', `zone=${bodyHover ? bodyHover.zone : 'none'}`);

    // Drag must not trigger a click reaction or the chat.
    const beforeDrag = await api();
    await dispatch('mousedown', { clientX: bodyPoint.x, clientY: bodyPoint.y, screenX: bodyPoint.x, screenY: bodyPoint.y });
    await dispatch('mousemove', { clientX: bodyPoint.x + 40, clientY: bodyPoint.y, screenX: bodyPoint.x + 40, screenY: bodyPoint.y });
    await sleep(60);
    await dispatch('mouseup', { clientX: bodyPoint.x + 40, clientY: bodyPoint.y, screenX: bodyPoint.x + 40, screenY: bodyPoint.y });
    await sleep(380);
    const afterDrag = await api();
    check('drag does not click or open chat', afterDrag.panelHidden === true && afterDrag.lastZoneAt.body === beforeDrag.lastZoneAt.body, `panelHidden=${afterDrag.panelHidden} bodyAt=${afterDrag.lastZoneAt.body}`);

    // Double click still waves and does not trigger a zone click or chat.
    await moveTo(bodyPoint.x, bodyPoint.y);
    await dispatch('mousedown', { clientX: bodyPoint.x, clientY: bodyPoint.y, screenX: bodyPoint.x, screenY: bodyPoint.y });
    await sleep(40);
    await dispatch('mouseup', { clientX: bodyPoint.x, clientY: bodyPoint.y, screenX: bodyPoint.x, screenY: bodyPoint.y });
    await sleep(60);
    await dispatch('mousedown', { clientX: bodyPoint.x, clientY: bodyPoint.y, screenX: bodyPoint.x, screenY: bodyPoint.y });
    await sleep(40);
    await dispatch('mouseup', { clientX: bodyPoint.x, clientY: bodyPoint.y, screenX: bodyPoint.x, screenY: bodyPoint.y });
    await dispatch('dblclick', { clientX: bodyPoint.x, clientY: bodyPoint.y });
    await sleep(420);
    const afterDbl = await api();
    check('double click waves', afterDbl.waveUntil > afterDbl.elapsed, `wave=${(afterDbl.waveUntil - afterDbl.elapsed).toFixed(2)}s`);
    check('double click leaves chat closed and body idle', afterDbl.panelHidden === true && afterDbl.lastZoneAt.body === beforeDrag.lastZoneAt.body, `panelHidden=${afterDbl.panelHidden}`);

    // Hand click = high five (+ chat still opens, as a normal click does).
    if (handPoint) {
      await clickAt(handPoint.x, handPoint.y);
      const afterHand = await api();
      check('clicking the hand triggers a high five', afterHand.lastZoneAt.hand > 0 && afterHand.highFiveUntil > afterHand.elapsed, `highFive=${(afterHand.highFiveUntil - afterHand.elapsed).toFixed(2)}s`);
      check('hand click keeps click-to-chat', afterHand.panelHidden === false);
      await closeChat();
    }

    // Body click = shy or surprised (+ chat still opens).
    await clickAt(bodyPoint.x, bodyPoint.y);
    const afterBody = await api();
    const bodyReaction = afterBody.shyUntil > afterBody.elapsed || afterBody.startleUntil > afterBody.elapsed;
    check('clicking the body triggers shy or surprised', afterBody.lastZoneAt.body > 0 && bodyReaction, `shy=${afterBody.shyUntil > afterBody.elapsed} startle=${afterBody.startleUntil > afterBody.elapsed}`);
    check('body click keeps click-to-chat', afterBody.panelHidden === false);
    await closeChat();

    // Head pat: move the mouse back and forth over her head.
    await moveTo(headPoint.x, headPoint.y);
    for (let i = 0; i < 4; i++) {
      const x = headPoint.x + (i % 2 === 0 ? 28 : -28);
      await moveTo(x, headPoint.y);
    }
    const afterPat = await api();
    check('head pat makes her happy', afterPat.lastZoneAt.head > 0 && afterPat.happyUntil > afterPat.elapsed, `happy=${(afterPat.happyUntil - afterPat.elapsed).toFixed(2)}s`);
    const patTime = afterPat.lastZoneAt.head;
    for (let i = 0; i < 4; i++) {
      const x = headPoint.x + (i % 2 === 0 ? 28 : -28);
      await moveTo(x, headPoint.y);
    }
    const afterPat2 = await api();
    check('head pat has a cooldown', afterPat2.lastZoneAt.head === patTime, `last=${afterPat2.lastZoneAt.head}`);

    // A single click on the head still opens the chat.
    await clickAt(headPoint.x, headPoint.y);
    const afterHeadClick = await api();
    check('clicking the head keeps click-to-chat', afterHeadClick.panelHidden === false);
    await closeChat();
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
      win.destroy();
    } catch (error) {
      // Ignore.
    }
  }

  fs.writeFileSync(reportFile, `${lines.join('\n')}\n`);
  console.log(failed ? 'zone ui tests failed' : 'zone ui tests passed');
  return failed ? 1 : 0;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await run();
  } catch (error) {
    console.error('Zone UI test crashed:', error && error.stack ? error.stack : String(error));
  }
  app.exit(code);
});

setTimeout(() => {
  console.error('Zone UI test watchdog timed out');
  app.exit(1);
}, 150000);
