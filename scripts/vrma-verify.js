import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation';

const WIDTH = 480;
const HEIGHT = 640;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setSize(WIDTH, HEIGHT);
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2f3a);

const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 40);
camera.position.set(0, 1.1, 3);
camera.lookAt(0, 1.0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(1.5, 2.5, 2.5);
scene.add(sun);

let vrm = null;
let mixer = null;
let currentAction = null;
let boneNodes = [];
let hipsNode = null;

const status = { ready: false, ok: false, error: '' };
window.vrmaVerifyStatus = status;

function query(name, fallback) {
  const params = new URLSearchParams(location.search);
  return params.get(name) || fallback;
}

async function loadCharacter() {
  const relative = query('character', 'assets/character.vrm');
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(`../${relative}`);
  vrm = gltf.userData.vrm;
  if (!vrm) throw new Error('The character file is not a valid VRM model');
  try {
    if (typeof VRMUtils.removeUnnecessaryVertices === 'function') VRMUtils.removeUnnecessaryVertices(gltf.scene);
    if (typeof VRMUtils.combineSkeletons === 'function') VRMUtils.combineSkeletons(gltf.scene);
  } catch (error) {
    // Optional optimizations.
  }
  if (vrm.meta && vrm.meta.metaVersion === '0') vrm.scene.rotation.y = Math.PI;
  vrm.scene.traverse((object) => {
    if (object.isMesh || object.isSkinnedMesh) object.frustumCulled = false;
  });
  scene.add(vrm.scene);
  vrm.scene.updateWorldMatrix(true, true);

  const headNode = vrm.humanoid.getRawBoneNode('head') || vrm.humanoid.getNormalizedBoneNode('head');
  const headPosition = new THREE.Vector3();
  if (headNode) headNode.getWorldPosition(headPosition);
  const topY = Math.max(1.4, (headNode ? headPosition.y : 1.35) + 0.25);
  camera.position.set(0, topY * 0.55, Math.max(2.2, topY * 1.9));
  camera.lookAt(0, topY * 0.5, 0);

  const normalized = vrm.humanoid.normalizedHumanBones || {};
  boneNodes = [];
  for (const key of Object.keys(normalized)) {
    const node = normalized[key] && normalized[key].node;
    if (node && node.isObject3D && node.quaternion) boneNodes.push(node);
  }
  hipsNode = vrm.humanoid.getNormalizedBoneNode('hips') || null;
  if (hipsNode && !boneNodes.includes(hipsNode)) boneNodes.push(hipsNode);
}

window.vrmaVerifyReady = loadCharacter()
  .then(() => {
    status.ready = true;
    status.ok = true;
    renderer.render(scene, camera);
    return true;
  })
  .catch((error) => {
    status.ready = true;
    status.ok = false;
    status.error = error && error.message ? error.message : String(error);
    console.error('Character failed to load:', status.error);
    return false;
  });

function poseDeviation() {
  let maxAngle = 0;
  const rest = (vrm && vrm.humanoid && vrm.humanoid.normalizedRestPose) || {};
  for (const key of Object.keys(rest)) {
    const node = vrm.humanoid.getNormalizedBoneNode(key);
    const rotation = rest[key] && rest[key].rotation;
    if (!node || !rotation) continue;
    const q = node.quaternion;
    const dot = Math.min(1, Math.abs(q.x * rotation[0] + q.y * rotation[1] + q.z * rotation[2] + q.w * rotation[3]));
    const angle = 2 * Math.acos(dot);
    if (angle > maxAngle) maxAngle = angle;
  }
  return maxAngle;
}

window.verifyLoadVrma = async (fileName) => {
  if (!vrm) return { ok: false, error: 'character not loaded' };
  try {
    if (currentAction) {
      currentAction.stop();
      currentAction = null;
    }
    mixer = null;
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    const gltf = await loader.loadAsync(`../assets/animations/${encodeURIComponent(fileName)}`);
    const list = gltf.userData.vrmAnimations;
    if (!list || !list[0]) return { ok: false, error: 'no VRM animation in file' };
    const clip = createVRMAnimationClip(list[0], vrm);
    const names = new Set(boneNodes.map((node) => node.name));
    const hipsName = hipsNode ? hipsNode.name : '';
    clip.tracks = clip.tracks.filter((track) => {
      const match = /^(.*)\.(quaternion|position)$/.exec(track.name || '');
      if (!match || !names.has(match[1])) return false;
      if (match[2] === 'position') return Boolean(hipsName) && match[1] === hipsName;
      return true;
    });
    if (!clip.tracks.length) return { ok: false, error: 'no humanoid bone tracks' };
    let maxTime = 0;
    for (const track of clip.tracks) {
      if (!track.times || !track.times.length) continue;
      const last = track.times[track.times.length - 1];
      if (Number.isFinite(last) && last > maxTime) maxTime = last;
    }
    if (!(clip.duration > 0)) clip.duration = maxTime;
    if (!(clip.duration > 0.05)) return { ok: false, error: 'animation has no length' };
    mixer = new THREE.AnimationMixer(vrm.scene);
    currentAction = mixer.clipAction(clip);
    currentAction.setLoop(THREE.LoopOnce, 1);
    currentAction.clampWhenFinished = true;
    currentAction.play();
    return { ok: true, duration: clip.duration, tracks: clip.tracks.length };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
};

window.verifyPose = (time) => {
  if (!vrm || !mixer || !currentAction) return { ok: false, error: 'nothing loaded' };
  try {
    mixer.setTime(Math.max(0, Number(time) || 0));
    vrm.update(0);
    renderer.render(scene, camera);
    return { ok: true, deviation: poseDeviation() };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
};
