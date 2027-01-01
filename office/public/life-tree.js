// One stem per real route into the core. Records on a stem share sections
// of the same bough. The extra forks are drawing geometry, never new nodes.
const tau = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const point = (x, y, z = 0) => ({x, y, z});
const interpolate = (a, b, t) => point(mix(a.x,b.x,t), mix(a.y,b.y,t), mix(a.z,b.z,t));

function seed(id) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

// A curved, tapering piece of wood with small bends in three dimensions.
function branch(a, b, curl, random, width, tip) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const walk = [];
  const phase = tau * random();
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const p = interpolate(a,b,t);
    const wave = Math.sin(Math.PI * t);
    const bend = wave * (curl + 0.061 * Math.sin(6*t + phase) + 0.023 * Math.sin(14*t + phase));
    p.x -= dy * bend;
    p.y += dx * bend;
    p.z += wave * Math.sin(phase + t * 4) * Math.hypot(dx,dy) * 0.15;
    p.r = mix(width, tip, t);
    walk.push(p);
  }
  return walk;
}

export function growTree(graph) {
  const stems = new Map();
  for (const edge of graph.routes.values()) stems.set(edge.a, {edge, leaves:[]});
  const primary = new Set();
  for (const e of graph.links) {
    if (stems.has(e.a) || !stems.has(e.b) || primary.has(e.a)) continue;
    primary.add(e.a);
    stems.get(e.b).leaves.push(e);
  }
  const pieces = [], paths = new Map(), sites = new Map();
  const root = point(0, 0);
  const bunches = [];
  const arms = [...stems.values()].sort((a,b) => a.edge.a.id.localeCompare(b.edge.a.id));
  for (const {edge, leaves} of arms) {
    const random = seed(edge.id);
    const side = random() * tau;
    const thickness = 0.017 + 0.011 * random();
    const knot = point(Math.cos(side) * thickness, 0.215 + 0.128 * random(), Math.sin(side) * thickness);
    const stem = branch(root, knot, Math.sin(side) * 0.038, random, 4.2, 2.5);
    // The stems meet at the same point, widening into a luminous foot.
    for (let j = 0; j < stem.length; j++) {
      stem[j].r += 10 * Math.pow(1 - j/12, 3);
    }
    if (!leaves.length) {
      bunches.push({edge, knot, leaves, stem, index:0});
      continue;
    }
    sites.set(edge.a, stem.at(-1));
    pieces.push(stem);
    paths.set(edge, stem);
    // Keep each fan of twigs small, even when thousands of files are visible.
    const count = Math.ceil(leaves.length / 23);
    for (let i=0; i<count; i++) {
      bunches.push({edge, knot, index:i, leaves:leaves.slice(i*23, (i+1)*23), stem});
    }
  }

  function split(start, direction, length, items, path, random, width) {
    const end = point(start.x + Math.sin(direction)*length,
      start.y + Math.cos(direction)*length, start.z + length*(random()-0.5)*1.25);
    const piece = branch(start, end, (random()-0.5)*0.36, random, width,
      items.length === 1 ? 0.15 : width * 0.64);
    pieces.push(piece);
    const next = path.concat(piece.slice(1));
    if (items.length === 1) {
      sites.set(items[0].a, piece.at(-1));
      paths.set(items[0], next);
      return;
    }
    const cut = Math.max(1, Math.min(items.length-1, Math.round(items.length*(0.31+random()*0.38))));
    const angle = 0.38 + random() * 0.64;
    const bias = random() * 0.58 + 0.2;
    split(end, direction - angle*bias, length*(0.58+0.25*random()),
      items.slice(0,cut), next, random, width * 0.76);
    split(end, direction + angle*(1-bias), length*(0.56+0.25*random()),
      items.slice(cut), next, random, width * 0.73);
  }

  // Distribute high-volume topics across the canopy.
  bunches.forEach(b => b.order = seed(b.edge.id + '/fan/' + b.index)());
  bunches.sort((a,b) => a.order - b.order);
  for (const [i, {edge, knot, stem, leaves, index}] of bunches.entries()) {
    const random = seed(edge.id + '/' + index);
    const angle = ((i + 0.5 + 0.7*(random()-0.5)) / bunches.length - 0.5) * 4.35;
    const azimuth = tau * random();
    const reach = 0.57 + random()*0.44;
    const side = Math.sin(angle);
    const spread = reach * (0.68 + 0.32 * Math.abs(Math.cos(azimuth)));
    const x = side * spread;
    const y = 0.585 + Math.cos(angle) * reach * 0.395;
    const z = 0.58 * Math.sin(azimuth) * (0.3 + Math.abs(side)*0.7);
    // Begin vertically, turn out from the trunk, then fork toward the sky.
    const shoulder = point(x * 0.22, 0.38 + (y - 0.48) * 0.32 + 0.08 * random(), z * 0.18);
    const bare = !leaves.length;
    const elbow = point(x * (bare ? 0.69 : 0.51), mix(shoulder.y,y,bare ? 0.64 : 0.43), z * 0.62);
    const first = branch(knot, shoulder, Math.sign(x)*0.24, random, 3.8, 2.6);
    const second = branch(shoulder, elbow, (random()-0.55)*0.33, random, 2.6, 1.7);
    pieces.push(first,second);
    const arm = first.concat(second.slice(1));
    if (bare) {
      const end = point(x,y,z);
      const last = branch(elbow, end, (random()-0.5)*0.38, random, 1.8, 0.16);
      pieces.push(stem,last);
      paths.set(edge, stem.concat(arm.slice(1),last.slice(1)));
      sites.set(edge.a,last.at(-1));
    } else {
      const length = Math.hypot(x-elbow.x,y-elbow.y) / (leaves.length === 1 ? 1 : 2.45);
      // Keep a bot on its own limb after the first run. Its reports grow
      // from the elbow, so firing the bot still traverses the whole branch.
      const singleFan = !edge.a.hub && stems.get(edge.a).leaves.length <= 23;
      if (singleFan) {
        sites.set(edge.a,arm.at(-1));
        paths.set(edge,stem.concat(arm.slice(1)));
      }
      split(elbow,Math.atan2(x-elbow.x,y-elbow.y),length,leaves,
        singleFan ? [arm.at(-1)] : arm,random,1.8);
    }
  }
  // Size once at rest. Updating a label or rotating shouldn't change the fit.
  let top = 1, span = 1;
  for (const piece of pieces) for (const p of piece) {
    top = Math.max(top, p.y);
    span = Math.max(span, Math.abs(p.x) / (1-p.z*0.13));
  }
  return {pieces, paths, sites, top, span};
}

// Balance the labels across the crown, then keep each side in branch order.
// Only labels move to avoid collisions. The original anchors remain available
// to picking, signal playback and the hover inspector.
export function branchLabels(entries, w, h, bottom = 0) {
  if (!entries.length || w < 670) return [];
  const margin = 12, room = h - bottom - margin*2;
  const step = Math.min(32, Math.floor(room / Math.ceil(entries.length/2)));
  if (step < 19 || entries.some(e => e.width > w/2 - 100)) return [];
  const capacity = Math.floor(room/step);
  const ordered = entries.slice().sort((a,b) => a.node.xp - b.node.xp);
  const center = ordered.filter(e => e.node.xp < w/2).length;
  const cut = Math.max(ordered.length-capacity, Math.min(capacity,center));
  const result = [];
  for (const east of [false,true]) {
    const side = east ? ordered.slice(cut) : ordered.slice(0,cut);
    side.sort((a,b) => a.node.yp - b.node.yp);
    let top = margin;
    for (const [i,entry] of side.entries()) {
      const {node,width} = entry;
      const max = h - bottom - margin - (side.length-i)*step;
      const y = Math.max(top,Math.min(max, node.yp-step/2)) + step/2;
      top = y + step/2;
      // Bend the label boundary around the crown. A clear centre keeps the
      // trunk, its button and the incoming pulse visible at every zoom.
      const arc = Math.min(1,Math.abs(y/h-0.36)*2.7);
      const reach = Math.abs(node.xp-w/2) + 32;
      const offset = Math.min(w/2-width-margin,
        Math.max(w*0.145,Math.min(w*0.345,Math.max(reach,w*(0.305-0.15*arc)))));
      const x = w/2 + (east ? 1 : -1)*offset;
      result.push({...entry,east,x,y,step});
    }
  }
  return result;
}

// Reuse every bend of the painted wood for picking and activity. Secondary
// relationships are drawn on selection to keep the silhouette readable.
export function projectTree(tree, graph, w, h, yaw, tilt, zoom) {
  const horizon = h * 0.715;
  const margin = Math.min(0.2*h, w < 900 ? 53 : 32);
  const size = Math.min((horizon-margin)/tree.top, h * 0.6, w * 0.78);
  const height = size * zoom;
  const width = Math.min(w * 0.43/tree.span, h * 0.54) * zoom;
  // Magnify about the crown so the leaves stay within reach when zooming in.
  const base = horizon + Math.max(0, zoom - 1) * size * 0.61;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const pitch = Math.max(-0.72, Math.min(0.72, tilt));
  function project(p) {
    const z = p.z*cos - p.x*sin;
    const y = p.y - 0.52;
    p.depth = y*Math.sin(pitch) + z*Math.cos(pitch);
    p.xp = w/2 + (p.x*cos + p.z*sin)*width / (1-p.depth*0.13);
    p.yp = base - (p.y*Math.cos(pitch) - z*Math.sin(pitch)) * height;
  }
  for (const piece of tree.pieces) for (const p of piece) project(p);
  graph.core.xp = w/2;
  graph.core.yp = base;
  for (const n of graph.nodes.values()) {
    if (n.core) continue;
    const p = tree.sites.get(n);
    n.xp = p?.xp ?? w/2;
    n.yp = p?.yp ?? base;
    n.depth = p?.depth ?? 0;
  }
  const visible = [];
  for (const e of graph.links) {
    const path = tree.paths.get(e);
    if (path) visible.push(e);
    e.left = e.top = Infinity;
    e.right = e.bottom = -Infinity;
    const steps = path ? path.length - 1 : 12;
    if (e.points?.length !== 2*(steps+1)) e.points = new Float32Array(2*(steps+1));
    for (let i=0; i<=steps; i++) {
      const t = i/steps;
      const p = path?.[steps-i];
      const x = p?.xp ?? mix(e.a.xp,e.b.xp,t);
      const y = p?.yp ?? mix(e.a.yp,e.b.yp,t);
      e.points[i*2] = x;
      e.points[i*2+1] = y;
      e.left = Math.min(e.left,x);
      e.right = Math.max(e.right,x);
      e.top = Math.min(e.top,y);
      e.bottom = Math.max(e.bottom,y);
    }
  }
  return {visible, base, height, width, horizon};
}

// Draw a taper as one continuous outline instead of stroking each segment.
function ribbon(c, points, unit) {
  c.beginPath();
  for (const sign of [1,-1]) {
    for (let i=sign>0?0:points.length-1; points[i]; i+=sign) {
      const p = points[i], a = points[i-1] || p, b = points[i+1] || p;
      const dx = b.xp-a.xp, dy = b.yp-a.yp;
      const r = sign * p.r * unit / (Math.hypot(dx,dy) || 1);
      c.lineTo(p.xp - dy*r, p.yp + dx*r);
    }
  }
  c.closePath();
  c.fill();
}

function aura(c, x, y, rx, ry, color) {
  c.save();
  c.translate(x,y);
  c.scale(rx,ry);
  const g = c.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0,color);
  g.addColorStop(1,'#087fec00');
  c.fillStyle = g;
  c.fillRect(-1,-1,2,2);
  c.restore();
}

// The luminous wood and its bloom are static between layout changes.
// Hover and live pulses use the interactive canvas on top of this texture.
export function paintTree(surface, tree, view, w, h, dpr) {
  surface.width = Math.round(w*dpr);
  surface.height = Math.round(h*dpr);
  const c = surface.getContext('2d');
  const {height,base,width} = view;
  const unit = Math.max(0.48,height/425);
  c.scale(dpr,dpr);
  const x = w/2;
  if (!tree.sites.size) return;
  c.globalCompositeOperation = 'lighter';
  aura(c,x,base-height*0.56,width*1.12,height*0.78,'#3398eec5');
  aura(c,x,base-height*0.15,width*0.38,height*0.28,'#41dbff72');
  aura(c,x,base,width*0.35,height*0.057,'#78faffbb');
  const wood = tree.wood ??= document.createElement('canvas');
  wood.width = surface.width;
  wood.height = surface.height;
  const ink = wood.getContext('2d');
  ink.scale(dpr,dpr);
  ink.fillStyle = '#8fddff';
  for (const p of tree.pieces) {
    ink.globalAlpha = Math.min(1,0.78+p[6].depth*0.5);
    ribbon(ink,p,unit);
  }
  ink.globalAlpha = 1;
  ink.fillStyle = '#f1ffff';
  for (const p of tree.pieces) {
    if (p[6].depth > -0.15) ribbon(ink,p,unit*0.64);
  }
  for (const n of tree.sites.values()) {
    const r = Math.max(0.85,1.55*unit) * (1+0.48*n.depth);
    ink.beginPath();
    ink.arc(n.xp,n.yp,r,0,tau);
    ink.fill();
  }
  // Downsample before blurring to keep the halo affordable on high-DPI screens.
  const soft = tree.soft ??= document.createElement('canvas');
  soft.width = Math.max(1,Math.round(w/3));
  soft.height = Math.max(1,Math.round(h/3));
  soft.getContext('2d').drawImage(wood,0,0,soft.width,soft.height);
  const bloom = tree.bloom ??= document.createElement('canvas');
  bloom.width = soft.width;
  bloom.height = soft.height;
  const glow = bloom.getContext('2d');
  for (const [radius,alpha] of [[7,0.76],[1.55,0.67]]) {
    glow.clearRect(0,0,bloom.width,bloom.height);
    glow.filter = 'blur('+radius*unit+'px)';
    glow.drawImage(soft,0,0);
    c.globalAlpha = alpha;
    c.drawImage(bloom,0,0,w,h);
  }
  c.globalAlpha = 1;
  c.drawImage(wood,0,0,w,h);
  aura(c,x,base-0.12*height,0.082*width,0.24*height,'#caffffff');
  aura(c,x,base,0.18*width,0.019*height,'#e0fcffff');
  // A soft reflection down the ridge.
  aura(c,x,base+height*0.03,0.043*width,height*0.15,'#a5eaff61');
}
