import {
  TOUCH_ZONES,
  ZONE_COOLDOWNS,
  BODY_ELLIPSE,
  HEAD_Y,
  HAND_RADIUS_RATIO,
  pointInEllipse,
  nearestHandId,
  resolveTouchZone,
  createStrokeState,
  updateStroke,
  cooldownReady
} from '../lib/zones.js';

function assert(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exit(1);
  }
}

const W = 420;
const H = 640;
const center = { x: 0, y: 0, width: W, height: H, hands: [] };

// Ellipse and overall zones
assert(pointInEllipse(0, 0) === true, 'center is inside the body ellipse');
assert(pointInEllipse(BODY_ELLIPSE.cx + BODY_ELLIPSE.rx, BODY_ELLIPSE.cy) === true, 'ellipse edge is inside');
assert(pointInEllipse(BODY_ELLIPSE.cx + BODY_ELLIPSE.rx + 0.02, BODY_ELLIPSE.cy) === false, 'outside the ellipse');
assert(resolveTouchZone(center) === 'body', 'center of her is the body zone');
assert(resolveTouchZone({ ...center, y: HEAD_Y + 0.15 }) === 'head', 'top of her is the head zone');
assert(resolveTouchZone({ ...center, x: 0.6 }) === '', 'far outside returns no zone');
assert(resolveTouchZone({ x: NaN, y: 0, width: W, height: H }) === '', 'invalid pointer returns no zone');
assert(TOUCH_ZONES.includes('head') && TOUCH_ZONES.includes('hand') && TOUCH_ZONES.includes('body'), 'all three zones are declared');

// Hand zone: clicking a projected hand wins over head and body
const leftHand = { id: 'left', x: -0.2, y: -0.3 };
const rightHand = { id: 'right', x: 0.22, y: 0.5 };
const bothHands = [leftHand, rightHand];
assert(resolveTouchZone({ ...center, x: -0.2, y: -0.3, hands: bothHands }) === 'hand', 'pointing at a hand is the hand zone');
assert(resolveTouchZone({ ...center, x: 0.22, y: 0.5, hands: bothHands }) === 'hand', 'hand zone wins inside the head area');
assert(resolveTouchZone({ ...center, x: 0.22, y: 0.5, hands: [] }) === 'head', 'same point is head without hands');
assert(nearestHandId({ ...center, x: -0.2, y: -0.3, hands: bothHands }) === 'left', 'detects the left hand');
assert(nearestHandId({ ...center, x: 0.22, y: 0.5, hands: bothHands }) === 'right', 'detects the right hand');
assert(nearestHandId({ ...center, x: 0, y: 0, hands: bothHands }) === '', 'center is not on a hand');

// Hand radius scales with canvas size (so the zone feels the same at every app size)
const nearHandX = leftHand.x + HAND_RADIUS_RATIO * 0.9;
assert(resolveTouchZone({ ...center, x: nearHandX, y: leftHand.y, hands: bothHands }) === 'hand', 'inside the hand radius');
const outsideHandX = leftHand.x + HAND_RADIUS_RATIO * 2.3;
assert(resolveTouchZone({ ...center, x: outsideHandX, y: -0.55, hands: bothHands }) === 'body', 'outside the hand radius falls back to body');
const edgeHand = { id: 'left', x: 0, y: -0.3 };
assert(resolveTouchZone({ x: 0.2, y: -0.3, width: W, height: H, hands: [edgeHand] }) === 'hand', 'hand zone at normal size');
assert(resolveTouchZone({ x: 0.2, y: -0.3, width: W * 2, height: H * 2, hands: [edgeHand] }) === 'hand', 'hand zone keeps the same reach at double size');

// Head pat (back and forth over the head)
const pat = createStrokeState();
assert(updateStroke(pat, 100, 1000, true) === false, 'first head move does not pat');
assert(updateStroke(pat, 130, 1050, true) === false, 'second move sets a direction');
assert(updateStroke(pat, 100, 1100, true) === false, 'first reversal counts one');
assert(updateStroke(pat, 130, 1150, true) === true, 'second reversal triggers a head pat');
assert(updateStroke(pat, 160, 1200, true) === false, 'pat does not trigger twice in a row');
assert(updateStroke(pat, 100, 1300, true) === false, 'direction change after trigger starts over');
const slow = createStrokeState();
updateStroke(slow, 100, 1000, true);
updateStroke(slow, 130, 1600, true);
updateStroke(slow, 100, 2200, true);
updateStroke(slow, 130, 2800, true);
assert(slow.count < 2, 'slow movement does not count as a pat');
const away = createStrokeState();
updateStroke(away, 100, 1000, true);
updateStroke(away, 130, 1050, true);
updateStroke(away, 100, 1100, true);
assert(updateStroke(away, 130, 1150, false) === false, 'leaving the head resets the pat');
assert(away.count === 0 && away.dir === 0, 'stroke state resets outside the head');

// Cooldowns for every zone
assert(cooldownReady(0, 1000, ZONE_COOLDOWNS.head) === true, 'first pat has no cooldown');
assert(cooldownReady(1000, 2000, ZONE_COOLDOWNS.head) === false, 'head cooldown blocks a quick repeat');
assert(cooldownReady(1000, 1000 + ZONE_COOLDOWNS.head, ZONE_COOLDOWNS.head) === true, 'head cooldown ends after its time');
assert(cooldownReady(1000, 1000 + ZONE_COOLDOWNS.hand - 1, ZONE_COOLDOWNS.hand) === false, 'hand cooldown blocks a quick repeat');
assert(cooldownReady(1000, 1000 + ZONE_COOLDOWNS.body, ZONE_COOLDOWNS.body) === true, 'body cooldown ends after its time');
assert(Object.values(ZONE_COOLDOWNS).every((value) => value > 0), 'every zone has a cooldown');

console.log('zone tests passed');
