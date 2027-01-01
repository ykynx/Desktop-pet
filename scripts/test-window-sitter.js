const { app, BrowserWindow, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { WindowSitter } = require('../lib/window-sitter.js');

const reportFile = path.join(path.resolve(__dirname, '..'), 'window-sitter-report.txt');

app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForEvent(events, predicate, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const found = events.find(predicate);
    if (found) return found;
    await sleep(60);
  }
  return null;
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

  const events = [];
  let sitter = null;
  const target = new BrowserWindow({
    width: 520,
    height: 320,
    x: 100,
    y: 120,
    show: true,
    frame: true,
    title: 'Sitter Test Window',
    backgroundColor: '#ffffff',
    webPreferences: { backgroundThrottling: false }
  });

  try {
    await target.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent('<html><head><title>Sitter Test Window</title></head><body style="margin:0;background:#eef">Sitter test</body></html>')}`
    );
    target.setTitle('Sitter Test Window');
    target.setAlwaysOnTop(true, 'screen-saver');
    target.moveTop();
    target.focus();
    await sleep(900);

    const bounds = target.getBounds();
    const display = screen.getDisplayMatching(bounds);
    const scale = display.scaleFactor || 1;
    const physical = screen.dipToScreenRect(target, {
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height
    });
    const viewWidth = 300;
    const viewDip = {
      x: bounds.x + bounds.width / 2 - viewWidth / 2,
      y: bounds.y - 600,
      width: viewWidth,
      height: 600
    };
    const viewPhysical = screen.dipToScreenRect(target, viewDip);
    const snapPx = Math.max(8, Math.round(36 * scale));

    sitter = new WindowSitter({
      scriptPath: path.join(__dirname, '..', 'lib', 'win-sitter.ps1'),
      onEvent: (event) => events.push(event),
      onExit: () => {},
      log: (line) => console.log('[helper]', line)
    });
    await sitter.start();
    check('helper starts', sitter.isReady());

    const handle = target.getNativeWindowHandle();
    const hwnd = handle.length >= 8 ? Number(handle.readBigUInt64LE(0)) : handle.readUInt32LE(0);

    const probe = await sitter.probe(
      {
        left: viewPhysical.x,
        top: viewPhysical.y,
        right: viewPhysical.x + viewPhysical.width,
        bottom: viewPhysical.y + viewPhysical.height,
        snapPx,
        // The test window shares this Electron process; pass 0 so the helper does not skip it.
        selfPid: 0
      },
      4000
    );
    check('probe finds the window under her feet', Boolean(probe) && probe.hwnd === hwnd, `expected=${hwnd} got=${probe ? probe.hwnd : 'none'}`);
    if (probe) {
      check(
        'probe returns the physical window top edge',
        Math.abs(probe.top - physical.y) <= 16 && Math.abs(probe.left - physical.x) <= 16,
        `probe=${probe.left},${probe.top} expected=${physical.x},${physical.y}`
      );
    }

    events.length = 0;
    sitter.attach(hwnd);
    await sleep(700);
    events.length = 0;
    const moved = { x: bounds.x + 30, y: bounds.y + 25, width: bounds.width, height: bounds.height };
    target.setBounds(moved);
    const move = await waitForEvent(events, (event) => event.type === 'move' && event.rect, 3000);
    check('attached window moves are reported', Boolean(move), move ? `rect=${move.rect.left},${move.rect.top}` : 'no move event');
    if (move) {
      const movedPhysical = screen.dipToScreenRect(target, {
        x: moved.x,
        y: moved.y,
        width: moved.width,
        height: moved.height
      });
      check(
        'move event uses physical pixels',
        Math.abs(move.rect.left - movedPhysical.x) <= 16 && Math.abs(move.rect.top - movedPhysical.y) <= 16,
        `event=${move.rect.left},${move.rect.top} expected=${movedPhysical.x},${movedPhysical.y}`
      );
    }

    events.length = 0;
    sitter.attach(hwnd);
    await sleep(300);
    target.maximize();
    const maximized = await waitForEvent(events, (event) => event.type === 'maximized', 3000);
    check('maximize is reported', Boolean(maximized), maximized ? 'event received' : 'no maximized event');
    target.unmaximize();
    await sleep(800);

    events.length = 0;
    sitter.attach(hwnd);
    await sleep(350);
    target.minimize();
    const minimized = await waitForEvent(events, (event) => event.type === 'minimized', 3000);
    check('minimize is reported', Boolean(minimized), minimized ? 'event received' : 'no minimized event');
    target.restore();
    await sleep(700);

    events.length = 0;
    sitter.attach(hwnd);
    await sleep(350);
    target.close();
    const gone = await waitForEvent(events, (event) => event.type === 'gone' || event.type === 'hidden', 3000);
    check('closing the window is reported', Boolean(gone), gone ? `type=${gone.type}` : 'no gone event');
  } catch (error) {
    failed = true;
    const message = `CRASH ${error && error.message ? error.message : String(error)}`;
    lines.push(message);
    console.log(message);
  } finally {
    try {
      if (sitter) sitter.stop();
    } catch (error) {
      // Ignore.
    }
    try {
      if (!target.isDestroyed()) target.destroy();
    } catch (error) {
      // Ignore.
    }
  }

  fs.writeFileSync(reportFile, `${lines.join('\n')}\n`);
  console.log(failed ? 'window sitter tests failed' : 'window sitter tests passed');
  return failed ? 1 : 0;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await run();
  } catch (error) {
    console.error('Window sitter test crashed:', error && error.stack ? error.stack : String(error));
  }
  app.exit(code);
});

setTimeout(() => {
  console.error('Window sitter test watchdog timed out');
  app.exit(1);
}, 150000);
