import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SoundManager } from './audio.js';
import { VictoryDanceController } from './dance.js';
import { StreetWorld, LANE_X } from './world.js';

const MODEL_PATH = './Meshy_AI_Bearded_Man_Rigged_20261229_animate.glb?v=3';
const DANCE_CLIPS = ['FunnyDancing_02', 'Cherish_Pop_Dance', 'Denim_Pop_Dance', 'Cardio_Dance'];

// Physics constants
const GRAVITY = 34.0;
const JUMP_VELOCITY = 12.8;
const ROLL_DURATION = 0.65;
const URL_PARAMS = new URLSearchParams(window.location.search);
const LEVEL_LENGTH = URL_PARAMS.get('short') === '1' ? 42 : 420; // Single challenging-but-fair level!

// DOM elements
const container = document.getElementById('game-container');
const hudEl = document.getElementById('hud');
const scoreValEl = document.getElementById('score-val');
const coinsValEl = document.getElementById('coins-val');
const distLabelEl = document.getElementById('dist-label');
const progressFillEl = document.getElementById('progress-fill');
const muteBtn = document.getElementById('mute-btn');

const loadingScreen = document.getElementById('loading-screen');
const loadBarFill = document.getElementById('load-bar-fill');
const loadPct = document.getElementById('load-pct');

const startScreen = document.getElementById('start-screen');
const startBtn = document.getElementById('start-btn');

const gameoverScreen = document.getElementById('gameover-screen');
const gameoverReason = document.getElementById('gameover-reason');
const goScore = document.getElementById('go-score');
const goCoins = document.getElementById('go-coins');
const goDist = document.getElementById('go-dist');
const retryBtn = document.getElementById('retry-btn');

const victoryScreen = document.getElementById('victory-screen');
const victoryPopup = document.getElementById('victory-popup');
const popupMessage = document.getElementById('popup-message');
const popupCloseBtn = document.getElementById('popup-close-btn');
const vicScore = document.getElementById('vic-score');
const vicCoins = document.getElementById('vic-coins');
const replayBtn = document.getElementById('replay-btn');

// Three.js scene setup
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x6ec6ff);
scene.fog = new THREE.Fog(0x8fd3ff, 48, 155);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 220);
camera.position.set(0, 4.2, 7.2);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
container.appendChild(renderer.domElement);

// Lighting
const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x475569, 1.15);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.0);
sunLight.position.set(16, 28, 18);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
sunLight.shadow.camera.near = 2;
sunLight.shadow.camera.far = 95;
const d = 24;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);
scene.add(sunLight.target);

// Fluffy stylized sky clouds
function addClouds() {
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
  for (let i = 0; i < 24; i++) {
    const cg = new THREE.Group();
    for (let j = 0; j < 3; j++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(2.4 + Math.random() * 1.8, 8, 8), cloudMat);
      puff.position.set((j - 1) * 2.2, Math.random() * 0.8, (Math.random() - 0.5) * 1.4);
      cg.add(puff);
    }
    cg.position.set((Math.random() - 0.5) * 140, 26 + Math.random() * 16, -Math.random() * 520);
    scene.add(cg);
  }
}
addClouds();

// Game systems
const sound = new SoundManager();
const world = new StreetWorld(scene);

// Player state
const playerGroup = new THREE.Group();
scene.add(playerGroup);

let modelRoot = null;
let mixer = null;
let actions = {};
let activeAction = null;
let danceController = null;

const state = {
  mode: 'loading', // loading | ready | playing | gameover | celebrating
  levelLength: LEVEL_LENGTH,
  lane: 1,
  x: 0,
  y: 0,
  z: 0,
  vy: 0,
  onGround: true,
  rollTimer: 0,
  queuedRoll: false,
  speed: 14.5,
  score: 0,
  coins: 0,
  shakeTime: 0,
  // Celebration camera pan state
  celebTime: 0,
  celebStage: 'coasting', // coasting | dancing
  danceSpotZ: 0,
  danceClipIndex: 0,
  danceSwitchTimer: 0,
  popupStage: 0,
  popupTimer: null,
  panStartCamPos: new THREE.Vector3(),
};

/**
 * Strip horizontal (X, Z) root motion from a clip's Hips position track
 * so in-place gameplay physics drive movement cleanly.
 */
function stripHorizontalRootMotion(clip) {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (track.name.toLowerCase().includes('hips') && track.name.endsWith('.position')) {
      const vals = track.values;
      const baseX = vals[0];
      const baseZ = vals[2];
      for (let i = 0; i < vals.length; i += 3) {
        vals[i] = baseX;
        vals[i + 2] = baseZ;
      }
    }
  }
  return cloned;
}

function playAnim(name, { loop = true, timeScale = 1.0, fade = 0.14 } = {}) {
  if (!mixer || !actions[name]) return;
  const next = actions[name];
  next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  next.clampWhenFinished = !loop;
  next.timeScale = timeScale;

  if (activeAction === next) {
    if (!loop) {
      next.reset();
      next.play();
    }
    return;
  }

  next.reset();
  next.play();
  if (activeAction) {
    activeAction.crossFadeTo(next, fade, false);
  }
  activeAction = next;
}

async function loadCharacter() {
  const loader = new GLTFLoader();
  // Load Blender car & obstacle GLB models in parallel with the character!
  const worldAssetsPromise = world.loadAssets(loader);

  loader.load(
    MODEL_PATH,
    async (gltf) => {
      await worldAssetsPromise;

      modelRoot = gltf.scene;
      // Character faces +Z in local space; rotate 180 deg so he runs down -Z
      modelRoot.rotation.y = Math.PI;
      modelRoot.traverse((obj) => {
        if (obj.isMesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;
        }
      });

      playerGroup.add(modelRoot);

      // Capture clean T-pose / bind pose BEFORE starting AnimationMixer!
      danceController = new VictoryDanceController(modelRoot);

      mixer = new THREE.AnimationMixer(modelRoot);
      for (const rawClip of gltf.animations) {
        const cleanClip = stripHorizontalRootMotion(rawClip);
        actions[rawClip.name] = mixer.clipAction(cleanClip);
      }

      // Build the single hard level & show Start screen
      setupLevel(false);
      loadingScreen.classList.add('hidden');
      startScreen.classList.remove('hidden');
      state.mode = 'ready';
    },
    (xhr) => {
      if (xhr.lengthComputable && xhr.total > 0) {
        const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
        loadBarFill.style.width = `${pct}%`;
        loadPct.textContent = `${pct}%`;
      } else {
        loadBarFill.style.width = '65%';
        loadPct.textContent = 'Loading model...';
      }
    },
    (err) => {
      console.error('Failed to load GLB model:', err);
      loadPct.textContent = 'Failed to load model. Check console.';
    }
  );
}

function setupLevel(startImmediately = true) {
  state.levelLength = LEVEL_LENGTH;
  state.lane = 1;
  state.x = LANE_X[1];
  state.y = 0;
  state.z = 0;
  state.vy = 0;
  state.onGround = true;
  state.rollTimer = 0;
  state.queuedRoll = false;
  state.speed = 14.5;
  state.score = 0;
  state.coins = 0;
  state.shakeTime = 0;
  state.celebTime = 0;
  state.celebStage = 'coasting';
  state.danceSpotZ = -state.levelLength - 4.5;

  sound.stopDanceMusic();
  if (danceController) danceController.stop();

  world.buildLevel(state.levelLength);

  playerGroup.position.set(0, 0, 0);
  playerGroup.rotation.set(0, 0, 0);
  if (modelRoot) {
    modelRoot.rotation.set(0, Math.PI, 0);
  }

  // Idle / ready walk-in-place or gentle run stance
  if (mixer) {
    mixer.stopAllAction();
    activeAction = null;
    playAnim(startImmediately ? 'Running' : 'Walking', {
      loop: true,
      timeScale: startImmediately ? 1.25 : 0.65,
      fade: 0.05,
    });
  }

  // Reset camera behind player
  camera.fov = 60;
  camera.updateProjectionMatrix();
  camera.position.set(0, 4.1, 6.8);
  camera.lookAt(0, 1.5, -8);

  // UI updates
  scoreValEl.textContent = '0';
  coinsValEl.textContent = '0';
  progressFillEl.style.width = '0%';
  distLabelEl.textContent = `0m / ${state.levelLength}m`;

  gameoverScreen.classList.add('hidden');
  victoryScreen.classList.add('hidden');
  victoryPopup.classList.add('hidden');
  if (state.popupTimer) {
    clearTimeout(state.popupTimer);
    state.popupTimer = null;
  }
  state.popupStage = 0;

  if (startImmediately) {
    startScreen.classList.add('hidden');
    hudEl.classList.remove('hidden');
    state.mode = 'playing';
  }
}

function startRun() {
  if (state.mode !== 'ready') return;
  sound.ensureContext();
  startScreen.classList.add('hidden');
  hudEl.classList.remove('hidden');
  state.mode = 'playing';
  playAnim('Running', { loop: true, timeScale: 1.18, fade: 0.15 });
}

function moveLane(dir) {
  if (state.mode !== 'playing') return;
  const nextLane = Math.max(0, Math.min(2, state.lane + dir));
  if (nextLane !== state.lane) {
    state.lane = nextLane;
    sound.playLaneSwitch();
  }
}

function triggerJump() {
  if (state.mode !== 'playing') return;
  if (state.onGround) {
    state.vy = JUMP_VELOCITY;
    state.onGround = false;
    state.rollTimer = 0;
    state.queuedRoll = false;
    sound.playJump();
    playAnim('Jump_Over_Obstacle_1_inplace', { loop: false, timeScale: 1.45, fade: 0.08 });
  }
}

function triggerRoll() {
  if (state.mode !== 'playing') return;
  if (!state.onGround) {
    // Fast-fall slam (classic Subway Surfers move!)
    state.vy = Math.min(state.vy, -19.5);
    state.queuedRoll = true;
    sound.playRoll();
    return;
  }
  startRollOnGround();
}

function startRollOnGround() {
  state.rollTimer = ROLL_DURATION;
  state.queuedRoll = false;
  sound.playRoll();
  playAnim('Roll_Dodge', { loop: false, timeScale: 2.35, fade: 0.07 });
}

function triggerGameOver(reasonText) {
  state.mode = 'gameover';
  state.shakeTime = 0.35;
  sound.playCrash();
  playAnim('falling_down', { loop: false, timeScale: 1.35, fade: 0.08 });

  const pct = Math.min(100, Math.round((Math.abs(state.z) / state.levelLength) * 100));
  gameoverReason.textContent = reasonText;
  goScore.textContent = Math.floor(state.score).toLocaleString();
  goCoins.textContent = String(state.coins);
  goDist.textContent = `${pct}%`;

  setTimeout(() => {
    if (state.mode === 'gameover') {
      gameoverScreen.classList.remove('hidden');
    }
  }, 450);
}

function triggerFinishCelebration() {
  state.mode = 'celebrating';
  state.celebTime = 0;
  state.celebStage = 'coasting';
  state.rollTimer = 0;
  state.panStartCamPos.copy(camera.position);

  // Bonus score for finishing!
  state.score += 500;
  scoreValEl.textContent = Math.floor(state.score).toLocaleString();
  progressFillEl.style.width = '100%';
  distLabelEl.textContent = `${state.levelLength}m / ${state.levelLength}m`;

  sound.playFinishFanfare();
  hudEl.classList.add('hidden');
}

function beginDanceShow() {
  state.celebStage = 'dancing';
  state.celebTime = 0;
  state.danceClipIndex = 0;
  state.danceSwitchTimer = 0;

  // Play the built-in GLB dance animation (fall back to procedural dance if none found)
  const availableDances = DANCE_CLIPS.filter((name) => Boolean(actions[name]));
  if (availableDances.length > 0) {
    if (danceController) danceController.stop();
    playAnim(availableDances[0], { loop: true, timeScale: 1.0, fade: 0.25 });
  } else {
    if (mixer) {
      mixer.stopAllAction();
      activeAction = null;
    }
    if (danceController) {
      danceController.start();
    }
  }

  world.spawnConfetti(new THREE.Vector3(0, 0.2, state.danceSpotZ));
  sound.startDanceMusic();

  // Populate & reveal Victory UI + centered closeable popup
  vicScore.textContent = Math.floor(state.score).toLocaleString();
  vicCoins.textContent = String(state.coins);
  victoryScreen.classList.remove('hidden');

  showVictoryPopupStage(1);
}

function showVictoryPopupStage(stage) {
  state.popupStage = stage;
  if (stage === 1) {
    popupMessage.textContent = 'ZACK IS GAY';
  } else {
    const letters = 'RAINBOW'
      .split('')
      .map((ch) => `<span class="rainbow-letter">${ch}</span>`)
      .join('');
    popupMessage.innerHTML = `HE IS <span class="rainbow-word">${letters}</span> GAY`;
  }
  // Restart pop-in animation
  victoryPopup.classList.remove('hidden');
  victoryPopup.style.animation = 'none';
  void victoryPopup.offsetWidth;
  victoryPopup.style.animation = '';
}

popupCloseBtn.addEventListener('click', () => {
  victoryPopup.classList.add('hidden');
  if (state.popupStage === 1) {
    if (state.popupTimer) clearTimeout(state.popupTimer);
    state.popupTimer = setTimeout(() => {
      state.popupTimer = null;
      if (state.mode === 'celebrating') {
        showVictoryPopupStage(2);
      }
    }, 550);
  }
});

// Input handlers
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const code = e.code;

  if (state.mode === 'ready' && (code === 'Space' || code === 'Enter')) {
    e.preventDefault();
    startRun();
    return;
  }
  if (state.mode === 'gameover' && (code === 'Space' || code === 'Enter' || code === 'KeyR')) {
    e.preventDefault();
    setupLevel(true);
    return;
  }
  if (state.mode === 'celebrating' && code === 'Enter') {
    e.preventDefault();
    setupLevel(true);
    return;
  }

  if (code === 'ArrowLeft' || code === 'KeyA') moveLane(-1);
  else if (code === 'ArrowRight' || code === 'KeyD') moveLane(1);
  else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
    e.preventDefault();
    triggerJump();
  } else if (code === 'ArrowDown' || code === 'KeyS') {
    e.preventDefault();
    triggerRoll();
  }
});

// Touch / swipe controls
let touchStartX = 0;
let touchStartY = 0;
window.addEventListener('touchstart', (e) => {
  if (e.touches.length === 0) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}, { passive: true });

window.addEventListener('touchend', (e) => {
  if (state.mode !== 'playing' || e.changedTouches.length === 0) return;
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    moveLane(dx > 0 ? 1 : -1);
  } else {
    if (dy < 0) triggerJump();
    else triggerRoll();
  }
}, { passive: true });

// UI Buttons
startBtn.addEventListener('click', startRun);
retryBtn.addEventListener('click', () => setupLevel(true));
replayBtn.addEventListener('click', () => setupLevel(true));
muteBtn.addEventListener('click', () => {
  const muted = sound.toggleMute();
  muteBtn.textContent = muted ? '🔇' : '🔊';
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Main update functions
function updatePlaying(dt, elapsed) {
  // Balanced challenging speed ramp across the level
  const progress = Math.min(1, Math.abs(state.z) / state.levelLength);
  const targetSpeed = 14.5 + progress * 5.5;
  state.speed += (targetSpeed - state.speed) * Math.min(1, dt * 3);

  // Move forward down -Z
  state.z -= state.speed * dt;
  state.score += state.speed * dt * 2.2;

  // Smooth lane switching + subtle body tilt
  const targetX = LANE_X[state.lane];
  const dx = targetX - state.x;
  state.x += dx * Math.min(1, dt * 15);
  playerGroup.rotation.z = THREE.MathUtils.clamp(-dx * 0.12, -0.26, 0.26);

  // Roll timer
  if (state.rollTimer > 0) {
    state.rollTimer -= dt;
    if (state.rollTimer <= 0 && state.onGround) {
      state.rollTimer = 0;
      playAnim('Running', { loop: true, timeScale: 1.15 + progress * 0.25, fade: 0.12 });
    }
  }

  // Vertical physics (gravity + car roof landing)
  const prevY = state.y;
  state.vy -= GRAVITY * dt;
  state.y += state.vy * dt;

  // Determine ground height under player (street = 0, or car/bus roof if standing/landing on it!)
  let supportY = 0;
  const playerHeight = state.rollTimer > 0 ? 0.85 : 1.62;
  const playerRadiusX = 0.34;
  const playerRadiusZ = 0.36;

  // Check obstacles
  for (const obs of world.obstacles) {
    // Broad-phase Z cull
    if (Math.abs(state.z - obs.z) > obs.halfL + 1.5) continue;

    const overlapX = Math.abs(state.x - obs.x) < obs.halfW + playerRadiusX;
    const overlapZ = Math.abs(state.z - obs.z) < obs.halfL + playerRadiusZ;
    if (!overlapX || !overlapZ) continue;

    // Can we land on / run across the roof of this vehicle?
    if (obs.rideable && prevY >= obs.topY - 0.38 && state.vy <= 0.5) {
      supportY = Math.max(supportY, obs.topY);
      continue;
    }

    // Check vertical collision
    const playerBottom = state.y + 0.08;
    const playerTop = state.y + playerHeight;
    if (playerBottom < obs.topY - 0.1 && playerTop > obs.bottomY + 0.08) {
      const labels = {
        car: 'You crashed into a car! Jump onto the roof or switch lanes.',
        bus: 'You ran into a city bus! Switch lanes to dodge it.',
        low_barrier: 'You tripped on a street barrier! Press SPACE / UP to jump over.',
        high_barrier: 'You bonked an overhead sign! Press DOWN / S to roll under.',
      };
      triggerGameOver(labels[obs.type] || 'You hit an obstacle!');
      return;
    }
  }

  if (state.y <= supportY) {
    const justLanded = !state.onGround;
    state.y = supportY;
    state.vy = 0;
    state.onGround = true;

    if (justLanded) {
      if (state.queuedRoll) {
        startRollOnGround();
      } else if (state.rollTimer <= 0) {
        playAnim('Running', { loop: true, timeScale: 1.15 + progress * 0.25, fade: 0.1 });
      }
    }
  } else {
    state.onGround = false;
  }

  // Keep running animation speed synced to run speed
  if (state.onGround && state.rollTimer <= 0 && activeAction === actions['Running']) {
    activeAction.timeScale = 1.12 + progress * 0.32;
  }

  // Update world coins & oncoming cars
  world.updateDynamic(dt, state.z, elapsed);

  // Collect coins
  const pCenterY = state.y + (state.rollTimer > 0 ? 0.55 : 0.95);
  for (const c of world.coins) {
    if (c.collected) continue;
    if (
      Math.abs(state.z - c.z) < 0.95 &&
      Math.abs(state.x - c.x) < 0.95 &&
      Math.abs(pCenterY - c.y) < 1.05
    ) {
      c.collected = true;
      c.mesh.visible = false;
      state.coins += 1;
      state.score += 25;
      sound.playCoin();
    }
  }

  // Sync player transform
  playerGroup.position.set(state.x, state.y, state.z);

  // Follow camera (Subway Surfers dynamic chase cam)
  const desiredCamX = state.x * 0.58;
  const desiredCamY = 3.9 + state.y * 0.55;
  const desiredCamZ = state.z + 6.4;
  camera.position.x += (desiredCamX - camera.position.x) * Math.min(1, dt * 8);
  camera.position.y += (desiredCamY - camera.position.y) * Math.min(1, dt * 7);
  camera.position.z = desiredCamZ;
  camera.lookAt(state.x * 0.4, 1.45 + state.y * 0.45, state.z - 9.5);

  // Subtle FOV kick with speed
  const targetFov = 60 + progress * 6;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
  }

  // Move directional sun shadow frustum with player
  sunLight.position.set(16, 28, state.z + 18);
  sunLight.target.position.set(0, 0, state.z - 12);

  // Update HUD
  scoreValEl.textContent = Math.floor(state.score).toLocaleString();
  coinsValEl.textContent = String(state.coins);
  const distM = Math.min(state.levelLength, Math.floor(Math.abs(state.z)));
  distLabelEl.textContent = `${distM}m / ${state.levelLength}m`;
  progressFillEl.style.width = `${Math.min(100, (distM / state.levelLength) * 100)}%`;

  // Check finish line!
  if (state.z <= -state.levelLength) {
    triggerFinishCelebration();
  }
}

function updateCelebrating(dt, elapsed) {
  state.celebTime += dt;
  world.updateConfetti(dt, elapsed);

  // Reset FOV smoothly
  camera.fov += (52 - camera.fov) * Math.min(1, dt * 3);
  camera.updateProjectionMatrix();

  if (state.celebStage === 'coasting') {
    // Coast smoothly to center of finish spotlight circle
    state.x += (0 - state.x) * Math.min(1, dt * 6);
    state.y = Math.max(0, state.y - 8 * dt);
    state.z += (state.danceSpotZ - state.z) * Math.min(1, dt * 4.5);
    playerGroup.position.set(state.x, state.y, state.z);
    playerGroup.rotation.z *= 0.85;

    // Begin panning camera smoothly around the right side already
    const t = Math.min(1, state.celebTime / 0.7);
    const angle = t * (Math.PI * 0.35);
    const radius = THREE.MathUtils.lerp(6.4, 4.4, t);
    const camY = THREE.MathUtils.lerp(3.9, 2.2, t);
    camera.position.set(
      state.x + Math.sin(angle) * radius,
      camY,
      state.z + Math.cos(angle) * radius
    );
    camera.lookAt(state.x, 1.15, state.z);

    if (Math.abs(state.z - state.danceSpotZ) < 0.25 || state.celebTime > 0.72) {
      state.x = 0;
      state.y = 0;
      state.z = state.danceSpotZ;
      playerGroup.position.set(0, 0, state.danceSpotZ);
      playerGroup.rotation.set(0, 0, 0);
      beginDanceShow();
    }
  } else {
    // Dancing stage! Camera completes the dramatic pan around to his FRONT, then gently sways
    const panDur = 1.65;
    const p = Math.min(1, state.celebTime / panDur);
    // Smooth cubic ease-out
    const eased = 1 - Math.pow(1 - p, 3);

    // Angle sweeps from 0.35*PI (side) -> PI (directly in front of character, since he faces -Z!)
    let angle = THREE.MathUtils.lerp(Math.PI * 0.35, Math.PI, eased);
    if (p >= 1) {
      // Gentle cinematic hero orbit sway in front of him so you see every dance angle!
      angle = Math.PI + Math.sin((state.celebTime - panDur) * 0.7) * 0.42;
    }

    const radius = THREE.MathUtils.lerp(4.4, 3.35, eased);
    const camY = THREE.MathUtils.lerp(2.2, 1.55, eased) + Math.sin(state.celebTime * 1.4) * 0.08;

    camera.position.set(
      Math.sin(angle) * radius,
      camY,
      state.danceSpotZ + Math.cos(angle) * radius
    );
    camera.lookAt(0, 1.05, state.danceSpotZ);

    // Cycle through built-in GLB dance clips every 6 seconds, or update procedural fallback
    const availableDances = DANCE_CLIPS.filter((name) => Boolean(actions[name]));
    if (availableDances.length > 1) {
      state.danceSwitchTimer += dt;
      if (state.danceSwitchTimer >= 6.0) {
        state.danceSwitchTimer = 0;
        state.danceClipIndex = (state.danceClipIndex + 1) % availableDances.length;
        playAnim(availableDances[state.danceClipIndex], { loop: true, timeScale: 1.0, fade: 0.35 });
      }
    } else if (availableDances.length === 0 && danceController) {
      danceController.update(dt);
    }
  }

  sunLight.position.set(10, 22, state.danceSpotZ - 14);
  sunLight.target.position.set(0, 0, state.danceSpotZ);
}

// Render loop
const clock = new THREE.Clock();
let totalElapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  totalElapsed += dt;

  // Update AnimationMixer (unless procedural dance fallback is active)
  if (mixer && !(danceController && danceController.active)) {
    mixer.update(dt);
  }

  if (state.mode === 'ready') {
    // Gentle hero idle camera sway on start screen
    camera.position.x = Math.sin(totalElapsed * 0.6) * 0.8;
    camera.position.y = 3.2 + Math.sin(totalElapsed * 0.9) * 0.12;
    camera.position.z = 5.4;
    camera.lookAt(0, 1.25, -3);
  } else if (state.mode === 'playing') {
    updatePlaying(dt, totalElapsed);
  } else if (state.mode === 'gameover') {
    if (state.shakeTime > 0) {
      state.shakeTime -= dt;
      camera.position.x += (Math.random() - 0.5) * 0.25;
      camera.position.y += (Math.random() - 0.5) * 0.25;
    }
    camera.lookAt(state.x, 1.1, state.z);
  } else if (state.mode === 'celebrating') {
    updateCelebrating(dt, totalElapsed);
  }

  renderer.render(scene, camera);
}

// Expose state/helpers for inspection
window.__game = {
  state,
  startRun,
  setupLevel,
  triggerFinishCelebration,
  moveLane,
  triggerJump,
  triggerRoll,
};

loadCharacter();
animate();
