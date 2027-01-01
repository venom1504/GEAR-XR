import { paintOrb } from './cortex.js';
import { corticalSurface } from './cortical-surface.js';
import { sky, sweep, ignition, orbit, ease } from './radiance.js';

const mix = (a, b, u) => a + (b - a) * u;
const duration = 7.4;
const motion = () => matchMedia('(prefers-reduced-motion: reduce)');

// All layers use the same playback clock, including the transition to the
// current map. A hidden tab or paused scene never skips ahead on resume.
export function sequence(t) {
  return {
    cover: 1 - ease(t, 0, 0.51),
    sweep: ease(t, 0.24, 1.85),
    lift: ease(t, 1.54, 2.72),
    reveal: ease(t, 1.84, 2.86),
    charge: ease(t, 3.13, 4.19),
    burst: ease(t, 4.13, 5.28),
    subtitle: ease(t, 4.43, 5.23),
    handoff: ease(t, 5.93, 7.22),
    opacity: 1 - ease(t, 6.8, duration),
  };
}

export function officeEntrance(dialog, map) {
  const find = (selector) => dialog.querySelector(selector);
  const stage = find('.introStage'),
    copy = find('.introWelcome'),
    title = find('.introTitle');
  const start = find('#startOffice'),
    skip = find('#skipIntro'),
    pause = find('#introMotion');
  const brand = find('.introBrand'),
    foot = find('.introFoot');
  const word = title.firstElementChild,
    subtitle = title.lastElementChild;
  const letters = [...word.textContent].map((char) => {
    const span = document.createElement('span');
    span.textContent = char;
    return span;
  });
  word.replaceChildren(...letters);
  dialog.removeAttribute('open');

  function enter() {
    if (dialog.open) return;
    const lifecycle = new AbortController();
    const { signal } = lifecycle;
    const reduced = motion();
    let playing = false,
      paused = reduced.matches,
      frame,
      last,
      t = 0,
      age = 0;
    let model,
      width,
      height,
      ratio,
      target,
      wait = 0;
    const [back, brain, front] = Array.from({ length: 3 }, () => document.createElement('canvas'));
    const bg = back.getContext('2d'),
      fx = front.getContext('2d');
    stage.replaceChildren(back, brain, front);

    function finish() {
      if (signal.aborted) return;
      lifecycle.abort();
      cancelAnimationFrame(frame);
      model?.dispose();
      dialog.close();
      stage.replaceChildren();
      if (!location.hash) document.getElementById('browse')?.focus({ preventScroll: true });
    }

    function updateMotion() {
      pause.hidden = reduced.matches;
      pause.title = paused ? 'Resume motion' : 'Pause motion';
      pause.setAttribute('aria-label', pause.title);
      pause.querySelector('path').setAttribute('d', paused ? 'M8 5v14l10-7Z' : 'M9 6v12M15 6v12');
    }

    function schedule() {
      cancelAnimationFrame(frame);
      last = undefined;
      if (!document.hidden) frame = requestAnimationFrame(tick);
    }

    function play() {
      if (playing) return;
      if (reduced.matches) return finish();
      playing = true;
      paused = false;
      updateMotion();
      dialog.dataset.playing = '';
      skip.firstElementChild.textContent = 'Skip intro';
      skip.focus({ preventScroll: true });
      copy.inert = true;
      schedule();
    }

    function resize() {
      width = dialog.clientWidth;
      height = dialog.clientHeight;
      ratio = Math.min(devicePixelRatio, 2, Math.sqrt(3400000 / (width * height)));
      for (const ctx of [bg, fx]) {
        ctx.canvas.width = Math.round(width * ratio);
        ctx.canvas.height = Math.round(height * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      brain.width = back.width;
      brain.height = back.height;
      target = null;
      schedule();
    }

    function camera(x, y, size, yaw, tilt, charge, burst, opacity) {
      brain.style.opacity = opacity;
      if (opacity <= 0 || !model) return;
      model.draw(x * ratio, y * ratio, size * ratio, yaw, tilt, charge, burst, ratio);
    }

    function letterform(s) {
      title.style.opacity = 1 - ease(t, 5.97, 6.69);
      const portrait = width <= height;
      title.style.top = mix(50, portrait ? 21 : 18, s.lift) + '%';
      const k = (1.18 - 0.18 * ease(t, 0.22, 1.65)) * (1 - (portrait ? 0.13 : 0.43) * s.lift);
      title.style.transform = 'translate(-50%,-50%) scale(' + k + ')';
      letters.forEach((el, i) => {
        const a = ease(t, 0.28 + i * 0.102, 0.83 + i * 0.102);
        el.style.opacity = a;
        el.style.transform = 'translateX(' + (i - 3) * 0.38 * (1 - a) + 'em)';
        el.style.filter = a === 1 ? 'none' : 'blur(' + (1 - a) * 14 + 'px)';
      });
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
        portrait = w <= h;
      const s = sequence(t);
      const homeX = w * (portrait ? 0.5 : 0.706),
        homeY = h * (portrait ? 0.33 : 0.502);
      const size = portrait ? Math.min(w * 1.01, h * 0.61) : Math.min(w * 0.57, h * 0.99);
      fx.clearRect(0, 0, w, h);
      bg.clearRect(0, 0, w, h);
      bg.fillStyle = '#000';
      bg.fillRect(0, 0, w, h);
      if (s.cover > 0) {
        sky(bg, homeX, homeY, size, age, s.cover);
        if (!model) paintOrb(bg, homeX, homeY, Math.min(48, size * 0.08), 0, s.cover);
        camera(
          homeX,
          homeY,
          size * (1 + 0.14 * (1 - s.cover)),
          1.91 + 0.23 * Math.sin(age * 0.26) + t * 0.65,
          0.225 + 0.055 * Math.sin(age * 0.38),
          0,
          0,
          s.cover,
        );
        orbit(fx, homeX, homeY, size, age, s.cover);
      }
      for (const el of [copy, brand]) el.style.opacity = s.cover;
      if (!playing) return;
      dialog.style.opacity = s.opacity;
      foot.style.opacity = 1 - s.handoff;
      if (s.cover === 0) {
        const diameter = Math.min(w * 1.04, h * 0.927) * (0.75 + 0.25 * s.reveal - 0.07 * s.charge);
        const x = w / 2,
          y = h * (0.574 - 0.031 * s.burst);
        if (s.reveal > 0 && s.burst < 1) sky(bg, x, y, diameter, t, s.reveal * (1 - s.burst));
        camera(
          x,
          y,
          diameter,
          2.9 - 0.94 * ease(t, 1.6, 3.84) - 0.13 * (t - 3.84),
          0.21 + 0.19 * (1 - s.reveal),
          s.charge,
          s.burst,
          s.reveal * (1 - s.burst),
        );
        if (s.burst > 0) emerge(s, x, y);
        if (s.charge && t < 5.9) ignition(fx, x, y, diameter, t, s.charge, s.burst);
      }
      if (t < 2.45) sweep(fx, w, h, s.sweep, t);
      letterform(s);
    }

    function tick(now) {
      if (signal.aborted || document.hidden) return;
      const dt = last === undefined ? 0 : (now - last) / 1000;
      if (!paused && last !== undefined && dt < (playing ? 0.014 : 0.035)) {
        frame = requestAnimationFrame(tick);
        return;
      }
      last = now;
      if (!paused) {
        if (playing) {
          t += dt;
          // A slow model can hold the wordmark briefly, never the controls.
          // When unavailable, go from the title into the orb reveal directly.
          if (!model && t > 1.75 && t < 3.2) {
            wait += dt;
            t = brain.hidden || wait >= 1.5 ? 3.2 : 1.75;
          }
        }
        age += dt;
      }
      if (t >= duration) return finish();
      try {
        draw();
      } catch (err) {
        console.warn('Office intro unavailable', err);
        return finish();
      }
      if (!paused) frame = requestAnimationFrame(tick);
    }

    delete dialog.dataset.playing;
    dialog.style.opacity = copy.style.opacity = brand.style.opacity = foot.style.opacity = 1;
    title.style.opacity = 0;
    skip.firstElementChild.textContent = 'Open workspace';
    copy.inert = false;
    updateMotion();
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    start.addEventListener('click', play, { signal });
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
    window.addEventListener('resize', resize, { signal });
    document.addEventListener('visibilitychange', schedule, { signal });
    reduced.addEventListener(
      'change',
      () => {
        if (playing && reduced.matches) return finish();
        paused = reduced.matches;
        updateMotion();
        schedule();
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
        if (signal.aborted || t >= 3.2) return;
        model = corticalSurface(brain, bytes);
        schedule();
      })
      .catch(() => {
        if (!signal.aborted) brain.hidden = true;
      });
  }
  if (!location.hash && location.pathname === '/') enter();
  return enter;
}
