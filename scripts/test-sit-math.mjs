import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sit = require('../lib/sit-math.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

function same(a, b) {
  return a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

// View rect sits on the right side of the window when the chat panel is open.
const plain = { x: 1000, y: 500, width: 420, height: 640 };
assert(same(sit.viewRectFromBounds(plain, 420), { x: 1000, y: 500, width: 420, height: 640 }), 'view rect matches a closed panel window');
const withPanel = { x: 700, y: 500, width: 760, height: 640 };
assert(same(sit.viewRectFromBounds(withPanel, 420), { x: 1040, y: 500, width: 420, height: 640 }), 'view rect stays on the right with the chat panel open');

// Snapping onto a window top edge keeps her horizontal position and puts her feet on the edge.
const target = { x: 900, y: 200, width: 600, height: 400 };
const snapped = sit.sitBounds(plain, 420, target);
assert(same(snapped, { x: 1000, y: -440, width: 420, height: 640 }), 'snap puts feet on the target top edge');
const narrow = { x: 900, y: 200, width: 300, height: 400 };
const snappedNarrow = sit.sitBounds(plain, 420, narrow);
assert(snappedNarrow.x === 974, 'snap clamps her inside a narrow window');
const panelSnapped = sit.sitBounds(withPanel, 420, target);
assert(panelSnapped.x === 700 && panelSnapped.y === -440, 'snap keeps the chat panel layout unchanged');
assert(sit.sitBounds(plain, 420, { x: 0, y: 0, width: 0, height: 10 }) === null, 'snap rejects empty target');

// Following a moved window keeps her offset from its left edge.
const moved = { x: 1100, y: 260, width: 600, height: 400 };
const followed = sit.followBounds(plain, 420, moved, target);
assert(same(followed, { x: 1200, y: -380, width: 420, height: 640 }), 'follow moves by the same delta as the window');
const resized = { x: 1100, y: 260, width: 300, height: 400 };
const followedClamped = sit.followBounds(plain, 420, resized, target);
assert(followedClamped.x === 1174, 'follow stays inside the resized window');
const panelFollow = sit.followBounds(withPanel, 420, moved, target);
assert(panelFollow.x === 900, 'follow keeps the chat panel offset correct');

// DPI tolerance scales with the monitor scale factor.
assert(sit.snapPixelTolerance(1) === 36, '100% scaling tolerance');
assert(sit.snapPixelTolerance(1.5) === 54, '150% scaling tolerance');
assert(sit.snapPixelTolerance(2) === 72, '200% scaling tolerance');
assert(sit.snapPixelTolerance(0) === 36, 'invalid scale falls back to 100%');
assert(sit.snapPixelTolerance(0.25) === 9, 'small scale keeps tolerance');
assert(sit.snapPixelTolerance(1, 12) === 12, 'custom snap distance is respected');

// Walking while on a window stays within the window width.
const range = sit.walkRange(withPanel, 420, { x: 900, y: 200, width: 1000, height: 400 });
assert(range.minX === 560 && range.maxX === 1140, 'walk range uses the character view with chat panel');
const tiny = sit.walkRange(plain, 420, { x: 100, y: 0, width: 100, height: 100 });
assert(tiny.minX === 1000 && tiny.maxX === 1000, 'walk range is safe on a tiny window');
assert(sit.dropTargetY({ x: 0, y: 0, width: 1920, height: 1040 }, 640) === 400, 'taskbar drop target');
assert(sit.dropTargetY({ x: 0, y: -200, width: 1920, height: 1040 }, 640) === 200, 'taskbar drop target on a display above');

// Dangling legs: the window hangs below the target edge so feet stay inside the window.
assert(sit.SIT_EDGE_OVERLAP_RATIO > 0.2 && sit.SIT_EDGE_OVERLAP_RATIO < 0.5, 'edge overlap ratio leaves room for dangling legs');
assert(sit.edgeOverlap(640) === 230, 'edge overlap scales with the window height');
assert(sit.edgeOverlap(0) === 0, 'edge overlap is safe for an empty height');
const overlap = sit.edgeOverlap(640);
const ledge = sit.sitBounds(plain, 420, target, undefined, overlap);
assert(same(ledge, { x: 1000, y: -210, width: 420, height: 640 }), 'sit on window hangs below the edge for dangling legs');
const ledgeFollow = sit.followBounds(plain, 420, moved, target, undefined, overlap);
assert(same(ledgeFollow, { x: 1200, y: -150, width: 420, height: 640 }), 'following a moved window keeps the dangling leg overlap');

console.log('sit math tests passed');
