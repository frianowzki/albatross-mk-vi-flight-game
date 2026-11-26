// Procedural Web Audio turboprop engine, prop wash, wind, stall horn, gate chime and thunder synth.
import { clamp } from './config.js';

export class AudioSynth {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
  }

  start() {
    if (this.started || this.muted) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.28;
      this.master.connect(ctx.destination);

      // Turboprop blade fundamental + turbine whine
      this.propOsc = ctx.createOscillator();
      this.propOsc.type = 'sawtooth';
      this.propFilter = ctx.createBiquadFilter();
      this.propFilter.type = 'lowpass';
      this.propFilter.frequency.value = 260;
      this.propGain = ctx.createGain();
      this.propGain.gain.value = 0.18;
      this.propOsc.connect(this.propFilter).connect(this.propGain).connect(this.master);
      this.propOsc.start();

      this.whineOsc = ctx.createOscillator();
      this.whineOsc.type = 'sine';
      this.whineGain = ctx.createGain();
      this.whineGain.gain.value = 0.04;
      this.whineOsc.connect(this.whineGain).connect(this.master);
      this.whineOsc.start();

      // Filtered noise for airframe wind + rain
      const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      this.windSrc = ctx.createBufferSource();
      this.windSrc.buffer = buf;
      this.windSrc.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 520;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.06;
      this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.master);
      this.windSrc.start();

      // Stall warning horn
      this.stallOsc = ctx.createOscillator();
      this.stallOsc.type = 'square';
      this.stallOsc.frequency.value = 920;
      this.stallGain = ctx.createGain();
      this.stallGain.gain.value = 0;
      this.stallOsc.connect(this.stallGain).connect(this.master);
      this.stallOsc.start();

      this.started = true;
    } catch {
      // Ignore if browser blocks audio before user gesture
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.28, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  update(physics, storm, t) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const thr = clamp(physics.throttle + (physics.wep ? 0.25 : 0), 0, 1.3);
    const fuelOn = physics.fuel > 0.005 ? 1 : 0;

    this.propOsc.frequency.setTargetAtTime(52 + thr * 78, now, 0.08);
    this.propFilter.frequency.setTargetAtTime(180 + thr * 420, now, 0.08);
    this.propGain.gain.setTargetAtTime((0.11 + thr * 0.14) * fuelOn, now, 0.08);

    this.whineOsc.frequency.setTargetAtTime(420 + thr * 680, now, 0.08);
    this.whineGain.gain.setTargetAtTime((0.02 + thr * 0.035) * fuelOn, now, 0.08);

    const speedNorm = clamp(physics.airspeed / 110, 0, 1.4);
    this.windFilter.frequency.setTargetAtTime(320 + speedNorm * 720 + storm * 220, now, 0.1);
    this.windGain.gain.setTargetAtTime(0.03 + speedNorm * 0.09 + storm * 0.08, now, 0.1);

    const hornOn = physics.stall && !physics.crashed && Math.sin(t * 24) > 0;
    this.stallGain.gain.setTargetAtTime(hornOn ? 0.08 : 0, now, 0.02);
  }

  playTone(freq, dur = 0.16, type = 'triangle', gain = 0.16) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + dur);
  }

  playGate() {
    this.playTone(660, 0.12, 'triangle', 0.18);
    setTimeout(() => this.playTone(990, 0.2, 'triangle', 0.18), 90);
  }

  playThunder() {
    this.playTone(58, 0.9, 'sawtooth', 0.22);
  }
}
