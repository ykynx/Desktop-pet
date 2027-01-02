export const FPS_TABLE = {
  single: {
    low: { active: 20, idle: 12 },
    balanced: { active: 30, idle: 15 }
  },
  dual: {
    low: { active: 15, idle: 9 },
    balanced: { active: 22, idle: 10 }
  }
};

export function fpsFor(options = {}) {
  const perf = options.perfLevel === 'low' ? 'low' : 'balanced';
  const table = options.twoUp ? FPS_TABLE.dual : FPS_TABLE.single;
  const row = table[perf];
  return options.idle ? row.idle : row.active;
}
