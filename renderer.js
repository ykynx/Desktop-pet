import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { resolveTouchZone, nearestHandId, createStrokeState, updateStroke, cooldownReady, ZONE_COOLDOWNS } from './lib/zones.js';
import { createBeatState, resetBeatState, updateBeat, bassEnergy, tempoFromBpm, danceSpeedScale } from './lib/beat.js';
import { fpsFor } from './lib/frames.js';

const api = window.companion;
const canvas = document.getElementById('stage');
const messageEl = document.getElementById('message');

window.addEventListener('error', (event) => {
  showMessage(`Error: ${event.message || 'unknown'}`);
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  showMessage(`Error: ${reason && reason.message ? reason.message : String(reason)}`);
});

const panelEl = document.getElementById('panel');
const chatView = document.getElementById('chatView');
const settingsView = document.getElementById('settingsView');
const messagesEl = document.getElementById('messages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendButton = document.getElementById('sendButton');
const stopButton = document.getElementById('stopButton');
const openSettingsButton = document.getElementById('openSettings');
const closeChatButton = document.getElementById('closeChat');
const newChatButton = document.getElementById('newChat');
const settingsBackButton = document.getElementById('settingsBack');
const providerEl = document.getElementById('provider');
const baseUrlEl = document.getElementById('baseUrl');
const modelEl = document.getElementById('model');
const apiKeyEl = document.getElementById('apiKey');
const keyHintEl = document.getElementById('keyHint');
const languageEl = document.getElementById('language');
const personalityEl = document.getElementById('personality');
const saveSettingsButton = document.getElementById('saveSettings');
const settingsStatusEl = document.getElementById('settingsStatus');
const appsTextEl = document.getElementById('appsText');
const scaleSliderEl = document.getElementById('scaleSlider');
const scaleValueEl = document.getElementById('scaleValue');
const startWithWindowsEl = document.getElementById('startWithWindows');
const sitOnWindowsEl = document.getElementById('sitOnWindows');
const mousePlayEl = document.getElementById('mousePlay');
const danceToMusicEl = document.getElementById('danceToMusic');
const perfModeEl = document.getElementById('perfMode');
const memoryEnabledEl = document.getElementById('memoryEnabled');
const memoryListEl = document.getElementById('memoryList');
const memoryClearEl = document.getElementById('memoryClear');
const proactiveEnabledEl = document.getElementById('proactiveEnabled');
const proactiveMinutesEl = document.getElementById('proactiveMinutes');
const vrmNameEl = document.getElementById('vrmName');
const chooseVrmButton = document.getElementById('chooseVrmButton');
const voiceEnabledEl = document.getElementById('voiceEnabled');
const voiceVolumeEl = document.getElementById('voiceVolume');
const voiceVolumeValueEl = document.getElementById('voiceVolumeValue');
const clipVolumeEl = document.getElementById('clipVolume');
const clipVolumeValueEl = document.getElementById('clipVolumeValue');
const clipMutedEl = document.getElementById('clipMuted');
const talkLessEl = document.getElementById('talkLess');
const subtitleEl = document.getElementById('subtitle');
const subtitleTextEl = document.getElementById('subtitleText');
const zzzEl = document.getElementById('zzz');
const voiceSelectEl = document.getElementById('voiceSelect');
const voicePitchEl = document.getElementById('voicePitch');
const voicePitchValueEl = document.getElementById('voicePitchValue');
const voiceRateEl = document.getElementById('voiceRate');
const voiceRateValueEl = document.getElementById('voiceRateValue');
const testVoiceButton = document.getElementById('testVoiceButton');
const voiceHintEl = document.getElementById('voiceHint');
const morningGreetingEl = document.getElementById('morningGreeting');
const waterRemindersEl = document.getElementById('waterReminders');
const breakRemindersEl = document.getElementById('breakReminders');
const nightSleepyEl = document.getElementById('nightSleepy');
const gameView = document.getElementById('gameView');
const gameCloseButton = document.getElementById('gameClose');
const gameResultEl = document.getElementById('gameResult');
const rpsButtons = Array.from(document.querySelectorAll('[data-rps]'));
const charactersView = document.getElementById('charactersView');
const charactersListEl = document.getElementById('charactersList');
const charactersAddButton = document.getElementById('charactersAdd');
const charactersCloseButton = document.getElementById('charactersClose');
const secondCharacterEnabledEl = document.getElementById('secondCharacterEnabled');
const secondCharactersListEl = document.getElementById('secondCharactersList');
const usageStatusEl = document.getElementById('usageStatus');
const buttonMenuEl = document.getElementById('buttonMenu');
const menuVolumeRow = document.getElementById('menuVolumeRow');
const menuTimerRow = document.getElementById('menuTimerRow');
const menuTimerMinutesEl = document.getElementById('menuTimerMinutes');
const menuTimerStart = document.getElementById('menuTimerStart');
const menuAlarmRow = document.getElementById('menuAlarmRow');
const menuAlarmTimeEl = document.getElementById('menuAlarmTime');
const menuAlarmLabelEl = document.getElementById('menuAlarmLabel');
const menuAlarmRepeatEl = document.getElementById('menuAlarmRepeat');
const menuAlarmAddEl = document.getElementById('menuAlarmAdd');
const menuAlarmListEl = document.getElementById('menuAlarmList');
const alarmBannerEl = document.getElementById('alarmBanner');
const alarmTimeLabelEl = document.getElementById('alarmTimeLabel');
const alarmLabelEl = document.getElementById('alarmLabel');
const alarmSnoozeBtn = document.getElementById('alarmSnoozeBtn');
const alarmStopBtn = document.getElementById('alarmStopBtn');
const toastEl = document.getElementById('toast');
const toastTextEl = document.getElementById('toastText');

const PROVIDER_BASE_URLS = {
  chatgpt: 'https://api.openai.com/v1',
  claude: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  custom: ''
};
const PROVIDER_MODELS = {
  chatgpt: 'gpt-6-luna',
  claude: 'claude-haiku-5-5',
  gemini: 'gemini-3.8-flash',
  ollama: 'llama3.2',
  lmstudio: '',
  custom: ''
};
const PROVIDER_LABELS = {
  chatgpt: 'ChatGPT',
  claude: 'Claude',
  gemini: 'Gemini',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  custom: 'Custom'
};
const KEY_NEEDED = ['chatgpt', 'claude', 'gemini'];
let keyStatus = {};

const BASE_WIDTH = 420;
const BASE_HEIGHT = 640;
const ASPECT = BASE_WIDTH / BASE_HEIGHT;
const bootPerfRaw = new URLSearchParams(window.location.search).get('perf') || 'balanced';
const bootPerf = bootPerfRaw === 'low';
const secondaryMode = new URLSearchParams(window.location.search).get('secondary') === '1';
let multiWindowMode = secondaryMode;

const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !bootPerf, powerPreference: 'low-power' });
renderer.setPixelRatio(1);
renderer.setSize(BASE_WIDTH, BASE_HEIGHT, false);
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(22, ASPECT, 0.05, 30);

scene.add(new THREE.AmbientLight(0xffffff, 1.15));
scene.add(new THREE.HemisphereLight(0xfff5f8, 0x30364a, 0.9));
const keyLight = new THREE.DirectionalLight(0xfff2e6, 1.5);
keyLight.position.set(1.2, 2.4, 3);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xffd6ec, 1.15);
rimLight.position.set(-1.8, 2.2, -2.2);
scene.add(rimLight);
const fillLight = new THREE.DirectionalLight(0xcfe0ff, 0.35);
fillLight.position.set(-1.5, 0.6, 2.5);
scene.add(fillLight);

function createContactShadow() {
  const size = 128;
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = size;
  shadowCanvas.height = size;
  const ctx = shadowCanvas.getContext('2d');
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(0,0,0,0.5)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(shadowCanvas);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.8 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.scale.set(0.95, 0.6, 1);
  mesh.position.set(0, 0.015, 0.05);
  return mesh;
}

const contactShadow = createContactShadow();
if (contactShadow) scene.add(contactShadow);

const lookTarget = new THREE.Object3D();
scene.add(lookTarget);
const slowPointer = new THREE.Vector2(0, 0);

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2(0, 0);
const smoothPointer = new THREE.Vector2(0, 0);

let vrm = null;
let xzSign = 1;
const bones = {};
const extraBones = { leftFoot: null, rightFoot: null };
let hipsRestPosition = new THREE.Vector3();
let floorHipY = 0.15;
let headWorldY = 1.4;

const reactions = { sleep: true, dance: true, tired: true, wave: true };
let idleActive = false;
let tiredActive = false;

let pausedByMain = false;
let dragging = false;
let overBody = false;
let ignoringMouse = true;
let fullscreenActive = false;
let uiScale = 1;

let sleepWeight = 0;
let danceWeight = 0;
let tiredWeight = 0;
let waveWeight = 0;
let happyWeight = 0;
let waveUntil = 0;

let nextGestureAt = 6 + Math.random() * 6;
let gestureStart = 0;
let gestureUntil = 0;
let gestureKind = 0;
let gestureWeight = 0;

const screenPointer = new THREE.Vector2(0, 0);
let overHead = false;
let overHand = false;
let overZone = '';
let overHandSide = '';
const headPatState = createStrokeState();
const lastZoneAt = { head: 0, hand: 0, body: 0 };
let highFiveUntil = 0;
let highFiveWeight = 0;
let highFiveSide = 1;
let shyUntil = 0;
let shyWeight = 0;
let startleUntil = 0;
let startleWeight = 0;
let dragWeight = 0;
let nextAliveAt = 18 + Math.random() * 20;
let walkingUntil = 0;
let walkWeight = 0;
let walkPhase = 0;
let walkSpeedPx = 0;
let turnWeight = 0;
let pendingWalk = null;
let sitUntil = 0;
let landStart = -1;
let sitAliveWeight = 0;
let windowSitActive = false;
let windowSitWeight = 0;
let windowSitEdgeFraction = 0.36;
let edgeWorldY = 0.5;
let zzzShown = false;
let vrmaMixer = null;
let vrmaEntries = [];
let vrmaCurrent = null;
let vrmaCurrentEvent = '';
let vrmaBlend = 0;
let vrmaBlendTarget = 0;
let vrmaFadeDuration = 0.45;
let vrmaEndsAt = 0;
let vrmaEnding = false;
let vrmaFinished = false;
let vrmaTried = false;
let vrmaNextDanceAt = 0;
let vrmaBones = [];
let vrmaBoneNames = new Set();
let vrmaSnapQ = [];
let vrmaRestQ = [];
let vrmaProcedural = new Set();
let vrmaHips = null;
const vrmaSnapHips = new THREE.Vector3();
const vrmaRetiring = [];

const VRMA_MAX_FILES = 12;
const VRMA_FADE_IN = 0.45;
const VRMA_CROSSFADE = 0.4;
const VRMA_FADE_OUT = 0.45;
const VRMA_FADE_BLOCK = 0.2;
let baseRotationY = 0;
let walkDirValue = 0;

let chatOpen = false;
let sending = false;
let talking = false;
let currentUtterance = null;
let mouthWeight = 0;
let currentBotBubble = null;
let language = 'ar';
let voiceEnabled = true;
let voiceVolume = 1;
let menuOpen = false;
let forcedDanceUntil = 0;
let forcedSleepUntil = 0;
let happyUntil = 0;
let toastTimer = null;
let nightSleepyEnabled = true;
let voiceProfiles = {};
let activeCharacterId = 'default';
let availableVoices = [];
let lastVoiceWarnAt = 0;
let clipVolume = 0.9;
let clipMuted = false;
let talkLess = false;
let voiceClips = [];
let clipGroups = {};
let clipAudioCtx = null;
let currentClip = null;
let clipMouthLevel = 0;
let lastClipFile = '';
let lastClipByKey = {};
let lastSpontaneousAt = -999;
let prevDancing = false;
let subtitleTimer = null;
let clipsLoaded = false;
let clipsLoading = null;
let perfLevel = ['low', 'balanced', 'high'].includes(bootPerfRaw) ? bootPerfRaw : 'balanced';
let lastActiveAt = 0;
let usageTimer = null;
let mousePlayActive = false;
let mousePlayUntil = 0;
let mouseWalkWeight = 0;
let mousePlayEnabled = true;
let nextMousePlayAt = 55 + Math.random() * 70;
let alarmRinging = false;
let alarmRingId = '';
let alarmRingNextPulseAt = 0;
let lastHoverCheck = 0;

const DAILY_TEXT = {
  ar: { morning: 'صباح الخير! أتمنى لك يوماً جميلاً.', water: 'حان وقت شرب الماء!', break: 'خذ استراحة قصيرة وتحرّك قليلاً.', food: 'حان وقت الأكل!' },
  fr: { morning: 'Bonjour ! Passe une belle journée.', water: "C'est l'heure de boire de l'eau !", break: 'Prends une petite pause et étire-toi.', food: "C'est l'heure de manger !" },
  en: { morning: 'Good morning! Have a lovely day.', water: 'Time to drink some water!', break: 'Take a short break and stretch a little.', food: "It's time to eat something!" }
};

function showSubtitle(text) {
  if (!text) return;
  subtitleTextEl.textContent = text;
  subtitleEl.classList.remove('hidden');
  if (subtitleTimer) clearTimeout(subtitleTimer);
  subtitleTimer = setTimeout(() => {
    subtitleEl.classList.add('hidden');
    subtitleTimer = null;
  }, 5000);
}

function hideSubtitle() {
  subtitleEl.classList.add('hidden');
  if (subtitleTimer) {
    clearTimeout(subtitleTimer);
    subtitleTimer = null;
  }
}

function stopCurrentClip() {
  if (currentClip) {
    try {
      currentClip.audio.onended = null;
      currentClip.audio.onerror = null;
      currentClip.audio.pause();
    } catch (error) {
      // Ignore stop errors.
    }
    currentClip = null;
    selfAudioQuietUntil = Math.max(selfAudioQuietUntil, performance.now() + SELF_AUDIO_TAIL_MS);
    if (api && api.releaseSpeaker) {
      try {
        api.releaseSpeaker();
      } catch (error) {
        // Ignore.
      }
    }
  }
  clipMouthLevel = 0;
  hideSubtitle();
}

function parseClipGroups(clips) {
  clipGroups = {};
  for (const clip of clips) {
    if (!clip || typeof clip.file !== 'string') continue;
    const base = clip.file.replace(/\.(wav|mp3|ogg|m4a)$/i, '').replace(/__(voices\d*|v\d+)$/i, '');
    const match = base.match(/^(.+)_(\d+)$/);
    const group = (match ? match[1] : base).toLowerCase();
    if (!clipGroups[group]) clipGroups[group] = [];
    clipGroups[group].push(clip);
  }
}

async function loadVoiceClips() {
  if (!api.getVoiceClips) return;
  let clips = [];
  try {
    const data = await api.getVoiceClips();
    clips = data && Array.isArray(data.clips) ? data.clips : [];
  } catch (error) {
    clips = [];
  }
  voiceClips = clips;
  parseClipGroups(clips);
  clipsLoaded = true;
}

function ensureClips() {
  if (clipsLoaded) return Promise.resolve();
  if (!clipsLoading) clipsLoading = loadVoiceClips();
  return clipsLoading;
}

function playEventClip(groups, key, cooldownMs) {
  if (!voiceClips.length) {
    if (!clipsLoaded && !clipsLoading) {
      ensureClips().then(() => {
        if (voiceClips.length) playEventClip(groups, key, 0);
      });
    }
    return false;
  }
  const now = performance.now();
  const cooldownKey = key || String(groups);
  if (cooldownMs && lastClipByKey[cooldownKey] && now - lastClipByKey[cooldownKey] < cooldownMs) return false;
  const list = Array.isArray(groups) ? groups : [groups];
  for (const group of list) {
    const items = clipGroups[String(group).toLowerCase()];
    if (!items || !items.length) continue;
    let pool = items.filter((item) => item.file !== lastClipFile);
    if (!pool.length) pool = items;
    const entry = pool[Math.floor(Math.random() * pool.length)];
    lastClipByKey[cooldownKey] = now;
    playClipFile(entry);
    return true;
  }
  return false;
}

function playClipFile(entry) {
  if (!entry) return false;
  if (clipMuted || clipVolume <= 0) {
    if (entry.text) showSubtitle(entry.text);
    return true;
  }
  stopCurrentClip();
  if (api && api.claimSpeaker) {
    let granted = false;
    try {
      granted = api.claimSpeaker() === true;
    } catch (error) {
      granted = false;
    }
    if (!granted) {
      if (entry.text) showSubtitle(entry.text);
      return true;
    }
  }
  try {
    const audio = new Audio(`./assets/voices/${encodeURIComponent(entry.file)}`);
    audio.volume = Math.min(1, Math.max(0, clipVolume));
    let analyser = null;
    let data = null;
    try {
      if (!clipAudioCtx) clipAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (clipAudioCtx.state === 'suspended') clipAudioCtx.resume().catch(() => {});
      const source = clipAudioCtx.createMediaElementSource(audio);
      analyser = clipAudioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyser.connect(clipAudioCtx.destination);
      data = new Uint8Array(analyser.fftSize);
    } catch (error) {
      analyser = null;
      data = null;
    }
    currentClip = { audio, analyser, data, entry };
    lastClipFile = entry.file;
    if (entry.text) showSubtitle(entry.text);
    const finish = () => {
      if (currentClip && currentClip.audio === audio) stopCurrentClip();
    };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(() => finish());
    return true;
  } catch (error) {
    return false;
  }
}

let clickTimer = null;
let pressScreenX = 0;
let pressScreenY = 0;
let pressTime = 0;
let pressOnBody = false;
let pressZone = '';
let pressHandSide = '';

let audioStream = null;
let audioContext = null;
let audioAnalyser = null;
let audioData = null;
let audioFreqData = null;
let audioStarting = false;
let audioRetryAt = 0;
let loudTime = 0;
let quietTime = 0;
let danceTarget = false;
let danceBpm = 0;
let danceToMusicEnabled = true;
let selfAudioQuietUntil = 0;
let selfSpeechWas = false;
const beatState = createBeatState();
const DANCE_START_SECONDS = 2;
const DANCE_STOP_SECONDS = 2;
const SELF_AUDIO_TAIL_MS = 500;

const restPose = new Map();
const offsetEuler = new THREE.Euler();
const offsetQuat = new THREE.Quaternion();

function captureRest(bone) {
  if (bone) restPose.set(bone, bone.quaternion.clone());
}

function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function noise1(t) {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1;
}

function applyOffset(bone, x, y, z) {
  if (!bone) return;
  const base = restPose.get(bone);
  if (!base) return;
  bone.quaternion.copy(base);
  offsetEuler.set(x * xzSign, y, z * xzSign);
  offsetQuat.setFromEuler(offsetEuler);
  bone.quaternion.multiply(offsetQuat);
}

function setIgnore(value) {
  if (mousePlayActive) value = true;
  if (value === ignoringMouse) return;
  ignoringMouse = value;
  api.setIgnoreMouseEvents(value);
}

function showMessage(text) {
  messageEl.textContent = text;
  messageEl.style.display = 'block';
}

function applyScale(scale) {
  const value = Number.isFinite(scale) ? Math.min(1.6, Math.max(0.6, scale)) : 1;
  uiScale = value;
  canvas.style.width = `${BASE_WIDTH * value}px`;
  canvas.style.height = `${BASE_HEIGHT * value}px`;
  renderer.setSize(BASE_WIDTH * value, BASE_HEIGHT * value, false);
}

const screenFractionPoint = new THREE.Vector3();

function modelScaleY() {
  const scale = vrm && vrm.scene && vrm.scene.scale ? vrm.scene.scale.y : 1;
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function worldYAtScreenFraction(fracFromBottom) {
  const ndcY = fracFromBottom * 2 - 1;
  screenFractionPoint.set(0, ndcY, 0.5).unproject(camera);
  const ox = camera.position.x;
  const oy = camera.position.y;
  const oz = camera.position.z;
  const dz = screenFractionPoint.z - oz;
  if (Math.abs(dz) < 1e-6) return 0;
  const t = -oz / dz;
  return oy + (screenFractionPoint.y - oy) * t;
}

function frameCamera(topY) {
  const aspect = ASPECT;
  camera.aspect = aspect;

  const fov = THREE.MathUtils.degToRad(camera.fov);
  const halfHeight = topY / 2;
  const distance = (halfHeight / Math.tan(fov / 2)) * 1.06;

  camera.position.set(0, halfHeight, distance);
  camera.lookAt(0, halfHeight * 0.98, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  edgeWorldY = worldYAtScreenFraction(windowSitEdgeFraction);
}

function setRtl(lang) {
  language = lang === 'ar' ? 'ar' : lang === 'fr' ? 'fr' : lang;
  const rtl = language === 'ar';
  messagesEl.dir = rtl ? 'rtl' : 'ltr';
  chatInput.dir = rtl ? 'rtl' : 'ltr';
}

const FEMALE_VOICE_RE = /(female|woman|zira|hoda|salma|amira|zeina|hortense|denise|amelie|aurelie|audrey|samantha|susan|victoria|karen|moira|tessa|fiona|hazel|hedda|helena|eva|marie|yaara|google)/i;
const NO_VOICE_TEXT = {
  ar: 'لا يوجد صوت ويندوز مثبت لهذه اللغة. ثبّته من إعدادات ويندوز > الوقت واللغة > الكلام.',
  fr: "Aucune voix Windows n'est installée pour cette langue. Installez-la dans Paramètres Windows > Heure et langue > Parole.",
  en: 'No Windows voice is installed for this language. Install one in Windows Settings > Time & Language > Speech.'
};

function refreshVoices() {
  if (!('speechSynthesis' in window)) return [];
  let voices = [];
  try {
    voices = window.speechSynthesis.getVoices() || [];
  } catch (error) {
    voices = [];
  }
  if (voices.length) availableVoices = voices;
  return availableVoices;
}

function currentVoiceProfile() {
  const key = activeCharacterId || 'default';
  const profile = voiceProfiles[key];
  return {
    voiceURI: profile && typeof profile.voiceURI === 'string' ? profile.voiceURI : '',
    pitch: profile && Number.isFinite(profile.pitch) ? profile.pitch : 1,
    rate: profile && Number.isFinite(profile.rate) ? profile.rate : 1
  };
}

function saveCurrentVoiceProfile(profile) {
  const key = activeCharacterId || 'default';
  voiceProfiles[key] = profile;
}

function pickVoice(lang, preferredURI) {
  refreshVoices();
  const voices = availableVoices;
  if (preferredURI) {
    const exact = voices.find((voice) => voice && (voice.voiceURI === preferredURI || voice.name === preferredURI));
    if (exact) return exact;
  }
  const matching = voices.filter((voice) => voice && voice.lang && voice.lang.toLowerCase().startsWith(lang));
  if (matching.length === 0) return null;
  const female = matching.find((voice) => FEMALE_VOICE_RE.test(voice.name || ''));
  return female || matching[0];
}

function speakWith(text, profile, lang, showMissing) {
  if (!('speechSynthesis' in window)) return false;
  if (api && api.claimSpeaker) {
    let granted = false;
    try {
      granted = api.claimSpeaker() === true;
    } catch (error) {
      granted = false;
    }
    if (!granted) return false;
  }
  try {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 800));
    utterance.lang = lang === 'ar' ? 'ar-SA' : lang === 'fr' ? 'fr-FR' : 'en-US';
    utterance.volume = voiceVolume;
    utterance.pitch = Math.min(2, Math.max(0, profile.pitch));
    utterance.rate = Math.min(2, Math.max(0.5, profile.rate));
    const voice = pickVoice(lang, profile.voiceURI);
    if (voice) {
      utterance.voice = voice;
    } else if (showMissing) {
      const now = performance.now();
      if (now - lastVoiceWarnAt > 300000) {
        lastVoiceWarnAt = now;
        showToast(NO_VOICE_TEXT[language] || NO_VOICE_TEXT.en);
      }
    }
    const releaseVoice = () => {
      if (currentUtterance !== utterance) return;
      currentUtterance = null;
      if (api && api.releaseSpeaker) {
        try {
          api.releaseSpeaker();
        } catch (error) {
          // Ignore.
        }
      }
    };
    utterance.onend = releaseVoice;
    utterance.onerror = releaseVoice;
    currentUtterance = utterance;
    synth.cancel();
    synth.speak(utterance);
    return true;
  } catch (error) {
    currentUtterance = null;
    if (api && api.releaseSpeaker) {
      try {
        api.releaseSpeaker();
      } catch (releaseError) {
        // Ignore.
      }
    }
    return false;
  }
}

function speakReply(text) {
  if (!voiceEnabled || !text) return;
  speakWith(text, currentVoiceProfile(), language, true);
}

async function refreshMemoryList() {
  if (!memoryListEl || !api.getMemory) return;
  let data = { facts: [] };
  try {
    data = await api.getMemory();
  } catch (error) {
    data = { facts: [] };
  }
  const facts = data && Array.isArray(data.facts) ? data.facts : [];
  memoryListEl.innerHTML = '';
  if (!facts.length) {
    memoryListEl.textContent = 'Nothing remembered yet.';
    return;
  }
  for (const fact of facts) {
    const row = document.createElement('div');
    row.className = 'memory-item';
    const label = document.createElement('span');
    label.textContent = fact;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'x';
    remove.addEventListener('click', async () => {
      try {
        await api.deleteMemoryFact(fact);
      } catch (error) {
        // Ignore delete errors.
      }
      refreshMemoryList();
    });
    row.append(label, remove);
    memoryListEl.appendChild(row);
  }
}

if (memoryClearEl) {
  memoryClearEl.addEventListener('click', async () => {
    try {
      await api.clearMemory();
    } catch (error) {
      // Ignore clear errors.
    }
    refreshMemoryList();
  });
}

function populateVoiceSelect(selectedURI) {
  refreshVoices();
  voiceSelectEl.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'Auto (female preferred)';
  voiceSelectEl.appendChild(auto);
  for (const voice of availableVoices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI || voice.name;
    option.textContent = `${voice.name} (${voice.lang})`;
    voiceSelectEl.appendChild(option);
  }
  voiceSelectEl.value = selectedURI || '';
  if (voiceSelectEl.value !== (selectedURI || '')) voiceSelectEl.value = '';
}

function updateVoiceHint() {
  const lang = languageEl.value;
  refreshVoices();
  const has = availableVoices.some((voice) => voice && voice.lang && voice.lang.toLowerCase().startsWith(lang));
  voiceHintEl.textContent = has ? '' : NO_VOICE_TEXT[lang] || NO_VOICE_TEXT.en;
}

function readVoiceControls() {
  return {
    voiceURI: voiceSelectEl.value || '',
    pitch: parseFloat(voicePitchEl.value),
    rate: parseFloat(voiceRateEl.value)
  };
}

function addMessage(role, text) {
  const el = document.createElement('div');
  el.className = `msg ${role}`;
  el.dir = 'auto';
  el.textContent = text;
  messagesEl.appendChild(el);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return el;
}

function ensurePanel() {
  if (secondaryMode || chatOpen) return;
  chatOpen = true;
  panelEl.classList.remove('hidden');
  api.setChatOpen(true);
}

function showView(view) {
  ensurePanel();
  stopUsagePoll();
  chatView.classList.add('hidden');
  settingsView.classList.add('hidden');
  gameView.classList.add('hidden');
  charactersView.classList.add('hidden');
  if (view === 'settings') {
    settingsView.classList.remove('hidden');
    startUsagePoll();
  } else if (view === 'game') {
    gameView.classList.remove('hidden');
  } else if (view === 'characters') {
    charactersView.classList.remove('hidden');
  } else {
    chatView.classList.remove('hidden');
    setTimeout(() => chatInput.focus(), 60);
  }
}

function stopUsagePoll() {
  if (usageTimer) {
    clearInterval(usageTimer);
    usageTimer = null;
  }
}

async function refreshUsageStatus() {
  if (!usageStatusEl || !api || !api.getUsage) return;
  let data = null;
  try {
    data = await api.getUsage();
  } catch (error) {
    data = null;
  }
  if (!data || !data.ok) {
    usageStatusEl.textContent = 'Usage: not available';
    return;
  }
  const cpu = Number.isFinite(data.cpu) ? Math.round(data.cpu * 10) / 10 : 0;
  const ram = Number.isFinite(data.memoryMB) ? data.memoryMB : 0;
  usageStatusEl.textContent = `CPU: ${cpu}% · RAM: ${ram} MB`;
}

function startUsagePoll() {
  stopUsagePoll();
  refreshUsageStatus();
  usageTimer = setInterval(refreshUsageStatus, 2500);
}

function openChat() {
  if (secondaryMode) return;
  showView('chat');
}

function closeChat() {
  if (!chatOpen) return;
  chatOpen = false;
  panelEl.classList.add('hidden');
  api.setChatOpen(false);
  if (document.activeElement === chatInput) chatInput.blur();
}

async function openSettings() {
  ensurePanel();
  try {
    const settings = await api.getSettings();
    providerEl.value = settings.provider;
    baseUrlEl.value = settings.baseUrl;
    modelEl.value = settings.model;
    languageEl.value = settings.language;
    personalityEl.value = settings.personality;
    appsTextEl.value = settings.appsText || '';
    const scaleValue = Number.isFinite(settings.scale) ? settings.scale : 1;
    scaleSliderEl.value = String(scaleValue);
    scaleValueEl.textContent = `${Math.round(scaleValue * 100)}%`;
    startWithWindowsEl.checked = Boolean(settings.startWithWindows);
    sitOnWindowsEl.checked = settings.sitOnWindows !== false;
    mousePlayEl.checked = settings.mousePlay !== false;
    danceToMusicEl.checked = settings.danceToMusic !== false;
    perfModeEl.value = ['low', 'balanced', 'high'].includes(settings.perfMode) ? settings.perfMode : 'balanced';
    memoryEnabledEl.checked = settings.memoryEnabled !== false;
    proactiveEnabledEl.checked = settings.proactiveEnabled === true;
    proactiveMinutesEl.value = String([5, 10, 15, 30, 60].includes(settings.proactiveMinutes) ? settings.proactiveMinutes : 15);
    refreshMemoryList();
    vrmNameEl.textContent = settings.hasCustomVrm && settings.customVrmName
      ? settings.customVrmName
      : 'Using the included character';
    apiKeyEl.value = '';
    keyStatus = settings.keyStatus || {};
    updateKeyHint(settings.provider);
    voiceEnabled = settings.voiceEnabled !== false;
    voiceVolume = Number.isFinite(settings.voiceVolume) ? settings.voiceVolume : 1;
    voiceEnabledEl.checked = voiceEnabled;
    voiceVolumeEl.value = String(voiceVolume);
    voiceVolumeValueEl.textContent = `${Math.round(voiceVolume * 100)}%`;
    morningGreetingEl.checked = settings.morningGreeting !== false;
    waterRemindersEl.checked = settings.waterReminders !== false;
    breakRemindersEl.checked = settings.breakReminders !== false;
    nightSleepyEl.checked = settings.nightSleepy !== false;
    clipVolume = Number.isFinite(settings.clipVolume) ? settings.clipVolume : 0.9;
    clipMuted = settings.clipMuted === true;
    talkLess = settings.talkLess === true;
    clipVolumeEl.value = String(clipVolume);
    clipVolumeValueEl.textContent = `${Math.round(clipVolume * 100)}%`;
    clipMutedEl.checked = clipMuted;
    talkLessEl.checked = talkLess;
    stopCurrentClip();
    voiceProfiles = settings.voiceProfiles && typeof settings.voiceProfiles === 'object' ? settings.voiceProfiles : {};
    try {
      const data = await api.getCharacters();
      activeCharacterId = data && data.active ? data.active : 'default';
    } catch (error) {
      activeCharacterId = 'default';
    }
    if (activeCharacterId === 'legacy') activeCharacterId = 'default';
    const profile = currentVoiceProfile();
    populateVoiceSelect(profile.voiceURI);
    voicePitchEl.value = String(profile.pitch);
    voicePitchValueEl.textContent = profile.pitch.toFixed(1);
    voiceRateEl.value = String(profile.rate);
    voiceRateValueEl.textContent = profile.rate.toFixed(2);
    updateVoiceHint();
  } catch (error) {
    keyHintEl.textContent = 'Could not load settings.';
  }
  settingsStatusEl.textContent = '';
  showView('settings');
}

function updateKeyHint(provider) {
  const has = Boolean(keyStatus[provider]);
  const label = PROVIDER_LABELS[provider] || provider;
  keyHintEl.textContent = has ? `${label} key is saved. Leave blank to keep it.` : 'No key saved.';
  apiKeyEl.placeholder = KEY_NEEDED.includes(provider) ? 'sk-...' : 'Not needed';
}

async function sendChat() {
  if (sending) return;
  const text = chatInput.value.trim();
  if (!text) return;

  chatInput.value = '';
  addMessage('user', text);

  let keyword = null;
  try {
    keyword = await api.pcKeyword(text);
  } catch (error) {
    keyword = null;
  }
  if (keyword && keyword.handled) return;

  if (voiceClips.length) playEventClip(['think'], 'chat-think', 2500);

  const bubble = addMessage('bot', '…');
  currentBotBubble = bubble;
  sending = true;
  talking = false;
  sendButton.disabled = true;
  if (stopButton) stopButton.disabled = false;

  let result;
  try {
    result = await api.chatSend(text);
  } catch (error) {
    result = { ok: false, error: `Request failed: ${error && error.message ? error.message : 'unknown error'}` };
  }

  talking = false;
  sending = false;
  sendButton.disabled = false;
  if (stopButton) stopButton.disabled = true;

  if (result && result.ok && result.action) {
    bubble.remove();
    currentBotBubble = null;
    try {
      await api.pcRequest(result.action);
    } catch (error) {
      // Ignore request errors.
    }
    return;
  }

  if (result && result.ok) {
    if (typeof result.text === 'string' && result.text.length && !bubble.dataset.removed) bubble.textContent = result.text;
    if (bubble.textContent === '…') bubble.textContent = '';
    if (!result.stopped && bubble.textContent) {
      detectMood(bubble.textContent);
      const applyMoodClip = () => {
        if (voiceClips.length) {
          if (moodTargetSurprised > 0) playEventClip(['surprised', 'laugh', 'happy'], 'chat-reply', 1500);
          else if (moodTargetSad > 0) playEventClip(['sad', 'think'], 'chat-reply', 1500);
          else if (moodTargetHappy > 0) playEventClip([Math.random() < 0.5 ? 'laugh' : 'happy', 'cheer', 'compliment'], 'chat-reply', 1500);
          else playEventClip(['compliment', 'done', 'yes', 'think'], 'chat-reply', 1500);
        } else {
          speakReply(bubble.textContent);
        }
      };
      if (clipsLoaded) applyMoodClip();
      else ensureClips().then(applyMoodClip);
    }
  } else {
    bubble.className = 'msg bot error';
    bubble.textContent = (result && result.error) || 'Something went wrong.';
  }
  currentBotBubble = null;
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

chatForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendChat();
});

if (stopButton) {
  stopButton.addEventListener('click', () => {
    if (api.chatStop) api.chatStop();
  });
}

chatInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    sendChat();
  }
});

closeChatButton.addEventListener('click', () => closeChat());
openSettingsButton.addEventListener('click', () => openSettings());
settingsBackButton.addEventListener('click', () => {
  showView('chat');
});
newChatButton.addEventListener('click', () => {
  messagesEl.innerHTML = '';
  if (api.chatReset) api.chatReset();
  chatInput.focus();
});

providerEl.addEventListener('change', () => {
  const provider = providerEl.value;
  if (provider === 'custom') {
    if (!baseUrlEl.value) baseUrlEl.value = 'http://localhost:1234/v1';
  } else {
    baseUrlEl.value = PROVIDER_BASE_URLS[provider] || '';
    modelEl.value = PROVIDER_MODELS[provider] || '';
  }
  updateKeyHint(provider);
});

scaleSliderEl.addEventListener('input', () => {
  scaleValueEl.textContent = `${Math.round(parseFloat(scaleSliderEl.value) * 100)}%`;
});

voiceVolumeEl.addEventListener('input', () => {
  voiceVolumeValueEl.textContent = `${Math.round(parseFloat(voiceVolumeEl.value) * 100)}%`;
});

clipVolumeEl.addEventListener('input', () => {
  clipVolumeValueEl.textContent = `${Math.round(parseFloat(clipVolumeEl.value) * 100)}%`;
});

voicePitchEl.addEventListener('input', () => {
  voicePitchValueEl.textContent = parseFloat(voicePitchEl.value).toFixed(1);
});

voiceRateEl.addEventListener('input', () => {
  voiceRateValueEl.textContent = parseFloat(voiceRateEl.value).toFixed(2);
});

voiceSelectEl.addEventListener('change', () => updateVoiceHint());
languageEl.addEventListener('change', () => updateVoiceHint());

testVoiceButton.addEventListener('click', () => {
  const lang = languageEl.value;
  const sample = lang === 'ar' ? 'مرحبا! هذه تجربة لصوتي.' : lang === 'fr' ? 'Bonjour ! Ceci est un test de ma voix.' : 'Hello! This is a test of my voice.';
  const profile = readVoiceControls();
  refreshVoices();
  const voice = pickVoice(lang, profile.voiceURI);
  updateVoiceHint();
  if (!voice) {
    voiceHintEl.textContent = NO_VOICE_TEXT[lang] || NO_VOICE_TEXT.en;
  }
  speakWith(sample, profile, lang, true);
});

if ('speechSynthesis' in window) {
  try {
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      refreshVoices();
      if (!settingsView.classList.contains('hidden')) {
        populateVoiceSelect(voiceSelectEl.value);
        updateVoiceHint();
      }
    });
  } catch (error) {
    // Ignore voiceschanged errors.
  }
}

chooseVrmButton.addEventListener('click', async () => {
  if (!api.chooseVrm) return;
  chooseVrmButton.disabled = true;
  try {
    const result = await api.chooseVrm();
    if (result && result.ok) {
      vrmNameEl.textContent = result.name;
      if (result.url) loadCharacter(result.url);
      if (chatOpen && !charactersView.classList.contains('hidden')) refreshCharactersList();
    }
  } catch (error) {
    // Ignore chooser errors.
  }
  chooseVrmButton.disabled = false;
});

saveSettingsButton.addEventListener('click', async () => {
  saveCurrentVoiceProfile(readVoiceControls());
  const payload = {
    provider: providerEl.value,
    baseUrl: baseUrlEl.value,
    model: modelEl.value,
    language: languageEl.value,
    personality: personalityEl.value,
    appsText: appsTextEl.value,
    scale: parseFloat(scaleSliderEl.value),
    startWithWindows: startWithWindowsEl.checked,
    sitOnWindows: sitOnWindowsEl.checked,
    mousePlay: mousePlayEl.checked,
    danceToMusic: danceToMusicEl.checked,
    perfMode: perfModeEl.value,
    memoryEnabled: memoryEnabledEl.checked,
    proactiveEnabled: proactiveEnabledEl.checked,
    proactiveMinutes: parseInt(proactiveMinutesEl.value, 10),
    voiceEnabled: voiceEnabledEl.checked,
    voiceVolume: parseFloat(voiceVolumeEl.value),
    morningGreeting: morningGreetingEl.checked,
    waterReminders: waterRemindersEl.checked,
    breakReminders: breakRemindersEl.checked,
    nightSleepy: nightSleepyEl.checked,
    clipVolume: parseFloat(clipVolumeEl.value),
    clipMuted: clipMutedEl.checked,
    talkLess: talkLessEl.checked,
    voiceProfiles,
    apiKey: apiKeyEl.value
  };
  let result;
  try {
    result = await api.saveSettings(payload);
  } catch (error) {
    result = { ok: false, error: 'Could not save settings.' };
  }
  if (!result || !result.ok) {
    settingsStatusEl.textContent = (result && result.error) || 'Could not save settings.';
    return;
  }
  apiKeyEl.value = '';
  if (result.keyStatus) keyStatus = result.keyStatus;
  updateKeyHint(providerEl.value);
  settingsStatusEl.textContent = 'Saved.';
  voiceEnabled = voiceEnabledEl.checked;
  voiceVolume = parseFloat(voiceVolumeEl.value);
  nightSleepyEnabled = nightSleepyEl.checked;
  clipVolume = parseFloat(clipVolumeEl.value);
  clipMuted = clipMutedEl.checked;
  talkLess = talkLessEl.checked;
  mousePlayEnabled = mousePlayEl.checked;
  if (!mousePlayEnabled && mousePlayActive) mousePlayActive = false;
  danceToMusicEnabled = danceToMusicEl.checked;
  if (!danceToMusicEnabled) {
    danceTarget = false;
    loudTime = 0;
    quietTime = 0;
    stopAudioWatch();
  } else if (reactions.dance) {
    ensureAudioWatch();
  }
  if (clipMuted) stopCurrentClip();
  setRtl(languageEl.value);
  setTimeout(() => {
    settingsView.classList.add('hidden');
    chatView.classList.remove('hidden');
  }, 500);
});

async function startAudioWatch() {
  if (secondaryMode || audioStream || audioStarting || !reactions.dance || !danceToMusicEnabled) return;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') return;

  audioStarting = true;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });

    if (!reactions.dance || !danceToMusicEnabled || stream.getAudioTracks().length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      if (reactions.dance && danceToMusicEnabled) audioRetryAt = performance.now() + 3000;
      return;
    }

    audioStream = stream;
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    audioAnalyser = audioContext.createAnalyser();
    audioAnalyser.fftSize = 1024;
    audioAnalyser.smoothingTimeConstant = 0.35;
    source.connect(audioAnalyser);
    audioData = new Uint8Array(audioAnalyser.fftSize);
    audioFreqData = new Uint8Array(audioAnalyser.frequencyBinCount);
    stream.getVideoTracks().forEach((track) => track.stop());

    if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});

    stream.getAudioTracks().forEach((track) => {
      track.addEventListener('ended', () => stopAudioWatch());
    });
  } catch (error) {
    audioRetryAt = performance.now() + 4000;
  } finally {
    audioStarting = false;
  }
}

function stopAudioWatch() {
  danceTarget = false;
  loudTime = 0;
  quietTime = 0;
  danceBpm = 0;
  resetBeatState(beatState);

  if (audioStream) {
    audioStream.getTracks().forEach((track) => track.stop());
    audioStream = null;
  }
  if (audioContext) {
    audioContext.close().catch(() => {});
    audioContext = null;
  }
  audioAnalyser = null;
  audioData = null;
  audioFreqData = null;
}

function ensureAudioWatch() {
  if (secondaryMode || !reactions.dance || !danceToMusicEnabled) return;

  if (audioStream) {
    if (audioContext && audioContext.state === 'suspended') audioContext.resume().catch(() => {});
    return;
  }

  if (performance.now() < audioRetryAt) return;
  startAudioWatch();
}

function updateAudio(dt) {
  if (!audioAnalyser || !audioData) {
    danceTarget = false;
    return;
  }
  const nowMs = performance.now();
  const speechNow = Boolean(window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending));
  if (selfSpeechWas && !speechNow) {
    selfAudioQuietUntil = Math.max(selfAudioQuietUntil, nowMs + SELF_AUDIO_TAIL_MS);
  }
  selfSpeechWas = speechNow;
  if (!danceToMusicEnabled) {
    danceTarget = false;
    loudTime = 0;
    quietTime = 0;
    return;
  }
  // Her own voice clips, her speech and the loopback tail must not start or stop the dance.
  if (currentClip || talking || speechNow || nowMs < selfAudioQuietUntil) return;

  audioAnalyser.getByteTimeDomainData(audioData);
  let sum = 0;
  for (let i = 0; i < audioData.length; i++) {
    const value = (audioData[i] - 128) / 128;
    sum += value * value;
  }
  const rms = Math.sqrt(sum / audioData.length);

  if (audioFreqData) {
    audioAnalyser.getByteFrequencyData(audioFreqData);
    const bass = bassEnergy(audioFreqData, audioContext ? audioContext.sampleRate : 48000);
    updateBeat(beatState, bass, nowMs);
    if (beatState.bpm > 0) danceBpm = beatState.bpm;
  }

  if (rms > 0.015) {
    loudTime += dt;
    quietTime = 0;
    if (loudTime >= DANCE_START_SECONDS) danceTarget = true;
  } else {
    quietTime += dt;
    loudTime = 0;
    if (quietTime >= DANCE_STOP_SECONDS) danceTarget = false;
  }
}

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

function downscaleTextures(root, maxSize) {
  const seen = new Set();
  root.traverse((object) => {
    const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
    for (const material of materials) {
      if (!material) continue;
      for (const key of Object.keys(material)) {
        const value = material[key];
        if (!value || !value.isTexture || !value.image || seen.has(value)) continue;
        const image = value.image;
        const w = image.width || 0;
        const h = image.height || 0;
        if (!w || !h || (w <= maxSize && h <= maxSize)) continue;
        seen.add(value);
        try {
          const scale = maxSize / Math.max(w, h);
          const cw = Math.max(1, Math.round(w * scale));
          const ch = Math.max(1, Math.round(h * scale));
          const c = document.createElement('canvas');
          c.width = cw;
          c.height = ch;
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          ctx.drawImage(image, 0, 0, cw, ch);
          value.image = c;
          value.needsUpdate = true;
        } catch (error) {
          // Keep the original texture.
        }
      }
    }
  });
}

function loadCharacter(url) {
  if (vrm) {
    scene.remove(vrm.scene);
    vrm = null;
    restPose.clear();
    Object.keys(bones).forEach((key) => {
      delete bones[key];
    });
    sleepWeight = 0;
    danceWeight = 0;
    tiredWeight = 0;
    waveWeight = 0;
    mouthWeight = 0;
    highFiveUntil = 0;
    highFiveWeight = 0;
    shyUntil = 0;
    shyWeight = 0;
    startleUntil = 0;
    startleWeight = 0;
    sitAliveWeight = 0;
    windowSitWeight = 0;
    extraBones.leftFoot = null;
    extraBones.rightFoot = null;
    if (zzzEl) {
      zzzEl.classList.add('hidden');
      zzzShown = false;
    }
  }

  messageEl.style.display = 'block';
  messageEl.textContent = 'Loading...';
  vrmaMixer = null;
  vrmaEntries = [];
  vrmaCurrent = null;
  vrmaCurrentEvent = '';
  vrmaBlend = 0;
  vrmaBlendTarget = 0;
  vrmaEnding = false;
  vrmaFinished = false;
  vrmaTried = false;
  vrmaNextDanceAt = 0;
  vrmaBones = [];
  vrmaBoneNames = new Set();
  vrmaSnapQ = [];
  vrmaRestQ = [];
  vrmaProcedural = new Set();
  vrmaHips = null;
  vrmaRetiring.length = 0;
  walkingUntil = 0;
  pendingWalk = null;
  sitUntil = 0;

  loader.load(
    url,
    (gltf) => {
    try {
    vrm = gltf.userData.vrm;
    if (!vrm) {
      showMessage('The character file is not a valid VRM model.');
      return;
    }

    try {
      if (VRMUtils && typeof VRMUtils.removeUnnecessaryVertices === 'function') VRMUtils.removeUnnecessaryVertices(gltf.scene);
      if (VRMUtils && typeof VRMUtils.combineSkeletons === 'function') VRMUtils.combineSkeletons(gltf.scene);
      downscaleTextures(gltf.scene, bootPerf ? 1024 : 2048);
    } catch (error) {
      // Optimizations are optional.
    }

    const isVrm0 = vrm.meta && vrm.meta.metaVersion === '0';
    if (isVrm0) {
      vrm.scene.rotation.y = Math.PI;
      xzSign = -1;
      baseRotationY = Math.PI;
    } else {
      xzSign = 1;
      baseRotationY = 0;
    }

    vrm.scene.traverse((object) => {
      if (object.isMesh || object.isSkinnedMesh) object.frustumCulled = false;
    });

    scene.add(vrm.scene);
    vrm.scene.updateWorldMatrix(true, true);

    const humanoid = vrm.humanoid;
    bones.hips = humanoid.getNormalizedBoneNode('hips');
    bones.spine = humanoid.getNormalizedBoneNode('spine');
    bones.chest = humanoid.getNormalizedBoneNode('chest') || humanoid.getNormalizedBoneNode('upperChest');
    bones.neck = humanoid.getNormalizedBoneNode('neck');
    bones.head = humanoid.getNormalizedBoneNode('head');
    bones.leftUpperArm = humanoid.getNormalizedBoneNode('leftUpperArm');
    bones.leftLowerArm = humanoid.getNormalizedBoneNode('leftLowerArm');
    bones.rightUpperArm = humanoid.getNormalizedBoneNode('rightUpperArm');
    bones.rightLowerArm = humanoid.getNormalizedBoneNode('rightLowerArm');
    bones.leftHand = humanoid.getNormalizedBoneNode('leftHand');
    bones.rightHand = humanoid.getNormalizedBoneNode('rightHand');
    bones.leftUpperLeg = humanoid.getNormalizedBoneNode('leftUpperLeg');
    bones.leftLowerLeg = humanoid.getNormalizedBoneNode('leftLowerLeg');
    bones.rightUpperLeg = humanoid.getNormalizedBoneNode('rightUpperLeg');
    bones.rightLowerLeg = humanoid.getNormalizedBoneNode('rightLowerLeg');
    bones.leftIndexProximal = humanoid.getNormalizedBoneNode('leftIndexProximal');
    bones.leftMiddleProximal = humanoid.getNormalizedBoneNode('leftMiddleProximal');
    bones.leftRingProximal = humanoid.getNormalizedBoneNode('leftRingProximal');
    bones.leftLittleProximal = humanoid.getNormalizedBoneNode('leftLittleProximal');
    bones.rightIndexProximal = humanoid.getNormalizedBoneNode('rightIndexProximal');
    bones.rightMiddleProximal = humanoid.getNormalizedBoneNode('rightMiddleProximal');
    bones.rightRingProximal = humanoid.getNormalizedBoneNode('rightRingProximal');
    bones.rightLittleProximal = humanoid.getNormalizedBoneNode('rightLittleProximal');
    extraBones.leftFoot = humanoid.getNormalizedBoneNode('leftFoot');
    extraBones.rightFoot = humanoid.getNormalizedBoneNode('rightFoot');

    Object.values(bones).forEach(captureRest);

    if (bones.hips) {
      hipsRestPosition.copy(bones.hips.position);
      floorHipY = Math.min(0.24, Math.max(0.11, hipsRestPosition.y * 0.19));
    }

    const headPosition = new THREE.Vector3();
    const rawHead = humanoid.getRawBoneNode('head');
    if (rawHead) {
      rawHead.getWorldPosition(headPosition);
    } else if (bones.head) {
      bones.head.getWorldPosition(headPosition);
    }
    headWorldY = rawHead || bones.head ? headPosition.y : 1.35;

    const topY = Math.max(headWorldY + 0.22, 1.2);
    frameCamera(topY);

    lookTarget.position.set(0, headWorldY, 1.6);

    if (vrm.lookAt) {
      vrm.lookAt.target = lookTarget;
    }

    messageEl.style.display = 'none';
    collectVrmaBones();
    setupVrma();
    } catch (error) {
      showMessage(`Load error: ${error && error.message ? error.message : String(error)}`);
    }
    },
    undefined,
    (error) => {
      console.error(error);
      showMessage(`Could not load the character model. ${error && error.message ? error.message : ''}`.trim());
    }
  );
}

function collectVrmaBones() {
  vrmaBones = [];
  vrmaBoneNames = new Set();
  vrmaSnapQ = [];
  vrmaRestQ = [];
  vrmaProcedural = new Set();
  vrmaHips = null;
  if (!vrm || !vrm.humanoid) return;
  for (const key of Object.keys(bones)) {
    if (bones[key]) vrmaProcedural.add(bones[key]);
  }
  const normalized = vrm.humanoid.normalizedHumanBones || {};
  for (const key of Object.keys(normalized)) {
    const bone = normalized[key];
    const node = bone && bone.node;
    if (!node || !node.isObject3D || !node.quaternion) continue;
    if (vrmaBones.includes(node)) continue;
    vrmaBones.push(node);
    vrmaBoneNames.add(node.name);
    vrmaSnapQ.push(new THREE.Quaternion());
    vrmaRestQ.push(node.quaternion.clone());
  }
  vrmaHips = vrm.humanoid.getNormalizedBoneNode('hips') || null;
  if (vrmaHips && !vrmaBoneNames.has(vrmaHips.name)) {
    vrmaBones.push(vrmaHips);
    vrmaBoneNames.add(vrmaHips.name);
    vrmaSnapQ.push(new THREE.Quaternion());
    vrmaRestQ.push(vrmaHips.quaternion.clone());
  }
}

function normalizeVrmaList(data) {
  const raw = Array.isArray(data) ? data : (data && Array.isArray(data.clips) ? data.clips : []);
  const list = [];
  for (const item of raw) {
    let file = '';
    let events = [];
    if (typeof item === 'string') {
      file = item;
    } else if (item && typeof item === 'object') {
      file = typeof item.file === 'string' ? item.file : '';
      events = Array.isArray(item.events)
        ? item.events.filter((event) => typeof event === 'string').map((event) => event.toLowerCase())
        : [];
    }
    if (!file || !file.toLowerCase().endsWith('.vrma')) continue;
    if (!events.length) events = ['idle'];
    list.push({ file, events });
  }
  return list;
}

function captureProceduralPose() {
  for (let i = 0; i < vrmaBones.length; i++) {
    const node = vrmaBones[i];
    // Bones the procedural code never touches go back to their rest angle, so a
    // .vrma clip never leaves a stale pose behind after it fades out.
    if (!vrmaProcedural.has(node)) node.quaternion.copy(vrmaRestQ[i]);
    vrmaSnapQ[i].copy(node.quaternion);
  }
  if (vrmaHips) vrmaSnapHips.copy(vrmaHips.position);
}

function restoreProceduralPose() {
  for (let i = 0; i < vrmaBones.length; i++) {
    vrmaBones[i].quaternion.copy(vrmaSnapQ[i]);
  }
  if (vrmaHips) vrmaHips.position.copy(vrmaSnapHips);
}

async function setupVrma() {
  if (vrmaTried || !vrm || !api.getAnimations) return;
  vrmaTried = true;
  const targetVrm = vrm;
  let list = [];
  try {
    list = normalizeVrmaList(await api.getAnimations());
  } catch (error) {
    list = [];
  }
  if (!list.length || vrm !== targetVrm) return;
  if (!vrmaBones.length) collectVrmaBones();
  let animationModule;
  try {
    animationModule = await import('@pixiv/three-vrm-animation');
  } catch (error) {
    return;
  }
  const animLoader = new GLTFLoader();
  animLoader.register((parser) => new animationModule.VRMAnimationLoaderPlugin(parser));
  const loadOne = (name) => new Promise((resolve) => {
    animLoader.load(
      `./assets/animations/${encodeURIComponent(name)}`,
      (gltf) => {
        try {
          const vrmAnimations = gltf.userData.vrmAnimations;
          if (!vrmAnimations || !vrmAnimations[0] || !vrm) {
            resolve(null);
            return;
          }
          const clip = animationModule.createVRMAnimationClip(vrmAnimations[0], vrm);
          if (!clip || !Array.isArray(clip.tracks)) {
            resolve(null);
            return;
          }
          // Body only: facial expressions and look-at stay procedural, so blinking,
          // mouth movement and looking at the mouse keep working during a .vrma.
          clip.tracks = clip.tracks.filter((track) => {
            const match = /^(.*)\.(quaternion|position)$/.exec(track.name || '');
            if (!match || !vrmaBoneNames.has(match[1])) return false;
            if (match[2] === 'position') return Boolean(vrmaHips && match[1] === vrmaHips.name);
            return true;
          });
          if (!clip.tracks.length) {
            resolve(null);
            return;
          }
          let maxTime = 0;
          for (const track of clip.tracks) {
            if (!track.times || !track.times.length) continue;
            const last = track.times[track.times.length - 1];
            if (Number.isFinite(last) && last > maxTime) maxTime = last;
          }
          if (!(clip.duration > 0)) clip.duration = maxTime;
          if (!(clip.duration > 0.05)) {
            resolve(null);
            return;
          }
          resolve(clip);
        } catch (error) {
          resolve(null);
        }
      },
      undefined,
      () => resolve(null)
    );
  });
  const clips = [];
  for (const item of list.slice(0, VRMA_MAX_FILES)) {
    if (vrm !== targetVrm) return;
    const clip = await loadOne(item.file);
    if (!clip) continue;
    const boundNames = new Set();
    for (const track of clip.tracks) {
      const match = /^(.*)\.(quaternion|position)$/.exec(track.name || '');
      if (match) boundNames.add(match[1]);
    }
    const bound = new Set(vrmaBones.filter((node) => boundNames.has(node.name)));
    clips.push({ file: item.file, events: item.events, clip, duration: clip.duration, bound });
  }
  if (!clips.length || vrm !== targetVrm || !vrmaBones.length) return;
  try {
    vrmaMixer = new THREE.AnimationMixer(targetVrm.scene);
    vrmaEntries = clips.map((item) => {
      const action = vrmaMixer.clipAction(item.clip);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      return { file: item.file, events: item.events, duration: item.duration, bound: item.bound, action };
    });
    vrmaCurrent = null;
    vrmaCurrentEvent = '';
    vrmaBlend = 0;
    vrmaBlendTarget = 0;
    vrmaEnding = false;
    vrmaFinished = false;
    vrmaRetiring.length = 0;
    vrmaMixer.addEventListener('finished', (event) => {
      if (vrmaCurrent && event.action === vrmaCurrent.action) {
        vrmaFinished = true;
      }
    });
  } catch (error) {
    vrmaMixer = null;
    vrmaEntries = [];
  }
}

function vrmaHasEvent(event) {
  if (!vrmaMixer) return false;
  return vrmaEntries.some((entry) => entry.events.includes(event));
}

function vrmaIsBlocked() {
  // Walking, dragging, sitting, sleeping, mouse play, alarms and touch reactions always take priority over a .vrma clip.
  return dragging || mousePlayActive || alarmRinging || elapsed < walkingUntil || Boolean(pendingWalk) || windowSitWeight > 0.12 || sitAliveWeight > 0.12 || sleepWeight > 0.12 || highFiveWeight > 0.1 || shyWeight > 0.1 || startleWeight > 0.1;
}

function vrmaIsCalm() {
  // Idle clips only start when nothing else is happening (landing bounce and drag sway settle first).
  return !vrmaIsBlocked() && !chatOpen && dragWeight < 0.3 && landStart < 0 && danceWeight < 0.3 && waveWeight < 0.25;
}

function startVrmaEvent(event) {
  if (!vrmaMixer || !vrm || !vrmaEntries.length) return null;
  const candidates = vrmaEntries.filter((entry) => entry.events.includes(event));
  if (!candidates.length) return null;
  let entry = candidates[Math.floor(Math.random() * candidates.length)];
  if (candidates.length > 1 && vrmaCurrent && entry === vrmaCurrent) {
    const others = candidates.filter((item) => item !== vrmaCurrent);
    entry = others[Math.floor(Math.random() * others.length)];
  }
  const action = entry.action;
  const previous = vrmaCurrent && vrmaCurrent.action !== action ? vrmaCurrent.action : null;
  for (let i = vrmaRetiring.length - 1; i >= 0; i--) {
    if (vrmaRetiring[i].action === action) vrmaRetiring.splice(i, 1);
  }
  if (previous) {
    // Smooth crossfade from the old clip into the new one, then retire the old clip.
    if (!vrmaRetiring.some((item) => item.action === previous)) {
      vrmaRetiring.push({ action: previous, at: elapsed + VRMA_CROSSFADE + 0.2 });
    }
    try {
      previous.fadeOut(VRMA_CROSSFADE);
    } catch (error) {
      // The old clip may already be stopped.
    }
  }
  action.reset();
  action.enabled = true;
  action.setLoop(event === 'idle' ? THREE.LoopRepeat : THREE.LoopOnce, event === 'idle' ? Infinity : 1);
  action.clampWhenFinished = event !== 'idle';
  action.setEffectiveTimeScale(1);
  action.setEffectiveWeight(1);
  action.play();
  if (previous) action.fadeIn(VRMA_CROSSFADE);
  vrmaCurrent = entry;
  vrmaCurrentEvent = event;
  vrmaBlendTarget = 1;
  vrmaEnding = false;
  vrmaFinished = false;
  vrmaEndsAt = event === 'idle' ? Infinity : elapsed + entry.duration;
  if (event === 'dance') vrmaNextDanceAt = elapsed + entry.duration + 0.2;
  return entry;
}

function playVrmaEvent(event) {
  if (!vrmaMixer || !vrm || !vrmaEntries.length) return 0;
  if (!vrmaHasEvent(event)) return 0;
  if (vrmaIsBlocked()) return 0;
  const entry = startVrmaEvent(event);
  return entry ? entry.duration : 0;
}

function requestVrmaFadeOut(duration) {
  if (!vrmaCurrent) return;
  if (vrmaBlendTarget === 0) {
    vrmaFadeDuration = Math.min(vrmaFadeDuration, duration);
    return;
  }
  vrmaBlendTarget = 0;
  vrmaFadeDuration = duration;
  vrmaEnding = true;
}

function finishVrmaEvent(duration) {
  if (!vrmaCurrent || vrmaCurrentEvent === 'idle') return;
  vrmaEnding = true;
  if (vrmaIsCalm() && vrmaHasEvent('idle')) {
    if (startVrmaEvent('idle')) return;
  }
  requestVrmaFadeOut(duration);
  vrmaEnding = true;
}

function updateVrma(dt) {
  if (!vrm || !vrmaMixer || !vrmaEntries.length) return;

  // Keep a fresh copy of the live procedural pose. The .vrma layer is always blended
  // on top of it, so procedural walking, dragging, sitting and sleeping keep working.
  captureProceduralPose();

  for (let i = vrmaRetiring.length - 1; i >= 0; i--) {
    const item = vrmaRetiring[i];
    if (vrmaCurrent && item.action === vrmaCurrent.action) {
      vrmaRetiring.splice(i, 1);
      continue;
    }
    if (elapsed < item.at) continue;
    vrmaRetiring.splice(i, 1);
    try {
      item.action.stop();
    } catch (error) {
      // Ignore.
    }
    restoreProceduralPose();
  }

  const blocked = vrmaIsBlocked();
  const calm = vrmaIsCalm();

  if (vrmaCurrent) {
    if (vrmaFinished) {
      vrmaFinished = false;
      finishVrmaEvent(VRMA_FADE_OUT);
    }
    if (vrmaCurrent && blocked && vrmaBlendTarget !== 0) {
      // Walking, dragging, sitting or sleeping always win over a .vrma.
      requestVrmaFadeOut(VRMA_FADE_BLOCK);
    } else if (vrmaCurrent && vrmaCurrentEvent === 'idle') {
      if (!calm && vrmaBlendTarget !== 0) requestVrmaFadeOut(VRMA_FADE_OUT);
    } else if (vrmaCurrent && !vrmaEnding) {
      const fadeLead = Math.min(VRMA_FADE_OUT, Math.max(0.12, vrmaCurrent.duration * 0.4));
      if (elapsed >= vrmaEndsAt - fadeLead) finishVrmaEvent(VRMA_FADE_OUT);
    }
  } else if (calm && vrmaHasEvent('idle')) {
    // Ambient idle clip: used when calm, and quickly replaced whenever she walks,
    // is dragged, sits or sleeps.
    startVrmaEvent('idle');
  }

  if (vrmaBlendTarget > 0) {
    vrmaBlend = Math.min(1, vrmaBlend + dt / VRMA_FADE_IN);
  } else {
    vrmaBlend = Math.max(0, vrmaBlend - dt / Math.max(0.05, vrmaFadeDuration));
  }

  if (vrmaCurrent && vrmaBlendTarget === 0 && vrmaBlend <= 0.0005) {
    const ending = vrmaCurrent.action;
    vrmaCurrent = null;
    vrmaCurrentEvent = '';
    vrmaEnding = false;
    vrmaBlend = 0;
    try {
      ending.stop();
    } catch (error) {
      // Ignore.
    }
    restoreProceduralPose();
    return;
  }

  if (!vrmaCurrent) return;

  vrmaMixer.update(dt);

  const bound = vrmaCurrent.bound;
  for (let i = 0; i < vrmaBones.length; i++) {
    const node = vrmaBones[i];
    if (bound.has(node)) {
      // blend 0 = live procedural pose, blend 1 = the .vrma clip
      node.quaternion.slerp(vrmaSnapQ[i], 1 - vrmaBlend);
    } else {
      node.quaternion.copy(vrmaSnapQ[i]);
    }
  }
  if (vrmaHips) {
    if (bound.has(vrmaHips)) {
      vrmaHips.position.lerp(vrmaSnapHips, 1 - vrmaBlend);
    } else {
      vrmaHips.position.copy(vrmaSnapHips);
    }
  }
}

const zonePoint = new THREE.Vector3();

function projectHandToNdc(bone) {
  if (!bone || !vrm || !camera) return null;
  try {
    bone.getWorldPosition(zonePoint);
    zonePoint.project(camera);
    if (!Number.isFinite(zonePoint.x) || !Number.isFinite(zonePoint.y) || zonePoint.z >= 1) return null;
    return { x: zonePoint.x, y: zonePoint.y };
  } catch (error) {
    return null;
  }
}

const touchPoint = new THREE.Vector3();

function computeTouchShape() {
  if (!vrm) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (p) => {
    if (!p) return;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  };
  const bodyBones = [bones.head, bones.neck, bones.chest, bones.hips, bones.leftHand, bones.rightHand, bones.leftLowerLeg, bones.rightLowerLeg, extraBones.leftFoot, extraBones.rightFoot];
  for (const bone of bodyBones) include(projectHandToNdc(bone));
  const headNdc = projectHandToNdc(bones.head);
  if (bones.head) {
    try {
      bones.head.getWorldPosition(touchPoint);
      touchPoint.y += Math.max(0.08, headWorldY * 0.14);
      touchPoint.project(camera);
      if (Number.isFinite(touchPoint.x) && Number.isFinite(touchPoint.y) && touchPoint.z < 1) {
        include({ x: touchPoint.x, y: touchPoint.y });
      }
    } catch (error) {
      // Keep the bone bounds.
    }
  }
  if (!Number.isFinite(minX)) return null;
  return {
    ellipse: {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      rx: Math.max(0.2, (maxX - minX) / 2 + 0.06),
      ry: Math.max(0.22, (maxY - minY) / 2 + 0.05)
    },
    headY: headNdc ? headNdc.y - 0.12 : 0.45
  };
}

function updateHover() {
  if (dragging) return;
  if (!vrm) {
    setIgnore(true);
    return;
  }

  const rect = canvas.getBoundingClientRect();
  const hands = [];
  const leftHand = projectHandToNdc(bones.leftHand);
  if (leftHand) hands.push({ id: 'left', x: leftHand.x, y: leftHand.y });
  const rightHand = projectHandToNdc(bones.rightHand);
  if (rightHand) hands.push({ id: 'right', x: rightHand.x, y: rightHand.y });
  const query = { x: pointerNdc.x, y: pointerNdc.y, width: rect.width, height: rect.height, hands };
  const shape = computeTouchShape();
  if (shape) {
    query.ellipse = shape.ellipse;
    query.headY = shape.headY;
  }
  const zone = resolveTouchZone(query);
  overZone = zone;
  overBody = zone !== '';
  overHead = zone === 'head';
  overHand = zone === 'hand';
  overHandSide = overHand ? nearestHandId(query) : '';
  document.body.style.cursor = overBody ? 'grab' : 'default';
  setIgnore(!overBody);
}

function cancelPendingClick() {
  if (clickTimer) {
    clearTimeout(clickTimer);
    clickTimer = null;
  }
}

function handleZoneClick(zone, handSide) {
  const now = performance.now();
  if (zone === 'hand' && cooldownReady(lastZoneAt.hand, now, ZONE_COOLDOWNS.hand)) {
    lastZoneAt.hand = now;
    highFiveSide = handSide === 'left' ? -1 : 1;
    highFiveUntil = elapsed + 1.4;
    happyUntil = Math.max(happyUntil, elapsed + 2.2);
    playEventClip(['highfive', 'high_five', 'cheer', 'laugh', 'happy'], 'highfive', ZONE_COOLDOWNS.hand);
    return;
  }
  if (zone === 'body' && cooldownReady(lastZoneAt.body, now, ZONE_COOLDOWNS.body)) {
    lastZoneAt.body = now;
    if (Math.random() < 0.5) {
      shyUntil = elapsed + 2.4;
      startleUntil = 0;
      moodTargetHappy = Math.max(moodTargetHappy, 0.3);
      moodUntil = Math.max(moodUntil, elapsed + 2.4);
      playEventClip(['shy', 'happy', 'laugh'], 'body-shy', ZONE_COOLDOWNS.body);
    } else {
      shyUntil = 0;
      startleUntil = elapsed + 1.3;
      moodTargetSurprised = 1;
      moodTargetHappy = 0;
      moodTargetSad = 0;
      moodUntil = elapsed + 2.2;
      playEventClip(['surprised', 'laugh', 'happy'], 'body-surprised', ZONE_COOLDOWNS.body);
    }
    return;
  }
  playEventClip(['hello', 'wave'], 'click', talkLess ? 120000 : 45000);
  playVrmaEvent('greeting');
}

window.addEventListener('mousemove', (event) => {
  const rect = canvas.getBoundingClientRect();
  const nx = THREE.MathUtils.clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
  const ny = THREE.MathUtils.clamp(-(((event.clientY - rect.top) / rect.height) * 2 - 1), -1, 1);
  pointerNdc.set(nx, ny);

  const element = document.elementFromPoint(event.clientX, event.clientY);
  const overPanel = !!(element && element.closest && element.closest('#panel, #buttonMenu, #alarmBanner'));
  if (overPanel) {
    if (!dragging) {
      overBody = false;
      overHead = false;
      overHand = false;
      overZone = '';
      overHandSide = '';
      updateStroke(headPatState, event.clientX, performance.now(), false);
      document.body.style.cursor = 'default';
      setIgnore(false);
    }
    return;
  }

  const nowMs = performance.now();
  if (nowMs - lastHoverCheck < 80) return;
  lastHoverCheck = nowMs;
  updateHover();

  const pat = updateStroke(headPatState, event.clientX, nowMs, !dragging && overHead && Boolean(vrm));
  if (pat && cooldownReady(lastZoneAt.head, nowMs, ZONE_COOLDOWNS.head)) {
    lastZoneAt.head = nowMs;
    happyUntil = elapsed + 3;
    moodTargetHappy = Math.max(moodTargetHappy, 0.4);
    moodUntil = Math.max(moodUntil, elapsed + 2.4);
    playEventClip(['happy', 'laugh', 'cheer'], 'headpat', ZONE_COOLDOWNS.head);
    playVrmaEvent('spin');
  }
});

window.addEventListener('mouseleave', () => {
  if (dragging) return;
  overBody = false;
  overHead = false;
  overHand = false;
  overZone = '';
  overHandSide = '';
  updateStroke(headPatState, headPatState.lastX, performance.now(), false);
  document.body.style.cursor = 'default';
  setIgnore(true);
});

window.addEventListener('mousedown', (event) => {
  if (event.button !== 0) return;
  if (event.target && event.target.closest && event.target.closest('#panel, #buttonMenu, #alarmBanner')) return;

  ensureAudioWatch();
  cancelPendingClick();

  if (dragging || !vrm || !overBody) return;

  pressScreenX = event.screenX;
  pressScreenY = event.screenY;
  pressTime = performance.now();
  pressOnBody = true;
  pressZone = overZone;
  pressHandSide = overHandSide;
  dragging = true;
  document.body.style.cursor = 'grabbing';
  api.dragStart();
  playEventClip(['pickup', 'surprised'], 'pickup', 1200);
});

window.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || !dragging) return;
  dragging = false;
  document.body.style.cursor = overBody ? 'grab' : 'default';
  api.dragEnd();
  landStart = elapsed;
  if (api.dropWindow) api.dropWindow();
  setTimeout(() => playEventClip(['land'], 'land', 500), 200);

  if (pressOnBody) {
    pressOnBody = false;
    const moved = Math.hypot(event.screenX - pressScreenX, event.screenY - pressScreenY);
    const held = performance.now() - pressTime;
    if (moved < 5 && held < 400) {
      const zone = pressZone;
      const handSide = pressHandSide;
      clickTimer = setTimeout(() => {
        clickTimer = null;
        handleZoneClick(zone, handSide);
        openChat();
      }, 230);
    }
  }
});

window.addEventListener('dblclick', (event) => {
  if (event.button !== 0) return;
  cancelPendingClick();
  ensureAudioWatch();
  if (!vrm || !overBody || !reactions.wave) return;
  waveUntil = elapsed + 1.7;
  playEventClip(['wave', 'hello', 'happy'], 'wave', 1200);
  playVrmaEvent('greeting');
});

window.addEventListener('blur', () => {
  closeButtonMenu();
  if (!dragging) return;
  dragging = false;
  api.dragEnd();
});

window.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  if (event.target && event.target.closest && event.target.closest('#panel, #alarmBanner')) return;
  if (overBody && vrm) openButtonMenu(event.clientX, event.clientY);
  else closeButtonMenu();
});

function showToast(text) {
  if (!text) return;
  toastTextEl.textContent = text;
  toastEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
    toastTimer = null;
  }, 3500);
}

function openButtonMenu(x, y) {
  menuOpen = true;
  menuVolumeRow.classList.add('hidden');
  menuTimerRow.classList.add('hidden');
  menuAlarmRow.classList.add('hidden');
  buttonMenuEl.classList.remove('hidden');
  setIgnore(false);
  const width = buttonMenuEl.offsetWidth || 250;
  const height = buttonMenuEl.offsetHeight || 260;
  let left = x + 8;
  let top = y - 10;
  if (left + width > window.innerWidth - 6) left = window.innerWidth - width - 6;
  if (left < 6) left = 6;
  if (top + height > window.innerHeight - 6) top = window.innerHeight - height - 6;
  if (top < 6) top = 6;
  buttonMenuEl.style.left = `${left}px`;
  buttonMenuEl.style.top = `${top}px`;
}

function closeButtonMenu() {
  if (!menuOpen) return;
  menuOpen = false;
  buttonMenuEl.classList.add('hidden');
  menuVolumeRow.classList.add('hidden');
  menuTimerRow.classList.add('hidden');
  menuAlarmRow.classList.add('hidden');
  updateHover();
}

async function runMenuPcAction(action) {
  try {
    await api.pcRequest(action);
  } catch (error) {
    // Ignore request errors.
  }
}

async function refreshMenuAlarms() {
  if (!api || !api.getAlarms || !menuAlarmListEl) return;
  let data = null;
  try {
    data = await api.getAlarms();
  } catch (error) {
    data = null;
  }
  const list = data && Array.isArray(data.alarms) ? data.alarms : [];
  menuAlarmListEl.textContent = '';
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'hint';
    empty.textContent = 'No alarms yet.';
    menuAlarmListEl.appendChild(empty);
    return;
  }
  for (const alarm of list) {
    if (!alarm || !alarm.id) continue;
    const row = document.createElement('div');
    row.className = 'menu-alarm-item';
    const text = document.createElement('span');
    const repeat = alarm.repeatDaily ? ' · Daily' : '';
    text.textContent = `${alarm.time} · ${alarm.label}${repeat}`;
    row.appendChild(text);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.dataset.deleteAlarm = alarm.id;
    remove.textContent = 'Delete';
    row.appendChild(remove);
    menuAlarmListEl.appendChild(row);
  }
}

if (menuAlarmAddEl) {
  menuAlarmAddEl.addEventListener('click', async () => {
    const time = menuAlarmTimeEl.value;
    const label = menuAlarmLabelEl.value.trim() || 'Alarm';
    const repeatDaily = menuAlarmRepeatEl.checked;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      showToast('Choose an alarm time');
      return;
    }
    if (!api || !api.addAlarm) return;
    let result = null;
    try {
      result = await api.addAlarm({ time, label, repeatDaily });
    } catch (error) {
      result = null;
    }
    if (!result || !result.ok) {
      showToast((result && result.error) || 'Could not save the alarm');
      return;
    }
    menuAlarmLabelEl.value = '';
    showToast(`Alarm set for ${time}`);
    await refreshMenuAlarms();
  });
}

buttonMenuEl.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  if (button.dataset.deleteAlarm) {
    const id = button.dataset.deleteAlarm;
    if (api && api.deleteAlarm) {
      api.deleteAlarm(id).then(() => refreshMenuAlarms()).catch(() => {});
    }
    return;
  }

  if (button.dataset.volume) {
    const direction = button.dataset.volume;
    runMenuPcAction({ action: 'volume', direction, steps: direction === 'mute' ? 1 : 5 });
    return;
  }
  if (button.id === 'menuTimerStart') {
    const minutes = Math.max(1, Math.min(1440, parseFloat(menuTimerMinutesEl.value) || 5));
    runMenuPcAction({ action: 'set_timer', seconds: Math.round(minutes * 60), label: 'Timer' });
    closeButtonMenu();
    showToast(`Timer set for ${minutes} min`);
    return;
  }

  const action = button.dataset.action;
  if (!action) return;

  if (action === 'volume') {
    menuTimerRow.classList.add('hidden');
    menuAlarmRow.classList.add('hidden');
    menuVolumeRow.classList.toggle('hidden');
    return;
  }
  if (action === 'timer') {
    menuVolumeRow.classList.add('hidden');
    menuAlarmRow.classList.add('hidden');
    menuTimerRow.classList.toggle('hidden');
    return;
  }
  if (action === 'alarms') {
    menuVolumeRow.classList.add('hidden');
    menuTimerRow.classList.add('hidden');
    menuAlarmRow.classList.toggle('hidden');
    if (!menuAlarmRow.classList.contains('hidden')) refreshMenuAlarms();
    return;
  }

  closeButtonMenu();

  if (action === 'chat') openChat();
  else if (action === 'dance') {
    forcedDanceUntil = elapsed + 8;
    playVrmaEvent('dance');
  } else if (action === 'wave') {
    waveUntil = elapsed + 1.7;
    playVrmaEvent('greeting');
  }
  else if (action === 'sleep') forcedSleepUntil = elapsed + 20;
  else if (action === 'mouse') requestMousePlay(true);
  else if (action === 'game') {
    showView('game');
    playEventClip(['game_start'], 'game-start', 1000);
  }
  else if (action === 'screenshot') runMenuPcAction({ action: 'take_screenshot' });
  else if (action === 'media') runMenuPcAction({ action: 'media_play_pause' });
  else if (action === 'characters') openCharactersPanel();
  else if (action === 'settings') openSettings();
  else if (action === 'hide') {
    if (api.hideWindow) api.hideWindow();
  } else if (action === 'exit') {
    if (api.exitApp) api.exitApp();
  }
});

document.addEventListener('mousedown', (event) => {
  if (!menuOpen) return;
  if (event.target && event.target.closest && event.target.closest('#buttonMenu')) return;
  closeButtonMenu();
}, true);

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeButtonMenu();
});

if (secondaryMode && buttonMenuEl) {
  const secondaryHiddenActions = ['chat', 'mouse', 'game', 'screenshot', 'volume', 'media', 'timer', 'alarms', 'characters', 'settings', 'hide', 'exit'];
  for (const btn of buttonMenuEl.querySelectorAll('button[data-action]')) {
    if (secondaryHiddenActions.includes(btn.dataset.action)) btn.classList.add('hidden');
  }
}

const RPS_TEXT = {
  ar: { rock: 'حجر', paper: 'ورق', scissors: 'مقص', you: 'أنت', me: 'أنا', win: 'فزت!', lose: 'فزت عليك!', draw: 'تعادل!' },
  fr: { rock: 'Pierre', paper: 'Feuille', scissors: 'Ciseaux', you: 'Toi', me: 'Moi', win: 'Tu gagnes !', lose: 'Je gagne !', draw: 'Égalité !' },
  en: { rock: 'Rock', paper: 'Paper', scissors: 'Scissors', you: 'You', me: 'Me', win: 'You win!', lose: 'I win!', draw: 'Draw!' }
};

function playRps(playerPick) {
  const picks = ['rock', 'paper', 'scissors'];
  const myPick = picks[Math.floor(Math.random() * picks.length)];
  const text = RPS_TEXT[language] || RPS_TEXT.en;
  let outcome = 'draw';
  if (playerPick !== myPick) {
    if ((playerPick === 'rock' && myPick === 'scissors') || (playerPick === 'paper' && myPick === 'rock') || (playerPick === 'scissors' && myPick === 'paper')) {
      outcome = 'win';
    } else {
      outcome = 'lose';
    }
  }
  const verdict = outcome === 'win' ? text.win : outcome === 'lose' ? text.lose : text.draw;
  gameResultEl.textContent = `${text.you}: ${text[playerPick]} - ${text.me}: ${text[myPick]} - ${verdict}`;
  if (outcome === 'lose') waveUntil = elapsed + 1.7;
  else if (outcome === 'win') happyUntil = elapsed + 2.5;
  if (voiceClips.length) {
    if (outcome === 'win') playEventClip(['game_lose'], 'rps', 600);
    else if (outcome === 'lose') playEventClip(['game_win', 'cheer'], 'rps', 600);
    else playEventClip(['game_draw'], 'rps', 600);
  } else if (voiceEnabled) {
    speakReply(verdict);
  }
}

for (const button of rpsButtons) {
  button.addEventListener('click', () => playRps(button.dataset.rps));
}

gameCloseButton.addEventListener('click', () => showView('chat'));

async function refreshCharactersList() {
  charactersListEl.innerHTML = '';
  if (secondCharactersListEl) secondCharactersListEl.innerHTML = '';
  let data = { characters: [], active: '', secondEnabled: false, secondActive: 'default' };
  try {
    data = await api.getCharacters();
  } catch (error) {
    data = { characters: [], active: '', secondEnabled: false, secondActive: 'default' };
  }
  if (secondCharacterEnabledEl) secondCharacterEnabledEl.checked = data.secondEnabled === true;
  const secondActive = data.secondActive || 'default';
  for (const item of data.characters || []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.name;
    if (item.id === data.active) button.classList.add('active');
    button.addEventListener('click', async () => {
      let result = null;
      try {
        result = await api.selectCharacter(item.id);
      } catch (error) {
        result = null;
      }
      if (result && result.ok) {
        for (const other of charactersListEl.querySelectorAll('button')) {
          other.classList.remove('active');
        }
        button.classList.add('active');
        activeCharacterId = item.id === 'legacy' ? 'default' : item.id;
        vrmNameEl.textContent = item.name || 'Using the included character';
        loadCharacter(result.url);
        showToast(`Character: ${item.name}`);
      }
    });
    charactersListEl.appendChild(button);

    if (secondCharactersListEl) {
      const secondButton = document.createElement('button');
      secondButton.type = 'button';
      secondButton.textContent = item.name;
      if (item.id === secondActive) secondButton.classList.add('active');
      secondButton.addEventListener('click', async () => {
        let result = null;
        try {
          result = await api.selectCharacter(item.id, 'second');
        } catch (error) {
          result = null;
        }
        if (result && result.ok) {
          for (const other of secondCharactersListEl.querySelectorAll('button')) {
            other.classList.remove('active');
          }
          secondButton.classList.add('active');
          showToast(`Second character: ${item.name}`);
        }
      });
      secondCharactersListEl.appendChild(secondButton);
    }
  }
}

if (secondCharacterEnabledEl) {
  secondCharacterEnabledEl.addEventListener('change', async () => {
    if (!api || !api.setSecondCharacter) return;
    let result = null;
    try {
      result = await api.setSecondCharacter({ enabled: secondCharacterEnabledEl.checked });
    } catch (error) {
      result = null;
    }
    if (!result || !result.ok) {
      showToast('Could not change the second character');
      refreshCharactersList();
      return;
    }
    showToast(result.enabled ? 'Second character on' : 'Second character off');
    refreshCharactersList();
  });
}

function openCharactersPanel() {
  showView('characters');
  refreshCharactersList();
}

charactersCloseButton.addEventListener('click', () => showView('chat'));
charactersAddButton.addEventListener('click', async () => {
  if (!api.chooseVrm) return;
  let result = null;
  try {
    result = await api.chooseVrm();
  } catch (error) {
    result = null;
  }
  if (result && result.ok) {
    if (result.url) loadCharacter(result.url);
    vrmNameEl.textContent = result.name;
    activeCharacterId = `user:${result.name}`;
    showToast(`Character: ${result.name}`);
    refreshCharactersList();
  }
});

if (api && api.onPaused) {
  api.onPaused((paused) => {
    pausedByMain = paused;
  });
}

if (api && api.onIdle) {
  api.onIdle((value) => {
    idleActive = Boolean(value);
  });
}

if (api && api.onTired) {
  api.onTired((value) => {
    tiredActive = Boolean(value);
  });
}

if (api && api.onReaction) {
  api.onReaction((state) => {
    if (!state || !(state.name in reactions)) return;
    reactions[state.name] = Boolean(state.enabled);

    if (state.name === 'dance') {
      if (reactions.dance && danceToMusicEnabled) ensureAudioWatch();
      else stopAudioWatch();
    }
    if (state.name === 'sleep' && !reactions.sleep) idleActive = false;
    if (state.name === 'tired' && !reactions.tired) tiredActive = false;
    if (state.name === 'wave' && !reactions.wave) waveUntil = 0;
  });
}

if (api && api.onChatChunk) {
  api.onChatChunk((piece) => {
    if (typeof piece !== 'string' || !piece) return;
    if (!currentBotBubble) return;
    if (currentBotBubble.textContent === '…') currentBotBubble.textContent = '';
    if (!talking && sending) talking = true;
    currentBotBubble.textContent += piece;
    messagesEl.scrollTop = messagesEl.scrollHeight;
  });
}

if (api && api.onPcMessage) {
  api.onPcMessage((text) => {
    if (typeof text !== 'string' || !text) return;
    if (voiceClips.length) {
      if (/^Timer set/i.test(text)) playEventClip(['study', 'yes'], 'pc', 800);
      else if (/^Timer finished/i.test(text)) playEventClip(['timer', 'done'], 'pc', 800);
      else if (/^Screenshot/i.test(text)) playEventClip(['screenshot', 'done'], 'pc', 800);
      else if (/^cancel/i.test(text)) playEventClip(['cancel'], 'pc', 800);
      else if (/(could not|failed|not in your allowed|not found|invalid|error|cancelled)/i.test(text)) playEventClip(['error', 'cancel'], 'pc', 800);
      else playEventClip(['yes', 'done'], 'pc', 800);
    }
    if (chatOpen) addMessage('bot', text);
    else showToast(text);
  });
}

if (api && api.onPcConfirm) {
  api.onPcConfirm((payload) => {
    if (!payload) return;
    if (!chatOpen) openChat();

    const card = document.createElement('div');
    card.className = 'msg bot confirm';
    card.dir = 'auto';

    const label = document.createElement('div');
    label.textContent = String(payload.text || 'Confirm?');

    const row = document.createElement('div');
    row.className = 'confirm-row';

    const yesButton = document.createElement('button');
    yesButton.type = 'button';
    yesButton.textContent = 'Confirm';

    const noButton = document.createElement('button');
    noButton.type = 'button';
    noButton.textContent = 'Cancel';
    noButton.className = 'secondary';

    row.append(yesButton, noButton);
    card.append(label, row);
    messagesEl.appendChild(card);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    playEventClip(['confirm'], 'confirm', 800);

    const finish = async (ok) => {
      yesButton.disabled = true;
      noButton.disabled = true;
      row.remove();
      const status = document.createElement('div');
      status.className = 'confirm-status';
      status.textContent = ok ? 'Confirmed' : 'Cancelled';
      card.appendChild(status);
      try {
        await api.pcConfirm(payload.id, ok);
      } catch (error) {
        // Ignore confirm errors.
      }
    };

    yesButton.addEventListener('click', () => finish(true));
    noButton.addEventListener('click', () => finish(false));
  });
}

if (api && api.onTimerDone) {
  api.onTimerDone(() => {
    waveUntil = elapsed + 1.7;
    playEventClip(['timer', 'done'], 'timer-done', 500);
  });
}

function showAlarmBanner(payload) {
  if (!alarmBannerEl) return;
  alarmTimeLabelEl.textContent = payload && payload.time ? payload.time : '';
  alarmLabelEl.textContent = payload && payload.label ? payload.label : 'Alarm';
  alarmBannerEl.classList.remove('hidden');
}

function hideAlarmBanner() {
  if (!alarmBannerEl) return;
  alarmBannerEl.classList.add('hidden');
}

function requestAlarmAction(kind) {
  if (!alarmRingId || !api) return;
  const fn = kind === 'snooze' ? api.alarmSnooze : api.alarmStop;
  if (!fn) return;
  try {
    const result = fn(alarmRingId);
    if (result && typeof result.then === 'function') result.catch(() => {});
  } catch (error) {
    // Ignore.
  }
}

if (alarmStopBtn) {
  alarmStopBtn.addEventListener('click', () => requestAlarmAction('stop'));
}
if (alarmSnoozeBtn) {
  alarmSnoozeBtn.addEventListener('click', () => {
    requestAlarmAction('snooze');
    showToast('Snoozed for 5 minutes');
  });
}

if (api && api.onAlarmRing) {
  api.onAlarmRing((payload) => {
    if (!payload || !payload.id) return;
    alarmRinging = true;
    alarmRingId = payload.id;
    alarmRingNextPulseAt = elapsed;
    showAlarmBanner(payload);
    setIgnore(false);
  });
}

if (api && api.onAlarmStop) {
  api.onAlarmStop((payload) => {
    if (payload && payload.id && alarmRingId && payload.id !== alarmRingId) return;
    alarmRinging = false;
    alarmRingId = '';
    hideAlarmBanner();
    stopCurrentClip();
    updateHover();
  });
}

if (api && api.onPlayClip) {
  api.onPlayClip((payload) => {
    if (payload && payload.group) playEventClip([payload.group], 'external', 0);
  });
}

if (api && api.onProactive) {
  api.onProactive(() => {
    if (chatOpen || dragging || currentClip || sleepWeight > 0.4) return;
    const hour = new Date().getHours();
    playEventClip([hour >= 23 || hour < 6 ? 'sleepy' : 'bored', 'think', 'happy'], 'proactive', 0);
  });
}

if (api && api.onGlobalPointer) {
  api.onGlobalPointer((value) => {
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y)) {
      screenPointer.set(value.x, value.y);
    }
  });
}

if (api && api.onWalkDone) {
  api.onWalkDone(() => {
    if (walkingUntil > elapsed) walkingUntil = elapsed;
  });
}

if (api && api.onStopSpeaking) {
  api.onStopSpeaking(() => {
    stopCurrentClip();
    try {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    } catch (error) {
      // Ignore.
    }
  });
}

if (api && api.onMultiWindow) {
  api.onMultiWindow((payload) => {
    multiWindowMode = Boolean(payload && payload.enabled) || secondaryMode;
  });
}

function handleWindowSit(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (Number.isFinite(payload.edgeFraction) && payload.edgeFraction > 0.1 && payload.edgeFraction < 0.6) {
    windowSitEdgeFraction = payload.edgeFraction;
    edgeWorldY = worldYAtScreenFraction(windowSitEdgeFraction);
  }
  const sitting = Boolean(payload.sitting) && !secondaryMode;
  if (sitting !== windowSitActive) {
    windowSitActive = sitting;
    if (sitting) {
      pendingWalk = null;
      sitUntil = 0;
    }
  }
}

if (api && api.onWindowSit) {
  api.onWindowSit(handleWindowSit);
}

if (api && api.onCharacterUrl) {
  api.onCharacterUrl((url) => {
    if (typeof url === 'string' && url) loadCharacter(url);
  });
}

function requestMousePlay(manual) {
  if (!api || !api.mousePlay) return;
  if (!mousePlayEnabled) {
    if (manual) showToast('Mouse play is off in Settings');
    return;
  }
  api.mousePlay()
    .then((result) => {
      if (!manual) return;
      if (result && result.ok === false) {
        if (result.reason === 'off') showToast('Mouse play is off in Settings');
        else if (result.reason === 'busy') showToast('She is busy right now');
      }
    })
    .catch(() => {});
}

if (api && api.onMousePlay) {
  api.onMousePlay((payload) => {
    const phase = payload && payload.phase ? payload.phase : 'stop';
    if (phase === 'start') {
      mousePlayActive = true;
      mousePlayUntil = elapsed + 15.5;
      nextMousePlayAt = elapsed + 70 + Math.random() * 110;
    } else if (phase === 'reached') {
      mousePlayActive = false;
      nextMousePlayAt = elapsed + 70 + Math.random() * 110;
      waveUntil = elapsed + 1.7;
      happyUntil = Math.max(happyUntil, elapsed + 2.5);
      moodTargetHappy = 1;
      moodTargetSad = 0;
      moodTargetSurprised = 0;
      moodUntil = elapsed + 2.5;
      playEventClip(['happy', 'laugh', 'cheer', 'hello', 'wave'], 'mouseplay', 1500);
    } else {
      mousePlayActive = false;
      nextMousePlayAt = Math.max(nextMousePlayAt, elapsed + 45 + Math.random() * 60);
    }
  });
}

if (api && api.onDailyMessage) {
  api.onDailyMessage((payload) => {
    if (!payload || !payload.kind) return;
    const texts = DAILY_TEXT[language] || DAILY_TEXT.en;
    const text = texts[payload.kind];
    if (text) showToast(text);
    const hour = new Date().getHours();
    if (payload.kind === 'morning') {
      playEventClip([hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : hour < 22 ? 'evening' : 'night', 'hello'], 'daily', 5000);
      playVrmaEvent('greeting');
    } else if (payload.kind === 'water') {
      playEventClip(['water'], 'daily', 5000);
    } else if (payload.kind === 'break') {
      playEventClip(['break', 'stretch'], 'daily', 5000);
    } else if (payload.kind === 'food') {
      playEventClip(['food'], 'daily', 5000);
    }
    waveUntil = elapsed + 1.7;
    happyUntil = elapsed + 2;
  });
}

if (api && api.onScale) {
  api.onScale((scale) => applyScale(scale));
}

if (api && api.onFullscreen) {
  api.onFullscreen((value) => {
    fullscreenActive = Boolean(value);
  });
}

if (api && api.onVrmChanged) {
  api.onVrmChanged(() => {
    loadCharacter('./user-character.vrm');
  });
}

let settingsLoaded = false;

function startWithSettings(settings) {
  if (settingsLoaded) return;
  settingsLoaded = true;
  if (settings) {
    if (settings.language) setRtl(settings.language);
    voiceEnabled = settings.voiceEnabled !== false;
    voiceVolume = Number.isFinite(settings.voiceVolume) ? settings.voiceVolume : 1;
    nightSleepyEnabled = settings.nightSleepy !== false;
    voiceProfiles = settings.voiceProfiles && typeof settings.voiceProfiles === 'object' ? settings.voiceProfiles : {};
    clipVolume = Number.isFinite(settings.clipVolume) ? settings.clipVolume : 0.9;
    clipMuted = settings.clipMuted === true;
    talkLess = settings.talkLess === true;
    mousePlayEnabled = settings.mousePlay !== false;
    danceToMusicEnabled = settings.danceToMusic !== false;
    perfLevel = ['low', 'balanced', 'high'].includes(settings.perfMode) ? settings.perfMode : (bootPerf ? 'low' : 'balanced');
    renderer.setPixelRatio(perfLevel === 'high' ? 1.25 : 1);
    if (contactShadow) contactShadow.visible = perfLevel !== 'low';
  }
  refreshVoices();
  setTimeout(() => {
    ensureClips().then(() => {
      playVrmaEvent('greeting');
      if (!voiceClips.length) return;
      playEventClip(['welcome', 'hello'], 'startup', 999999);
      setTimeout(() => {
        const h = new Date().getHours();
        playEventClip([h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night', 'hello'], 'startup-time', 999999);
      }, 2600);
    });
  }, 5000);
  applyScale(settings && Number.isFinite(settings.scale) ? settings.scale : 1);
  if (api && api.getCharacters) {
    api.getCharacters()
      .then((data) => {
        if (data) {
          if (secondaryMode) {
            activeCharacterId = data.secondActive && data.secondActive !== 'legacy' ? data.secondActive : 'default';
          } else {
            activeCharacterId = data.active && data.active !== 'legacy' ? data.active : 'default';
          }
        }
        const characterUrl = secondaryMode ? data && data.secondUrl : data && data.url;
        if (characterUrl) loadCharacter(characterUrl);
        else loadCharacter('./assets/character.vrm');
      })
      .catch(() => loadCharacter('./assets/character.vrm'));
  } else {
    loadCharacter('./assets/character.vrm');
  }
}

if (api && api.getSettings) {
  api.getSettings()
    .then((settings) => startWithSettings(settings))
    .catch(() => startWithSettings(null));
} else {
  startWithSettings(null);
}

setTimeout(() => {
  if (!settingsLoaded) startWithSettings(null);
}, 2500);

function setBlink(value) {
  const manager = vrm && vrm.expressionManager;
  if (!manager) return;
  try {
    manager.setValue('blink', value);
  } catch (error) {
    // The model has no blink expression.
  }
}

function setHappy(value) {
  const manager = vrm && vrm.expressionManager;
  if (!manager) return;
  try {
    manager.setValue('happy', value);
  } catch (error) {
    // The model has no happy expression.
  }
}

function setExpr(name, value) {
  const manager = vrm && vrm.expressionManager;
  if (!manager) return;
  try {
    manager.setValue(name, value);
  } catch (error) {
    // Expression not available on this model.
  }
}

function detectMood(text) {
  const t = String(text || '').toLowerCase();
  let happy = 0;
  let sad = 0;
  let surprised = 0;
  if (/(haha|hehe|yay|love|lovely|great|awesome|happy|wonderful|fun|سعيد|رائع|جميل|أحب|احب|ههه|ممتاز|فرح|chouette|super|génial|heureu)/.test(t)) happy = 1;
  if (/(sorry|sad|unfortunately|cry|miss|حزين|آسف|اسف|للأسف|زعلان|désolé|triste)/.test(t)) sad = 1;
  if (/(wow|what\?|really\?|amazing|unbelievable|واو|عجيب|ماذا|لا أصدق|incroyable|vraiment)/.test(t)) surprised = 1;
  if (!happy && !sad && !surprised && t.includes('!')) surprised = 0.5;
  moodTargetHappy = happy;
  moodTargetSad = sad;
  moodTargetSurprised = surprised;
  moodUntil = elapsed + Math.max(4, String(text || '').length * 0.08);
}

function setMouth(value) {
  const manager = vrm && vrm.expressionManager;
  if (!manager) return;
  try {
    manager.setValue('aa', value);
  } catch (error) {
    // The model has no mouth expression.
  }
}

let elapsed = 0;
let breathPhase = 0;
let beatPhase = 0;
let nextBlinkTime = 2.5 + Math.random() * 3;
let blinkStartTime = -1;
let blinkSecondAt = -1;
let nextSaccadeAt = 1 + Math.random() * 2;
let saccadeUntil = 0;
const saccadeOffset = new THREE.Vector2(0, 0);
const saccadeTarget = new THREE.Vector2(0, 0);
let moodHappy = 0;
let moodSad = 0;
let moodSurprised = 0;
let moodTargetHappy = 0;
let moodTargetSad = 0;
let moodTargetSurprised = 0;
let moodUntil = 0;
const VOWELS = ['aa', 'ih', 'ou', 'ee', 'oh'];
const vowelWeights = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
let talkVowel = 'aa';
let talkSwitchAt = 0;
let talkPulse = 0.5;

function update(dt) {
  elapsed += dt;

  smoothPointer.lerp(screenPointer, 1 - Math.exp(-dt * 16));
  const p = smoothPointer;
  slowPointer.lerp(screenPointer, 1 - Math.exp(-dt * 2.6));
  const sp = slowPointer;

  updateAudio(dt);

  if (currentClip && currentClip.analyser && currentClip.data) {
    currentClip.analyser.getByteTimeDomainData(currentClip.data);
    let clipSum = 0;
    for (let i = 0; i < currentClip.data.length; i++) {
      const cv = (currentClip.data[i] - 128) / 128;
      clipSum += cv * cv;
    }
    const clipRms = Math.sqrt(clipSum / currentClip.data.length);
    clipMouthLevel += (Math.min(1, clipRms * 3.6) - clipMouthLevel) * Math.min(1, dt * 18);
  } else {
    clipMouthLevel += (0 - clipMouthLevel) * Math.min(1, dt * 10);
  }

  const musicPlaying = (danceToMusicEnabled && reactions.dance && danceTarget) || (reactions.dance && elapsed < forcedDanceUntil);
  danceWeight += ((musicPlaying ? 1 : 0) - danceWeight) * Math.min(1, dt * 4);
  if (musicPlaying && !prevDancing && voiceClips.length) playEventClip(['dance', 'happy'], 'dance', 8000);
  if (musicPlaying) {
    if (vrmaCurrent && vrmaCurrentEvent === 'dance') {
      const tempoScale = danceSpeedScale(danceBpm);
      if (Math.abs(vrmaCurrent.action.timeScale - tempoScale) > 0.02) {
        try {
          vrmaCurrent.action.setEffectiveTimeScale(tempoScale);
        } catch (error) {
          // Ignore.
        }
      }
    }
    if ((!vrmaCurrent || vrmaCurrentEvent === 'idle') && elapsed >= vrmaNextDanceAt) {
      if (!playVrmaEvent('dance')) vrmaNextDanceAt = elapsed + 0.5;
    }
  } else if (prevDancing && vrmaCurrentEvent === 'dance') {
    requestVrmaFadeOut(VRMA_FADE_OUT);
  }
  prevDancing = musicPlaying;

  if (alarmRinging && elapsed >= alarmRingNextPulseAt) {
    alarmRingNextPulseAt = elapsed + 4.2;
    waveUntil = elapsed + 2.4;
    happyUntil = Math.max(happyUntil, elapsed + 1.5);
    playEventClip(['wake', 'alarm', 'morning', 'timer', 'hello', 'wave', 'happy'], 'alarm-ring', 0);
  }

  const wantSleep = ((reactions.sleep && idleActive && !musicPlaying) || elapsed < forcedSleepUntil) && !alarmRinging;
  sleepWeight += ((wantSleep ? 1 : 0) - sleepWeight) * Math.min(1, dt * 2.2);

  const hour = new Date().getHours();
  const nightNow = nightSleepyEnabled && (hour >= 23 || hour < 6);
  const wantTired = reactions.tired && (tiredActive || nightNow) && sleepWeight < 0.6 && danceWeight < 0.5;
  tiredWeight += ((wantTired ? 1 : 0) - tiredWeight) * Math.min(1, dt * 2.5);

  const waving = (reactions.wave || alarmRinging) && elapsed < waveUntil;
  waveWeight += ((waving ? 1 : 0) - waveWeight) * Math.min(1, dt * (waving ? 12 : 5));
  const happyBoost = elapsed < happyUntil ? 0.6 : 0;
  happyWeight += ((waving ? 0.55 : 0) + happyBoost + danceWeight * 0.35 - happyWeight) * Math.min(1, dt * 6);

  const highFiving = elapsed < highFiveUntil;
  highFiveWeight += ((highFiving ? 1 : 0) - highFiveWeight) * Math.min(1, dt * (highFiving ? 14 : 6));
  const shyNow = elapsed < shyUntil;
  shyWeight += ((shyNow ? 1 : 0) - shyWeight) * Math.min(1, dt * (shyNow ? 7 : 4));
  const startleNow = elapsed < startleUntil;
  startleWeight += ((startleNow ? 1 : 0) - startleWeight) * Math.min(1, dt * (startleNow ? 12 : 5));

  if (mousePlayActive && elapsed >= mousePlayUntil) mousePlayActive = false;
  const mouseWalking = mousePlayActive && !dragging && elapsed < mousePlayUntil;
  mouseWalkWeight += ((mouseWalking ? 1 : 0) - mouseWalkWeight) * Math.min(1, dt * (mouseWalking ? 10 : 6));
  if (!mousePlayActive && !secondaryMode && mousePlayEnabled && elapsed >= nextMousePlayAt) {
    nextMousePlayAt = elapsed + 75 + Math.random() * 120;
    const calmForPlay = !dragging && !menuOpen && !chatOpen && !alarmRinging && !windowSitActive && sleepWeight < 0.2 && danceWeight < 0.2 && waveWeight < 0.2 && sitAliveWeight < 0.2 && !currentClip;
    if (calmForPlay && vrm && api && api.mousePlay) requestMousePlay(false);
  }

  const ttsSpeaking = talking || (window.speechSynthesis && (window.speechSynthesis.speaking || window.speechSynthesis.pending));
  const mouthTarget = Math.max(ttsSpeaking ? 1 : 0, clipMouthLevel);
  mouthWeight += (mouthTarget - mouthWeight) * Math.min(1, dt * 14);

  const calmAlive = sleepWeight < 0.3 && windowSitWeight < 0.2 && sitAliveWeight < 0.2 && !windowSitActive && danceWeight < 0.3 && waveWeight < 0.2 && gestureWeight < 0.5 && !dragging && !menuOpen && !chatOpen && !mousePlayActive && !alarmRinging && elapsed >= walkingUntil && !pendingWalk;
  if (elapsed >= nextAliveAt && calmAlive) {
    if (Math.random() < 0.55) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      const dx = dir * (70 + Math.random() * 170);
      const durationMs = Math.round(1800 + Math.abs(dx) * 12);
      walkDirValue = dir;
      walkSpeedPx = Math.abs(dx) / (durationMs / 1000);
      pendingWalk = { dx, durationMs, at: elapsed + 0.24 };
      nextAliveAt = elapsed + durationMs / 1000 + 0.3 + 15 + Math.random() * 25;
    } else {
      sitUntil = elapsed + 7;
      nextAliveAt = sitUntil + 20 + Math.random() * 25;
    }
  }
  if (windowSitActive) pendingWalk = null;
  if (pendingWalk && elapsed >= pendingWalk.at) {
    const walk = pendingWalk;
    pendingWalk = null;
    walkPhase = 0;
    if (api.walkWindow) api.walkWindow({ dx: walk.dx, duration: walk.durationMs });
    walkingUntil = elapsed + walk.durationMs / 1000;
  }
  const walkActive = elapsed < walkingUntil;
  const turning = Boolean(pendingWalk) || walkActive;
  turnWeight += ((turning ? 1 : 0) - turnWeight) * Math.min(1, dt * (turning ? 9 : 5));
  walkWeight += ((walkActive ? 1 : 0) - walkWeight) * Math.min(1, dt * (walkActive ? 7 : 6));
  dragWeight += ((dragging ? 1 : 0) - dragWeight) * Math.min(1, dt * 10);
  const sitAliveTarget = !walkActive && !windowSitActive && windowSitWeight < 0.2 && sleepWeight < 0.3 && elapsed < sitUntil && dragWeight < 0.3 ? 1 : 0;
  sitAliveWeight += (sitAliveTarget - sitAliveWeight) * Math.min(1, dt * 2.2);
  const windowSitTarget = windowSitActive && !dragging && !walkActive ? 1 : 0;
  windowSitWeight += (windowSitTarget - windowSitWeight) * Math.min(1, dt * 3.2);

  const spontaneousGap = talkLess ? 420 : 200;
  if (voiceClips.length && !currentClip && !chatOpen && !dragging && sleepWeight < 0.2 && danceWeight < 0.2 && elapsed - lastSpontaneousAt > spontaneousGap + Math.random() * 120) {
    lastSpontaneousAt = elapsed;
    if (nightNow || tiredWeight > 0.5) {
      playEventClip(['sleepy', 'think'], 'spontaneous');
    } else {
      playEventClip([Math.random() < 0.5 ? 'bored' : 'think', 'happy', 'bored', 'think'], 'spontaneous');
    }
  }

  const edgeSit = windowSitWeight;
  const groundSleep = sleepWeight * (1 - edgeSit);
  const floorRaw = sitAliveWeight + groundSleep;
  const floorLevel = Math.min(1, floorRaw);
  const floorShare = floorRaw > 0.001 ? sitAliveWeight / Math.max(1, floorRaw) : 0;
  const sleepShare = floorRaw > 0.001 ? groundSleep / Math.max(1, floorRaw) : 0;
  const s = Math.max(sleepWeight, sitAliveWeight, edgeSit);
  const t = tiredWeight;
  const d = danceWeight;
  const w = waveWeight;

  const calm = Math.max(s, t * 0.7);
  breathPhase += dt * ((Math.PI * 2) / (4.2 + calm * 2.6));
  beatPhase += dt * (tempoFromBpm(danceBpm) / 60) * Math.PI * 2;

  const breath = Math.sin(breathPhase);
  const sway = Math.sin((elapsed / 9.0) * Math.PI * 2);
  const lf = 1 - s * 0.85;

  let hipsRx = 0.02 * floorShare + 0.02 * edgeSit + 0.08 * sleepShare;
  let hipsRy = 0;
  let hipsRz = sway * 0.035 * (1 - s * 0.8);
  let hipsDrop = (floorHipY - hipsRestPosition.y) * floorLevel + (edgeWorldY / modelScaleY() - hipsRestPosition.y) * edgeSit;

  let spineRx = breath * 0.022 * (1 - s * 0.3) + 0.05 * t + 0.05 * floorShare + 0.03 * edgeSit + 0.24 * sleepShare;
  let spineRy = -sway * 0.012 * (1 - s * 0.8);
  let spineRz = 0.05 * sleepShare;

  let chestRx = breath * 0.032 * (1 - s * 0.3) + 0.06 * t + 0.03 * floorShare + 0.03 * edgeSit + 0.22 * sleepShare;
  let chestRy = 0;
  let chestRz = 0.05 * sleepShare;

  let neckRx = -sp.y * 0.16 * lf + 0.07 * t + 0.05 * floorShare + 0.04 * edgeSit + 0.08 * sleepWeight;
  let neckRy = sp.x * 0.22 * lf + 0.10 * sleepWeight;
  let neckRz = 0.12 * sleepWeight;

  let headRx = -sp.y * 0.24 * lf + 0.13 * t + 0.04 * floorShare + 0.03 * edgeSit + 0.18 * sleepWeight;
  let headRy = sp.x * 0.38 * lf + 0.16 * sleepWeight;
  let headRz = 0.38 * sleepWeight;

  let luaRx = 0, luaRy = 0, luaRz = -1.2 - 0.05 * t;
  let llaRx = 0, llaRy = 0, llaRz = 0;
  let ruaRx = 0, ruaRy = 0, ruaRz = 1.2 + 0.05 * t;
  let rlaRx = 0, rlaRy = 0, rlaRz = 0;

  let lulRx = 0, lulRy = 0, lulRz = 0;
  let lllRx = 0;
  let rulRx = 0, rulRy = 0, rulRz = 0;
  let rllRx = 0;

  if (floorShare > 0.001) {
    const f = floorShare;
    // Sitting on the ground with both legs folded to her left side.
    lulRx += -1.50 * f; lulRz += 0.85 * f;
    lllRx += 2.85 * f;
    rulRx += -1.48 * f; rulRz += 0.72 * f;
    rllRx += 2.80 * f;
    // Right arm propped on the ground, left hand resting on her lap.
    ruaRz += 0.12 * f; rlaRy += 0.18 * f;
    luaRx += -0.18 * f; luaRy += -0.15 * f; llaRy += -0.78 * f; llaRx += -0.12 * f;
  }

  if (edgeSit > 0.001) {
    const e = edgeSit;
    // Sitting on a window edge with both legs dangling down.
    lulRx += -1.45 * e; lulRz += 0.10 * e;
    lllRx += 1.46 * e;
    rulRx += -1.45 * e; rulRz += -0.10 * e;
    rllRx += 1.46 * e;
    const dangle = Math.sin(elapsed * 1.6) * 0.05 * e;
    lllRx += dangle;
    rllRx -= dangle;
    luaRx += -0.20 * e; luaRy += -0.22 * e; llaRy += -0.85 * e; llaRx += -0.10 * e;
    ruaRx += -0.20 * e; ruaRy += 0.22 * e; rlaRy += 0.85 * e; rlaRx += -0.10 * e;
  }

  if (sleepShare > 0.001) {
    const z = sleepShare;
    // Curled up asleep on the ground: knees tucked in front, body slumped.
    lulRx += -1.58 * z; lulRz += 0.04 * z;
    lllRx += 2.98 * z;
    rulRx += -1.58 * z; rulRz += -0.04 * z;
    rllRx += 2.98 * z;
    luaRx += -0.28 * z; luaRy += -0.20 * z; luaRz += -0.03 * z; llaRy += -0.85 * z; llaRx += -0.12 * z;
    ruaRz += 0.14 * z; ruaRx += 0.06 * z; rlaRy += 0.12 * z;
  }

  const nWeight = noise1(elapsed * 0.13 + 1.7);
  const nHead = noise1(elapsed * 0.19 + 11.3);
  const nHead2 = noise1(elapsed * 0.11 + 23.1);
  const nArm = noise1(elapsed * 0.23 + 5.9);
  const nArm2 = noise1(elapsed * 0.17 + 31.4);
  const idleBase = (1 - s) * (1 - d) * (1 - w);
  hipsRz += 0.045 * nWeight * idleBase;
  spineRz += 0.028 * nWeight * idleBase;
  spineRx += 0.012 * noise1(elapsed * 0.09 + 40.1) * idleBase;
  lulRx += 0.035 * nWeight * idleBase;
  rulRx += -0.035 * nWeight * idleBase;
  lulRz += 0.02 * nWeight * idleBase;
  rulRz += 0.02 * nWeight * idleBase;
  headRz += 0.055 * nHead * idleBase;
  headRy += 0.05 * nHead2 * idleBase;
  neckRz += 0.02 * nHead * idleBase;
  luaRz += 0.05 * nArm * idleBase;
  ruaRz += 0.05 * nArm2 * idleBase;
  llaRy += (-0.24 - 0.07 * nArm) * idleBase;
  rlaRy += (0.24 + 0.07 * nArm2) * idleBase;
  llaRx += 0.05 * nArm * idleBase;
  rlaRx += 0.05 * nArm2 * idleBase;
  luaRx += 0.04 * nArm * idleBase;
  ruaRx += 0.04 * nArm2 * idleBase;

  if (d > 0.001) {
    const groove = Math.sin(beatPhase * 0.5);
    const nod = Math.sin(beatPhase);

    spineRz += 0.10 * groove * d;
    spineRy += -0.10 * groove * d;
    chestRz += 0.08 * groove * d;
    chestRy += -0.12 * groove * d;
    headRz += 0.10 * groove * d;
    headRx += 0.05 * nod * d;

    const leftPump = 0.55 + 0.45 * nod;
    const rightPump = 0.55 - 0.45 * nod;
    luaRz += 0.55 * leftPump * d;
    llaRy += -(0.5 + 0.35 * leftPump) * d;
    ruaRz += -0.55 * rightPump * d;
    rlaRy += (0.5 + 0.35 * rightPump) * d;
  }

  if (w > 0.001) {
    ruaRz += -1.12 * w;
    ruaRy += 0.3 * w;
    rlaRz += (-1.35 + 0.35 * Math.sin(elapsed * 13)) * w;
    headRz += 0.08 * w;
  }

  if (highFiveWeight > 0.001) {
    const highFiveBounce = 0.5 + 0.5 * Math.sin(elapsed * 11);
    if (highFiveSide >= 0) {
      ruaRz += -1.28 * highFiveWeight;
      ruaRy += 0.28 * highFiveWeight;
      ruaRx += -0.12 * highFiveWeight;
      rlaRz += (-0.9 - 0.35 * highFiveBounce) * highFiveWeight;
      rlaRy += 0.2 * highFiveWeight;
      headRz += 0.05 * highFiveWeight;
    } else {
      luaRz += 1.28 * highFiveWeight;
      luaRy += -0.28 * highFiveWeight;
      luaRx += -0.12 * highFiveWeight;
      llaRz += (0.9 + 0.35 * highFiveBounce) * highFiveWeight;
      llaRy += -0.2 * highFiveWeight;
      headRz += -0.05 * highFiveWeight;
    }
  }

  if (shyWeight > 0.001) {
    headRx += 0.26 * shyWeight;
    headRy += -0.3 * shyWeight;
    headRz += 0.12 * shyWeight;
    spineRx += 0.06 * shyWeight;
    ruaRz += -0.45 * shyWeight;
    ruaRy += 0.45 * shyWeight;
    rlaRy += 0.85 * shyWeight;
    luaRz += 0.45 * shyWeight;
    luaRy += -0.45 * shyWeight;
    llaRy += -0.85 * shyWeight;
  }

  if (startleWeight > 0.001) {
    headRx += -0.12 * startleWeight;
    spineRx += -0.07 * startleWeight;
    luaRz += 0.35 * startleWeight;
    ruaRz += -0.35 * startleWeight;
    luaRy += -0.2 * startleWeight;
    ruaRy += 0.2 * startleWeight;
    llaRy += -0.3 * startleWeight;
    rlaRy += 0.3 * startleWeight;
    hipsDrop += 0.03 * startleWeight;
  }

  const calmForGesture = sleepWeight < 0.4 && danceWeight < 0.3 && waveWeight < 0.3 && !dragging;
  if (elapsed >= nextGestureAt && calmForGesture) {
    gestureStart = elapsed;
    gestureUntil = elapsed + 1.6;
    gestureKind = Math.floor(Math.random() * 3);
    nextGestureAt = elapsed + 7 + Math.random() * 9;
  }
  const inGesture = elapsed < gestureUntil;
  gestureWeight += ((inGesture ? 1 : 0) - gestureWeight) * Math.min(1, dt * (inGesture ? 6 : 5));
  if (gestureWeight > 0.001 && inGesture) {
    const rampIn = Math.min(1, Math.max(0, (elapsed - gestureStart) / 0.3));
    const rampOut = Math.min(1, Math.max(0, (gestureUntil - elapsed) / 0.35));
    const env = rampIn * rampOut * gestureWeight;
    if (gestureKind === 0) {
      headRz += 0.22 * Math.sin((elapsed - gestureStart) * 3.2) * env;
    } else if (gestureKind === 1) {
      luaRz += 0.5 * env;
      llaRz += 0.35 * env;
    } else {
      ruaRz -= 0.45 * env;
      rlaRz -= 0.3 * env;
    }
  }

  const gaitWeight = Math.max(walkWeight, mouseWalkWeight);
  if (gaitWeight > 0.001 && s < 0.5) {
    const useMouseGait = mouseWalkWeight > walkWeight;
    const cadence = useMouseGait ? 8.5 : Math.min(10.5, Math.max(4.5, walkSpeedPx * 0.14));
    walkPhase += dt * cadence;
    const stride = useMouseGait ? 0.9 : Math.min(1.15, Math.max(0.55, walkSpeedPx / 85));
    const swing = Math.sin(walkPhase);
    const swing2 = Math.sin(walkPhase + Math.PI);
    const bob = Math.abs(Math.cos(walkPhase));
    lulRx += (-0.04 + 0.52 * stride * swing) * gaitWeight;
    rulRx += (-0.04 + 0.52 * stride * swing2) * gaitWeight;
    lllRx += (0.1 + 0.5 * Math.max(0, Math.sin(walkPhase + Math.PI / 2))) * gaitWeight;
    rllRx += (0.1 + 0.5 * Math.max(0, Math.sin(walkPhase + Math.PI / 2 + Math.PI))) * gaitWeight;
    llaRy += -(0.28 + 0.22 * Math.max(0, swing)) * gaitWeight;
    rlaRy += (0.28 + 0.22 * Math.max(0, swing2)) * gaitWeight;
    luaRx += -0.4 * stride * swing * gaitWeight;
    ruaRx += 0.4 * stride * swing2 * gaitWeight;
    hipsRy += 0.09 * swing * gaitWeight;
    hipsRz += 0.055 * swing * gaitWeight;
    chestRy += -0.1 * swing * gaitWeight;
    spineRz += 0.03 * swing * gaitWeight;
    hipsDrop += -0.035 * bob * gaitWeight;
    headRx += 0.03 * Math.sin(walkPhase * 2) * gaitWeight;
  }

  if (dragWeight > 0.001) {
    const swing = Math.sin(elapsed * 8);
    lulRx += (0.35 + 0.45 * swing) * dragWeight;
    rulRx += (0.35 - 0.45 * swing) * dragWeight;
    lllRx += (0.45 + 0.2 * Math.sin(elapsed * 8 + 1)) * dragWeight;
    rllRx += (0.45 + 0.2 * Math.sin(elapsed * 8 + 1)) * dragWeight;
    luaRz += 0.5 * dragWeight;
    ruaRz += -0.5 * dragWeight;
    llaRy += -0.65 * dragWeight;
    rlaRy += 0.65 * dragWeight;
    hipsRy += 0.1 * Math.sin(elapsed * 3.1) * dragWeight;
    hipsRx += 0.06 * Math.sin(elapsed * 4.3) * dragWeight;
    headRx += 0.08 * Math.sin(elapsed * 5.2) * dragWeight;
  }

  if (landStart >= 0) {
    const landT = elapsed - landStart;
    if (landT > 0.6) {
      landStart = -1;
    } else {
      const bounce = Math.exp(-landT * 6) * Math.sin(landT * 22);
      const bend = Math.max(0, bounce);
      hipsDrop += -0.24 * bend;
      lulRx += -0.5 * bend;
      rulRx += -0.5 * bend;
      lllRx += 1.0 * bend;
      rllRx += 1.0 * bend;
      spineRx += 0.16 * bend;
      headRx += 0.18 * bend + 0.12 * Math.exp(-landT * 4) * Math.sin(landT * 16);
      luaRz += 0.35 * bend;
      ruaRz += -0.35 * bend;
      llaRy += -0.45 * bend;
      rlaRy += 0.45 * bend;
    }
  }

  lookTarget.position.set((p.x + saccadeOffset.x) * 2.2, headWorldY + (p.y + saccadeOffset.y) * 1.4, 1.6);

  if (elapsed >= nextSaccadeAt) {
    nextSaccadeAt = elapsed + 1.2 + Math.random() * 2.8;
    saccadeTarget.set((Math.random() * 2 - 1) * 0.35, (Math.random() * 2 - 1) * 0.25);
    saccadeUntil = elapsed + 0.1 + Math.random() * 0.18;
  }
  const saccadeFast = elapsed < saccadeUntil;
  saccadeTarget.set(saccadeFast ? saccadeTarget.x : 0, saccadeFast ? saccadeTarget.y : 0);
  saccadeOffset.lerp(saccadeTarget, 1 - Math.exp(-dt * (saccadeFast ? 40 : 8)));

  let blink = 0;
  if (blinkStartTime < 0) {
    if (blinkSecondAt > 0 && elapsed >= blinkSecondAt) {
      blinkSecondAt = -1;
      blinkStartTime = elapsed;
    } else if (elapsed >= nextBlinkTime) {
      blinkStartTime = elapsed;
      nextBlinkTime = elapsed + 2.2 + Math.random() * 5.2;
      if (Math.random() < 0.16) blinkSecondAt = elapsed + 0.32;
    }
  }
  if (blinkStartTime >= 0) {
    const progress = (elapsed - blinkStartTime) / 0.16;
    if (progress >= 1) {
      blinkStartTime = -1;
    } else {
      blink = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
    }
  }
  if (elapsed > moodUntil) {
    moodTargetHappy = 0;
    moodTargetSad = 0;
    moodTargetSurprised = 0;
  }
  moodHappy += (moodTargetHappy - moodHappy) * Math.min(1, dt * 3);
  moodSad += (moodTargetSad - moodSad) * Math.min(1, dt * 3);
  moodSurprised += (moodTargetSurprised - moodSurprised) * Math.min(1, dt * 3);
  const eyesClosed = Math.max(sleepWeight, t * 0.4);
  setBlink(Math.min(1, Math.max(blink, eyesClosed)));
  const happyValue = Math.min(1, happyWeight + moodHappy * 0.55 + shyWeight * 0.2);
  setHappy(happyValue * (1 - moodSad * 0.6));
  setExpr('sad', Math.min(1, moodSad * 0.7 + tiredWeight * 0.15));
  setExpr('surprised', Math.min(1, moodSurprised * 0.6 + startleWeight * 0.55));
  setExpr('shy', Math.min(1, shyWeight * 0.9));
  setExpr('blush', Math.min(1, shyWeight * 0.7));

  const talkingNow = mouthWeight > 0.02;
  if (talkingNow && elapsed >= talkSwitchAt) {
    talkSwitchAt = elapsed + 0.11 + Math.random() * 0.1;
    talkVowel = VOWELS[Math.floor(Math.random() * VOWELS.length)];
    talkPulse = 0.35 + Math.random() * 0.55;
  }
  const talkWave = 0.5 + 0.5 * Math.sin(elapsed * 19 + Math.sin(elapsed * 7.1) * 2);
  for (const vowel of VOWELS) {
    const target = talkingNow && vowel === talkVowel ? mouthWeight * talkPulse * (0.45 + 0.55 * talkWave) : 0;
    vowelWeights[vowel] += (target - vowelWeights[vowel]) * Math.min(1, dt * 18);
    setExpr(vowel, Math.max(0, Math.min(1, vowelWeights[vowel])));
  }

  if (mouthWeight > 0.001) {
    const talkEnv = mouthWeight * (1 - d * 0.5) * (1 - s);
    headRx += (0.05 * Math.sin(elapsed * 6.1) + 0.03 * noise1(elapsed * 1.3 + 4.4)) * talkEnv;
    headRz += 0.04 * noise1(elapsed * 0.9 + 14.2) * talkEnv;
    const talkGesture = 0.5 + 0.5 * Math.sin(elapsed * 2.3 + 0.7);
    ruaRz -= (0.25 + 0.3 * talkGesture + 0.1 * noise1(elapsed * 1.1)) * talkEnv;
    rlaRy += (0.5 + 0.45 * talkGesture) * talkEnv;
    ruaRy += 0.2 * talkEnv;
    luaRz += 0.15 * talkEnv * talkGesture;
    llaRy += -(0.4 + 0.35 * talkGesture) * talkEnv;
  }

  vrm.scene.rotation.y = baseRotationY + walkDirValue * (Math.PI / 2) * turnWeight;

  applyOffset(bones.hips, hipsRx, hipsRy, hipsRz);
  if (bones.hips) {
    bones.hips.position.copy(hipsRestPosition);
    bones.hips.position.y += hipsDrop;
  }
  applyOffset(bones.spine, spineRx, spineRy, spineRz);
  applyOffset(bones.chest, chestRx, chestRy, chestRz);
  applyOffset(bones.neck, neckRx, neckRy, neckRz);
  applyOffset(bones.head, headRx, headRy, headRz);
  applyOffset(bones.leftUpperArm, luaRx, luaRy, luaRz);
  applyOffset(bones.leftLowerArm, llaRx, llaRy, llaRz);
  applyOffset(bones.rightUpperArm, ruaRx, ruaRy, ruaRz);
  applyOffset(bones.rightLowerArm, rlaRx, rlaRy, rlaRz);
  applyOffset(bones.leftUpperLeg, lulRx, lulRy, lulRz);
  applyOffset(bones.leftLowerLeg, lllRx, 0, 0);
  applyOffset(bones.rightUpperLeg, rulRx, rulRy, rulRz);
  applyOffset(bones.rightLowerLeg, rllRx, 0, 0);

  const curlExtra = 0.16 * Math.abs(Math.sin(elapsed * 1.1)) + 0.22 * mouthWeight * Math.abs(Math.sin(elapsed * 2.4)) + 0.18 * dragWeight;
  const curlL = 0.3 + curlExtra + 0.06 * noise1(elapsed * 0.9 + 3.3);
  const curlR = 0.3 + curlExtra + 0.06 * noise1(elapsed * 0.8 + 17.9);
  applyOffset(bones.leftIndexProximal, 0, 0, -(curlL + 0.04));
  applyOffset(bones.leftMiddleProximal, 0, 0, -(curlL + 0.08));
  applyOffset(bones.leftRingProximal, 0, 0, -(curlL + 0.12));
  applyOffset(bones.leftLittleProximal, 0, 0, -(curlL + 0.16));
  applyOffset(bones.rightIndexProximal, 0, 0, curlR + 0.04);
  applyOffset(bones.rightMiddleProximal, 0, 0, curlR + 0.08);
  applyOffset(bones.rightRingProximal, 0, 0, curlR + 0.12);
  applyOffset(bones.rightLittleProximal, 0, 0, curlR + 0.16);
  applyOffset(bones.leftHand, 0.04 * Math.sin(elapsed * 0.7), -0.16 - 0.3 * mouthWeight - 0.25 * dragWeight, 0);
  applyOffset(bones.rightHand, 0.04 * Math.cos(elapsed * 0.6), 0.16 + 0.3 * mouthWeight + 0.25 * dragWeight, 0);

  updateVrma(dt);

  if (chatOpen || dragging || currentClip || talking || mouthWeight > 0.04 || danceWeight > 0.05 || waveWeight > 0.05 || walkWeight > 0.05 || gestureWeight > 0.05 || highFiveWeight > 0.05 || shyWeight > 0.05 || startleWeight > 0.05 || mousePlayActive || mouseWalkWeight > 0.05 || alarmRinging || vrmaBlend > 0.05 || (sleepWeight > 0.35 && sleepWeight < 0.7)) {
    lastActiveAt = elapsed;
  }

  vrm.update(dt);
  updateZzz();
}

function updateZzz() {
  if (!zzzEl) return;
  const show = Boolean(vrm) && sleepWeight > 0.5 && !alarmRinging;
  if (!show || !bones.head) {
    if (zzzShown) {
      zzzShown = false;
      zzzEl.classList.add('hidden');
    }
    return;
  }
  try {
    bones.head.getWorldPosition(touchPoint);
    touchPoint.y += Math.max(0.1, headWorldY * 0.12);
    touchPoint.project(camera);
    if (!Number.isFinite(touchPoint.x) || !Number.isFinite(touchPoint.y)) return;
    const rect = canvas.getBoundingClientRect();
    const px = rect.left + (touchPoint.x + 1) * 0.5 * rect.width;
    const py = rect.top + (1 - (touchPoint.y + 1) * 0.5) * rect.height;
    const left = Math.max(8, Math.min(window.innerWidth - 44, px + 12));
    const top = Math.max(8, Math.min(window.innerHeight - 22, py - 12));
    zzzEl.style.left = `${Math.round(left)}px`;
    zzzEl.style.top = `${Math.round(top)}px`;
    if (!zzzShown) {
      zzzShown = true;
      zzzEl.classList.remove('hidden');
    }
  } catch (error) {
    // Keep the text where it was.
  }
}

const FRAME_MS = 1000 / 30;
let lastFrameTime = 0;

function animate(now) {
  requestAnimationFrame(animate);

  if (!vrm || pausedByMain || fullscreenActive || document.hidden) {
    lastFrameTime = 0;
    return;
  }

  const idleSlow = !chatOpen && !dragging && !currentClip && !talking && waveWeight < 0.05 && danceWeight < 0.05 && elapsed - lastActiveAt > 5;
  const idleFps = fpsFor({ perfLevel, twoUp: multiWindowMode, idle: true });
  const activeFps = fpsFor({ perfLevel, twoUp: multiWindowMode, idle: false });
  const frameMs = 1000 / (idleSlow ? idleFps : activeFps);
  if (lastFrameTime && now - lastFrameTime < frameMs) return;

  const dt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.1) : 0;
  lastFrameTime = now;

  update(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
setTimeout(() => ensureAudioWatch(), 9000);

if (window.__companionTest) {
  window.__companionTestApi = () => {
    const rect = canvas.getBoundingClientRect();
    const toClient = (object) => {
      if (!object) return null;
      try {
        object.getWorldPosition(zonePoint);
        zonePoint.project(camera);
        if (!Number.isFinite(zonePoint.x) || !Number.isFinite(zonePoint.y)) return null;
        return {
          x: rect.left + (zonePoint.x + 1) * 0.5 * rect.width,
          y: rect.top + (1 - (zonePoint.y + 1) * 0.5) * rect.height
        };
      } catch (error) {
        return null;
      }
    };
    const headNode = vrm && vrm.humanoid ? vrm.humanoid.getNormalizedBoneNode('head') : null;
    let headRoll = 0;
    try {
      if (bones.head) {
        const euler = new THREE.Euler().setFromQuaternion(bones.head.quaternion, 'XYZ');
        headRoll = euler.z;
      }
    } catch (error) {
      headRoll = 0;
    }
    return {
      loaded: Boolean(vrm),
      zone: overZone,
      overBody,
      handSide: overHandSide,
      elapsed,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      points: {
        leftHand: toClient(bones.leftHand),
        rightHand: toClient(bones.rightHand),
        head: toClient(headNode),
        hips: toClient(bones.hips),
        leftKnee: toClient(bones.leftLowerLeg),
        rightKnee: toClient(bones.rightLowerLeg),
        leftFoot: toClient(extraBones.leftFoot),
        rightFoot: toClient(extraBones.rightFoot)
      },
      lastZoneAt: { head: lastZoneAt.head, hand: lastZoneAt.hand, body: lastZoneAt.body },
      highFiveUntil,
      highFiveWeight,
      shyUntil,
      shyWeight,
      startleUntil,
      startleWeight,
      happyUntil,
      waveUntil,
      mousePlayActive,
      mouseWalkWeight,
      alarmRinging,
      alarmRingId,
      danceBpm,
      danceTarget,
      floorSitWeight: sitAliveWeight,
      windowSitWeight,
      windowSitActive,
      sleepWeight,
      zzzVisible: Boolean(zzzEl && !zzzEl.classList.contains('hidden')),
      headRoll,
      windowSitEdgeFraction,
      panelHidden: panelEl.classList.contains('hidden')
    };
  };
  window.__companionTestControl = {
    forceFloorSit(seconds) {
      sitUntil = elapsed + (Number.isFinite(seconds) ? seconds : 6);
    },
    forceSleep(seconds) {
      forcedSleepUntil = elapsed + (Number.isFinite(seconds) ? seconds : 6);
    },
    setWindowSit(payload) {
      handleWindowSit(payload || { sitting: true, edgeFraction: windowSitEdgeFraction });
    },
    wake() {
      forcedSleepUntil = 0;
      idleActive = false;
    }
  };
}
