import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dual = require('../lib/dual.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const primaryRight = { x: 1480, y: 400, width: 420, height: 640 };
const left = dual.placeSecondWindow({ workArea, mainBounds: primaryRight, width: 420, height: 640 });
assert(left.x === 24 && left.y === 400, 'second window goes to the left when the primary is on the right');

const primaryLeft = { x: 24, y: 400, width: 420, height: 640 };
const right = dual.placeSecondWindow({ workArea, mainBounds: primaryLeft, width: 420, height: 640 });
assert(right.x === 1476 && right.y === 400, 'second window moves right when the primary is on the left');

const narrow = { x: 0, y: 0, width: 800, height: 600 };
const clamped = dual.placeSecondWindow({ workArea: narrow, mainBounds: primaryLeft, width: 420, height: 640 });
assert(clamped.x >= 0 && clamped.x + 420 <= 800, 'second window stays inside a small work area');
assert(clamped.y === 0, 'tall window rests at the top of a small work area');

const secondMonitor = { x: -1920, y: 0, width: 1920, height: 1040 };
const negative = dual.placeSecondWindow({ workArea: secondMonitor, width: 420, height: 640 });
assert(negative.x === -1920 + 24 && negative.y === 400, 'works on negative monitor coordinates');

const resized = dual.resizeKeepBottom({ x: 100, y: 300, width: 420, height: 640 }, 672, 1024, workArea);
assert(resized.width === 672 && resized.height === 1024, 'resize applies the new size');
assert(resized.x === 100, 'resize keeps the left edge');
assert(resized.y + resized.height === 300 + 640 + (1024 - 640) || resized.y + resized.height <= 1040, 'resize keeps the window on screen');
const pinned = dual.resizeKeepBottom({ x: 10, y: 0, width: 420, height: 640 }, 672, 1024, workArea);
assert(pinned.y === 0 && pinned.y + pinned.height === 1024, 'resize keeps the bottom edge when there is room');
const offscreen = dual.resizeKeepBottom({ x: -500, y: 600, width: 420, height: 640 }, 420, 640, workArea);
assert(offscreen.x === 0 && offscreen.y === 400, 'resize clamps to the work area');

console.log('dual window tests passed');
