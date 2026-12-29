// Procedural Web Audio API sound effects & victory dance groove
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.coinCombo = 0;
    this.lastCoinTime = 0;
    this.danceTimer = null;
    this.danceStep = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopDanceMusic();
    return this.muted;
  }

  playTone({ freq = 440, endFreq = null, duration = 0.12, type = 'sine', gain = 0.14, delay = 0 }) {
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playJump() {
    this.playTone({ freq: 220, endFreq: 560, duration: 0.16, type: 'triangle', gain: 0.16 });
  }

  playLaneSwitch() {
    this.playTone({ freq: 340, endFreq: 480, duration: 0.065, type: 'sine', gain: 0.08 });
  }

  playRoll() {
    this.playTone({ freq: 280, endFreq: 110, duration: 0.16, type: 'sawtooth', gain: 0.09 });
  }

  playCoin() {
    const now = performance.now();
    if (now - this.lastCoinTime < 450) {
      this.coinCombo = Math.min(this.coinCombo + 1, 10);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinTime = now;
    const base = 660 * Math.pow(1.06, this.coinCombo);
    this.playTone({ freq: base, endFreq: base * 1.25, duration: 0.09, type: 'sine', gain: 0.12 });
    this.playTone({ freq: base * 1.5, duration: 0.11, type: 'triangle', gain: 0.08, delay: 0.045 });
  }

  playCrash() {
    this.playTone({ freq: 150, endFreq: 42, duration: 0.32, type: 'sawtooth', gain: 0.22 });
    this.playTone({ freq: 95, endFreq: 35, duration: 0.28, type: 'square', gain: 0.14, delay: 0.03 });
  }

  playFinishFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone({ freq: n, duration: 0.22, type: 'triangle', gain: 0.15, delay: i * 0.085 });
    });
  }

  startDanceMusic() {
    this.stopDanceMusic();
    if (this.muted) return;
    this.ensureContext();
    if (!this.ctx) return;

    this.danceStep = 0;
    // 124 BPM sixteenth/eighth funky groove
    const stepMs = (60 / 124 / 2) * 1000;
    const bassLine = [130.81, 0, 130.81, 155.56, 174.61, 0, 196.0, 174.61];
    const leadLine = [523.25, 0, 622.25, 587.33, 523.25, 698.46, 783.99, 622.25];

    const tick = () => {
      if (this.muted) return;
      const s = this.danceStep % 8;

      // Kick on 0, 4
      if (s === 0 || s === 4) {
        this.playTone({ freq: 130, endFreq: 44, duration: 0.13, type: 'sine', gain: 0.22 });
      }
      // Snare/clap feel on 2, 6
      if (s === 2 || s === 6) {
        this.playTone({ freq: 240, endFreq: 110, duration: 0.09, type: 'triangle', gain: 0.12 });
        this.playTone({ freq: 920, endFreq: 420, duration: 0.05, type: 'square', gain: 0.04 });
      }
      // Hi-hat on offbeats
      if (s % 2 === 1) {
        this.playTone({ freq: 2600, endFreq: 1800, duration: 0.03, type: 'square', gain: 0.025 });
      }
      // Funky bass
      const b = bassLine[s];
      if (b > 0) {
        this.playTone({ freq: b, duration: 0.18, type: 'sawtooth', gain: 0.075 });
      }
      // Upbeat synth lead every second bar
      const l = leadLine[s];
      if (l > 0 && Math.floor(this.danceStep / 8) % 2 === 1) {
        this.playTone({ freq: l, duration: 0.14, type: 'triangle', gain: 0.06 });
      }

      this.danceStep++;
    };

    tick();
    this.danceTimer = setInterval(tick, stepMs);
  }

  stopDanceMusic() {
    if (this.danceTimer) {
      clearInterval(this.danceTimer);
      this.danceTimer = null;
    }
  }
}
