import { AIR_DENSITY_KG_M3 } from "../sim/constants";
import { relativeVelocity } from "../sim/physics";
import type { CapsuleState } from "../sim/types";

let ctx: AudioContext | null = null;
let windGain: GainNode | null = null;
let windFilter: BiquadFilterNode | null = null;
let engineGain: GainNode | null = null;
let engineModGain: GainNode | null = null;
let engineSubGain: GainNode | null = null;
let engineOsc: OscillatorNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

const ENGINE_PEAK = 0.3;

let prevChute = false;
let prevStatus = "flying";
let prevEngineOn = false;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

function makeNoiseBuffer(c: AudioContext): AudioBuffer {
  const len = c.sampleRate * 2;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function finalizeLoop(data: Float32Array, sampleRate: number): void {
  const fade = Math.min(data.length >> 1, Math.round(sampleRate * 0.25));
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    data[i] = data[i] * k + data[data.length - fade + i] * (1 - k);
  }
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / data.length);
  if (rms > 0) {
    const scale = 0.4 / rms;
    for (let i = 0; i < data.length; i++) data[i] *= scale;
  }
}

function makeBrownNoiseBuffer(c: AudioContext): AudioBuffer {
  const len = c.sampleRate * 4;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.5;
  }
  finalizeLoop(data, c.sampleRate);
  return buf;
}

function makePinkNoiseBuffer(c: AudioContext): AudioBuffer {
  const len = c.sampleRate * 4;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    b6 = white * 0.115926;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6) * 0.11;
  }
  finalizeLoop(data, c.sampleRate);
  return buf;
}

function makeSoftClipCurve(amount = 1.8): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(amount * x);
  }
  return curve;
}

export function activateAudio(): void {
  try {
    if (ctx) {
      if (ctx.state === "suspended") void ctx.resume();
      return;
    }
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noiseBuffer = makeNoiseBuffer(ctx);

    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);

    windFilter = ctx.createBiquadFilter();
    windFilter.type = "bandpass";
    windFilter.frequency.value = 400;
    windFilter.Q.value = 0.35;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(master);
    windSrc.start();

    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineModGain = ctx.createGain();
    engineModGain.gain.value = 1;
    engineGain.connect(engineModGain);
    engineModGain.connect(master);

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 190;
    engineFilter.Q.value = 0.5;
    engineFilter.connect(engineGain);

    const pinkSrc = ctx.createBufferSource();
    pinkSrc.buffer = makePinkNoiseBuffer(ctx);
    pinkSrc.loop = true;
    pinkSrc.playbackRate.value = 1.15;
    const pinkGain = ctx.createGain();
    pinkGain.gain.value = 0.4;
    pinkSrc.connect(pinkGain);
    pinkGain.connect(engineFilter);
    pinkSrc.start();

    const brownSrc = ctx.createBufferSource();
    brownSrc.buffer = makeBrownNoiseBuffer(ctx);
    brownSrc.loop = true;
    brownSrc.playbackRate.value = 0.85;
    const brownGain = ctx.createGain();
    brownGain.gain.value = 0.65;
    const brownFilter = ctx.createBiquadFilter();
    brownFilter.type = "lowpass";
    brownFilter.frequency.value = 180;
    brownFilter.Q.value = 0.5;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(1.8);
    shaper.oversample = "2x";
    const brownOutGain = ctx.createGain();
    brownOutGain.gain.value = 0.45;
    brownSrc.connect(brownGain);
    brownGain.connect(brownFilter);
    brownFilter.connect(shaper);
    shaper.connect(brownOutGain);
    brownOutGain.connect(engineGain);
    brownSrc.start();

    engineOsc = ctx.createOscillator();
    engineOsc.type = "triangle";
    engineOsc.frequency.value = 52;
    engineSubGain = ctx.createGain();
    engineSubGain.gain.value = 0.45;
    engineOsc.connect(engineSubGain);
    engineSubGain.connect(engineGain);
    engineOsc.start();

    const lfoAmp = ctx.createOscillator();
    lfoAmp.type = "sine";
    lfoAmp.frequency.value = 29;
    const lfoAmpGain = ctx.createGain();
    lfoAmpGain.gain.value = 0.1;
    lfoAmp.connect(lfoAmpGain);
    lfoAmpGain.connect(engineModGain.gain);
    lfoAmp.start();

    const lfoSub = ctx.createOscillator();
    lfoSub.type = "sine";
    lfoSub.frequency.value = 36;
    const lfoSubGain = ctx.createGain();
    lfoSubGain.gain.value = 0.07;
    lfoSub.connect(lfoSubGain);
    lfoSubGain.connect(engineSubGain.gain);
    lfoSub.start();
  } catch {
    ctx = null;
  }
}

function burst(
  type: BiquadFilterType,
  freq: number,
  peak: number,
  dur: number,
  when = 0,
): void {
  if (!ctx || !noiseBuffer || !windGain) return;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(ctx.destination);
  src.start(t);
  src.stop(t + dur + 0.05);
}

function toneDrop(
  f0: number,
  f1: number,
  peak: number,
  dur: number,
  when = 0,
): void {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function playChuteThud(): void {

  burst("bandpass", 2600, 0.45, 0.03, 0);

  if (!ctx || !noiseBuffer) return;
  const t = ctx.currentTime + 0.04;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(180, t);
  filter.frequency.exponentialRampToValueAtTime(45, t + 0.25);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.29);
  src.connect(filter);
  filter.connect(g);
  g.connect(ctx.destination);
  src.start(t);
  src.stop(t + 0.3);
}

function playTouchdown(landed: boolean): void {
  if (landed) {
    burst("lowpass", 300, 0.35, 0.14);
    toneDrop(95, 40, 0.4, 0.2);
  } else {
    burst("lowpass", 180, 0.8, 0.3);
    burst("highpass", 1200, 0.25, 0.08);
    toneDrop(75, 28, 0.7, 0.32);
  }
}

export function updateAudio(s: CapsuleState): void {
  if (s.chute && !prevChute) playChuteThud();
  if (s.status !== "flying" && prevStatus === "flying") {
    playTouchdown(s.status === "landed");
  }
  prevChute = s.chute;
  prevStatus = s.status;

  if (
    !ctx ||
    !windGain ||
    !windFilter ||
    !engineGain ||
    !engineModGain ||
    !engineSubGain
  )
    return;
  const t = ctx.currentTime;
  const flying = s.status === "flying";

  const rel = relativeVelocity(s);
  const relSpeed = Math.hypot(rel.vx, rel.vy);
  const q = 0.5 * AIR_DENSITY_KG_M3 * relSpeed * relSpeed;
  const qNorm = clamp(q / 500, 0, 1);

  windGain.gain.setTargetAtTime(
    flying ? 0.01 + 0.13 * qNorm : 0,
    t,
    0.12,
  );
  windFilter.frequency.setTargetAtTime(300 + 650 * qNorm, t, 0.12);

  const engineOnNow = flying && s.engineOn;
  if (engineOnNow !== prevEngineOn) {
    engineGain.gain.setTargetAtTime(
      engineOnNow ? ENGINE_PEAK : 0,
      t,
      engineOnNow ? 0.06 : 0.075,
    );
    if (!engineOnNow) {
      engineModGain.gain.setTargetAtTime(1, t, 0.05);
      engineSubGain.gain.setTargetAtTime(0.45, t, 0.05);
    }
    prevEngineOn = engineOnNow;
  }
  if (engineOnNow) {

    engineModGain.gain.setTargetAtTime(0.74 + Math.random() * 0.14, t, 0.014);
    engineSubGain.gain.setTargetAtTime(0.38 + Math.random() * 0.14, t, 0.014);
    if (engineOsc) {
      engineOsc.frequency.setTargetAtTime(47 + Math.random() * 11, t, 0.025);
    }
  }
}
