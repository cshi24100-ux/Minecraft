import * as THREE from "./vendor/three.module.min.js";

const canvas = document.querySelector("#game");
const stats = document.querySelector("#stats");
const hotbar = document.querySelector("#hotbar");
const overlay = document.querySelector("#overlay");
const startButton = document.querySelector("#startButton");
const joystick = document.querySelector("#joystick");
const joystickKnob = document.querySelector("#joystickKnob");
const jumpButton = document.querySelector("#jumpButton");
const breakButton = document.querySelector("#breakButton");
const placeButton = document.querySelector("#placeButton");

const WORLD_SIZE = 42;
const HALF_WORLD = Math.floor(WORLD_SIZE / 2);
const REACH = 6;
const GRAVITY = 24;
const PLAYER_RADIUS = 0.32;
const PLAYER_HEIGHT = 1.72;
const EYE_HEIGHT = 1.56;
const WALK_SPEED = 5.2;
const SPRINT_SPEED = 7.4;
const JUMP_SPEED = 8.2;

const BLOCK_DEFS = {
  grass: { name: "Grass", base: "#5ead47", noise: "#78c95b", dark: "#3d7934", solid: true },
  dirt: { name: "Dirt", base: "#8d6240", noise: "#a5794e", dark: "#65442f", solid: true },
  stone: { name: "Stone", base: "#858a88", noise: "#a3aaa6", dark: "#5f6563", solid: true },
  sand: { name: "Sand", base: "#d8c56e", noise: "#f0df91", dark: "#aa974d", solid: true },
  wood: { name: "Wood", base: "#8b5a35", noise: "#b17743", dark: "#5b3926", solid: true },
  leaves: {
    name: "Leaves",
    base: "#3f9143",
    noise: "#65ba59",
    dark: "#266b35",
    solid: true,
    transparent: true,
    opacity: 0.88,
  },
  glass: {
    name: "Glass",
    base: "#8fd7ee",
    noise: "#d8fbff",
    dark: "#5aa9c6",
    solid: true,
    transparent: true,
    opacity: 0.45,
  },
  bedrock: { name: "Bedrock", base: "#34393b", noise: "#565d60", dark: "#171a1c", solid: true },
};

const PLACEABLE = ["grass", "dirt", "stone", "sand", "wood", "leaves", "glass"];
const DIRECTIONS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7fc8f4);
scene.fog = new THREE.Fog(0x7fc8f4, 28, 84);

const camera = new THREE.PerspectiveCamera(74, 1, 0.05, 140);
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const sun = new THREE.DirectionalLight(0xfff0cf, 2.35);
sun.position.set(-24, 34, 18);
sun.castShadow = true;
sun.shadow.camera.left = -42;
sun.shadow.camera.right = 42;
sun.shadow.camera.top = 42;
sun.shadow.camera.bottom = -42;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xb8e4ff, 0x61704d, 1.35));

const world = new Map();
const meshes = [];
const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
const materials = createMaterials();
const matrix = new THREE.Matrix4();
const raycaster = new THREE.Raycaster();
raycaster.far = REACH;
const rayDirection = new THREE.Vector3();
const clock = new THREE.Clock();

const outline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04)),
  new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
);
outline.visible = false;
scene.add(outline);

const player = {
  position: new THREE.Vector3(0.5, 16, 0.5),
  velocity: new THREE.Vector3(),
  yaw: 0,
  pitch: -0.42,
  grounded: false,
};

const keys = new Set();
const moveStick = new THREE.Vector2();
let selectedIndex = 0;
let selectedBlock = PLACEABLE[selectedIndex];
let targetBlock = null;
let started = false;
let pointerLocked = false;
let jumpQueued = false;
let lastUiUpdate = 0;
let lookPointerId = null;
let lastLookX = 0;
let lastLookY = 0;
let joystickPointerId = null;

generateWorld();
rebuildWorldMeshes();
buildHotbar();
placePlayerAtSpawn();
resize();
updateCamera();
updateStats();
animate();

window.addEventListener("resize", resize);
window.addEventListener("keydown", handleKeyDown);
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", () => keys.clear());
document.addEventListener("pointerlockchange", handlePointerLockChange);
document.addEventListener("mousemove", handleMouseLook);
document.addEventListener("mousedown", handleMouseAction);
document.addEventListener("contextmenu", (event) => event.preventDefault());
canvas.addEventListener("pointerdown", handleCanvasPointerDown);
canvas.addEventListener("pointermove", handleCanvasPointerMove);
canvas.addEventListener("pointerup", handleCanvasPointerUp);
canvas.addEventListener("pointercancel", handleCanvasPointerUp);
canvas.addEventListener("wheel", handleWheel, { passive: false });
startButton.addEventListener("click", enterWorld);
breakButton.addEventListener("click", () => breakTargetBlock());
placeButton.addEventListener("click", () => placeTargetBlock());
jumpButton.addEventListener("pointerdown", () => {
  jumpQueued = true;
});
joystick.addEventListener("pointerdown", handleJoystickStart);
joystick.addEventListener("pointermove", handleJoystickMove);
joystick.addEventListener("pointerup", handleJoystickEnd);
joystick.addEventListener("pointercancel", handleJoystickEnd);

function createMaterials() {
  const output = {};
  for (const [id, def] of Object.entries(BLOCK_DEFS)) {
    const texture = createBlockTexture(def);
    output[id] = new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.92,
      metalness: 0,
      transparent: Boolean(def.transparent),
      opacity: def.opacity ?? 1,
      alphaTest: def.transparent ? 0.08 : 0,
    });
  }
  return output;
}

function createBlockTexture(def) {
  const textureCanvas = document.createElement("canvas");
  textureCanvas.width = 32;
  textureCanvas.height = 32;
  const context = textureCanvas.getContext("2d");
  context.fillStyle = def.base;
  context.fillRect(0, 0, 32, 32);

  for (let y = 0; y < 32; y += 4) {
    for (let x = 0; x < 32; x += 4) {
      const pick = hash2(x + colorSeed(def.base), y + colorSeed(def.dark));
      context.fillStyle = pick > 0.62 ? def.noise : pick < 0.25 ? def.dark : def.base;
      context.globalAlpha = 0.38 + pick * 0.42;
      context.fillRect(x, y, 4, 4);
    }
  }

  context.globalAlpha = 0.16;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 32, 4);
  context.globalAlpha = 0.18;
  context.fillStyle = "#000000";
  context.fillRect(0, 28, 32, 4);
  context.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function generateWorld() {
  for (let x = -HALF_WORLD; x < HALF_WORLD; x += 1) {
    for (let z = -HALF_WORLD; z < HALF_WORLD; z += 1) {
      const h = terrainHeight(x, z);
      const beach = h <= 4;
      for (let y = 0; y <= h; y += 1) {
        let type = "stone";
        if (y === 0) type = "bedrock";
        else if (y === h) type = beach ? "sand" : "grass";
        else if (y > h - 3) type = beach ? "sand" : "dirt";
        setBlock(x, y, z, type);
      }
    }
  }

  for (let x = -HALF_WORLD + 3; x < HALF_WORLD - 3; x += 1) {
    for (let z = -HALF_WORLD + 3; z < HALF_WORLD - 3; z += 1) {
      const distanceFromSpawn = Math.hypot(x, z);
      const treeChance = hash2(x * 19.7, z * 11.3);
      if (distanceFromSpawn > 7 && treeChance > 0.965 && terrainHeight(x, z) > 4) {
        growTree(x, terrainHeight(x, z) + 1, z);
      }
    }
  }
}

function terrainHeight(x, z) {
  const rolling = Math.sin(x * 0.24) * 1.25 + Math.cos(z * 0.2) * 1.1;
  const broken = Math.sin((x + z) * 0.13) * 0.9 + Math.cos((x - z) * 0.17) * 0.7;
  const detail = hash2(Math.floor(x / 2) * 3.1, Math.floor(z / 2) * 2.7) * 1.7;
  return Math.max(2, Math.floor(4.6 + rolling + broken + detail));
}

function growTree(x, y, z) {
  const height = 4 + Math.floor(hash2(x, z) * 2);
  for (let i = 0; i < height; i += 1) {
    setBlock(x, y + i, z, "wood");
  }

  const crownY = y + height - 1;
  for (let dx = -2; dx <= 2; dx += 1) {
    for (let dz = -2; dz <= 2; dz += 1) {
      for (let dy = -1; dy <= 2; dy += 1) {
        const radius = Math.abs(dx) + Math.abs(dz) + Math.max(0, dy);
        if (radius < 4 && hash2(x + dx * 5.1, z + dz * 3.7 + dy) > 0.12) {
          const keyValue = key(x + dx, crownY + dy, z + dz);
          if (!world.has(keyValue)) {
            setBlock(x + dx, crownY + dy, z + dz, "leaves");
          }
        }
      }
    }
  }
}

function rebuildWorldMeshes() {
  for (const mesh of meshes) {
    scene.remove(mesh);
    mesh.geometry.dispose();
  }
  meshes.length = 0;

  const visibleByType = new Map();
  for (const value of world.values()) {
    if (!isBlockExposed(value.x, value.y, value.z)) continue;
    if (!visibleByType.has(value.type)) visibleByType.set(value.type, []);
    visibleByType.get(value.type).push(value);
  }

  for (const [type, blocks] of visibleByType.entries()) {
    const mesh = new THREE.InstancedMesh(blockGeometry.clone(), materials[type], blocks.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.blocks = blocks;

    blocks.forEach((block, index) => {
      matrix.makeTranslation(block.x + 0.5, block.y + 0.5, block.z + 0.5);
      mesh.setMatrixAt(index, matrix);
    });

    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
    meshes.push(mesh);
  }
}

function isBlockExposed(x, y, z) {
  return DIRECTIONS.some(([dx, dy, dz]) => !world.has(key(x + dx, y + dy, z + dz)));
}

function buildHotbar() {
  hotbar.replaceChildren();
  PLACEABLE.forEach((type, index) => {
    const button = document.createElement("button");
    button.className = "slot";
    button.type = "button";
    button.title = BLOCK_DEFS[type].name;
    button.setAttribute("aria-label", BLOCK_DEFS[type].name);
    button.dataset.key = String(index + 1);
    button.addEventListener("click", () => selectBlock(index));

    const swatch = document.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = `linear-gradient(180deg, ${BLOCK_DEFS[type].noise}, ${BLOCK_DEFS[type].base} 52%, ${BLOCK_DEFS[type].dark})`;
    button.append(swatch);
    hotbar.append(button);
  });
  refreshHotbar();
}

function selectBlock(index) {
  selectedIndex = (index + PLACEABLE.length) % PLACEABLE.length;
  selectedBlock = PLACEABLE[selectedIndex];
  refreshHotbar();
  updateStats(true);
}

function refreshHotbar() {
  [...hotbar.children].forEach((child, index) => {
    child.classList.toggle("active", index === selectedIndex);
    child.setAttribute("aria-pressed", index === selectedIndex ? "true" : "false");
  });
}

function enterWorld() {
  started = true;
  overlay.classList.add("hidden");
  if (canvas.requestPointerLock && matchMedia("(hover: hover) and (pointer: fine)").matches) {
    canvas.requestPointerLock();
  }
  canvas.focus();
}

function handlePointerLockChange() {
  pointerLocked = document.pointerLockElement === canvas;
  if (started) {
    overlay.classList.toggle("hidden", pointerLocked || isTouchMode());
  }
}

function handleMouseLook(event) {
  if (!pointerLocked) return;
  rotateView(event.movementX, event.movementY);
}

function handleMouseAction(event) {
  if (!started || isUiEvent(event)) return;
  if (!pointerLocked && event.pointerType !== "touch" && canvas.requestPointerLock) return;
  if (event.button === 0) breakTargetBlock();
  if (event.button === 2) placeTargetBlock();
}

function handleCanvasPointerDown(event) {
  if (event.pointerType === "mouse") return;
  started = true;
  overlay.classList.add("hidden");
  if (event.clientX > window.innerWidth * 0.36) {
    lookPointerId = event.pointerId;
    lastLookX = event.clientX;
    lastLookY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  }
}

function handleCanvasPointerMove(event) {
  if (event.pointerId !== lookPointerId) return;
  rotateView((event.clientX - lastLookX) * 1.6, (event.clientY - lastLookY) * 1.6);
  lastLookX = event.clientX;
  lastLookY = event.clientY;
}

function handleCanvasPointerUp(event) {
  if (event.pointerId === lookPointerId) {
    lookPointerId = null;
  }
}

function handleJoystickStart(event) {
  joystickPointerId = event.pointerId;
  joystick.setPointerCapture(event.pointerId);
  updateJoystick(event);
}

function handleJoystickMove(event) {
  if (event.pointerId === joystickPointerId) updateJoystick(event);
}

function handleJoystickEnd(event) {
  if (event.pointerId !== joystickPointerId) return;
  joystickPointerId = null;
  moveStick.set(0, 0);
  joystickKnob.style.transform = "translate(-50%, -50%)";
}

function updateJoystick(event) {
  const rect = joystick.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const max = rect.width * 0.34;
  const dx = THREE.MathUtils.clamp(event.clientX - centerX, -max, max);
  const dy = THREE.MathUtils.clamp(event.clientY - centerY, -max, max);
  const length = Math.hypot(dx, dy);
  const scale = length > max ? max / length : 1;
  const knobX = dx * scale;
  const knobY = dy * scale;
  joystickKnob.style.transform = `translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`;
  moveStick.set(knobX / max, -knobY / max);
}

function handleWheel(event) {
  if (!started) return;
  event.preventDefault();
  selectBlock(selectedIndex + (event.deltaY > 0 ? 1 : -1));
}

function handleKeyDown(event) {
  const blockNumber = Number(event.key);
  if (blockNumber >= 1 && blockNumber <= PLACEABLE.length) {
    selectBlock(blockNumber - 1);
    return;
  }

  if (["KeyW", "KeyA", "KeyS", "KeyD", "Space", "ShiftLeft", "ShiftRight"].includes(event.code)) {
    keys.add(event.code);
    if (event.code === "Space") jumpQueued = true;
    if (started) event.preventDefault();
  }
}

function rotateView(deltaX, deltaY) {
  player.yaw -= deltaX * 0.0026;
  player.pitch -= deltaY * 0.0026;
  player.pitch = THREE.MathUtils.clamp(player.pitch, -1.48, 1.48);
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(0.035, renderer.info.render.frame === 0 ? 0.016 : clock.getDelta());
  updatePlayer(delta);
  updateCamera();
  updateTargetBlock();
  updateStats();
  renderer.render(scene, camera);
}

function updatePlayer(delta) {
  if (!started) return;

  const forwardInput = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0) + moveStick.y;
  const rightInput = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0) + moveStick.x;
  const inputLength = Math.hypot(forwardInput, rightInput);
  const normalizedForward = inputLength > 1 ? forwardInput / inputLength : forwardInput;
  const normalizedRight = inputLength > 1 ? rightInput / inputLength : rightInput;
  const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? SPRINT_SPEED : WALK_SPEED;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  const dx = (-sin * normalizedForward + cos * normalizedRight) * speed * delta;
  const dz = (-cos * normalizedForward - sin * normalizedRight) * speed * delta;

  player.velocity.y -= GRAVITY * delta;
  if (jumpQueued && player.grounded) {
    player.velocity.y = JUMP_SPEED;
    player.grounded = false;
  }
  jumpQueued = false;

  movePlayerAxis("x", dx);
  movePlayerAxis("z", dz);
  player.grounded = false;
  movePlayerAxis("y", player.velocity.y * delta);

  if (player.position.y < -8) {
    placePlayerAtSpawn();
  }
}

function movePlayerAxis(axis, amount) {
  if (Math.abs(amount) < 0.000001) return;
  player.position[axis] += amount;
  if (!playerCollides(player.position)) return;

  player.position[axis] -= amount;
  if (axis === "y") {
    if (amount < 0) player.grounded = true;
    player.velocity.y = 0;
  }
}

function playerCollides(position) {
  const minX = Math.floor(position.x - PLAYER_RADIUS);
  const maxX = Math.floor(position.x + PLAYER_RADIUS);
  const minY = Math.floor(position.y);
  const maxY = Math.floor(position.y + PLAYER_HEIGHT);
  const minZ = Math.floor(position.z - PLAYER_RADIUS);
  const maxZ = Math.floor(position.z + PLAYER_RADIUS);

  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        const block = getBlock(x, y, z);
        if (block && BLOCK_DEFS[block.type].solid) return true;
      }
    }
  }
  return false;
}

function updateCamera() {
  camera.position.set(player.position.x, player.position.y + EYE_HEIGHT, player.position.z);
  camera.rotation.order = "YXZ";
  camera.rotation.y = player.yaw;
  camera.rotation.x = player.pitch;
}

function updateTargetBlock() {
  camera.getWorldDirection(rayDirection);
  raycaster.set(camera.position, rayDirection);
  const hits = raycaster.intersectObjects(meshes, false);
  if (hits.length === 0) {
    targetBlock = null;
    outline.visible = false;
    return;
  }

  const hit = hits[0];
  const block = hit.object.userData.blocks[hit.instanceId];
  targetBlock = {
    x: block.x,
    y: block.y,
    z: block.z,
    type: block.type,
    normal: hit.face.normal.clone(),
  };
  outline.visible = true;
  outline.position.set(block.x + 0.5, block.y + 0.5, block.z + 0.5);
}

function breakTargetBlock() {
  if (!targetBlock || targetBlock.type === "bedrock") return;
  deleteBlock(targetBlock.x, targetBlock.y, targetBlock.z);
  rebuildWorldMeshes();
  updateTargetBlock();
  updateStats(true);
}

function placeTargetBlock() {
  if (!targetBlock) return;
  const x = targetBlock.x + Math.round(targetBlock.normal.x);
  const y = targetBlock.y + Math.round(targetBlock.normal.y);
  const z = targetBlock.z + Math.round(targetBlock.normal.z);
  if (getBlock(x, y, z) || blockIntersectsPlayer(x, y, z)) return;
  if (y < 0 || y > 28 || Math.abs(x) > HALF_WORLD + 8 || Math.abs(z) > HALF_WORLD + 8) return;
  setBlock(x, y, z, selectedBlock);
  rebuildWorldMeshes();
  updateTargetBlock();
  updateStats(true);
}

function blockIntersectsPlayer(x, y, z) {
  const minX = player.position.x - PLAYER_RADIUS;
  const maxX = player.position.x + PLAYER_RADIUS;
  const minY = player.position.y;
  const maxY = player.position.y + PLAYER_HEIGHT;
  const minZ = player.position.z - PLAYER_RADIUS;
  const maxZ = player.position.z + PLAYER_RADIUS;
  return x < maxX && x + 1 > minX && y < maxY && y + 1 > minY && z < maxZ && z + 1 > minZ;
}

function placePlayerAtSpawn() {
  const y = terrainHeight(0, 0) + 1.02;
  player.position.set(0.5, y, 0.5);
  player.velocity.set(0, 0, 0);
  player.grounded = false;
}

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function updateStats(force = false) {
  const now = performance.now();
  if (!force && now - lastUiUpdate < 120) return;
  lastUiUpdate = now;
  const x = Math.floor(player.position.x);
  const y = Math.floor(player.position.y);
  const z = Math.floor(player.position.z);
  const selectedName = BLOCK_DEFS[selectedBlock].name;
  stats.textContent = `XYZ ${x} ${y} ${z} | ${selectedName} | ${world.size} blocks`;
}

function isUiEvent(event) {
  return Boolean(event.target.closest?.("button, .hotbar, .mobile-controls, .overlay"));
}

function isTouchMode() {
  return matchMedia("(hover: none), (pointer: coarse)").matches;
}

function key(x, y, z) {
  return `${x},${y},${z}`;
}

function getBlock(x, y, z) {
  return world.get(key(x, y, z));
}

function setBlock(x, y, z, type) {
  world.set(key(x, y, z), { x, y, z, type });
}

function deleteBlock(x, y, z) {
  world.delete(key(x, y, z));
}

function hash2(x, y) {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function colorSeed(value) {
  let total = 0;
  for (let i = 0; i < value.length; i += 1) total += value.charCodeAt(i) * (i + 3);
  return total;
}
