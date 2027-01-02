'use strict';

// How far the companion window hangs below the target window's top edge when she
// sits on it. This leaves room for her dangling legs inside her own window.
const SIT_EDGE_OVERLAP_RATIO = 0.36;

function edgeOverlap(height) {
  const value = Number.isFinite(height) && height > 0 ? height : 0;
  return Math.round(value * SIT_EDGE_OVERLAP_RATIO);
}

function viewRectFromBounds(bounds, viewWidth) {
  if (!bounds) return null;
  const width = Math.max(0, Math.min(viewWidth, bounds.width));
  return {
    x: bounds.x + bounds.width - width,
    y: bounds.y,
    width,
    height: bounds.height
  };
}

function clampCenter(target, center, margin) {
  const pad = Math.min(margin, target.width / 2);
  const minCenter = target.x + pad;
  const maxCenter = target.x + target.width - pad;
  if (maxCenter < minCenter) return target.x + target.width / 2;
  return Math.max(minCenter, Math.min(maxCenter, center));
}

function sitBounds(bounds, viewWidth, target, margin, overlap) {
  if (!bounds || !target || !(target.width > 0)) return null;
  const gap = Number.isFinite(margin) ? margin : 16;
  const drop = Number.isFinite(overlap) ? Math.max(0, Math.round(overlap)) : 0;
  const viewWidthNow = Math.max(1, Math.min(viewWidth, bounds.width));
  const center = bounds.x + bounds.width - viewWidthNow + viewWidthNow / 2;
  const nextCenter = clampCenter(target, center, gap);
  return {
    x: Math.round(nextCenter - viewWidthNow / 2 - (bounds.width - viewWidthNow)),
    y: Math.round(target.y - bounds.height + drop),
    width: bounds.width,
    height: bounds.height
  };
}

function followBounds(bounds, viewWidth, nextTarget, previousTarget, margin, overlap) {
  if (!bounds || !nextTarget || !previousTarget || !(nextTarget.width > 0)) return null;
  const gap = Number.isFinite(margin) ? margin : 16;
  const drop = Number.isFinite(overlap) ? Math.max(0, Math.round(overlap)) : 0;
  const viewWidthNow = Math.max(1, Math.min(viewWidth, bounds.width));
  const center = bounds.x + bounds.width - viewWidthNow + viewWidthNow / 2;
  const offset = center - previousTarget.x;
  const nextCenter = clampCenter(nextTarget, nextTarget.x + offset, gap);
  return {
    x: Math.round(nextCenter - viewWidthNow / 2 - (bounds.width - viewWidthNow)),
    y: Math.round(nextTarget.y - bounds.height + drop),
    width: bounds.width,
    height: bounds.height
  };
}

function snapPixelTolerance(scaleFactor, snapDip) {
  const scale = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  const dip = Number.isFinite(snapDip) ? snapDip : 36;
  return Math.max(6, Math.round(dip * scale));
}

function walkRange(bounds, viewWidth, area) {
  if (!bounds || !area) return null;
  const viewWidthNow = Math.max(1, Math.min(viewWidth, bounds.width));
  const panelOffset = bounds.width - viewWidthNow;
  const minX = Math.round(area.x - panelOffset);
  const maxX = Math.round(area.x + area.width - bounds.width);
  if (maxX < minX) return { minX: bounds.x, maxX: bounds.x };
  return { minX, maxX };
}

function dropTargetY(workArea, height) {
  if (!workArea) return 0;
  return Math.round(workArea.y + workArea.height - height);
}

module.exports = { SIT_EDGE_OVERLAP_RATIO, edgeOverlap, viewRectFromBounds, sitBounds, followBounds, snapPixelTolerance, walkRange, dropTargetY };
