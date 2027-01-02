const noop = () => {};
const on = () => noop;
let alarmRingCallback = null;
let alarmStopCallback = null;

window.__companionTest = true;
window.companion = {
  setIgnoreMouseEvents: noop,
  dragStart: noop,
  dragEnd: noop,
  dropWindow: noop,
  walkWindow: noop,
  hideWindow: noop,
  exitApp: noop,
  setChatOpen: noop,
  chatStop: noop,
  getAnimations: async () => [],
  getVoiceClips: async () => ({ clips: [] }),
  getMemory: async () => ({ facts: [], history: [] }),
  deleteMemoryFact: async () => true,
  clearMemory: async () => true,
  getSettings: async () => null,
  saveSettings: async () => ({ ok: true }),
  chooseVrm: async () => null,
  getCharacters: async () => ({
    active: 'default',
    url: './assets/character.vrm',
    list: [],
    secondEnabled: false,
    secondActive: 'default',
    secondUrl: './assets/character.vrm'
  }),
  selectCharacter: async () => ({ ok: true, url: './assets/character.vrm' }),
  welcomeFinish: async () => ({ ok: true }),
  chatSend: async () => ({ ok: true, text: 'hi' }),
  chatReset: async () => true,
  pcKeyword: async () => ({ ok: false }),
  pcRequest: async () => ({ ok: true }),
  pcConfirm: async () => ({ ok: true }),
  onPaused: on,
  onIdle: on,
  onTired: on,
  onReaction: on,
  onChatChunk: on,
  onPcMessage: on,
  onPcConfirm: on,
  onTimerDone: on,
  onPlayClip: on,
  onProactive: on,
  onGlobalPointer: on,
  onWalkDone: on,
  mousePlay: async () => ({ ok: true }),
  onMousePlay: (callback) => {
    window.__mousePlayCallback = callback;
  },
  getAlarms: async () => ({ ok: true, alarms: [] }),
  addAlarm: async (payload) => {
    window.__addedAlarm = payload;
    return { ok: true, alarms: [] };
  },
  deleteAlarm: async (id) => {
    window.__deletedAlarm = id;
    return { ok: true, alarms: [] };
  },
  alarmStop: async (id) => {
    window.__alarmStopped = id;
    if (alarmStopCallback) alarmStopCallback({ id, snoozed: false });
    return { ok: true };
  },
  alarmSnooze: async (id) => {
    window.__alarmSnoozed = id;
    if (alarmStopCallback) alarmStopCallback({ id, snoozed: true });
    return { ok: true };
  },
  onAlarmRing: (callback) => {
    alarmRingCallback = callback;
    window.__alarmRingCallback = callback;
  },
  onAlarmStop: (callback) => {
    alarmStopCallback = callback;
    window.__alarmStopCallback = callback;
  },
  onDailyMessage: on,
  onScale: on,
  onFullscreen: on,
  onVrmChanged: on,
  onWindowSit: (callback) => {
    window.__windowSitCallback = callback;
  }
};
