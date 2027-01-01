// BigBrain surface adapted from the GEAR-XR viewer. See model-credits.txt.
// Positions, normals, sky visibility and precentral mask are packed by build-intro-model.mjs.
import { fissures } from './radiance.js';

// GEAR-XR's human atlas material and lighting, shared with the canvas fallback.
export const atlas = Object.freeze({
  cortex: '#a4b6c0',
  selected: '#85cebd',
  emission: '#1c5349',
  sky: '#c6eeff',
  ground: '#30413a',
  rim: '#67c6ce',
});
function rgb(hex) {
  const channels = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  return `(vec3(${channels.join(',')})/255.)`;
}

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 region;
uniform vec4 rotation;
uniform vec4 projection;
uniform float burst, pixel;
uniform bool sparks;
out vec3 n, p;
out vec2 info;
out float seed;
vec3 rotate(vec3 q) {
  vec2 xz = mat2(rotation.x,-rotation.y,rotation.y,rotation.x)*q.xz;
  vec2 yz = mat2(rotation.z,rotation.w,-rotation.w,rotation.z)*vec2(q.y,xz.y);
  return vec3(xz.x,yz);
}
void main() {
  n = rotate(normal);
  p = rotate(position);
  info = region;
  seed = fract(sin(float(gl_VertexID)*0.32)*1423.514);
  vec3 v = p;
  if (sparks) {
    // Each particle starts on a real vertex, then flies away from the ignition.
    float speed = 0.32 + seed * seed * 4.7;
    v += normalize(p + 0.0001) * burst * speed;
    gl_PointSize = pixel * (1.0 + 3.0 * pow(seed, 6.0));
  }
  float w = max(.18,1.-v.z*.12);
  gl_Position = vec4(v.xy * projection.xy + projection.zw*w, -v.z * 0.12, w);
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 n, p;
in vec2 info;
in float seed;
uniform bool sparks;
uniform float charge, burst;
uniform sampler2D fractures;
out vec4 color;
void main() {
  if (sparks) {
    float light = max(0.,1.0-length(gl_PointCoord-.5)*2.0);
    float intensity = light * (0.25+seed) * (1.0-smoothstep(.05,1.,burst));
    vec3 embers = mix(vec3(.04,.41,1.), vec3(1.,.36,.08), smoothstep(.05,.45,burst));
    color = vec4(mix(embers,vec3(.75,1.,1.),seed) * intensity,intensity);
    return;
  }
  // Keep the soft gray-blue surface and mint selection under the intro lights.
  float selected = smoothstep(.2,.8,info.y);
  vec3 base = mix(${rgb(atlas.cortex)}, ${rgb(atlas.selected)}, selected);
  vec3 sky = ${rgb(atlas.sky)};
  vec3 ground = ${rgb(atlas.ground)};
  vec3 teal = ${rgb(atlas.rim)};
  vec3 N = normalize(n);
  float key = max(dot(N,normalize(vec3(3.,5.,4.))),0.);
  float back = max(dot(N,normalize(vec3(-3.,2.,-3.))),0.);
  float rim = pow(1.0-clamp(N.z,0.,1.),3.);
  float ao = smoothstep(.0,.95,info.x);
  vec3 diffuse = base * (.36 + .56*key + .37*mix(ground,sky,.5+.5*N.y));
  vec3 lit = diffuse + teal*(back*.48+rim*.24) + .06*pow(key,8.);
  lit += selected * .18 * ${rgb(atlas.emission)};
  lit *= .32 + .68 * ao;
  lit *= .89 + .11 * smoothstep(-.7,.24,p.y);
  // Project the fractures through the lobes. Only visible surface fragments
  // emit light, and the wavefront travels inwards from the outer edges.
  if (charge>0.) {
    vec2 uv = vec2(.45,-.45)*p.xy/(1.-.12*p.z);
    float edge = abs(uv.x) + abs(uv.y)*.24 + .017*N.y;
    float wave = smoothstep(.356,.45,edge+.51*charge) * smoothstep(0.,.06,charge);
    vec3 f = texture(fractures,.5+uv+.0023*N.xy).rgb;
    // The material stays in atlas colors until the electrical discharge.
    // Light starts on the silhouette, then reaches the deep folds.
    float live = smoothstep(0.,.38,charge);
    float collapse = smoothstep(.94,1.,charge);
    vec3 blue = vec3(.045,.44,1.);
    vec3 cold = lit * vec3(.14,.48,.92) + blue*(.23*rim+.055*ao);
    lit = mix(lit,cold,live) * (1.-.6*collapse);
    float arc = .5+.5*cos(24.*length(uv)-charge*16.);
    float glow = (1.85+.8*arc)*f.r + .26*charge*(1.-ao);
    lit += wave * (1.-.36*collapse) *
      (blue*glow + vec3(.88,.97,1.)*(1.4*f.g+f.b));
  }
  float fade = 1.-smoothstep(0.,.19,burst);
  color = vec4(lit,fade);
}`;

export function unpackSurface(bytes) {
  const count = new DataView(bytes).getUint32(0, true);
  const start = 4 + count * 12;
  if (!count || count > 65535 || bytes.byteLength <= start || (bytes.byteLength - start) % 6)
    throw new Error('Invalid cortex data');
  return {
    count,
    vertices: new Uint8Array(bytes, 4, count * 12),
    indices: new Uint16Array(bytes, start),
  };
}

export function corticalSurface(canvas, bytes) {
  const mesh = unpackSurface(bytes);
  const cracks = fissures();
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: true,
  });
  if (!gl) return pointSurface(canvas, mesh, cracks);
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cracks);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const uniforms = {};
  for (const key of ['rotation', 'projection', 'pixel', 'charge', 'burst', 'sparks'])
    uniforms[key] = gl.getUniformLocation(program, key);
  const buffer = (target, data) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    return b;
  };
  const verts = buffer(gl.ARRAY_BUFFER, mesh.vertices);
  const faces = buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
  for (const [i, size, type, offset] of [
    [0, 3, gl.SHORT, 0],
    [1, 3, gl.BYTE, 6],
    [2, 2, gl.UNSIGNED_BYTE, 9],
  ]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, true, 12, offset);
  }
  return {
    draw(x, y, size, yaw, tilt, charge, burst, dpr) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(uniforms.rotation, Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt));
      gl.uniform4f(
        uniforms.projection,
        (0.9 * size) / canvas.width,
        (0.9 * size) / canvas.height,
        (2 * x) / canvas.width - 1,
        1 - (2 * y) / canvas.height,
      );
      gl.uniform1f(uniforms.charge, charge);
      gl.uniform1f(uniforms.burst, burst);
      gl.uniform1f(uniforms.pixel, dpr);
      if (burst < 0.19) {
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.BLEND);
        gl.uniform1i(uniforms.sparks, 0);
        gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
      }
      if (burst > 0) {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1i(uniforms.sparks, 1);
        gl.drawArrays(gl.POINTS, 0, mesh.count);
      }
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(verts);
      gl.deleteBuffer(faces);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

// Same geometry on browsers without WebGL, shaded as a point cloud.
function pointSurface(canvas, mesh, cracks) {
  const ctx = canvas.getContext('2d');
  const mask = document.createElement('canvas');
  mask.width = mask.height = cracks.width;
  const layer = mask.getContext('2d');
  const data = new DataView(mesh.vertices.buffer, mesh.vertices.byteOffset);
  return {
    draw(cx, cy, size, yaw, tilt, charge, burst) {
      const c = Math.cos(yaw),
        s = Math.sin(yaw),
        ct = Math.cos(tilt),
        st = Math.sin(tilt);
      const w = canvas.width,
        h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const charged = charge > 0.16;
      let previous;
      const radius = size / 310;
      for (let i = 0; i < mesh.count; i++) {
        const j = i * 12;
        const color = charged ? '#357dff' : data.getUint8(j + 10) ? atlas.selected : atlas.cortex;
        if (previous !== color) {
          ctx.fillStyle = color;
          previous = color;
        }
        const x = data.getInt16(j, true) / 32767,
          y = data.getInt16(j + 2, true) / 32767,
          z = data.getInt16(j + 4, true) / 32767;
        const depth = z * c - x * s;
        const k = (size * 0.45 * (1 + (burst * (i % 13)) / 4)) / (1 - 0.12 * (depth * ct + y * st));
        ctx.globalAlpha = (0.09 + (0.59 * data.getUint8(j + 9)) / 255) * (1 - burst);
        ctx.fillRect(cx + k * (x * c + z * s), cy - k * (y * ct - depth * st), radius, radius);
      }
      if (charge > 0 && burst < 0.25) {
        layer.globalCompositeOperation = 'copy';
        layer.drawImage(
          canvas,
          cx - size / 2,
          cy - size / 2,
          size,
          size,
          0,
          0,
          mask.width,
          mask.height,
        );
        layer.globalCompositeOperation = 'source-in';
        layer.drawImage(cracks, 0, 0);
        ctx.globalAlpha = 1 - burst * 4;
        const reach = Math.min(0.5, charge * 0.55 + 0.09);
        for (const start of [0, 1 - reach]) {
          ctx.drawImage(
            mask,
            start * mask.width,
            0,
            reach * mask.width,
            mask.height,
            cx + (start - 0.5) * size,
            cy - size / 2,
            reach * size,
            size,
          );
        }
      }
    },
    dispose() {},
  };
}
