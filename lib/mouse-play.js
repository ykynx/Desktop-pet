'use strict';

const DEFAULT_GAP = 28;

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

function chooseTarget(options) {
  const bounds = options && options.bounds;
  const cursor = options && options.cursor;
  const display = options && options.displayBounds;
  if (!bounds || !cursor || !display) return null;
  const viewWidth = options.viewWidth;
  const viewHeight = options.viewHeight;
  const gap = Number.isFinite(options.gap) ? options.gap : DEFAULT_GAP;
  const panelOffset = Math.max(0, bounds.width - viewWidth);
  const minX = display.x;
  const maxX = display.x + display.width - bounds.width;
  const minY = display.y;
  const maxY = display.y + display.height - bounds.height;
  const centeredX = clamp(cursor.x - viewWidth / 2 - panelOffset, minX, maxX);

  const belowY = cursor.y + gap;
  if (belowY >= minY && belowY <= maxY) {
    return { x: Math.round(centeredX), y: Math.round(belowY), side: 'below' };
  }
  const aboveY = cursor.y - gap - bounds.height;
  if (aboveY >= minY && aboveY <= maxY) {
    return { x: Math.round(centeredX), y: Math.round(aboveY), side: 'above' };
  }
  const rightX = cursor.x + gap - panelOffset;
  if (rightX >= minX && rightX <= maxX) {
    return { x: Math.round(rightX), y: Math.round(clamp(cursor.y - viewHeight / 2, minY, maxY)), side: 'right' };
  }
  const leftX = cursor.x - gap - viewWidth - panelOffset;
  if (leftX >= minX && leftX <= maxX) {
    return { x: Math.round(leftX), y: Math.round(clamp(cursor.y - viewHeight / 2, minY, maxY)), side: 'left' };
  }
  return { x: Math.round(centeredX), y: Math.round(clamp(belowY, minY, maxY)), side: 'fallback' };
}

function stepToward(bounds, target, speed, dt) {
  if (!bounds || !target) return null;
  const dx = target.x - bounds.x;
  const dy = target.y - bounds.y;
  const distance = Math.hypot(dx, dy);
  if (distance <= 0.001) return { x: target.x, y: target.y, distance: 0 };
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 320;
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0.033;
  const step = Math.min(distance, safeSpeed * safeDt);
  return {
    x: Math.round(bounds.x + (dx / distance) * step),
    y: Math.round(bounds.y + (dy / distance) * step),
    distance
  };
}

function cursorOutsideWindow(bounds, cursor, gap) {
  if (!bounds || !cursor) return false;
  const safeGap = Number.isFinite(gap) ? gap : 0;
  const outsideX = cursor.x <= bounds.x - safeGap || cursor.x >= bounds.x + bounds.width + safeGap;
  const outsideY = cursor.y <= bounds.y - safeGap || cursor.y >= bounds.y + bounds.height + safeGap;
  return outsideX || outsideY;
}

module.exports = { DEFAULT_GAP, chooseTarget, stepToward, cursorOutsideWindow };
