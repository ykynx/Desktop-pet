export const TOUCH_ZONES = ['head', 'hand', 'body'];

export const ZONE_COOLDOWNS = {
  head: 2500,
  hand: 2000,
  body: 2500
};

export const BODY_ELLIPSE = { cx: 0, cy: -0.05, rx: 0.36, ry: 0.98 };
export const HEAD_Y = 0.45;
export const HAND_RADIUS_RATIO = 0.115;

export function pointInEllipse(nx, ny, ellipse = BODY_ELLIPSE) {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;
  const { cx, cy, rx, ry } = ellipse || BODY_ELLIPSE;
  if (!(rx > 0) || !(ry > 0)) return false;
  return ((nx - cx) / rx) ** 2 + ((ny - cy) / ry) ** 2 <= 1;
}

function handPixels(hand, width, height) {
  if (!hand || !Number.isFinite(hand.x) || !Number.isFinite(hand.y)) return null;
  return {
    x: (hand.x + 1) * 0.5 * width,
    y: (hand.y + 1) * 0.5 * height
  };
}

export function nearestHandId({ x, y, width, height, hands = [] }) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !(width > 0) || !(height > 0)) return '';
  const px = (x + 1) * 0.5 * width;
  const py = (y + 1) * 0.5 * height;
  const radius = width * HAND_RADIUS_RATIO;
  let best = '';
  let bestDist = radius;
  for (const hand of hands) {
    const point = handPixels(hand, width, height);
    if (!point) continue;
    const dist = Math.hypot(px - point.x, py - point.y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = typeof hand.id === 'string' && hand.id ? hand.id : 'hand';
    }
  }
  return best;
}

export function resolveTouchZone({ x, y, width, height, hands = [], ellipse = BODY_ELLIPSE, headY = HEAD_Y }) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return '';
  if (nearestHandId({ x, y, width, height, hands })) return 'hand';
  if (!pointInEllipse(x, y, ellipse)) return '';
  return y > headY ? 'head' : 'body';
}

export function createStrokeState() {
  return { lastX: 0, lastTime: 0, dir: 0, count: 0 };
}

export function updateStroke(state, x, now, overHead, options = {}) {
  if (!state) return false;
  const minMove = Number.isFinite(options.minMove) ? options.minMove : 2;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 500;
  const strokesNeeded = Number.isFinite(options.strokesNeeded) ? options.strokesNeeded : 2;
  if (!overHead || !Number.isFinite(x) || !Number.isFinite(now)) {
    state.count = 0;
    state.dir = 0;
    state.lastX = Number.isFinite(x) ? x : state.lastX;
    state.lastTime = Number.isFinite(now) ? now : state.lastTime;
    return false;
  }
  const dx = x - state.lastX;
  let triggered = false;
  if (Math.abs(dx) > minMove && now >= state.lastTime && now - state.lastTime < timeoutMs) {
    const dir = Math.sign(dx);
    if (state.dir !== 0 && dir !== state.dir) state.count += 1;
    state.dir = dir;
    if (state.count >= strokesNeeded) {
      triggered = true;
      state.count = 0;
      state.dir = 0;
    }
  }
  state.lastX = x;
  state.lastTime = now;
  return triggered;
}

export function cooldownReady(lastAt, now, cooldownMs) {
  if (!Number.isFinite(lastAt) || lastAt <= 0) return true;
  if (!Number.isFinite(now) || !Number.isFinite(cooldownMs) || cooldownMs <= 0) return true;
  return now - lastAt >= cooldownMs;
}
