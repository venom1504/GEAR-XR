import { paintOrb } from './cortex.js';
import { corticalSurface } from './cortical-surface.js';
import { sky, sweep, ignition, beams, ease } from './radiance.js';
import { introSound } from './intro-sound.js';
import { prepareFormation, assemble, captureDuration } from './formation.js';

const mix = (a, b, u) => a + (b - a) * u;
const gatherAt = 9.25;
const capturedAt = gatherAt + captureDuration;
export const timing = Object.freeze({ duration: capturedAt + 2.95, crackAt: 3.55, impactAt: 6.85, gatherAt, capturedAt });
const { duration, crackAt, impactAt } = timing;
const revealAt = 1.25;
const motion = () => matchMedia('(prefers-reduced-motion: reduce)');

// All layers use the same playback clock, including the transition to the
// current map. A hidden tab or paused scene never skips ahead on resume.
export function sequence(t) {
  const end = t - capturedAt;
  return {
    sweep: ease(t, 0, 2.05),
    lift: ease(t, 0.31, 2.12),
    reveal: ease(t, revealAt, 2.86),
    charge: ease(t, crackAt, impactAt),
    burst: ease(t, impactAt, 8.28),
    title: 1 - ease(t, 6.46, 7.32) + ease(end, 0, 0.8) - ease(end, 1.58, 2.48),
    subtitle: ease(end, 0.18, 0.92),
    handoff: ease(end, -4.1, 0.18),
    live: ease(end, 0.96, 1.78),
    opacity: 1 - ease(end, 1.78, 2.95),
  };
}

export function officeEntrance(dialog, network) {
  const find = (selector) => dialog.querySelector(selector);
  const guide = document.getElementById('officeGuide');
  const tabs = [...guide.querySelectorAll('[role="tab"]')];
  function selectTab(tab) {
    for (const button of tabs) {
      button.setAttribute('aria-selected', String(button === tab));
      button.tabIndex = button === tab ? 0 : -1;
      document.getElementById(button.getAttribute('aria-controls')).hidden = button !== tab;
    }
    if (!guide.open) guide.showModal();
    tab.focus({ preventScroll: true });
    guide.scrollTop = 0;
  }
  find('#howOffice').onclick = () => selectTab(tabs[0]);
  find('#aboutOffice').onclick = () => selectTab(tabs[1]);
  for (const tab of tabs) tab.onclick = () => selectTab(tab);
  guide.querySelector('[role="tablist"]').addEventListener('keydown', (event) => {
    const i = tabs.indexOf(event.target);
    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[(next + tabs.length) % tabs.length]);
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
      const portrait = width <= height;
      title.style.opacity = s.title;
      const finalTitle = t >= gatherAt;
      const baseline = finalTitle ? (portrait ? 0.14 : 0.11) : (portrait ? 0.21 : 0.155);
      title.style.top = mix(homeY, height * baseline, s.lift) + 'px';
      const scale = 1 - (portrait ? 0.19 : 0.49) * s.lift;
      title.style.transform = 'translate(-50%,-50%) scale(' + scale + ')';
      title.style.letterSpacing = mix(-0.022, 0.057, s.lift) + 'em';
      title.style.textShadow =
        '0 0 .32em rgba(102,182,255,' + 0.48 * Math.sin(Math.PI * s.sweep) + ')';
      subtitle.style.opacity = s.subtitle;
      subtitle.style.transform = 'translateY(' + (1 - s.subtitle) * 0.65 + 'em)';
      // Give the final title clear space while the web grows behind it.
      if (finalTitle && s.title) {
        const shade = fx.createLinearGradient(0, 0, 0, height * 0.36);
        shade.addColorStop(0, '#000');
        shade.addColorStop(0.5, '#000e');
        shade.addColorStop(1, '#0000');
        fx.save();
        fx.globalAlpha = s.title;
        fx.fillStyle = shade;
        fx.fillRect(0, 0, width, height * 0.36);
        fx.restore();
      }
    }

    function emerge(s, x, y) {
      const age = t - gatherAt;
      // Hold on a lone orb for a beat. Snapshot only what is already on the
      // map and retry an empty view if the first records arrive late.
      if (age >= 0 && !target?.records.length) {
        target = prepareFormation(network.introLayout());
        sound?.attach(target.records);
      }
      const rect = target?.bounds;
      const size = Math.min(width, height);
      const hero = Math.min(84, size * 0.114);
      const shrink = 0.45 * ease(age, 0, 2.45) + 0.55 * s.handoff;
      const radius = mix(hero * (1.37 - 0.37 * s.burst), target?.radius ?? 28, shrink);
      y = mix(y, height / 2, s.burst);
      if (rect?.width) {
        x = mix(x, rect.left + rect.width / 2, s.handoff);
        y = mix(y, rect.top + rect.height / 2, s.handoff);
      }
      fx.save();
      fx.translate(x, y);
      fx.globalCompositeOperation = 'lighter';
      let glow = 0;
      if (target?.records.length && s.live < 1) {
        glow = assemble(fx, target, age, Math.min(x, width - x), Math.min(y, height - y), s.handoff, 1 - s.live);
      }
      if (s.live && rect?.width) {
        // Match the canvas at native scale before revealing the interactive labels.
        fx.globalAlpha = s.live;
        fx.drawImage(target.canvas, -rect.width / 2, -rect.height / 2, rect.width, rect.height);
      }
      if (s.live < 1) {
        paintOrb(fx, 0, 0, radius * (1 + 0.13 * glow), 1 - s.burst + glow, 1 - s.live);
      }
      fx.restore();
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
      if (impactAge > -0.68 && impactAge < 1.55) ignition(fx, x, y, diameter, impactAge, s.burst);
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
