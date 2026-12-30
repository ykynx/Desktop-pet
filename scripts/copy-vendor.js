const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

const copies = [
  ['node_modules/three/build', 'vendor/three/build'],
  ['node_modules/three/examples/jsm/loaders/GLTFLoader.js', 'vendor/three/jsm/loaders/GLTFLoader.js'],
  ['node_modules/three/examples/jsm/utils/BufferGeometryUtils.js', 'vendor/three/jsm/utils/BufferGeometryUtils.js'],
  ['node_modules/three/examples/jsm/utils/SkeletonUtils.js', 'vendor/three/jsm/utils/SkeletonUtils.js'],
  ['node_modules/@pixiv/three-vrm/lib/three-vrm.module.js', 'vendor/three-vrm/three-vrm.module.js'],
  ['node_modules/@pixiv/three-vrm-animation/lib/three-vrm-animation.module.js', 'vendor/three-vrm-animation/three-vrm-animation.module.js']
];

for (const [from, to] of copies) {
  const source = path.join(root, from);
  const destination = path.join(root, to);
  if (!fs.existsSync(source)) {
    console.warn(`copy-vendor: missing ${from}`);
    continue;
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true, force: true });
}

console.log('copy-vendor: done');
