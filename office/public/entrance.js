import { paintOrb } from './cortex.js';
import { corticalSurface } from './cortical-surface.js';
import { sky, sweep, ignition, beams, ease } from './radiance.js';
import { introSound } from './intro-sound.js';

const mix = (a, b, u) => a + (b - a) * u;
export const timing = Object.freeze({ duration: 11.8, crackAt: 3.55, impactAt: 6.85 });
// Cue times match the dialogue track, including its silent gap for the blast.
const dialogue = [
  [1.99, 3.95, 'You built me to remember.'],
  [8.08, 10.59, 'I’ll take it from here.'],
];
const { duration, crackAt, impactAt } = timing;
const revealAt = 1.25;
const motion = () => matchMedia('(prefers-reduced-motion: reduce)');

// All layers use the same playback clock, including the transition to the
// current map. A hidden tab or paused scene never skips ahead on resume.
export function sequence(t) {
  return {
    sweep: ease(t, 0, 2.05),
    lift: ease(t, 0.31, 2.12),
    reveal: ease(t, revealAt, 2.86),
    charge: ease(t, crackAt, impactAt),
    burst: ease(t, impactAt, 8.57),
    subtitle: ease(t, 7.38, 8.53),
    handoff: ease(t, 9.48, 11.52),
    opacity: 1 - ease(t, 10.75, duration),
  };
}

export function officeEntrance(dialog, map) {
  const find = (selector) => dialog.querySelector(selector);
  const about = find('#aboutOffice');
  const guide = document.getElementById('officeGuide');
  const caption = find('#introCaption');
  about.addEventListener('click', () => {
    guide.showModal();
    guide.scrollTop = 0;
  });
  const stage = find('.introStage'),
    title = find('.introTitle'),
    subtitle = title.querySelector('small');
  const start = find('#startOffice'),
    skip = find('#skipIntro'),
    pause = find('#introMotion');
  dialog.removeAttribute('open');

  function enter() {
    if (dialog.open) return;
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    const reduced = motion();
    let paused = false,
      frame,
      last,
      t = 0,
      wait = 0;
    let model, width, height, ratio, target, homeY;
    let brain, bg, fx, sound;

    function finish() {
      if (signal.aborted) return;
      lifecycle.abort();
      cancelAnimationFrame(frame);
      model?.dispose();
      if (guide.open) guide.close();
      caption.textContent = '';
      dialog.close();
      stage.replaceChildren();
      if (!location.hash) document.getElementById('browse')?.focus({ preventScroll: true });
    }

    function updateMotion() {
      pause.title = paused ? 'Resume motion' : 'Pause motion';
      pause.setAttribute('aria-label', pause.title);
      pause.querySelector('path').setAttribute('d', paused ? 'M8 5v14l10-7Z' : 'M9 6v12M15 6v12');
    }

    function schedule() {
      cancelAnimationFrame(frame);
      last = undefined;
      if (document.hidden || paused) sound?.stop();
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }

    function play() {
      if (reduced.matches) return finish();
      dialog.dataset.playing = '';
      skip.focus({ preventScroll: true });
      updateMotion();
      const layers = Array.from({ length: 3 }, () => document.createElement('canvas'));
      stage.replaceChildren(...layers);
      bg = layers[0].getContext('2d');
      brain = layers[1];
      fx = layers[2].getContext('2d');
      if (!bg || !fx) return finish();
      sound = introSound(find('#introSound'), timing, signal);
      window.addEventListener('resize', resize, { signal });
      document.addEventListener('visibilitychange', schedule, { signal });
      reduced.addEventListener(
        'change',
        () => {
          if (reduced.matches) finish();
        },
        { signal },
      );
      resize();
      fetch('/brain.mesh?v=1', { signal })
        .then((response) => {
          if (!response.ok) throw Error('Brain surface unavailable');
          return response.arrayBuffer();
        })
        .then((bytes) => {
          if (signal.aborted || t >= crackAt) return;
          model = corticalSurface(brain, bytes);
          schedule();
        })
        .catch(() => {
          if (!signal.aborted) brain.hidden = true;
        });
    }

    function resize() {
      title.style.top = '';
      homeY = title.offsetTop;
      width = dialog.clientWidth;
      height = dialog.clientHeight;
      ratio = Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (width * height)));
      for (const ctx of [bg, fx]) {
        ctx.canvas.width = Math.round(width * ratio);
        ctx.canvas.height = Math.round(height * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      brain.width = bg.canvas.width;
      brain.height = bg.canvas.height;
      target = null;
      schedule();
    }

    function camera(x, y, size, yaw, tilt, charge, burst, opacity) {
      brain.style.opacity = opacity;
      if (opacity <= 0 || !model) return;
      model.draw(x * ratio, y * ratio, size * ratio, yaw, tilt, charge, burst, ratio);
    }

    function letterform(s) {
      const cue = dialogue.find(([start, end]) => t >= start && t <= end);
      const line = cue ? cue[2] : '';
      if (caption.textContent !== line) caption.textContent = line;
      caption.style.opacity = cue
        ? ease(t, cue[0], cue[0] + 0.15) * (1 - ease(t, cue[1] - 0.2, cue[1]))
        : 0;
      const portrait = width <= height;
      title.style.opacity = 1 - ease(t, 9.5, 10.65);
      title.style.top = mix(homeY, height * (portrait ? 0.21 : 0.155), s.lift) + 'px';
      const scale = 1 - (portrait ? 0.19 : 0.49) * s.lift;
      title.style.transform = 'translate(-50%,-50%) scale(' + scale + ')';
      title.style.letterSpacing = mix(-0.022, 0.057, s.lift) + 'em';
      title.style.textShadow =
        '0 0 .32em rgba(102,182,255,' + 0.48 * Math.sin(Math.PI * s.sweep) + ')';
      subtitle.style.opacity = s.subtitle;
      subtitle.style.transform = 'translateY(' + (1 - s.subtitle) * 0.65 + 'em)';
    }

    function emerge(s, x, y) {
      if (map?.width && !target) target = map.getBoundingClientRect();
      const r = target;
      if (r?.width) {
        x = mix(x, r.left + r.width / 2, s.handoff);
        y = mix(y, r.top + r.height / 2, s.handoff);
        const scale = 0.68 + 0.22 * s.burst + 0.1 * s.handoff;
        // Use the actual map pixels, including the textured orb. The intro
        // creates no events, records or links. The HTML labels fade in last.
        fx.save();
        fx.translate(x, y);
        fx.scale(scale, scale);
        fx.drawImage(map, -r.width / 2, -r.height / 2, r.width, r.height);
        fx.globalCompositeOperation = 'destination-in';
        const stretch = mix(Math.min(1.65, Math.max(1, width / height)), 1, s.handoff);
        fx.scale(stretch, 1);
        const extent = mix(
          Math.min(width * 0.78, height * 0.42),
          Math.hypot(r.width, r.height),
          s.handoff,
        );
        const radius = Math.max(1, extent * (0.18 + 0.82 * s.burst));
        const mask = fx.createRadialGradient(0, 0, 0, 0, 0, radius);
        mask.addColorStop(0.36, '#fff');
        mask.addColorStop(1, '#fff0');
        fx.fillStyle = mask;
        fx.fillRect(-radius, -radius, radius * 2, radius * 2);
        fx.restore();
      }
      if (s.handoff < 1) {
        fx.save();
        fx.globalCompositeOperation = 'lighter';
        // Fade our large foreground orb into the actual live one.
        paintOrb(
          fx,
          x,
          y,
          28 + (1 - s.handoff) * (11 + 19 * (1 - s.burst)),
          1 - s.burst,
          1 - s.handoff,
        );
        fx.restore();
      }
    }

    function draw() {
      const w = width,
        h = height,
        s = sequence(t);
      fx.clearRect(0, 0, w, h);
      bg.fillStyle = '#000';
      bg.fillRect(0, 0, w, h);
      dialog.style.opacity = s.opacity;
      const settle = ease(t, 1.16, crackAt);
      const impactAge = t - impactAt;
      // Slow push in, a short inward pull, then release on the bass hit.
      const pull = ease(impactAge, -0.46, -0.05);
      const release = ease(impactAge, 0, 0.38);
      const diameter =
        Math.min(w * 1.04, h * 0.927) *
        (0.72 + 0.28 * settle + 0.066 * s.charge - 0.17 * pull + 0.29 * release);
      const x = w / 2,
        y = h * (0.574 - 0.031 * s.burst);
      if (s.reveal > 0 && s.burst < 1) sky(bg, x, y, diameter, t, s.reveal * (1 - s.burst));
      // Settle on a three-quarter view before the first side fissures open.
      const turn = 1 - settle;
      camera(
        x,
        y,
        diameter,
        2.1 + 1.04 * turn,
        0.21 + 0.22 * turn,
        s.charge,
        s.burst,
        s.reveal * (1 - s.burst),
      );
      if (s.burst > 0) emerge(s, x, y);
      if (model && s.charge && s.burst < 0.55) beams(fx, x, y, diameter, s.charge, s.burst);
      if (impactAge > -0.68 && impactAge < 2.62) ignition(fx, x, y, diameter, impactAge, s.burst);
      if (t < 2.78) sweep(fx, w, h, s.sweep, t);
      letterform(s);
    }

    function tick(now) {
      if (signal.aborted || document.hidden) return;
      const dt = last === undefined ? 0 : (now - last) / 1000;
      if (!paused && last !== undefined && dt < 0.014) {
        frame = requestAnimationFrame(tick);
        return;
      }
      last = now;
      if (!paused) {
        t += dt;
        // A slow connection may hold the title briefly. Skip still works.
        if (!model && t > revealAt && t < crackAt) {
          wait += dt;
          t = brain.hidden || wait >= 1.8 ? impactAt - 0.68 : revealAt;
        }
      }
      if (t >= duration) return finish();
      sound?.sync(t, !paused && (!!model || t < revealAt || t >= crackAt));
      try {
        draw();
      } catch (err) {
        console.warn('Office intro unavailable', err);
        return finish();
      }
      if (!paused) frame = requestAnimationFrame(tick);
    }

    delete dialog.dataset.playing;
    dialog.style.opacity = 1;
    title.removeAttribute('style');
    subtitle.removeAttribute('style');
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    dialog.addEventListener(
      'keydown',
      (e) => {
        if (
          e.target === dialog &&
          !dialog.hasAttribute('data-playing') &&
          (e.key === 'Enter' || e.key === ' ')
        ) {
          e.preventDefault();
          start.click();
        }
      },
      { signal },
    );
    start.addEventListener('click', play, { signal, once: true });
    skip.addEventListener('click', finish, { signal });
    pause.addEventListener(
      'click',
      () => {
        paused = !paused;
        updateMotion();
        schedule();
      },
      { signal },
    );
    dialog.addEventListener(
      'cancel',
      (event) => {
        event.preventDefault();
        finish();
      },
      { signal },
    );
    window.addEventListener('hashchange', finish, { signal });
  }
  if (!location.hash && location.pathname === '/') enter();
  return enter;
}
