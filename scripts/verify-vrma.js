const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vrmaStore = require('../lib/vrma.js');

const root = path.resolve(__dirname, '..');
const animationsDir = path.join(root, 'assets', 'animations');
const outDir = path.join(root, 'vrma-screenshots');
const character = 'assets/character.vrm';

const MIME_TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.css': 'text/css',
  '.png': 'image/png',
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
        if (pathname === '/') pathname = '/scripts/vrma-verify.html';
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
  const entries = vrmaStore.listAnimations(animationsDir);
  if (!entries.length) {
    console.log('No .vrma files in assets/animations - nothing to screenshot.');
    return 0;
  }
  console.log(`Found ${entries.length} .vrma file(s).`);
  if (!fs.existsSync(path.join(root, character))) {
    console.error(`Missing character model: ${character}`);
    return 1;
  }
  fs.mkdirSync(outDir, { recursive: true });

  const server = await startServer();
  const port = server.address().port;
  const win = new BrowserWindow({
    width: 480,
    height: 640,
    x: 40,
    y: 40,
    show: true,
    frame: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: { backgroundThrottling: false }
  });
  win.webContents.on('console-message', (...args) => {
    const first = args[0];
    let message = '';
    if (first && typeof first === 'object' && typeof first.message === 'string') message = first.message;
    else if (typeof args[2] === 'string') message = args[2];
    if (message) console.log('[page]', message);
  });

  let failed = false;
  const report = [];
  try {
    await win.loadURL(`http://127.0.0.1:${port}/scripts/vrma-verify.html?character=${encodeURIComponent(character)}`);
    await waitFor(
      () => win.webContents.executeJavaScript('Boolean(window.vrmaVerifyStatus && window.vrmaVerifyStatus.ready)'),
      45000,
      'verification page'
    );
    const status = await win.webContents.executeJavaScript('window.vrmaVerifyStatus');
    if (!status || !status.ok) {
      throw new Error(`character failed to load: ${(status && status.error) || 'unknown error'}`);
    }

    let shotCount = 0;
    for (const entry of entries) {
      const info = await win.webContents.executeJavaScript(`window.verifyLoadVrma(${JSON.stringify(entry.file)})`);
      if (!info || !info.ok) {
        failed = true;
        const message = `${entry.file}: FAILED (${(info && info.error) || 'could not load'})`;
        report.push(message);
        console.log(message);
        continue;
      }
      const base = path.basename(entry.file, path.extname(entry.file)).replace(/[^\w.-]+/g, '_');
      const times = [info.duration * 0.2, info.duration * 0.5, info.duration * 0.8];
      const notes = [];
      let clipFailed = false;
      for (let i = 0; i < times.length; i++) {
        const pose = await win.webContents.executeJavaScript(`window.verifyPose(${JSON.stringify(times[i])})`);
        if (!pose || !pose.ok) {
          clipFailed = true;
          notes.push(`pose ${i + 1}: ${(pose && pose.error) || 'failed'}`);
          continue;
        }
        notes.push(`pose ${i + 1}: ${pose.deviation.toFixed(3)} rad`);
        await sleep(200);
        const image = await win.webContents.capturePage();
        if (image.isEmpty()) {
          clipFailed = true;
          notes.push(`pose ${i + 1}: empty image`);
          continue;
        }
        const outFile = path.join(outDir, `${base}-${i + 1}.png`);
        fs.writeFileSync(outFile, image.toPNG());
        shotCount++;
        console.log(`Saved ${path.relative(root, outFile)}`);
      }
      if (clipFailed) failed = true;
      const line = `${entry.file}: ${info.tracks} tracks, ${info.duration.toFixed(2)}s, ${notes.join(', ')}${clipFailed ? ' - CHECK FAILED' : ''}`;
      report.push(line);
      console.log(line);
    }
    fs.writeFileSync(path.join(outDir, 'report.txt'), `${report.join('\n')}\n`);
    console.log(`Screenshots saved: ${shotCount}`);
  } catch (error) {
    failed = true;
    console.error('VRMA verification failed:', error && error.message ? error.message : String(error));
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
  return failed ? 1 : 0;
}

app.whenReady().then(async () => {
  let code = 1;
  try {
    code = await run();
  } catch (error) {
    console.error('VRMA verification crashed:', error && error.stack ? error.stack : String(error));
  }
  app.exit(code);
});
