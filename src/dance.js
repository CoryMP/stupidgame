import * as THREE from 'three';

/**
 * Procedural Mixamo Victory Dance Controller.
 * Captures the skeleton's bind pose in character-local space so we can apply
 * intuitive character-space rotations (+X = pitch forward/back, +Y = twist, +Z = side lean/arm raise)
 * regardless of each bone's internal Mixamo axis orientation.
 */
export class VictoryDanceController {
  constructor(modelRoot) {
    this.root = modelRoot;
    this.bones = {};
    this.bindInfo = {};
    this.active = false;
    this.time = 0;
    this.blend = 0;

    this._tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
    this._tmpDelta = new THREE.Quaternion();
    this._tmpTarget = new THREE.Quaternion();
    this._tmpLocal = new THREE.Quaternion();

    this.captureBindPose();
  }

  captureBindPose() {
    this.root.updateMatrixWorld(true);
    const rootWorldQuat = new THREE.Quaternion();
    this.root.getWorldQuaternion(rootWorldQuat);
    const rootWorldInv = rootWorldQuat.clone().invert();

    this.root.traverse((obj) => {
      if (obj.isBone || (obj.name && obj.name.toLowerCase().includes('mixamorig'))) {
        // GLTFLoader strips colons from node names ("mixamorig:Hips" -> "mixamorigHips")
        const shortName = obj.name.replace(/^mixamorig:?/i, '');
        this.bones[shortName] = obj;

        const parentWorld = new THREE.Quaternion();
        if (obj.parent) {
          obj.parent.getWorldQuaternion(parentWorld);
        }
        const parentCharQuat = rootWorldInv.clone().multiply(parentWorld);
        const parentCharInv = parentCharQuat.clone().invert();

        this.bindInfo[shortName] = {
          restQuat: obj.quaternion.clone(),
          restPos: obj.position.clone(),
          parentCharQuat,
          parentCharInv,
        };
      }
    });
  }

  start() {
    this.active = true;
    this.time = 0;
    this.blend = 0;
  }

  stop() {
    this.active = false;
    this.blend = 0;
  }

  /**
   * Rotate a bone by a character-space Euler (X=pitch, Y=yaw/twist, Z=roll/side)
   * relative to its bind pose, blended by `weight`.
   */
  poseBone(name, rx, ry, rz, weight = 1) {
    const bone = this.bones[name];
    const info = this.bindInfo[name];
    if (!bone || !info) return;

    this._tmpEuler.set(rx, ry, rz, 'XYZ');
    this._tmpDelta.setFromEuler(this._tmpEuler);

    // qLocal = (parentCharInv * qDelta * parentCharQuat) * restQuat
    this._tmpLocal
      .copy(info.parentCharInv)
      .multiply(this._tmpDelta)
      .multiply(info.parentCharQuat)
      .multiply(info.restQuat);

    if (weight >= 0.999) {
      bone.quaternion.copy(this._tmpLocal);
    } else {
      bone.quaternion.slerp(this._tmpLocal, weight);
    }
  }

  update(dt) {
    if (!this.active) return;

    this.time += dt;
    this.blend = Math.min(1, this.blend + dt * 4.0);
    const w = this.blend;

    // 124 BPM beat phase
    const bpm = 124;
    const beat = (this.time * bpm) / 60; // beats elapsed
    const b1 = beat * Math.PI;           // 1 cycle per 2 beats
    const b2 = beat * Math.PI * 2;       // 1 cycle per beat

    // Cycle through 3 fun dance moves every 8 beats (~3.87s each)
    const moveIdx = Math.floor(beat / 8) % 3;

    const bounce = Math.abs(Math.sin(b1));       // crisp beat bounce 0..1
    const sway = Math.sin(b1 * 0.5);             // left-right groove -1..1
    const groove = Math.sin(b1);                 // faster swing -1..1

    // Hips bounce & side sway
    const hips = this.bones['Hips'];
    const hipsInfo = this.bindInfo['Hips'];
    if (hips && hipsInfo) {
      const targetPos = hipsInfo.restPos.clone();
      targetPos.y -= (1 - bounce) * 0.085;
      targetPos.x += sway * 0.07;
      hips.position.lerp(targetPos, w);
    }

    this.poseBone('Hips', 0.05 * bounce, sway * 0.28, -sway * 0.12, w);
    this.poseBone('Spine', -0.04 + 0.06 * bounce, -sway * 0.14, sway * 0.08, w);
    this.poseBone('Spine1', 0.05 * Math.sin(b2), sway * 0.16, sway * 0.08, w);
    this.poseBone('Spine2', 0.04 * bounce, sway * 0.15, sway * 0.07, w);
    this.poseBone('Neck', 0.06 * bounce, -sway * 0.1, 0, w);
    this.poseBone('Head', 0.16 * Math.sin(b2 - 0.4), sway * 0.22, -sway * 0.14, w);

    // Legs: groovy knee bounce & alternating heel-pop
    const kneeBend = 0.26 + (1 - bounce) * 0.26;
    const leftStep = Math.max(0, groove);
    const rightStep = Math.max(0, -groove);

    this.poseBone('LeftUpLeg', -kneeBend * 0.65 - leftStep * 0.22, 0.12, 0.08 + sway * 0.05, w);
    this.poseBone('LeftLeg', kneeBend * 1.15 + leftStep * 0.25, 0, 0, w);
    this.poseBone('LeftFoot', -kneeBend * 0.4, 0, 0, w);

    this.poseBone('RightUpLeg', -kneeBend * 0.65 - rightStep * 0.22, -0.12, -0.08 + sway * 0.05, w);
    this.poseBone('RightLeg', kneeBend * 1.15 + rightStep * 0.25, 0, 0, w);
    this.poseBone('RightFoot', -kneeBend * 0.4, 0, 0, w);

    // Arms: 3 distinct celebratory dance routines!
    if (moveIdx === 0) {
      // Move 1: Victory Fist Pumps!
      const lPump = 0.5 + 0.5 * Math.sin(b1);
      const rPump = 0.5 + 0.5 * Math.sin(b1 + Math.PI);

      this.poseBone('LeftShoulder', 0, 0, 0.15 * lPump, w);
      this.poseBone('LeftArm', -0.45 - 0.35 * lPump, 0.2, 0.25 + 0.55 * lPump, w);
      this.poseBone('LeftForeArm', -0.95 - 0.35 * (1 - lPump), 0.3, 0.2, w);

      this.poseBone('RightShoulder', 0, 0, -0.15 * rPump, w);
      this.poseBone('RightArm', -0.45 - 0.35 * rPump, -0.2, -0.25 - 0.55 * rPump, w);
      this.poseBone('RightForeArm', -0.95 - 0.35 * (1 - rPump), -0.3, -0.2, w);
    } else if (moveIdx === 1) {
      // Move 2: Saturday Night Disco Point!
      const disco = Math.sin(b1 * 0.5);
      const pointUp = disco > 0 ? 1 : 0;

      // Right arm points high skyward then across hip
      this.poseBone('RightShoulder', 0, 0, pointUp ? -0.25 : 0.1, w);
      this.poseBone(
        'RightArm',
        pointUp ? -0.35 : -0.55,
        pointUp ? -0.15 : 0.55,
        pointUp ? -0.75 - 0.2 * bounce : 0.55,
        w
      );
      this.poseBone('RightForeArm', pointUp ? -0.25 : -0.75, pointUp ? 0 : 0.4, 0, w);

      // Left arm rests on hip / grooves
      this.poseBone('LeftShoulder', 0, 0, 0.08 * groove, w);
      this.poseBone('LeftArm', -0.15, 0.25, -0.85 + 0.15 * bounce, w);
      this.poseBone('LeftForeArm', -0.45, 0.95, 0.35, w);
    } else {
      // Move 3: Double-Arm Wave / Raise the Roof!
      const roof = 0.5 + 0.5 * Math.sin(b2);
      const wave = Math.sin(b1);

      this.poseBone('LeftShoulder', 0, 0, 0.18 * roof, w);
      this.poseBone('LeftArm', -0.55, 0.15 * wave, 0.35 + 0.45 * roof, w);
      this.poseBone('LeftForeArm', -0.85, 0.4, 0.35 * roof, w);

      this.poseBone('RightShoulder', 0, 0, -0.18 * roof, w);
      this.poseBone('RightArm', -0.55, 0.15 * wave, -0.35 - 0.45 * roof, w);
      this.poseBone('RightForeArm', -0.85, -0.4, -0.35 * roof, w);
    }
  }
}
