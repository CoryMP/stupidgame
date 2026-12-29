import * as THREE from 'three';

export const LANE_X = [-2.6, 0, 2.6];

function makeCanvasTexture(width, height, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoadTexture() {
  const tex = makeCanvasTexture(512, 512, (ctx, w, h) => {
    // Asphalt base
    ctx.fillStyle = '#2c3340';
    ctx.fillRect(0, 0, w, h);

    // Subtle asphalt speckle
    for (let i = 0; i < 1800; i++) {
      const v = 36 + Math.floor(Math.random() * 26);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }

    // Side edge yellow lines
    ctx.fillStyle = '#facc15';
    ctx.fillRect(22, 0, 10, h);
    ctx.fillRect(w - 32, 0, 10, h);

    // Two dashed white lane dividers (dividing 3 lanes)
    ctx.fillStyle = '#f1f5f9';
    const lane1X = Math.round(w * (1 / 3)) - 4;
    const lane2X = Math.round(w * (2 / 3)) - 4;
    for (let y = 24; y < h; y += 128) {
      ctx.fillRect(lane1X, y, 8, 68);
      ctx.fillRect(lane2X, y, 8, 68);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCheckerTexture() {
  const tex = makeCanvasTexture(256, 64, (ctx, w, h) => {
    const sq = 32;
    for (let y = 0; y < h; y += sq) {
      for (let x = 0; x < w; x += sq) {
        ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#ffffff' : '#111827';
        ctx.fillRect(x, y, sq, sq);
      }
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

function createFinishBannerTexture() {
  return makeCanvasTexture(512, 128, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#f97316');
    grad.addColorStop(0.5, '#facc15');
    grad.addColorStop(1, '#f97316');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    ctx.fillStyle = '#0f172a';
    ctx.font = '900 72px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FINISH', w / 2, h / 2 + 4);
  });
}

function createHazardTexture() {
  const tex = makeCanvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f97316';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    for (let x = -h; x < w + h; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 22, 0);
      ctx.lineTo(x + 22 - h * 0.6, h);
      ctx.lineTo(x - h * 0.6, h);
      ctx.closePath();
      ctx.fill();
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export class StreetWorld {
  constructor(scene) {
    this.scene = scene;
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    this.obstacles = [];
    this.coins = [];
    this.confetti = null;
    this.partyLights = [];
    this.assetTemplates = {};

    // Shared materials & geometries
    this.roadTex = createRoadTexture();
    this.checkerTex = createCheckerTexture();
    this.finishTex = createFinishBannerTexture();
    this.hazardTex = createHazardTexture();

    this.coinGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.1, 16);
    this.coinGeo.rotateX(Math.PI / 2);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.35,
      metalness: 0.75,
      roughness: 0.2,
    });
  }

  async loadAssets(gltfLoader) {
    const manifest = {
      car_sedan: './assets/car_sedan.glb',
      car_sports: './assets/car_sports.glb',
      car_van: './assets/car_van.glb',
      low_barrier: './assets/obstacle_low_barrier.glb',
      high_barrier: './assets/obstacle_high_barrier.glb',
    };

    const entries = Object.entries(manifest);
    await Promise.all(
      entries.map(
        ([key, url]) =>
          new Promise((resolve, reject) => {
            gltfLoader.load(
              url,
              (gltf) => {
                const root = gltf.scene;
                root.traverse((obj) => {
                  if (obj.isMesh) {
                    obj.castShadow = true;
                    obj.receiveShadow = true;
                  }
                });
                this.assetTemplates[key] = root;
                resolve();
              },
              undefined,
              (err) => {
                console.warn(`Could not load Blender asset ${url}:`, err);
                resolve();
              }
            );
          })
      )
    );
  }

  clear() {
    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    this.obstacles = [];
    this.coins = [];
    this.confetti = null;
    this.partyLights = [];
  }

  buildLevel(levelLength, levelNum = 1) {
    this.clear();
    this.levelLength = levelLength;

    const totalLen = levelLength + 110;
    const centerZ = -(levelLength / 2) - 10;

    // 1. Road surface
    this.roadTex.repeat.set(1, totalLen / 8);
    const roadGeo = new THREE.PlaneGeometry(9.6, totalLen);
    const roadMat = new THREE.MeshStandardMaterial({ map: this.roadTex, roughness: 0.88 });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, centerZ);
    road.receiveShadow = true;
    this.worldGroup.add(road);

    // 2. Sidewalks & curbs
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.92 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.24, totalLen), sidewalkMat);
      sw.position.set(side * 7.55, 0.12, centerZ);
      sw.receiveShadow = true;
      this.worldGroup.add(sw);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.28, totalLen), curbMat);
      curb.position.set(side * 4.95, 0.14, centerZ);
      curb.receiveShadow = true;
      this.worldGroup.add(curb);
    }

    // 3. Outer city ground plane
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(140, totalLen + 60),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -0.05, centerZ);
    this.worldGroup.add(ground);

    // 4. Stylized colorful city buildings, streetlamps & trees
    this.buildScenery(levelLength);

    // 5. Finish Line Arch & Party Plaza
    this.buildFinishPlaza(-levelLength);

    // 6. Obstacles, cars & coins
    this.populateObstacles(levelLength, levelNum);
  }

  buildScenery(levelLength) {
    const buildingColors = [
      0xe07a5f, 0x3d405b, 0x81b29a, 0xf2cc8f,
      0x457b9d, 0xe63946, 0x2a9d8f, 0xe9c46a,
      0x6d597a, 0xb56576, 0x577590, 0xf4a261,
    ];
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.18,
      roughness: 0.2,
      metalness: 0.4,
    });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 0.9,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.8 });

    // Buildings along both sides
    for (const side of [-1, 1]) {
      let z = 18;
      while (z > -levelLength - 70) {
        const depth = 6 + Math.random() * 7;
        const width = 6 + Math.random() * 5;
        const height = 9 + Math.random() * 19;
        const color = buildingColors[Math.floor(Math.random() * buildingColors.length)];

        const bMesh = new THREE.Mesh(
          new THREE.BoxGeometry(width, height, depth),
          new THREE.MeshStandardMaterial({ color, roughness: 0.78 })
        );
        bMesh.position.set(side * (10.5 + width / 2 + Math.random() * 1.2), height / 2, z - depth / 2);
        bMesh.castShadow = true;
        bMesh.receiveShadow = true;
        this.worldGroup.add(bMesh);

        // Simple window bands on street-facing facade
        const rows = Math.min(6, Math.floor((height - 3) / 2.6));
        const faceX = bMesh.position.x - side * (width / 2 + 0.04);
        for (let r = 0; r < rows; r++) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, depth * 0.72), windowMat);
          strip.position.set(faceX, 3.0 + r * 2.5, bMesh.position.z);
          this.worldGroup.add(strip);
        }

        // Colorful storefront awning
        const awning = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 0.28, depth * 0.8),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.6 })
        );
        awning.position.set(bMesh.position.x - side * (width / 2 + 0.45), 2.7, bMesh.position.z);
        this.worldGroup.add(awning);

        z -= depth + 1.2 + Math.random() * 2.5;
      }
    }

    // Streetlamps & trees every 18m
    for (let z = 8; z > -levelLength - 35; z -= 18) {
      for (const side of [-1, 1]) {
        const lampGroup = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 5.8, 8), poleMat);
        pole.position.y = 2.9;
        lampGroup.add(pole);

        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.1), poleMat);
        arm.position.set(-side * 0.65, 5.7, 0);
        lampGroup.add(arm);

        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.25), bulbMat);
        bulb.position.set(-side * 1.2, 5.6, 0);
        lampGroup.add(bulb);

        lampGroup.position.set(side * 5.6, 0.24, z);
        this.worldGroup.add(lampGroup);

        // Stylized street tree offset between lamps
        const treeGroup = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.8, 7), trunkMat);
        trunk.position.y = 0.9;
        treeGroup.add(trunk);

        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), leafMat);
        crown.position.y = 2.4;
        crown.castShadow = true;
        treeGroup.add(crown);

        treeGroup.position.set(side * 7.4, 0.24, z - 9);
        this.worldGroup.add(treeGroup);
      }
    }
  }

  buildFinishPlaza(finishZ) {
    const group = new THREE.Group();
    group.position.set(0, 0, finishZ);

    // Checkered road strip
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(9.6, 2.6),
      new THREE.MeshStandardMaterial({ map: this.checkerTex, roughness: 0.7 })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.03, 0);
    group.add(strip);

    // Dance spotlight circle just past the finish line (z = finishZ - 4.5)
    const stageMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    const stageRing = new THREE.Mesh(new THREE.RingGeometry(2.0, 2.5, 36), stageMat);
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.set(0, 0.04, -4.5);
    group.add(stageRing);

    // Arch pillars
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.2 });
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 6.2, 12), pillarMat);
      pillar.position.set(side * 5.0, 3.1, 0);
      pillar.castShadow = true;
      group.add(pillar);

      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.46, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.4 })
      );
      cap.position.set(side * 5.0, 6.3, 0);
      group.add(cap);
    }

    // Overhead FINISH banner
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(10.4, 1.55, 0.4),
      new THREE.MeshStandardMaterial({ map: this.finishTex, roughness: 0.35 })
    );
    banner.position.set(0, 5.4, 0);
    banner.castShadow = true;
    group.add(banner);

    // Party point lights (activated during victory dance)
    const lightColors = [0xf43f5e, 0x38bdf8, 0xfacc15];
    lightColors.forEach((col, i) => {
      const pl = new THREE.PointLight(col, 0, 18);
      pl.position.set((i - 1) * 3.2, 4.2, -4.5 + (i === 1 ? -2.2 : 1.5));
      group.add(pl);
      this.partyLights.push(pl);
    });

    this.worldGroup.add(group);
  }

  spawnConfetti(origin) {
    if (this.confetti) {
      this.worldGroup.remove(this.confetti.group);
    }
    const count = 200;
    const colors = [0xfacc15, 0xf43f5e, 0x38bdf8, 0x4ade80, 0xc084fc, 0xfb923c];
    const geo = new THREE.PlaneGeometry(0.18, 0.1);
    const group = new THREE.Group();
    const pieces = [];

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[i % colors.length],
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const angle = Math.random() * Math.PI * 2;
      const spread = 1.2 + Math.random() * 5.2;
      mesh.position.set(
        origin.x + Math.cos(angle) * spread * 0.4,
        origin.y + 1.5 + Math.random() * 3.5,
        origin.z + Math.sin(angle) * spread * 0.4
      );
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      group.add(mesh);

      pieces.push({
        mesh,
        vx: Math.cos(angle) * (1.2 + Math.random() * 2.5),
        vy: 3.5 + Math.random() * 4.5,
        vz: Math.sin(angle) * (1.2 + Math.random() * 2.5),
        rx: (Math.random() - 0.5) * 9,
        ry: (Math.random() - 0.5) * 9,
      });
    }

    this.worldGroup.add(group);
    this.confetti = { group, pieces, origin: origin.clone() };
  }

  updateConfetti(dt, time) {
    if (this.partyLights.length > 0) {
      this.partyLights.forEach((pl, i) => {
        pl.intensity = 10 + Math.sin(time * 6 + i * 2.1) * 5;
      });
    }
    if (!this.confetti) return;
    const { pieces, origin } = this.confetti;
    for (const p of pieces) {
      p.vy -= 7.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vx *= 0.985;
      p.vz *= 0.985;
      p.mesh.rotation.x += p.rx * dt;
      p.mesh.rotation.y += p.ry * dt;

      // Recycle confetti from above so the party keeps going!
      if (p.mesh.position.y < 0.08) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * 4.5;
        p.mesh.position.set(
          origin.x + Math.cos(angle) * radius,
          origin.y + 5.5 + Math.random() * 2.5,
          origin.z + Math.sin(angle) * radius
        );
        p.vx = (Math.random() - 0.5) * 1.4;
        p.vy = -1.2 - Math.random() * 1.5;
        p.vz = (Math.random() - 0.5) * 1.4;
      }
    }
  }

  createLowBarrier(laneIdx, z) {
    let group;
    if (this.assetTemplates.low_barrier) {
      group = this.assetTemplates.low_barrier.clone(true);
    } else {
      group = new THREE.Group();
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 0.42, 0.16),
        new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.5 })
      );
      board.position.y = 0.82;
      group.add(board);
    }

    group.position.set(LANE_X[laneIdx], 0, z);
    this.worldGroup.add(group);

    this.obstacles.push({
      type: 'low_barrier',
      mesh: group,
      lane: laneIdx,
      x: LANE_X[laneIdx],
      z,
      halfW: 1.05,
      halfL: 0.48,
      bottomY: 0,
      topY: 1.04,
      rideable: false,
      speedZ: 0,
    });
  }

  createHighBarrier(laneIdx, z) {
    let group;
    if (this.assetTemplates.high_barrier) {
      group = this.assetTemplates.high_barrier.clone(true);
    } else {
      group = new THREE.Group();
      const header = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 1.15, 0.28),
        new THREE.MeshStandardMaterial({ map: this.hazardTex, roughness: 0.45 })
      );
      header.position.y = 1.95;
      group.add(header);
    }

    group.position.set(LANE_X[laneIdx], 0, z);
    this.worldGroup.add(group);

    this.obstacles.push({
      type: 'high_barrier',
      mesh: group,
      lane: laneIdx,
      x: LANE_X[laneIdx],
      z,
      halfW: 1.08,
      halfL: 0.42,
      bottomY: 1.2, // Roll cleanly underneath!
      topY: 2.68,
      rideable: false,
      speedZ: 0,
    });
  }

  createCar(laneIdx, z, moving = false, variant = null) {
    const kind = variant || (Math.random() < 0.5 ? 'car_sedan' : 'car_sports');
    const isSports = kind === 'car_sports';
    let group;

    if (this.assetTemplates[kind]) {
      group = this.assetTemplates[kind].clone(true);
    } else {
      group = new THREE.Group();
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 1.1, 4.3),
        new THREE.MeshStandardMaterial({ color: isSports ? 0xef4444 : 0xfacc15 })
      );
      chassis.position.y = 0.65;
      group.add(chassis);
    }

    group.position.set(LANE_X[laneIdx], 0, z);
    this.worldGroup.add(group);

    this.obstacles.push({
      type: 'car',
      mesh: group,
      lane: laneIdx,
      x: LANE_X[laneIdx],
      z,
      halfW: 0.96,
      halfL: isSports ? 2.2 : 2.12,
      bottomY: 0,
      topY: isSports ? 1.34 : 1.54,
      rideable: true, // You can jump onto cars and run on their roofs!
      speedZ: moving ? (isSports ? 6.0 : 4.5) : 0,
    });
  }

  createBus(laneIdx, z, moving = false) {
    let group;
    if (this.assetTemplates.car_van) {
      group = this.assetTemplates.car_van.clone(true);
    } else {
      group = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 2.55, 6.7),
        new THREE.MeshStandardMaterial({ color: 0x0284c7 })
      );
      body.position.y = 1.5;
      group.add(body);
    }

    group.position.set(LANE_X[laneIdx], 0, z);
    this.worldGroup.add(group);

    this.obstacles.push({
      type: 'bus',
      mesh: group,
      lane: laneIdx,
      x: LANE_X[laneIdx],
      z,
      halfW: 1.04,
      halfL: 3.38,
      bottomY: 0,
      topY: 2.75,
      rideable: true,
      speedZ: moving ? 4.0 : 0,
    });
  }

  addCoin(x, y, z) {
    const mesh = new THREE.Mesh(this.coinGeo, this.coinMat);
    mesh.position.set(x, y, z);
    this.worldGroup.add(mesh);
    this.coins.push({ mesh, x, y, z, collected: false });
  }

  addCoinLine(laneIdx, startZ, count, spacing = 1.9, y = 1.0) {
    const x = LANE_X[laneIdx];
    for (let i = 0; i < count; i++) {
      this.addCoin(x, y, startZ - i * spacing);
    }
  }

  addCoinArc(laneIdx, centerZ, peakY = 2.35) {
    const x = LANE_X[laneIdx];
    const offsets = [-3.2, -1.6, 0, 1.6, 3.2];
    offsets.forEach((dz, i) => {
      const t = (i - 2) / 2; // -1..1
      const y = 1.0 + (peakY - 1.0) * (1 - t * t);
      this.addCoin(x, y, centerZ + dz);
    });
  }

  populateObstacles(levelLength) {
    // Challenging-but-fair street gauntlet: clean spacing, zero overlap, clear slide lanes!
    let z = -26;
    const endZ = -(levelLength - 26);

    // Track the closest (furthest down -Z) obstacle edge per lane so nothing ever spawns overlapping
    const laneLastZ = [0, 0, 0];

    const canPlace = (lane, posZ, halfL, minClearance = 8.0) => {
      // Remember z is negative and decreasing; laneLastZ[lane] is previous obstacle's back edge
      return (laneLastZ[lane] - (posZ + halfL)) >= minClearance || laneLastZ[lane] === 0;
    };

    const markLane = (lane, posZ, halfL) => {
      laneLastZ[lane] = posZ - halfL;
    };

    let wave = 0;
    while (z > endZ) {
      const progress = Math.abs(z) / levelLength;
      const gapBase = 18.0 - progress * 3.8; // 18m down to 14.2m — crisp & readable!
      const pattern = wave % 6;
      const lanes = [0, 1, 2].sort(() => Math.random() - 0.5);

      if (pattern === 0) {
        // Van in 1 lane + jumpable low barrier in 1 lane + open lane with coins
        this.createBus(lanes[0], z - 1.5, false);
        markLane(lanes[0], z - 1.5, 3.4);
        this.createLowBarrier(lanes[1], z);
        markLane(lanes[1], z, 0.5);
        this.addCoinArc(lanes[1], z, 2.3);
        this.addCoinLine(lanes[2], z + 2.0, 3, 2.0, 1.0);
      } else if (pattern === 1) {
        // High slide barrier (completely clear lane!) + parked taxi in another lane + open lane
        this.createHighBarrier(lanes[0], z);
        markLane(lanes[0], z, 6.0); // Reserve extra space so no car is near the slide lane!
        this.createCar(lanes[1], z, false, 'car_sedan');
        markLane(lanes[1], z, 2.2);
        this.addCoinLine(lanes[0], z + 2.4, 3, 2.4, 0.65);
      } else if (pattern === 2) {
        // Moving oncoming sports car in 1 clear lane + low barrier in 1 lane + open lane
        if (canPlace(lanes[0], z, 2.2, 12.0)) {
          this.createCar(lanes[0], z, true, 'car_sports');
          markLane(lanes[0], z, 2.2);
        }
        this.createLowBarrier(lanes[1], z);
        markLane(lanes[1], z, 0.5);
        this.addCoinArc(lanes[1], z, 2.25);
      } else if (pattern === 3) {
        // Skill wall: Van + Low Barrier + High Barrier (must jump or slide, all clean lanes!)
        this.createBus(lanes[0], z - 1.5, false);
        markLane(lanes[0], z - 1.5, 3.4);
        this.createLowBarrier(lanes[1], z);
        markLane(lanes[1], z, 0.5);
        this.createHighBarrier(lanes[2], z);
        markLane(lanes[2], z, 6.0);
        this.addCoinArc(lanes[1], z, 2.3);
      } else if (pattern === 4) {
        // Parked sports car (jump onto roof!) + oncoming taxi in opposite lane + open middle
        this.createCar(lanes[0], z, false, 'car_sports');
        markLane(lanes[0], z, 2.2);
        this.addCoinLine(lanes[0], z + 1.4, 3, 1.4, 2.25);
        if (canPlace(lanes[2], z - 3.0, 2.2, 12.0)) {
          this.createCar(lanes[2], z - 3.0, true, 'car_sedan');
          markLane(lanes[2], z - 3.0, 2.2);
        }
      } else {
        // Two parked vehicles (Van + Taxi) leaving 1 clean slalom lane with coins
        this.createBus(lanes[0], z - 1.5, false);
        markLane(lanes[0], z - 1.5, 3.4);
        this.createCar(lanes[1], z + 1.0, false, 'car_sedan');
        markLane(lanes[1], z + 1.0, 2.2);
        this.addCoinLine(lanes[2], z + 3.0, 4, 2.0, 1.0);
      }

      z -= gapBase + Math.random() * 3.5;
      wave++;
    }
  }

  updateDynamic(dt, playerZ, elapsed) {
    // Spin coins
    for (const c of this.coins) {
      if (!c.collected) {
        c.mesh.rotation.y = elapsed * 3.2 + c.z * 0.2;
      }
    }

    // Move oncoming vehicles while strictly preventing clipping into any obstacle in the same lane!
    for (const obs of this.obstacles) {
      if (obs.speedZ <= 0) continue;
      if (obs.z >= playerZ + 12 || obs.z <= playerZ - 65) continue;

      const nextZ = obs.z + obs.speedZ * dt;
      let blocked = false;

      // Check every other obstacle in the same lane that sits ahead in +Z (travel direction)
      for (const other of this.obstacles) {
        if (other === obs || other.lane !== obs.lane) continue;
        if (other.z > obs.z) {
          const safeStopZ = other.z - other.halfL - obs.halfL - 3.5;
          if (nextZ >= safeStopZ) {
            obs.z = Math.min(obs.z, safeStopZ);
            obs.speedZ = 0; // Brake cleanly before hitting another car, bus, or barrier!
            blocked = true;
            break;
          }
        }
      }

      if (!blocked) {
        obs.z = nextZ;
      }
      obs.mesh.position.z = obs.z;
    }
  }
}
