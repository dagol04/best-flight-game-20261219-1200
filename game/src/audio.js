// audio.js — every sound is synthesised live with WebAudio: a puttering
// piston engine, wind rush, ring chimes and the occasional unhappy thud.
// No audio files, so the game stays a handful of text files offline.

export class SoundKit {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.lastBeep = 0;
  }

  // Browsers only allow audio after a gesture; main.js calls this from the
  // launch click / first keypress.
  wake() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520; filter.Q.value = 2;
    this.engineOsc = [0, 7].map((detune) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = 62; o.detune.value = detune;
      o.connect(filter); o.start();
      return o;
    });
    filter.connect(this.engineGain).connect(ctx.destination);

    // Wind: looped filtered noise, louder the faster you go.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 900; band.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(band).connect(this.windGain).connect(ctx.destination);
    noise.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx && m) {
      this.engineGain.gain.value = 0;
      this.windGain.gain.value = 0;
    }
  }

  // Called every frame with the flight state; smooths toward targets so
  // the engine note glides instead of stepping.
  update(f, flying) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const running = flying && f.fuel > 0;
    const rpm = running ? 54 + f.throttle * 88 : 0;
    for (const o of this.engineOsc) {
      o.frequency.setTargetAtTime(Math.max(rpm, 1), t, 0.09);
    }
    this.engineGain.gain.setTargetAtTime(running ? 0.028 + f.throttle * 0.05 : 0, t, 0.12);
    const rush = flying ? Math.min(0.09, Math.max(0, (f.speed - 24)) * 0.0016) : 0;
    this.windGain.gain.setTargetAtTime(rush, t, 0.2);
    if (f.stall && flying && t - this.lastBeep > 0.55) {
      this.lastBeep = t;
      this.tone(1180, 0.12, 0.05, 'square');
    }
  }

  tone(freq, dur, vol, type = 'sine', when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  ringChime(combo) {
    const base = 660 + Math.min(combo, 8) * 55;
    this.tone(base, 0.22, 0.09);
    this.tone(base * 1.5, 0.34, 0.08, 'sine', 0.07);
  }

  touchdown(soft) {
    this.tone(soft ? 196 : 110, 0.28, 0.12, 'triangle');
    this.tone(392, 0.4, 0.06, 'sine', 0.12);
  }

  thud() {
    this.tone(58, 0.6, 0.22, 'triangle');
    this.tone(41, 0.8, 0.18, 'sine', 0.05);
  }

  click() { this.tone(840, 0.06, 0.04, 'triangle'); }
}
