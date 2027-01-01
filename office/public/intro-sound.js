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

  // Band-limited air, grit and rolling bass. The high and low cutoffs are in Hz.
  function noise(at, attack, decay, low, high, gain, pan = 0) {
    const a = 1 - Math.exp((-tau * high) / rate);
    const b = 1 - Math.exp((-tau * low) / rate);
    const level = gain * Math.sqrt((2 - a) / a);
    const offset = Math.round(at * rate);
    const end = Math.min(length - offset, (attack + decay * 6) * rate);
    let fast = 0,
      slow = 0;
    for (let i = 0; i < end; i++) {
      const time = i / rate;
      fast += a * (2 * random() - 1 - fast);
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

  // Two soft currents cross with the title trails.
  noise(0.08, 0.89, 0.29, 180, 1280, 0.082, -0.56);
  noise(0.35, 0.86, 0.43, 160, 970, 0.083, 0.56);
  noise(0.22, 0.96, 0.56, 36, 141, 0.117);
  noise(0.94, 0.19, 0.24, 1200, 3600, 0.028);
  noise(1.55, 0.77, 0.6, 42, 116, 0.078);

  function split(at, pan, power) {
    // A hard snap, a short hollow knock and smaller branching fractures.
    noise(at, 0.0005, 0.007, 920, 9900, 0.33 * power, pan);
    noise(at, 0.002, 0.039, 210, 2400, 0.13 * power, pan);
    hit(at, 188 + random() * 112, 840, 0.006, 0.028, 0.19 * power, pan);
    for (let i = 0; i < 28; i++) {
      const size = random();
      const t = at + 0.004 + 0.448 * size * size;
      const strength = power * (1 - 0.64 * size) * (0.34 + random() * 0.64);
      const side = pan * 0.75 + 0.35 * (random() - 0.5);
      noise(t, 0.00035, 0.002 + random() * 0.007, 1100, 10600, 0.27 * strength, side);
      hit(t, 770 + random() * 2440, 440, 0.002, 0.007 + random() * 0.024, 0.097 * strength, side);
    }
  }
  split(crackAt + 0.11, -0.54, 0.89);
  split(crackAt + 0.48, 0.54, 0.61);
  for (const [x, , threshold] of vents) {
    // Inverse of the smoothstep used to spread the glowing cracks.
    const u = 0.5 - Math.sin(Math.asin(1 - 2 * threshold) / 3);
    const at = crackAt + u * (impactAt - crackAt);
    split(at, x * 1.7, 0.37 + random() * 0.61);
    noise(at, 0.075, 0.16, 72, 420, 0.09, x * 1.7);
  }
  noise(crackAt, 2.39, 0.28, 32, 103, 0.155);
  noise(impactAt - 1.1, 0.77, 0.085, 270, 2140, 0.13);
  noise(impactAt - 0.76, 0.57, 0.045, 48, 185, 0.24);

  // Impact and reflections. The lowest frequencies stay in the center.
  hit(impactAt, 39, 96, 0.068, 0.44, 0.82);
  hit(impactAt + 0.008, 73, 132, 0.041, 0.26, 0.38);
  hit(impactAt + 0.035, 105, 84, 0.073, 0.19, 0.19);
  noise(impactAt, 0.002, 0.045, 230, 5100, 0.34);
  noise(impactAt + 0.006, 0.012, 0.27, 65, 650, 0.44);
  noise(impactAt, 0.07, 0.79, 27, 87, 0.63);
  for (const side of [-1, 1]) {
    noise(impactAt + 0.06 + 0.027 * side, 0.052, 0.46, 65, 430, 0.24, side * 0.65);
    noise(impactAt + 0.23, 0.21, 0.64, 380, 2800, 0.058, side * 0.8);
    noise(impactAt + 0.4, 0.36, 0.76, 34, 170, 0.116, side * 0.56);
  }
  // Short cross-channel reflections soften the dry transients. Leave
  // headroom for playback and fade to silence before the Office opens.
  const early = Math.round(0.073 * rate),
    late = Math.round(0.117 * rate);
  for (let i = late; i < length; i++) {
    left[i] += 0.22 * right[i - early] + 0.15 * left[i - late];
    right[i] += 0.19 * left[i - late] + 0.16 * right[i - early];
  }
  for (let i = 0; i < length; i++) {
    const gain = 0.58 * (1 - ease(i / rate, duration - 1.4, duration - 0.25));
    left[i] = gain * Math.tanh(left[i]);
    right[i] = gain * Math.tanh(right[i]);
  }
  return { left, right, rate };
}

// Called only inside the Let's go gesture. The silent path stays usable if
// browser audio or persistent preferences are unavailable.
export function introSound(button, timing, signal) {
  let ctx, source, gain, buffer, origin;
  let voice, speech;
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
    speech = null;
  }
  // The dialogue file includes the silence around the explosion. Both
  // sources seek to the same time on resume, even if the model loaded late.
  async function loadVoice(context) {
    try {
      const response = await fetch('/intro-voice.mp3', { signal });
      if (!response.ok) return;
      const track = await context.decodeAudioData(await response.arrayBuffer());
      if (context === ctx && !signal.aborted) voice = track;
    } catch {
      // Captions and local effects still work offline and without MP3 support.
    }
  }
  function playTrack(track, now, offset) {
    const node = ctx.createBufferSource();
    node.buffer = track;
    node.connect(gain);
    node.start(now, offset);
    return node;
  }
  function open() {
    if (ctx) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      ctx = new Audio();
      ctx.resume().catch(disable);
      gain = ctx.createGain();
      gain.connect(ctx.destination);
      loadVoice(ctx);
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
    speech?.stop(now + 0.018);
    speech = null;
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
          speech?.stop();
          speech = null;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(0, now);
          gain.gain.linearRampToValueAtTime(1, now + 0.008);
          source = playTrack(buffer, now, t);
          origin = now - t;
        }
        if (voice && !speech && now - origin < voice.duration) {
          speech = playTrack(voice, now, now - origin);
        }
      } catch {
        disable();
      }
    },
  };
}
