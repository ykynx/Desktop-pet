const { ipcRenderer } = require('electron');

const noop = () => {};
const on = () => noop;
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
  setChatOpen: (open) => ipcRenderer.send('screen-chat', Boolean(open)),
  chatStop: noop,
  getAnimations: async () => [],
  getVoiceClips: async () => ({ clips: [] }),
  getMemory: async () => ({ enabled: true, facts: ['Likes green tea', 'Uses Windows 11'] }),
  deleteMemoryFact: async () => true,
  clearMemory: async () => true,
  getSettings: async () => ({
    provider: 'ollama',
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.2',
    language: 'en',
    personality: 'cheerful and helpful',
    appsText: 'Notepad = notepad.exe\nCalculator = calc.exe',
    scale: 1,
    startWithWindows: false,
    sitOnWindows: true,
    mousePlay: true,
    danceToMusic: true,
    perfMode: 'balanced',
    memoryEnabled: true,
    proactiveEnabled: false,
    proactiveMinutes: 15,
    voiceEnabled: true,
    voiceVolume: 1,
    morningGreeting: true,
    waterReminders: true,
    breakReminders: true,
    nightSleepy: true,
    clipVolume: 0.9,
    clipMuted: false,
    talkLess: false,
    voiceProfiles: {},
    hasKey: false,
    keyStatus: { chatgpt: false, claude: false, gemini: false }
  }),
  saveSettings: async () => ({ ok: true, keyStatus: {} }),
  chooseVrm: async () => null,
  getCharacters: async () => ({
    characters: [
      { id: 'default', name: 'Default' },
      { id: 'app:Alia.vrm', name: 'Alia' },
      { id: 'user:Mika.vrm', name: 'Mika' }
    ],
    active: 'default',
    url: './assets/character.vrm',
    secondEnabled: false,
    secondActive: 'default',
    secondUrl: './assets/character.vrm'
  }),
  selectCharacter: async () => ({ ok: true, url: './assets/character.vrm' }),
  setSecondCharacter: async (payload) => ({ ok: true, enabled: Boolean(payload && payload.enabled), active: 'default', url: './assets/character.vrm' }),
  onCharacterUrl: on,
  onMultiWindow: on,
  onWindowSit: (callback) => {
    window.__windowSitCallback = callback;
  },
  claimSpeaker: () => true,
  releaseSpeaker: noop,
  onStopSpeaking: on,
  getUsage: async () => ({ ok: true, cpu: 3.5, memoryMB: 312, processes: 5 }),
  welcomeFinish: async () => ({ ok: true }),
  chatSend: async () => ({ ok: true, text: 'Hello!' }),
  chatReset: async () => true,
  onChatChunk: on,
  pcKeyword: async () => ({ ok: false }),
  pcRequest: async () => ({ ok: true }),
  pcConfirm: async () => ({ ok: true }),
  onPaused: on,
  onIdle: on,
  onTired: on,
  onReaction: on,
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
  addAlarm: async () => ({ ok: true, alarms: [] }),
  deleteAlarm: async () => ({ ok: true, alarms: [] }),
  alarmStop: async (id) => {
    if (alarmStopCallback) alarmStopCallback({ id, snoozed: false });
    return { ok: true };
  },
  alarmSnooze: async (id) => {
    if (alarmStopCallback) alarmStopCallback({ id, snoozed: true });
    return { ok: true };
  },
  onAlarmRing: (callback) => {
    window.__alarmRingCallback = callback;
  },
  onAlarmStop: (callback) => {
    alarmStopCallback = callback;
  },
  onDailyMessage: on,
  onScale: on,
  onFullscreen: on,
  onVrmChanged: on
};
