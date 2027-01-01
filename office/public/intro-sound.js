import { ease, vents } from './radiance.js';

const rate = 32000;
const tau = Math.PI * 2;

// Stereo effects built from noise and short impacts. One buffer allows exact
// seeking on resume, even when the browser has paused the animation clock.
export function renderEffects({ duration, crackAt, impactAt }) {
  const length = Math.ceil(duration * rate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  let seed = 903;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  // Two low-pass stages keep the bass tail clear of high-frequency hiss.
  // The high and low cutoffs are in Hz.
  function noise(at, attack, decay, low, high, gain, pan = 0) {
    const a = 1 - Math.exp((-tau * high) / rate);
    const b = 1 - Math.exp((-tau * low) / rate);
    const level = gain * Math.sqrt((2 - a) / a);
    const offset = Math.round(at * rate);
    const end = Math.min(length - offset, (attack + decay * 6) * rate);
    let input = 0,
      fast = 0,
      slow = 0;
    for (let i = 0; i < end; i++) {
      const time = i / rate;
      input += a * (2 * random() - 1 - input);
      fast += a * (input - fast);
      slow += b * (fast - slow);
      const envelope = time < attack ? ease(time, 0, attack) : Math.exp((attack - time) / decay);
      const sample = (fast - slow) * level * envelope;
      left[offset + i] += sample * (1 - pan);
      right[offset + i] += sample * (1 + pan);
    }
  }

  // A decaying pressure pulse with a fast pitch drop, plus enough mid-bass
  // for the body of the impact to carry on small speakers.
  function hit(at, pitch, drop, fall, decay, gain, pan = 0) {
    const offset = Math.round(at * rate);
    const end = Math.min(length - offset, decay * 6 * rate);
    let phase = 0;
    for (let i = 0; i < end; i++) {
      const time = i / rate;
      phase += (tau / rate) * (pitch + drop * Math.exp(-time / fall));
      const sample = Math.sin(phase) * gain * Math.exp(-time / decay) * Math.min(1, time * 500);
      left[offset + i] += sample * (1 - pan);
      right[offset + i] += sample * (1 + pan);
    }
  }

  // Start with the dry snap of a thick sheet under tension. Fine splinters
  // arrive in uneven clusters, each with a pair of brief glass resonances.
  function split(at, pan, power) {
    const grain = 0.62 + random() * 0.72;
    noise(at, 0.0004, 0.009 * grain, 620, 7200, 0.23 * power, pan);
    noise(at, 0.001, 0.049 * grain, 170, 1560, 0.15 * power, pan);
    hit(at, 198 + 134 * random(), 405, 0.004, 0.025, 0.075 * power, pan);
    // The stress travels across the surface after the initial snap.
    noise(at + 0.009, 0.023, 0.074, 290, 2900, 0.042 * power, pan * 0.65);
    hit(at + 0.003, 385 * grain, 56, 0.052, 0.07, 0.031 * power, pan);
    const spread = 0.31 + 0.26 * random();
    const count = 18 + Math.floor(15 * random());
    for (let i = 0; i < count; i++) {
      const size = random();
      const t = at + 0.003 + spread * size * size;
      const side = pan * (1 - 0.55 * size) + 0.3 * (random() - 0.5);
      const level = power * (1 - 0.64 * size) * (0.25 + 0.68 * random());
      const resonance = 840 + 2210 * random();
      noise(t, 0.00025, 0.001 + 0.005 * random(), 710, 10800, 0.18 * level, side);
      hit(t, resonance, 220, 0.001, 0.009 + 0.017 * random(), 0.025 * level, side);
      hit(t, resonance * 1.71, 0, 0.001, 0.006, 0.014 * level, side);
    }
  }
  split(crackAt + 0.08, -0.54, 0.84);
  split(crackAt + 0.48, 0.54, 0.76);
  for (const [x, , threshold] of vents) {
    // Inverse of the smoothstep used to spread the glowing cracks.
    const u = 0.5 - Math.sin(Math.asin(1 - 2 * threshold) / 3);
    const at = crackAt + u * (impactAt - crackAt);
    split(at, x * 1.7, 0.18 + random() * 0.39 + 0.42 * threshold);
  }

  // One impact. The pressure wave and its upper partials share the same
  // downward pitch sweep so the hit carries on small speakers, too.
  hit(impactAt, 43, 57, 0.055, 0.41, 0.75);
  hit(impactAt, 86, 114, 0.055, 0.26, 0.3);
  hit(impactAt, 129, 171, 0.055, 0.17, 0.16);
  noise(impactAt, 0.002, 0.036, 170, 2400, 0.35);
  noise(impactAt, 0.008, 0.21, 64, 460, 0.51);
  noise(impactAt, 0.041, 0.51, 27, 95, 0.52);
  for (const side of [-1, 1]) {
    noise(impactAt + 0.033 + 0.014 * side, 0.044, 0.38, 62, 355, 0.29, side * 0.68);
    noise(impactAt + 0.11, 0.14, 0.44, 230, 1650, 0.054, side * 0.76);
  }

  // Short cross-channel reflections, a breath of silence before the boom,
  // then a fixed fade regardless of how long the map takes to form.
  const early = Math.round(0.023 * rate),
    late = Math.round(0.041 * rate);
  const tail = Math.min(duration - 0.25, impactAt + 1.85);
  for (let i = Math.max(late, Math.round(crackAt * rate)); i < tail * rate; i++) {
    const time = i / rate;
    const leftEcho = 0.16 * right[i - early] + 0.12 * left[i - late];
    const rightEcho = 0.15 * left[i - late] + 0.12 * right[i - early];
    const fade =
      time < impactAt
        ? ease(time, impactAt - 0.38, impactAt - 0.13)
        : ease(time, tail - 0.74, tail);
    const gain = 0.64 * (1 - fade);
    left[i] = gain * Math.tanh(left[i] + leftEcho);
    right[i] = gain * Math.tanh(right[i] + rightEcho);
  }
  left.fill(0, Math.ceil(tail * rate));
  right.fill(0, Math.ceil(tail * rate));
  return { left, right, rate };
}

// Called only inside the Let's go gesture. The silent path stays usable if
// browser audio or persistent preferences are unavailable.
export function introSound(button, timing, signal) {
  let ctx, source, gain, buffer, origin;
  let enabled = true;
  try {
    enabled = localStorage.getItem('gear.intro.sound') !== 'off';
  } catch {}
  function updateButton() {
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? 'Mute sound' : 'Enable sound';
  }
  function disable() {
    if (!signal.aborted) button.hidden = true;
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
    ctx = null;
    source = null;
  }
  function open() {
    if (ctx) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      ctx = new Audio();
      ctx.resume().catch(disable);
      gain = ctx.createGain();
      gain.connect(ctx.destination);
      const audio = renderEffects(timing);
      buffer = ctx.createBuffer(2, audio.left.length, audio.rate);
      buffer.copyToChannel(audio.left, 0);
      buffer.copyToChannel(audio.right, 1);
    } catch {
      disable();
    }
  }
  function stop() {
    if (!source) return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(0, now, 0.003);
    source.stop(now + 0.018);
    source = null;
  }
  button.hidden = !(window.AudioContext || window.webkitAudioContext);
  updateButton();
  if (enabled && !button.hidden) open();
  button.addEventListener(
    'click',
    () => {
      enabled = !enabled;
      if (enabled) open();
      else stop();
      updateButton();
      try {
        localStorage.setItem('gear.intro.sound', enabled ? 'on' : 'off');
      } catch {}
    },
    { signal },
  );
  signal.addEventListener(
    'abort',
    () => {
      stop();
      if (ctx) setTimeout(disable, 25);
    },
    { once: true },
  );
  return {
    stop,
    sync(t, playing) {
      if (!enabled || !ctx || ctx.state !== 'running') return;
      if (!playing) return stop();
      const now = ctx.currentTime;
      try {
        if (!source || Math.abs(now - origin - t) >= 0.085) {
          source?.stop();
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(0, now);
          gain.gain.linearRampToValueAtTime(1, now + 0.008);
          source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(gain);
          source.start(now, t);
          origin = now - t;
        }
      } catch {
        disable();
      }
    },
  };
}
