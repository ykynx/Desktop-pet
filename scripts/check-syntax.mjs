import fs from 'node:fs';
import vm from 'node:vm';

const commonFiles = ['main.js', 'preload.js', 'scripts/copy-vendor.js', 'scripts/verify-vrma.js', 'scripts/zones-preload.js', 'scripts/test-zones-ui.js', 'scripts/test-window-sitter.js', 'scripts/screens-preload.js', 'scripts/verify-screenshots.js', 'lib/memory.js', 'lib/vrma.js', 'lib/sit-math.js', 'lib/window-sitter.js', 'lib/mouse-play.js', 'lib/alarms.js', 'lib/dual.js'];
const moduleFiles = ['renderer.js', 'lib/zones.js', 'lib/beat.js', 'lib/frames.js', 'scripts/vrma-verify.js', 'scripts/test-memory.mjs', 'scripts/test-vrma.mjs', 'scripts/test-zones.mjs', 'scripts/test-sit-math.mjs', 'scripts/test-mouse-play.mjs', 'scripts/test-alarms.mjs', 'scripts/test-beat.mjs', 'scripts/test-frames.mjs', 'scripts/test-dual.mjs'];
let failed = false;

for (const file of commonFiles) {
  try {
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
    console.log('Syntax OK:', file);
  } catch (error) {
    failed = true;
    console.error('Syntax error in', file, ':', error.message);
  }
}

for (const file of moduleFiles) {
  try {
    new vm.SourceTextModule(fs.readFileSync(file, 'utf8'), { identifier: file });
    console.log('Syntax OK (module):', file);
  } catch (error) {
    failed = true;
    console.error('Syntax error in', file, ':', error.message);
  }
}

if (failed) process.exit(1);
