'use strict';

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

function placeSecondWindow(options = {}) {
  const workArea = options.workArea || { x: 0, y: 0, width: 1920, height: 1040 };
  const width = Math.max(1, Number(options.width) || 420);
  const height = Math.max(1, Number(options.height) || 640);
  const margin = Number.isFinite(options.margin) ? options.margin : 24;
  const maxX = workArea.x + workArea.width - width;
  const maxY = workArea.y + workArea.height - height;
  let x = workArea.x + margin;
  const main = options.mainBounds;
  if (main) {
    const mainCenter = main.x + main.width / 2;
    const leftCenter = x + width / 2;
    if (Math.abs(mainCenter - leftCenter) < width / 2) {
      x = workArea.x + workArea.width - width - margin;
    }
  }
  return {
    x: Math.round(clamp(x, workArea.x, maxX)),
    y: Math.round(clamp(workArea.y + workArea.height - height, workArea.y, maxY))
  };
}

function resizeKeepBottom(bounds, width, height, workArea) {
  const area = workArea || { x: 0, y: 0, width: 1920, height: 1040 };
  const w = Math.max(1, Number(width) || 420);
  const h = Math.max(1, Number(height) || 640);
  const maxX = area.x + area.width - w;
  const maxY = area.y + area.height - h;
  const x = clamp(bounds ? bounds.x : area.x, area.x, maxX);
  const bottom = bounds ? bounds.y + bounds.height : area.y + area.height;
  const y = clamp(bottom - h, area.y, maxY);
  return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}

module.exports = { placeSecondWindow, resizeKeepBottom };
