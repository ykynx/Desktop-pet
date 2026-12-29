import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin } from '@pixiv/three-vrm';

const api = window.companion;
const canvas = document.getElementById('stage');
const messageEl = document.getElementById('message');

const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(22, window.innerWidth / window.innerHeight, 0.05, 30);

scene.add(new THREE.AmbientLight(0xffffff, 1.6));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.position.set(1.2, 2.4, 3);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xffe6f2, 0.7);
rimLight.position.set(-2, 1.6, -1.5);
scene.add(rimLight);

const lookTarget = new THREE.Object3D();
scene.add(lookTarget);

const raycaster = new THREE.Raycaster();
const pointerNdc = new THREE.Vector2(0, 0);
const smoothPointer = new THREE.Vector2(0, 0);

let vrm = null;
let headBone = null;
let neckBone = null;
let chestBone = null;
let spineBone = null;
let hipsBone = null;
let headWorldY = 1.4;

let pausedByMain = false;
let dragging = false;
let overBody = false;
let ignoringMouse = true;

const restPose = new Map();
const offsetEuler = new THREE.Euler();
const offsetQuat = new THREE.Quaternion();

function captureRest(bone) {
  if (bone) restPose.set(bone, bone.quaternion.clone());
}

function applyOffset(bone, x, y, z) {
  if (!bone) return;
  const base = restPose.get(bone);
  bone.quaternion.copy(base);
  offsetEuler.set(x, y, z);
  offsetQuat.setFromEuler(offsetEuler);
  bone.quaternion.multiply(offsetQuat);
}

function setIgnore(value) {
  if (value === ignoringMouse) return;
  ignoringMouse = value;
  api.setIgnoreMouseEvents(value);
}

function showMessage(text) {
  messageEl.textContent = text;
  messageEl.style.display = 'block';
}

function frameCamera(topY) {
  const aspect = window.innerWidth / window.innerHeight;
  camera.aspect = aspect;

  const fov = THREE.MathUtils.degToRad(camera.fov);
  const halfHeight = topY / 2;
  const distance = (halfHeight / Math.tan(fov / 2)) * 1.06;

  camera.position.set(0, halfHeight, distance);
  camera.lookAt(0, halfHeight * 0.98, 0);
  camera.updateProjectionMatrix();
}

const loader = new GLTFLoader();
loader.register((parser) => new VRMLoaderPlugin(parser));

loader.load(
  './assets/character.vrm',
  (gltf) => {
    vrm = gltf.userData.vrm;
    if (!vrm) {
      showMessage('The file assets/character.vrm is not a valid VRM model.');
      return;
    }

    if (vrm.meta && vrm.meta.metaVersion === '0') {
      vrm.scene.rotation.y = Math.PI;
    }

    vrm.scene.traverse((object) => {
      if (object.isMesh || object.isSkinnedMesh) object.frustumCulled = false;
    });

    scene.add(vrm.scene);
    vrm.scene.updateWorldMatrix(true, true);

    const humanoid = vrm.humanoid;
    headBone = humanoid.getNormalizedBoneNode('head');
    neckBone = humanoid.getNormalizedBoneNode('neck');
    chestBone = humanoid.getNormalizedBoneNode('chest') || humanoid.getNormalizedBoneNode('upperChest');
    spineBone = humanoid.getNormalizedBoneNode('spine');
    hipsBone = humanoid.getNormalizedBoneNode('hips');

    [headBone, neckBone, chestBone, spineBone, hipsBone].forEach(captureRest);

    const headPosition = new THREE.Vector3();
    const rawHead = humanoid.getRawBoneNode('head');
    if (rawHead) {
      rawHead.getWorldPosition(headPosition);
    } else if (headBone) {
      headBone.getWorldPosition(headPosition);
    }
    headWorldY = rawHead || headBone ? headPosition.y : 1.35;

    const topY = Math.max(headWorldY + 0.22, 1.2);
    frameCamera(topY);

    lookTarget.position.set(0, headWorldY, 1.6);

    if (vrm.lookAt) {
      vrm.lookAt.target = lookTarget;
    }

    messageEl.style.display = 'none';
  },
  undefined,
  (error) => {
    console.error(error);
    showMessage('Could not load assets/character.vrm');
  }
);

function updateHover() {
  if (dragging) return;
  if (!vrm) {
    setIgnore(true);
    return;
  }

  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(vrm.scene, true);
  overBody = hits.length > 0;
  document.body.style.cursor = overBody ? 'grab' : 'default';
  setIgnore(!overBody);
}

window.addEventListener('mousemove', (event) => {
  pointerNdc.set(
    (event.clientX / window.innerWidth) * 2 - 1,
    -((event.clientY / window.innerHeight) * 2 - 1)
  );
  updateHover();
});

window.addEventListener('mouseleave', () => {
  if (dragging) return;
  overBody = false;
  document.body.style.cursor = 'default';
  setIgnore(true);
});

window.addEventListener('mousedown', (event) => {
  if (event.button !== 0 || dragging || !vrm || !overBody) return;
  dragging = true;
  document.body.style.cursor = 'grabbing';
  api.dragStart();
});

window.addEventListener('mouseup', (event) => {
  if (event.button !== 0 || !dragging) return;
  dragging = false;
  document.body.style.cursor = overBody ? 'grab' : 'default';
  api.dragEnd();
});

window.addEventListener('blur', () => {
  if (!dragging) return;
  dragging = false;
  api.dragEnd();
});

window.addEventListener('contextmenu', (event) => event.preventDefault());

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

if (api && api.onPaused) {
  api.onPaused((paused) => {
    pausedByMain = paused;
  });
}

function setBlink(value) {
  const manager = vrm && vrm.expressionManager;
  if (!manager) return;
  try {
    manager.setValue('blink', value);
  } catch (error) {
    // The model has no blink expression.
  }
}

let elapsed = 0;
let nextBlinkTime = 2.5 + Math.random() * 3;
let blinkStartTime = -1;

function update(dt) {
  elapsed += dt;

  smoothPointer.lerp(pointerNdc, 1 - Math.exp(-dt * 10));
  const p = smoothPointer;

  const breath = Math.sin((elapsed / 4.2) * Math.PI * 2);
  const sway = Math.sin((elapsed / 9.0) * Math.PI * 2);

  applyOffset(hipsBone, 0, sway * 0.015, 0);
  applyOffset(spineBone, breath * 0.012, -sway * 0.006, 0);
  applyOffset(chestBone, breath * 0.018, 0, 0);
  applyOffset(neckBone, -p.y * 0.10, p.x * 0.16, 0);
  applyOffset(headBone, -p.y * 0.14, p.x * 0.22, 0);

  lookTarget.position.set(p.x * 2.2, headWorldY + p.y * 1.4, 1.6);

  let blink = 0;
  if (blinkStartTime < 0 && elapsed >= nextBlinkTime) {
    blinkStartTime = elapsed;
  }
  if (blinkStartTime >= 0) {
    const progress = (elapsed - blinkStartTime) / 0.16;
    if (progress >= 1) {
      blinkStartTime = -1;
      nextBlinkTime = elapsed + 2.5 + Math.random() * 4;
    } else {
      blink = progress < 0.5 ? progress * 2 : (1 - progress) * 2;
    }
  }
  setBlink(blink);

  vrm.update(dt);
}

const FRAME_MS = 1000 / 30;
let lastFrameTime = 0;

function animate(now) {
  requestAnimationFrame(animate);

  if (!vrm || pausedByMain || document.hidden) {
    lastFrameTime = 0;
    return;
  }

  if (lastFrameTime && now - lastFrameTime < FRAME_MS) return;

  const dt = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.1) : 0;
  lastFrameTime = now;

  update(dt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
