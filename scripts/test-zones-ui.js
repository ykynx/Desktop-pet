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
    const findZonePoint = async (zone) => {
      const state = await api();
      const candidates = [];
      if (zone === 'hand') {
        if (state.points.rightHand) candidates.push(state.points.rightHand);
        if (state.points.leftHand) candidates.push(state.points.leftHand);
      } else if (zone === 'head') {
        if (state.points.head) candidates.push(state.points.head);
        candidates.push(pointIn(0, 0.62), pointIn(0, 0.55), pointIn(0.08, 0.6), pointIn(-0.08, 0.6));
      } else if (zone === 'body') {
        candidates.push(pointIn(0, 0.15), pointIn(0, 0), pointIn(0, -0.15), pointIn(0, -0.3), pointIn(0.1, 0.1), pointIn(-0.1, 0.1));
      }
      for (const candidate of candidates) {
        await moveTo(candidate.x, candidate.y);
        const hover = await api();
        if (hover.zone === zone) return { point: candidate, hover };
      }
      return { point: candidates[0] || null, hover: await api() };
    };

    // Character is loaded and procedural idle is running.
    const initial = await api();
    check('character loaded', initial.loaded === true);
    check('chat panel starts closed', initial.panelHidden === true);

    // Zones under the pointer: hand, head, body.
    const handFind = await findZonePoint('hand');
    check('hand zone hovers as hand', Boolean(handFind.point) && handFind.hover.zone === 'hand', `zone=${handFind.hover.zone} side=${handFind.hover.handSide}`);
    const headFind = await findZonePoint('head');
    const headPoint = headFind.point || pointIn(0, 0.62);
    check('head zone hovers as head', headFind.hover.zone === 'head', `zone=${headFind.hover.zone}`);
    const bodyFind = await findZonePoint('body');
    const bodyPoint = bodyFind.point || pointIn(0, -0.2);
    check('body zone hovers as body', bodyFind.hover.zone === 'body', `zone=${bodyFind.hover.zone}`);

    // Hand click = high five (+ chat still opens, as a normal click does).
    if (handFind.point) {
      const freshHand = await findZonePoint('hand');
      const clickHand = freshHand.point || handFind.point;
      await clickAt(clickHand.x, clickHand.y);
      const afterHand = await api();
      check('clicking the hand triggers a high five', afterHand.lastZoneAt.hand > 0 && afterHand.highFiveUntil > afterHand.elapsed, `highFive=${(afterHand.highFiveUntil - afterHand.elapsed).toFixed(2)}s`);
      check('hand click keeps click-to-chat', afterHand.panelHidden === false);
      await closeChat();
    }

    // Body click = shy or surprised (+ chat still opens).
    const freshBody = await findZonePoint('body');
    const clickBody = freshBody.point || bodyPoint;
    await clickAt(clickBody.x, clickBody.y);
    const afterBody = await api();
    const bodyReaction = afterBody.shyUntil > afterBody.elapsed || afterBody.startleUntil > afterBody.elapsed;
    check('clicking the body triggers shy or surprised', afterBody.lastZoneAt.body > 0 && bodyReaction, `shy=${afterBody.shyUntil > afterBody.elapsed} startle=${afterBody.startleUntil > afterBody.elapsed}`);
    check('body click keeps click-to-chat', afterBody.panelHidden === false);
    await closeChat();

    // Drag must not trigger a click reaction or the chat.
    const dragPoint = (await findZonePoint('body')).point || bodyPoint;
    const beforeDrag = await api();
    await dispatch('mousedown', { clientX: dragPoint.x, clientY: dragPoint.y, screenX: dragPoint.x, screenY: dragPoint.y });
    await dispatch('mousemove', { clientX: dragPoint.x + 40, clientY: dragPoint.y, screenX: dragPoint.x + 40, screenY: dragPoint.y });
    await sleep(60);
    await dispatch('mouseup', { clientX: dragPoint.x + 40, clientY: dragPoint.y, screenX: dragPoint.x + 40, screenY: dragPoint.y });
    await sleep(380);
    const afterDrag = await api();
    check('drag does not click or open chat', afterDrag.panelHidden === true && afterDrag.lastZoneAt.body === beforeDrag.lastZoneAt.body, `panelHidden=${afterDrag.panelHidden} bodyAt=${afterDrag.lastZoneAt.body}`);

    // Double click still waves and does not trigger a zone click or chat.
    const dblPoint = (await findZonePoint('body')).point || bodyPoint;
    const beforeDbl = await api();
    await dispatch('mousedown', { clientX: dblPoint.x, clientY: dblPoint.y, screenX: dblPoint.x, screenY: dblPoint.y });
    await sleep(40);
    await dispatch('mouseup', { clientX: dblPoint.x, clientY: dblPoint.y, screenX: dblPoint.x, screenY: dblPoint.y });
    await sleep(60);
    await dispatch('mousedown', { clientX: dblPoint.x, clientY: dblPoint.y, screenX: dblPoint.x, screenY: dblPoint.y });
    await sleep(40);
    await dispatch('mouseup', { clientX: dblPoint.x, clientY: dblPoint.y, screenX: dblPoint.x, screenY: dblPoint.y });
    await dispatch('dblclick', { clientX: dblPoint.x, clientY: dblPoint.y });
    await sleep(420);
    const afterDbl = await api();
    check('double click waves', afterDbl.waveUntil > afterDbl.elapsed, `wave=${(afterDbl.waveUntil - afterDbl.elapsed).toFixed(2)}s`);
    check('double click leaves chat closed and body idle', afterDbl.panelHidden === true && afterDbl.lastZoneAt.body === beforeDbl.lastZoneAt.body, `panelHidden=${afterDbl.panelHidden}`);

    // Wait for the wave to finish and the raised arm to settle back down.
    for (let i = 0; i < 40; i++) {
      const state = await api();
      if (state.waveUntil + 1 <= state.elapsed) break;
      await sleep(150);
    }

    // Head pat: move the mouse back and forth over her head.
    const patFind = await findZonePoint('head');
    const patPoint = patFind.point || headPoint;
    for (let i = 0; i < 6; i++) {
      const x = patPoint.x + (i % 2 === 0 ? 28 : -28);
      await moveTo(x, patPoint.y);
    }
    const afterPat = await api();
    check('head pat makes her happy', afterPat.lastZoneAt.head > 0 && afterPat.happyUntil > afterPat.elapsed, `happy=${(afterPat.happyUntil - afterPat.elapsed).toFixed(2)}s zone=${patFind.hover.zone}`);
    const patTime = afterPat.lastZoneAt.head;
    for (let i = 0; i < 3; i++) {
      const x = patPoint.x + (i % 2 === 0 ? 28 : -28);
      await win.webContents.executeJavaScript(
        `window.dispatchEvent(new MouseEvent('mousemove', ${JSON.stringify({ bubbles: true, cancelable: true, button: 0, clientX: x, clientY: patPoint.y })})); true`
      );
      await sleep(95);
    }
    const afterPat2 = await api();
    check('head pat has a cooldown', patTime > 0 && afterPat2.lastZoneAt.head === patTime, `last=${afterPat2.lastZoneAt.head}`);

    // A single click on the head still opens the chat.
    const headClickPoint = (await findZonePoint('head')).point || headPoint;
    await clickAt(headClickPoint.x, headClickPoint.y);
    const afterHeadClick = await api();
    check('clicking the head keeps click-to-chat', afterHeadClick.panelHidden === false);
    await closeChat();

    // Mouse play: start turns on the walking gait, reaching the cursor reacts and stops.
    const hasMousePlay = await win.webContents.executeJavaScript('typeof window.__mousePlayCallback === "function"');
    check('mouse play events are connected', hasMousePlay === true);
    if (hasMousePlay) {
      await win.webContents.executeJavaScript('window.__mousePlayCallback({ phase: "start" }); true');
      await sleep(450);
      const playing = await api();
      check('mouse play start turns on walking', playing.mousePlayActive === true && playing.mouseWalkWeight > 0.2, `active=${playing.mousePlayActive} gait=${playing.mouseWalkWeight.toFixed(2)}`);
      await win.webContents.executeJavaScript('window.__mousePlayCallback({ phase: "reached" }); true');
      await sleep(300);
      const reached = await api();
      check(
        'mouse play reached reacts and stops walking',
        reached.mousePlayActive === false && reached.waveUntil > reached.elapsed && reached.happyUntil > reached.elapsed,
        `wave=${(reached.waveUntil - reached.elapsed).toFixed(2)}s happy=${(reached.happyUntil - reached.elapsed).toFixed(2)}s`
      );
    }

    // Alarm: ring banner and wave, then snooze and stop buttons.
    const hasAlarm = await win.webContents.executeJavaScript('typeof window.__alarmRingCallback === "function"');
    check('alarm events are connected', hasAlarm === true);
    if (hasAlarm) {
      await win.webContents.executeJavaScript('window.__alarmRingCallback({ id: "a1", time: "07:00", label: "Wake up" }); true');
      await sleep(350);
      const ringing = await api();
      const bannerShown = await win.webContents.executeJavaScript(
        '!document.getElementById("alarmBanner").classList.contains("hidden") && document.getElementById("alarmLabel").textContent === "Wake up" && document.getElementById("alarmTimeLabel").textContent === "07:00"'
      );
      check(
        'alarm ring shows the banner and waves',
        ringing.alarmRinging === true && bannerShown === true && ringing.waveUntil > ringing.elapsed,
        `ringing=${ringing.alarmRinging} banner=${bannerShown} wave=${(ringing.waveUntil - ringing.elapsed).toFixed(2)}s`
      );
      await win.webContents.executeJavaScript('document.getElementById("alarmSnoozeBtn").click(); true');
      await sleep(250);
      const snoozed = await api();
      const snoozeCall = await win.webContents.executeJavaScript('window.__alarmSnoozed || ""');
      const bannerHiddenAfterSnooze = await win.webContents.executeJavaScript('document.getElementById("alarmBanner").classList.contains("hidden")');
      check('alarm snooze button snoozes and hides the banner', snoozed.alarmRinging === false && snoozeCall === 'a1' && bannerHiddenAfterSnooze === true, `snoozed=${snoozeCall}`);
      await win.webContents.executeJavaScript('window.__alarmRingCallback({ id: "a2", time: "08:00", label: "Tea" }); true');
      await sleep(250);
      await win.webContents.executeJavaScript('document.getElementById("alarmStopBtn").click(); true');
      await sleep(250);
      const stopped = await api();
      const stopCall = await win.webContents.executeJavaScript('window.__alarmStopped || ""');
      check('alarm stop button stops the ring', stopped.alarmRinging === false && stopCall === 'a2', `stopped=${stopCall}`);
      await win.webContents.executeJavaScript(
        'document.getElementById("menuAlarmTime").value = "06:30"; document.getElementById("menuAlarmLabel").value = "Gym"; document.getElementById("menuAlarmRepeat").checked = true; document.getElementById("menuAlarmAdd").click(); true'
      );
      await sleep(250);
      const added = await win.webContents.executeJavaScript('window.__addedAlarm || null');
      check(
        'alarm form sends time, label and repeat daily',
        Boolean(added) && added.time === '06:30' && added.label === 'Gym' && added.repeatDaily === true,
        JSON.stringify(added)
      );
    }

    // Secondary window renderer: loads a character, never opens the chat and hides chat-only menu buttons.
    const secondWin = new BrowserWindow({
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
    try {
      await secondWin.loadURL(`http://127.0.0.1:${port}/index.html?secondary=1&perf=balanced`);
      await waitFor(
        () => secondWin.webContents.executeJavaScript('Boolean(window.__companionTestApi) && window.__companionTestApi().loaded'),
        60000,
        'secondary character load'
      );
      await sleep(500);
      const apiSecond = () => secondWin.webContents.executeJavaScript('window.__companionTestApi()');
      const dispatchSecond = (name, init) =>
        secondWin.webContents.executeJavaScript(
          `window.dispatchEvent(new MouseEvent(${JSON.stringify(name)}, ${JSON.stringify({ bubbles: true, cancelable: true, button: 0, ...init })})); true`
        );
      const rectSecond = (await apiSecond()).rect;
      const bx = rectSecond.left + rectSecond.width * 0.5;
      const by = rectSecond.top + rectSecond.height * 0.62;
      await dispatchSecond('mousemove', { clientX: bx, clientY: by });
      await sleep(140);
      await dispatchSecond('mousedown', { clientX: bx, clientY: by, screenX: bx, screenY: by });
      await sleep(40);
      await dispatchSecond('mouseup', { clientX: bx, clientY: by, screenX: bx, screenY: by });
      await sleep(450);
      const secondState = await apiSecond();
      const menuHidden = await secondWin.webContents.executeJavaScript(
        '["chat", "settings", "characters", "exit"].every((a) => document.querySelector(`#buttonMenu [data-action="${a}"]`).classList.contains("hidden"))'
      );
      check(
        'second character loads without the chat panel or chat menu buttons',
        secondState.loaded === true && secondState.panelHidden === true && menuHidden === true,
        `loaded=${secondState.loaded} panelHidden=${secondState.panelHidden} menuHidden=${menuHidden}`
      );
      const usageExists = await secondWin.webContents.executeJavaScript('Boolean(document.getElementById("secondCharacterEnabled")) && Boolean(document.getElementById("usageStatus"))');
      check('characters and usage controls exist in the page', usageExists === true);
    } finally {
      try {
        secondWin.destroy();
      } catch (error) {
        // Ignore.
      }
    }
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
