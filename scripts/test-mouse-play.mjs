import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const play = require('../lib/mouse-play.js');

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

const display = { x: 0, y: 0, width: 1920, height: 1080 };
const bounds = { x: 1400, y: 440, width: 420, height: 640 };
const rectOf = (target) => ({ x: target.x, y: target.y, width: bounds.width, height: bounds.height });

// Cursor above the window: she is placed below it.
const below = play.chooseTarget({ bounds, cursor: { x: 600, y: 300 }, displayBounds: display, viewWidth: 420, viewHeight: 640 });
assert(below.side === 'below' && below.y === 328 && below.x === 390, 'stands below a high cursor');
assert(play.cursorOutsideWindow(rectOf(below), { x: 600, y: 300 }, 20), 'below placement leaves the cursor outside the window');

// Cursor near the bottom: she is placed above it.
const above = play.chooseTarget({ bounds, cursor: { x: 600, y: 900 }, displayBounds: display, viewWidth: 420, viewHeight: 640 });
assert(above.side === 'above' && above.y === 232, 'stands above a low cursor');
assert(play.cursorOutsideWindow(rectOf(above), { x: 600, y: 900 }, 20), 'above placement leaves the cursor outside the window');

// Cursor in the middle with no room above or below: she stands to the side.
const right = play.chooseTarget({ bounds, cursor: { x: 600, y: 500 }, displayBounds: display, viewWidth: 420, viewHeight: 640 });
assert(right.side === 'right' && right.x === 628, 'stands to the side of a mid-screen cursor');
assert(play.cursorOutsideWindow(rectOf(right), { x: 600, y: 500 }, 20), 'side placement leaves the cursor outside the window');

// Chat panel open: the view stays centered on the cursor.
const panelBounds = { x: 700, y: 440, width: 760, height: 640 };
const panelTarget = play.chooseTarget({ bounds: panelBounds, cursor: { x: 600, y: 300 }, displayBounds: display, viewWidth: 420, viewHeight: 640 });
assert(panelTarget.x === 50 && panelTarget.y === 328, 'chat panel offset is respected');
assert(panelTarget.x + panelBounds.width - 420 + 210 === 600, 'character view is centered on the cursor');

// Left of cursor when the right side has no room.
const left = play.chooseTarget({ bounds, cursor: { x: 1700, y: 500 }, displayBounds: display, viewWidth: 420, viewHeight: 640 });
assert(left.side === 'left' && left.x + bounds.width === 1672, 'stands left of a cursor near the right edge');
assert(play.cursorOutsideWindow(rectOf(left), { x: 1700, y: 500 }, 20), 'left placement leaves the cursor outside the window');

// Second monitor to the left (negative coordinates).
const leftDisplay = { x: -1920, y: 0, width: 1920, height: 1080 };
const second = play.chooseTarget({ bounds: { x: -500, y: 440, width: 420, height: 640 }, cursor: { x: -1000, y: 300 }, displayBounds: leftDisplay, viewWidth: 420, viewHeight: 640 });
assert(second.side === 'below' && second.y === 328 && second.x === -1210, 'works on a monitor with negative coordinates');

// Tiny display fallback never returns null.
const tiny = play.chooseTarget({ bounds: { x: 0, y: 0, width: 760, height: 640 }, cursor: { x: 250, y: 250 }, displayBounds: { x: 0, y: 0, width: 500, height: 500 }, viewWidth: 420, viewHeight: 640 });
assert(tiny && Number.isFinite(tiny.x) && Number.isFinite(tiny.y) && tiny.side === 'fallback', 'tiny display uses a safe fallback');
assert(play.chooseTarget({}) === null, 'missing options return null');

// Movement step.
const step = play.stepToward({ x: 0, y: 0 }, { x: 300, y: 400 }, 300, 0.1);
assert(step.distance === 500 && step.x === 18 && step.y === 24, 'walks at the requested speed');
const near = play.stepToward({ x: 0, y: 0 }, { x: 3, y: 4 }, 300, 0.1);
assert(near.x === 3 && near.y === 4 && near.distance === 5, 'stops exactly on target when close');
const still = play.stepToward({ x: 10, y: 20 }, { x: 10, y: 20 }, 300, 0.1);
assert(still.distance === 0 && still.x === 10 && still.y === 20, 'no movement when already there');
assert(play.stepToward({ x: 0, y: 0 }, { x: 10, y: 0 }, 0, 0.1).x === 10, 'invalid speed falls back to default');
assert(play.cursorOutsideWindow({ x: 0, y: 0, width: 100, height: 100 }, { x: 50, y: 50 }) === false, 'cursor inside the window is detected');

console.log('mouse play tests passed');
