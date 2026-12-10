'use strict';
/**
 * Procedural quadruped rig (V2 WS5.1/5.2, owner B6).
 *   buildQuadruped(THREE, spec, opts) → { group, mesh, shells, bones, anim(dt, t, drive), setShells(n), seat, dispose() }
 * One SkinnedMesh per animal built from lofted parts (torso, neck, head with hinged jaw, ears, four legs, tail, mane/hair)
 * on a procedural skeleton (~26 bones), skin weights by distance to bone segments. Fur: a second SkinnedMesh sharing
 * the skeleton holds N stacked shells (strand-hashed alpha-test, combed, gravity, AO at the roots); the shell count is a
 * draw range so LOD is free. Breed coat patterns are evaluated in the fragment shader from rest-pose coordinates.
 * Rigid children: eyes (wet cornea, iris, slit/round pupil, tapetum eyeshine at night), eyelids (blink), nose, tongue,
 * hooves, horns/antlers, saddle & bridle. drive = { gait state, speed, pose weights, look target, jaw, tail wag, … }.
 */
const G = require('./gait.js');

const _v = { a: null };
function V(T, x, y, z) { return new T.Vector3(x, y, z); }

/* ------------------------------------------------------------------------------------------------ geometry builder */
class Builder {
  constructor(T) { this.T = T; this.pos = []; this.nrm = []; this.uv = []; this.loc = []; this.part = []; this.fur = []; this.sk = []; this.sw = []; this.idx = []; this.segs = null; }
  /** loft rings: secs [{c:Vector3, rx, ry, belly?, fur?, loc?}] along a path; up: reference up vector. */
  loft(secs, o) {
    const T = this.T; const N = o.radial || 14; const base = this.pos.length / 3; const up0 = o.up || V(T, 0, 1, 0);
    const pos = [], nrm = [];
    let along = 0;
    const tangents = secs.map((s, i) => { const a = secs[Math.max(0, i - 1)].c, b = secs[Math.min(secs.length - 1, i + 1)].c; return b.clone().sub(a).normalize(); });
    const rings = [];
    for (let i = 0; i < secs.length; i++) {
      const s = secs[i]; const t = tangents[i];
      let up = (s.up || up0).clone(); if (Math.abs(up.dot(t)) > 0.95) up = V(T, 0, 0, t.y > 0 ? -1 : 1);
      const side = new T.Vector3().crossVectors(up, t).normalize(); const n = new T.Vector3().crossVectors(t, side).normalize();
      if (i > 0) along += s.c.distanceTo(secs[i - 1].c);
      const ring = [];
      const circ = Math.PI * (s.rx + s.ry);
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2; const ca = Math.cos(a), sa = Math.sin(a);
        const yy = sa < 0 ? sa * (s.belly || 1) : sa * (s.top || 1);
        const p = s.c.clone().addScaledVector(side, s.rx * ca * (s.xs ? 1 + s.xs * sa : 1)).addScaledVector(n, s.ry * yy + (s.dy || 0));
        ring.push(this.pos.length / 3);
        this.pos.push(p.x, p.y, p.z); this.uv.push((k / N) * circ, along);
        const L = o.loc ? o.loc(i / (secs.length - 1), ca, yy, s, p) : [ca, yy, i / (secs.length - 1)];
        this.loc.push(L[0], L[1], L[2]); this.part.push(s.part != null ? s.part : o.part); this.fur.push(s.fur != null ? s.fur : (o.fur != null ? o.fur : 1));
        this._skin(p, s.bones || o.bones, s.boneW);
      }
      rings.push(ring);
    }
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < N; k++) {
      const a = rings[i][k], b = rings[i][(k + 1) % N], c = rings[i + 1][k], d = rings[i + 1][(k + 1) % N];
      this.idx.push(a, b, c, b, d, c);
    }
    // caps
    const cap = (ring, s, flip) => {
      const c = s.c; const ci = this.pos.length / 3; this.pos.push(c.x, c.y, c.z); this.uv.push(0, flip ? along : 0);
      const L0 = this.loc.slice(ring[0] * 3, ring[0] * 3 + 3); this.loc.push(0, 0, L0[2]); this.part.push(s.part != null ? s.part : o.part); this.fur.push(o.capFur != null ? o.capFur : (s.fur != null ? s.fur : 1));
      this._skin(c, s.bones || o.bones, s.boneW);
      for (let k = 0; k < N; k++) { const a = ring[k], b = ring[(k + 1) % N]; if (flip) this.idx.push(ci, b, a); else this.idx.push(ci, a, b); }
    };
    if (o.capStart !== false) cap(rings[0], secs[0], false);
    if (o.capEnd !== false) cap(rings[rings.length - 1], secs[secs.length - 1], true);
    return { start: base, end: this.pos.length / 3 };
  }
  _skin(p, bones, fixed) {
    if (fixed) { const ids = Object.keys(fixed).map(Number); const w = ids.map((k) => fixed[k]); while (ids.length < 4) { ids.push(0); w.push(0); } this.sk.push(...ids.slice(0, 4)); this.sw.push(...w.slice(0, 4)); return; }
    const cand = [];
    for (const bi of bones) {
      const sg = this.segs[bi]; const ab = sg.b.clone().sub(sg.a); const l2 = Math.max(1e-8, ab.lengthSq());
      const t = Math.max(0, Math.min(1, p.clone().sub(sg.a).dot(ab) / l2)); const q = sg.a.clone().addScaledVector(ab, t);
      const d = p.distanceTo(q) + (t <= 0 || t >= 1 ? 0.0 : 0); cand.push([bi, 1 / (Math.pow(d + sg.r * 0.15, 4) + 1e-9)]);
    }
    cand.sort((x, y) => y[1] - x[1]); const top = cand.slice(0, 3); const s = top.reduce((a, c) => a + c[1], 0);
    const ids = top.map((c) => c[0]), w = top.map((c) => c[1] / s); while (ids.length < 4) { ids.push(0); w.push(0); }
    this.sk.push(...ids); this.sw.push(...w);
  }
  geometry(shells) {
    const T = this.T; const g = new T.BufferGeometry(); const nV = this.pos.length / 3;
    const S = shells || 0; const reps = S ? S : 1;
    const cat = (arr, k) => { if (!S) return new Float32Array(arr); const out = new Float32Array(arr.length * reps); for (let r = 0; r < reps; r++) out.set(arr, r * arr.length); return out; };
    g.setAttribute('position', new T.BufferAttribute(cat(this.pos), 3));
    g.setAttribute('uv', new T.BufferAttribute(cat(this.uv), 2));
    g.setAttribute('aLoc', new T.BufferAttribute(cat(this.loc), 3));
    g.setAttribute('aPart', new T.BufferAttribute(cat(this.part), 1));
    g.setAttribute('aFur', new T.BufferAttribute(cat(this.fur), 1));
    const ski = new Uint16Array(this.sk.length * reps); for (let r = 0; r < reps; r++) ski.set(this.sk, r * this.sk.length);
    g.setAttribute('skinIndex', new T.BufferAttribute(ski, 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(cat(this.sw), 4));
    const idx = new (nV * reps > 65535 ? Uint32Array : Uint16Array)(this.idx.length * reps);
    for (let r = 0; r < reps; r++) for (let i = 0; i < this.idx.length; i++) idx[r * this.idx.length + i] = this.idx[i] + r * nV;
    g.setIndex(new T.BufferAttribute(idx, 1));
    // rest normals from the single-copy topology, then replicated
    const tmp = new T.BufferGeometry(); tmp.setAttribute('position', new T.BufferAttribute(new Float32Array(this.pos), 3)); tmp.setIndex(this.idx); tmp.computeVertexNormals();
    const nn = tmp.getAttribute('normal').array; g.setAttribute('normal', new T.BufferAttribute(cat(Array.from(nn)), 3)); tmp.dispose();
    if (S) { const sh = new Float32Array(nV * reps); for (let r = 0; r < reps; r++) sh.fill((r + 1) / reps, r * nV, (r + 1) * nV); g.setAttribute('aShell', new T.BufferAttribute(sh, 1)); }
    g.computeBoundingSphere(); g.boundingSphere.radius *= 1.6;
    return g;
  }
}

/* ------------------------------------------------------------------------------------------------ fur material */
const COAT_GLSL = /* glsl */`
varying vec3 vLoc; varying float vPart; varying vec3 vRestN; varying vec3 vRest; varying vec2 vFuv; varying float vShell; varying float vFurM;
uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uHair; uniform vec4 uPat0; uniform vec4 uPat1; uniform vec4 uPat2; uniform vec4 uPat3; uniform vec4 uPat4;
uniform float uDensity; uniform float uWetF; uniform float uSeed;
float fh21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float fvn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(fh21(i),fh21(i+vec2(1,0)),f.x), mix(fh21(i+vec2(0,1)),fh21(i+vec2(1,1)),f.x), f.y); }
float ffbm(vec2 p){ return fvn(p)*.5+fvn(p*2.13)*.3+fvn(p*4.37)*.2; }
float fcell(vec2 p){ vec2 i=floor(p), f=fract(p); float d=1.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(float(x),float(y)); vec2 r=o+vec2(fh21(i+o+uSeed),fh21(i+o+7.7+uSeed))*.7+.15-f; d=min(d,dot(r,r)); } return sqrt(d); }
vec3 coatColor(){
  int part = int(vPart + .5);
  vec3 c = uC0; vec3 P = vRest; vec3 L = vLoc; vec3 N = normalize(vRestN);
  float nz = ffbm(P.zy*5. + uSeed);
  c *= .9 + .2*nz;
  bool torso = part==0, neck = part==1, head = part==2, ear = part==4, leg = part==5, tail = part==7, hair = part==8;
  float under = smoothstep(-.05, -.6, N.y);
  float inside = smoothstep(.1, .6, -N.x*sign(P.x+1e-4));
  // belly / throat / inner legs light
  float bel = 0.;
  if (torso) bel = under; if (neck) bel = smoothstep(.15, -.6, L.y); if (leg) bel = inside*.8 + (L.y<0.?0.:0.);
  if (head) bel = smoothstep(-.1, -.7, L.y) * step(.35, L.z);
  c = mix(c, uC1, clamp(bel*uPat0.x, 0., 1.));
  // husky mask: dark saddle/top, white face, legs and underside, dark forehead stripe
  if (uPat0.y > 0.) {
    float m = 0.;
    if (torso) m = smoothstep(.15, -.35, L.y);
    if (neck) m = smoothstep(.25, -.25, L.y);
    if (leg) m = smoothstep(.05, .35, L.z) + inside;
    if (tail) m = smoothstep(.1, -.4, L.y)*.8 + smoothstep(.85,.95,L.z);
    if (head) { m = smoothstep(.25, -.05, L.y) + smoothstep(.45,.55,L.z)*step(.25,abs(L.x)) + smoothstep(.6, .8, L.z)*.9; m *= 1. - step(abs(L.x), .18)*step(.05, L.y)*step(L.z,.75); }
    if (ear) m = smoothstep(.2,.8,-L.x*sign(P.x))*.0;
    c = mix(c, uC1, clamp(m, 0., 1.));
  }
  // beagle saddle: black back, tan head/ears, white legs/belly/tail tip/muzzle
  if (uPat0.z > 0.) {
    if (torso) c = mix(c, uC2, smoothstep(-.05, .3, L.y) * smoothstep(-.95, -.7, L.z) * smoothstep(.95, .55, L.z) * (1.-under));
    if (neck) c = mix(c, uC2, smoothstep(.3,.6,L.y)*step(L.z,.4)*.0);
    if (leg) c = mix(c, uC1, smoothstep(.2, .45, L.z));
    if (head) c = mix(c, uC1, smoothstep(.7, .85, L.z) * smoothstep(.0, -.3, L.y)*1.);
  }
  // points: darker extremities (siamese, bay horse legs/mane/tail)
  if (uPat0.w > 0.) {
    float pt = 0.;
    if (ear) pt = 1.; if (tail) pt = smoothstep(.0, .5, L.z); if (hair) pt = 1.;
    if (leg) pt = smoothstep(.35, .7, L.z); if (head) pt = smoothstep(.45, .85, L.z) * (uPat0.w > .95 ? 1. : 0.);
    c = mix(c, uC2, clamp(pt, 0., 1.) * min(1., uPat0.w + .2));
  }
  // tabby stripes (mackerel bands on torso, rings on legs/tail, forehead M)
  if (uPat1.x > 0.) {
    float s = 0.;
    float w = fvn(P.zy*3.)*.6;
    if (torso || neck) s = smoothstep(.55, .8, sin(P.z*38. + w*6. + P.y*4.)*.5+.5) * smoothstep(-.6, .2, L.y);
    if (leg) s = smoothstep(.6, .85, sin(L.z*26.)*.5+.5) * smoothstep(.1, .3, L.z) * (1.-inside*.6);
    if (tail) s = smoothstep(.55, .8, sin(L.z*24.)*.5+.5);
    if (head) s = smoothstep(.6, .85, sin(L.x*14.)*.5+.5) * smoothstep(.15, .45, L.y) * step(L.z, .55);
    c = mix(c, uC2, s * uPat1.x * .85);
  }
  // chital spots (rows of white spots on the upper flank) + dark dorsal line
  if (uPat1.y > 0.) {
    if (torso) { float cc = fcell(vec2(P.z*14., P.y*16.)); float sp = smoothstep(.24, .16, cc) * smoothstep(-.45, -.05, L.y) * smoothstep(.85, .55, L.y); c = mix(c, uC1, sp*.9); }
    if (neck) { float cc = fcell(vec2(L.z*7., L.y*6.)); c = mix(c, uC1, smoothstep(.22,.15,cc)*smoothstep(.0,.3,L.y)*.6); }
  }
  if (uPat3.y > 0. && (torso || neck)) c = mix(c, uC2, smoothstep(.85, .97, L.y) * .8);
  // pinto / guinea-pig / goat patches
  if (uPat1.z > 0. || uPat4.y > 0.) {
    float f = uPat1.z > 0. ? 1.7 : 3.2;
    float pn = ffbm(P.zy*f + P.x*.5 + uSeed*3.);
    float pm = smoothstep(.5, .54, pn);
    if (hair) pm = 0.; if (head && uPat1.z > 0.) pm = max(pm, smoothstep(.2,.5,L.z));
    c = mix(c, uC2, pm);
  }
  // white socks + face blaze
  if (uPat1.w > 0. && leg) c = mix(c, uC1, smoothstep(1. - uPat1.w*.55 - .05, 1. - uPat1.w*.55, L.z));
  if (uPat2.x > 0. && head) c = mix(c, uC1, smoothstep(.22*uPat2.x, .1*uPat2.x, abs(L.x)) * smoothstep(.25, .45, L.y + L.z*.6) * step(.3, L.z));
  // dapple grey
  if (uPat2.y > 0. && (torso || neck)) { float cc = fcell(P.zy*9.); c = mix(c * .82, c * 1.12, smoothstep(.15, .45, cc)); }
  if (uPat2.y > 0. && leg) c = mix(c, uC2, smoothstep(.55, .9, L.z)*.6);
  // dark muzzle + ears (pug), soft dark muzzle (grey horse)
  if (uPat2.z > 0.) { if (head) c = mix(c, uC2, smoothstep(.62, .78, L.z) + smoothstep(.55, .65, L.z)*smoothstep(-.1,.2,abs(L.x)-.3)*.0); if (ear) c = uC2; }
  if (uPat4.x > 0. && ear) c = uC2;
  if (uPat4.z > 0. && head) c = mix(c, uC2, smoothstep(.8, .95, L.z)*.7);
  // shiba urajiro: cream cheeks, throat, chest, belly
  if (uPat2.w > 0.) { if (head) c = mix(c, uC1, smoothstep(-.05, -.35, L.y + (L.z-.6)*.4) + step(.2,abs(L.x))*smoothstep(.55,.7,L.z)*smoothstep(.1,-.2,L.y)); if (neck) c = mix(c, uC1, smoothstep(0., -.5, L.y)); if (leg) c = mix(c, uC1, inside); }
  // pug forehead wrinkles
  if (uPat3.x > 0. && head) c = mix(c, uC2, smoothstep(.75, .95, sin(L.y*40.)*.5+.5) * smoothstep(.35, .5, L.z) * smoothstep(.75, .6, L.z) * .5);
  // palm squirrel three pale stripes
  if (uPat3.z > 0. && torso) { float s = smoothstep(.07, .02, abs(abs(L.x)-.0)) + smoothstep(.07,.02,abs(abs(L.x)-.38)); c = mix(c, uC1, s * smoothstep(.3, .7, L.y)); c = mix(c, uC2, smoothstep(.2,.6,L.y)*(1.-s)*.35); }
  if (uPat3.w > 0. && tail) c = mix(c, uC1, smoothstep(.75, .85, L.z));
  if (hair) c = uHair * (.85 + .3*nz);
  return c;
}`;

function makeFurMaterial(T, engine, spec, opts) {
  const g = (engine && engine.globals) || {};
  const coat = spec.coat || {}; const rig = spec.rig || {};
  const col = (h) => new T.Color(h);
  const p = (k) => (coat[k] || 0);
  const uni = {
    uC0: { value: col(coat.base || 0x996644) }, uC1: { value: col(coat.light || 0xeeeeee) }, uC2: { value: col(coat.dark || 0x222222) }, uHair: { value: col(rig.maneHair || coat.dark || 0x222222) },
    uPat0: { value: new T.Vector4(p('belly'), p('mask'), p('saddle'), p('points')) },
    uPat1: { value: new T.Vector4(p('stripes'), p('spots'), p('patches'), p('socks')) },
    uPat2: { value: new T.Vector4(p('blaze'), p('dapple'), p('muzzle'), p('cheeks')) },
    uPat3: { value: new T.Vector4(p('wrinkles'), p('dorsal'), p('stripes3'), p('tailTip')) },
    uPat4: { value: new T.Vector4(p('earsDark'), p('patchesSmall'), p('muzzleDarkSoft'), 0) },
    uFurLen: { value: Math.min(rig.fur || 0.01, (rig.sh || 0.5) * 0.12) }, uBreath: { value: 0 }, uDensity: { value: 1 / Math.max(0.004, Math.min(0.006, (rig.fur || 0.01) * 0.12 + 0.002)) },
    uSeed: { value: (opts.seed || 0) % 97 }, uWetF: { value: 0 }, uShake: { value: 0 },
    uTime: g.uTime || { value: 0 }, uFurWet: g.uWet || { value: 0 }, uWindSpeed: g.uWindSpeed || { value: 0 }, uWindDir: g.uWindDir || { value: new T.Vector2(1, 0) },
  };
  const mk = (shell) => {
    const m = new T.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: shell ? T.DoubleSide : T.FrontSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec3 aLoc; attribute float aPart; attribute float aFur; ${shell ? 'attribute float aShell;' : ''}
varying vec3 vLoc; varying float vPart; varying vec3 vRestN; varying vec3 vRest; varying vec2 vFuv; varying float vShell; varying float vFurM;
uniform float uFurLen; uniform float uBreath; uniform float uFurWet; uniform float uWindSpeed; uniform vec2 uWindDir; uniform float uTime; uniform float uShake;`)
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>
  vLoc = aLoc; vPart = aPart; vRestN = normal; vRest = position; vFuv = uv; vFurM = aFur;
  float wetK = 1. - .55*uFurWet;
  if (aPart < .5) transformed += objectNormal * uBreath * smoothstep(-.9, .2, aLoc.z) * smoothstep(.95, .3, aLoc.z);
  ${shell ? `vShell = aShell;
  float fl = uFurLen * aFur * wetK;
  vec3 comb = vec3(0., -.35, -.55) * aShell * aShell;
  vec3 wind = vec3(uWindDir.x, 0., uWindDir.y) * min(uWindSpeed, 12.) * .015 * sin(uTime*3. + position.z*20.) * aShell;
  transformed += (normalize(objectNormal) + comb + wind) * fl * aShell;` : 'vShell = 0.;'}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform float uFurWet; ${COAT_GLSL}`)
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `vec3 cc = coatColor();
  ${shell ? `vec2 sp = vFuv * uDensity; vec2 cell = floor(sp); vec2 f = fract(sp) - .5 - (vec2(fh21(cell), fh21(cell+3.1))-.5)*.5;
  float strand = 1. - length(f)*2.;
  float thick = 1. - vShell*.9;
  if (vFurM < .02 || strand < (1. - thick) + .15*fh21(cell+9.)) discard;` : ''}
  float ao = ${shell ? 'mix(.55, 1., vShell)' : '.6'};
  cc *= ao * (1. - .35*uFurWet);
  vec4 diffuseColor = vec4(cc, opacity);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, .38, uFurWet*.8);`);
    };
    m.customProgramCacheKey = () => 'zehn-fur-' + (shell ? 's' : 'b');
    return m;
  };
  return { base: mk(false), shell: mk(true), uniforms: uni };
}

/* ------------------------------------------------------------------------------------------------ eyes */
const _eyeTex = new Map();
function eyeTexture(T, iris, slit, horiz) {
  const key = iris + ':' + slit + ':' + horiz; if (_eyeTex.has(key)) return _eyeTex.get(key);
  const S = 64; const cv = (typeof document !== 'undefined') ? document.createElement('canvas') : null; if (!cv) return null;
  cv.width = cv.height = S; const x = cv.getContext('2d');
  const c = new T.Color(iris); const css = (k) => `rgb(${(c.r * 255 * k) | 0},${(c.g * 255 * k) | 0},${(c.b * 255 * k) | 0})`;
  x.fillStyle = '#f2ece2'; x.fillRect(0, 0, S, S);
  const gr = x.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S * 0.48); gr.addColorStop(0, css(1.25)); gr.addColorStop(0.7, css(1)); gr.addColorStop(1, css(0.45));
  x.fillStyle = gr; x.beginPath(); x.arc(S / 2, S / 2, S * 0.48, 0, Math.PI * 2); x.fill();
  for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28; x.strokeStyle = css(0.7 + Math.random() * 0.6); x.globalAlpha = 0.35; x.beginPath(); x.moveTo(S / 2 + Math.cos(a) * 8, S / 2 + Math.sin(a) * 8); x.lineTo(S / 2 + Math.cos(a) * 29, S / 2 + Math.sin(a) * 29); x.stroke(); }
  x.globalAlpha = 1; x.fillStyle = '#050505'; x.beginPath();
  if (slit) x.ellipse(S / 2, S / 2, 4, 17, 0, 0, Math.PI * 2); else if (horiz) x.ellipse(S / 2, S / 2, 16, 5, 0, 0, Math.PI * 2); else x.arc(S / 2, S / 2, 11, 0, Math.PI * 2);
  x.fill();
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; _eyeTex.set(key, tex); return tex;
}

/* ------------------------------------------------------------------------------------------------ the rig */
function buildQuadruped(T, spec, opts = {}) {
  const P = Object.assign({ sh: 0.5, len: 0.6, dep: 0.45, wid: 0.35, leg: 1, neck: 0.15, neckUp: 0.6, head: 0.24, muz: 0.45, muzW: 0.7, skull: 0.85, ear: 'erect', earS: 0.08, tail: 'straight', tailL: 0.3, fur: 0.02, mane: 1 }, spec.rig || {});
  const group = spec.group; const hoofed = !!P.hoof; const cat = !!P.cat;
  const sh = P.sh, L = P.len, W = P.wid * P.len, D = P.dep * sh;
  const fur = P.fur, inflate = (m) => fur * 0.55 * m;
  const hipTop = sh * (P.hop ? 1.05 : group === 'deer' ? 1.02 : 1);
  const headPitch = P.headPitch != null ? P.headPitch : group === 'horse' ? 0.95 : group === 'deer' || group === 'goat' ? 0.7 : cat ? 0.25 : 0.2;

  /* ---- skeleton */
  const bones = []; const segs = []; const named = {};
  const mkBone = (name, parent, pos, tip, r) => {
    const b = new T.Bone(); b.name = name; const pw = parent ? parent.userData.world : V(T, 0, 0, 0);
    b.position.copy(pos.clone().sub(pw)); b.userData.world = pos.clone(); if (parent) parent.add(b);
    bones.push(b); segs.push({ a: pos.clone(), b: (tip || pos).clone(), r: r || 0.05 }); named[name] = bones.length - 1; return b;
  };
  const root = mkBone('root', null, V(T, 0, 0, 0), V(T, 0, 0, 0.001), 0.01);
  const pelvisP = V(T, 0, hipTop - D * 0.38, -L * 0.36), spineP = V(T, 0, sh - D * 0.4, 0), chestP = V(T, 0, sh - D * 0.45, L * 0.33);
  const pelvis = mkBone('pelvis', root, pelvisP, spineP, D * 0.5);
  const spine = mkBone('spine', pelvis, spineP, chestP, D * 0.5);
  const chest = mkBone('chest', spine, chestP, chestP.clone().add(V(T, 0, 0, L * 0.18)), D * 0.5);
  const nd = V(T, 0, Math.sin(P.neckUp), Math.cos(P.neckUp));
  const neckP = V(T, 0, sh - D * 0.12, L * 0.42);
  const neck1 = mkBone('neck1', chest, neckP, neckP.clone().addScaledVector(nd, P.neck * 0.5), D * 0.3);
  const neck2 = mkBone('neck2', neck1, neckP.clone().addScaledVector(nd, P.neck * 0.5), neckP.clone().addScaledVector(nd, P.neck), D * 0.25);
  const pollP = neckP.clone().addScaledVector(nd, P.neck);
  const hd = V(T, 0, -Math.sin(headPitch), Math.cos(headPitch)); const hup = V(T, 0, Math.cos(headPitch), Math.sin(headPitch));
  const head = mkBone('head', neck2, pollP, pollP.clone().addScaledVector(hd, P.head), P.head * 0.25);
  const Hl = P.head; const cw = Hl * 0.27 * P.skull * (hoofed ? 0.85 : 1), chh = Hl * 0.25 * P.skull * (group === 'horse' ? 1.45 : hoofed ? 1.2 : 1);
  const hc = (t, down) => pollP.clone().addScaledVector(hd, t * Hl).addScaledVector(hup, -(down != null ? down : chh * 0.55));
  const jawP = hc(0.42, chh * 0.85);
  const jaw = mkBone('jaw', head, jawP, hc(1, chh * 0.7), Hl * 0.1);
  const earT = 0.12; const earX = cw * (P.ear === 'drop' || P.ear === 'long' || P.ear === 'goat' || P.ear === 'deer' || P.ear === 'deerwide' ? 0.85 : P.ear === 'marwari' || P.ear === 'horse' ? 0.45 : 0.62);
  const earBase = (s) => hc(earT, chh * 0.55 - chh * (P.ear === 'drop' || P.ear === 'long' ? 0.75 : 0.95)).add(V(T, s * earX, 0, 0));
  const earL = mkBone('earL', head, earBase(1), earBase(1).add(V(T, 0, P.earS, 0)), 0.02);
  const earR = mkBone('earR', head, earBase(-1), earBase(-1).add(V(T, 0, P.earS, 0)), 0.02);
  // legs
  const legs = [];
  const legDef = (name, parent, x, y, z, front) => {
    const len = y; const pr = hoofed ? (front ? [0.36, 0.33, 0.31] : [0.37, 0.35, 0.28]) : cat ? [0.38, 0.36, 0.26] : [0.4, 0.38, 0.22];
    const a = len * pr[0], b = len * pr[1], c = len * pr[2];
    const top = V(T, x, y, z), knee = V(T, x, y - a, z), ank = V(T, x, y - a - b, z), toe = V(T, x, 0, z);
    const u = mkBone(name + 'U', parent, top, knee, 0.03); const l = mkBone(name + 'L', u, knee, ank, 0.025); const f = mkBone(name + 'F', l, ank, toe, 0.02);
    legs.push({ name, u, l, f, a, b, c, x, y, z, front, ui: named[name + 'U'], li: named[name + 'L'], fi: named[name + 'F'], bend: front ? 1 : -1, foot: V(T, x, 0, z), plant: null });
  };
  const lw = W * 0.3; const fy = sh - D * 0.6, hy = hipTop - D * 0.5;
  legDef('LF', chest, lw, fy, L * 0.33, true); legDef('RF', chest, -lw, fy, L * 0.33, true);
  legDef('LH', pelvis, lw * 1.05, hy, -L * 0.36, false); legDef('RH', pelvis, -lw * 1.05, hy, -L * 0.36, false);
  // tail chain along a type-specific curve
  const tailRoot = V(T, 0, hipTop - D * 0.15, -L * 0.5 - D * 0.05);
  const TL = P.tailL;
  const tailCurve = (t) => {
    const k = t * TL; switch (P.tail) {
      case 'curl': { const a = t * Math.PI * 1.25; const r = TL * 0.35; return V(T, Math.sin(a) * r * 0.25, Math.sin(a) * r * 1.2, -Math.sin(a * 0.5) * r * 0.7 + (1 - Math.cos(a)) * r * 0.55); }
      case 'tightcurl': { const a = t * Math.PI * 1.6; const r = TL * 0.28; return V(T, Math.sin(a) * r * 0.4, Math.sin(a) * r, (1 - Math.cos(a)) * r * 0.7 - r * 0.1); }
      case 'sickle': return V(T, 0, Math.sin(t * 1.6) * TL * 0.55, -k * 0.75);
      case 'stern': return V(T, 0, k * 0.75, -k * 0.45);
      case 'plume': case 'otter': return V(T, 0, -k * 0.55 + t * t * TL * 0.25, -k * 0.75);
      case 'fluff': case 'goat': case 'deer': case 'puff': return V(T, 0, k * (P.tail === 'deer' ? -0.6 : 0.3), -k * 0.8);
      case 'cat': return V(T, 0, -k * 0.6 + t * t * TL * 0.75, -k * 0.55);
      case 'brush': return V(T, 0, -k * 0.5 + t * t * TL * 0.5, -k * 0.65);
      case 'squirrel': { const a = t * Math.PI * 0.9; return V(T, 0, Math.sin(a) * TL * 0.9, -Math.sin(a * 0.6) * TL * 0.5 + (t > 0.7 ? -(t - 0.7) * TL * 0.4 : 0)); }
      case 'horse': return V(T, 0, -k * 0.4 - (P.tailHigh ? -0.05 : 0), -k * 0.25);
      default: return V(T, 0, -k * 0.5, -k * 0.7);
    }
  };
  const tailBones = [];
  if (P.tail !== 'none' && TL > 0) {
    let parent = pelvis; for (let i = 0; i < 4; i++) {
      const p0 = tailRoot.clone().add(tailCurve(i / 4)), p1 = tailRoot.clone().add(tailCurve((i + 1) / 4));
      parent = mkBone('tail' + i, parent, p0, p1, 0.02); tailBones.push(named['tail' + i]);
    }
  }

  /* ---- skin geometry */
  const Bd = new Builder(T); Bd.segs = segs;
  const B = named;
  // torso: rump → chest with belly tuck (dogs/cats/deer), barrel (horse/goat/pug)
  const tuck = group === 'dog' || group === 'deer' || cat ? 0.72 : 1;
  const rumpFluff = P.rumpFluff ? 1.25 : 1;
  const torsoSecs = [];
  const tN = 9;
  for (let i = 0; i <= tN; i++) {
    const t = i / tN; const z = -L * 0.56 + t * L * 1.06;
    const top = hipTop + (sh - hipTop) * t - D * 0.02 * Math.sin(t * Math.PI);
    let hh = D * (0.5 + 0.06 * Math.sin(t * Math.PI)); if (t < 0.6) hh *= tuck + (1 - tuck) * Math.abs(t - 0.35) / 0.35 * 0.9 + (1 - tuck) * 0.15;
    if (t < 0.6 && group === 'horse') hh *= 1.02;
    let ww = W * (0.5 + 0.12 * Math.sin(t * Math.PI)) * (t < 0.2 ? rumpFluff : 1);
    if (i === 0 || i === tN) { hh *= 0.55; ww *= 0.6; }
    if (i === 1 || i === tN - 1) { hh *= 0.92; ww *= 0.9; }
    const fm = 1 + (P.mane - 1) * Math.max(0, (t - 0.65) / 0.35) * 0.6 + (P.rumpFluff && t < 0.25 ? 0.8 : 0);
    torsoSecs.push({ c: V(T, 0, top - hh * 0.98, z), rx: ww + inflate(fm), ry: hh + inflate(fm), belly: 1.0, fur: fm });
  }
  Bd.loft(torsoSecs, { part: 0, bones: [B.pelvis, B.spine, B.chest, B.LHU, B.RHU, B.LFU, B.RFU], radial: 16, loc: (t, ca, yy) => [ca, yy, t * 2 - 1] });
  // neck: chest → poll, thick at base
  const neckSecs = []; const nN = 6;
  const neckBase = V(T, 0, sh - D * 0.35, L * 0.36);
  for (let i = 0; i <= nN; i++) {
    const t = i / nN; const c = neckBase.clone().lerp(pollP.clone().addScaledVector(hup, -chh * 0.55).addScaledVector(hd, Hl * 0.12), t);
    const r0 = Math.min(D * 0.45, W * 0.48), r1 = Math.max(chh * 0.8, Hl * 0.17);
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    const fm = P.mane * (1 - t * 0.3);
    neckSecs.push({ c, rx: r * (group === 'horse' ? 0.62 : 0.9) + inflate(fm), ry: r * (group === 'horse' ? 1.25 : 1) + inflate(fm), fur: fm });
  }
  Bd.loft(neckSecs, { part: 1, bones: [B.chest, B.neck1, B.neck2, B.head], radial: 14, capStart: false, capEnd: false, loc: (t, ca, yy) => [ca, yy, t] });
  // head: occiput → cranium → stop → muzzle → nose, jaw vertices go to the jaw bone
  const m = P.muz; const mw = Hl * 0.16 * P.muzW, mh = Hl * 0.14 * (group === 'horse' ? 1.2 : 1);
  const headProf = [
    [-0.06, cw * 0.45, chh * 0.45, 0], [0.08, cw * 0.88, chh * 0.85, 0], [0.24, cw, chh, 0], [Math.max(0.3, 0.92 - m - 0.1), cw * 0.9, chh * 0.9, 0],
    [1 - m, Math.max(mw * 1.15, cw * 0.62), Math.max(mh * 1.12, chh * 0.7), P.dished ? -chh * 0.12 : 0],
    [1 - m * 0.5, mw * 1.02, mh * 1.0, P.dished ? -chh * 0.06 : 0], [1 - m * 0.12, mw * 0.92, mh * 0.9, 0], [1.0, mw * 0.5, mh * 0.55, 0]];
  const jowl = P.jowl || 0;
  const headSecs = headProf.map(([t, rx, ry, dy]) => {
    const c = pollP.clone().addScaledVector(hd, t * Hl).addScaledVector(hup, -chh * 0.55 - (t > 1 - m ? (chh - mh) * 0.55 * Math.min(1, (t - (1 - m)) / Math.max(0.05, m)) : 0) + dy);
    const fm = t < 0.4 ? Math.max(1, P.mane * 0.8) : 0.5;
    const jw = hoofed && t > 0.1 && t < 0.55 ? 1.35 : 1; return { c, rx: rx + inflate(fm), ry: ry + inflate(fm), belly: (1 + jowl * (t > 0.4 ? 0.5 : 0)) * jw, fur: fm, up: hup };
  });
  const headRange = Bd.loft(headSecs, { part: 2, bones: [B.head], radial: 16, loc: (t, ca, yy) => [ca, yy, t] });
  // reassign jaw weights (lower muzzle)
  for (let v = headRange.start; v < headRange.end; v++) {
    const ly = Bd.loc[v * 3 + 1], lz = Bd.loc[v * 3 + 2];
    const tt = headProf[Math.min(headProf.length - 1, Math.round(lz * (headProf.length - 1)))][0];
    if (tt > 1 - m - 0.05 && ly < -0.15) { const k = Math.min(1, (-0.15 - ly) / 0.3); Bd.sk[v * 4] = B.jaw; Bd.sk[v * 4 + 1] = B.head; Bd.sk[v * 4 + 2] = 0; Bd.sk[v * 4 + 3] = 0; Bd.sw[v * 4] = k; Bd.sw[v * 4 + 1] = 1 - k; Bd.sw[v * 4 + 2] = 0; Bd.sw[v * 4 + 3] = 0; }
  }
  // ears
  const earGeo = (side, bi) => {
    const base = earBase(side); const E = P.earS; const secs = []; const nE = 6;
    for (let i = 0; i <= nE; i++) {
      const t = i / nE; let p; let rx = E * 0.32 * (1 - t * 0.92), ry = E * 0.06 * (1 - t * 0.7);
      switch (P.ear) {
        case 'drop': case 'long': p = V(T, side * (E * 0.18 * Math.sin(t * 2)), -t * E * 0.95 + E * 0.12 * (1 - t), E * 0.08 * t); rx = E * 0.3 * (1 - 0.35 * t) * (t > 0.85 ? 0.7 : 1); ry = E * 0.04; break;
        case 'fold': p = V(T, side * t * E * 0.4, E * 0.25 * Math.sin(t * Math.PI * 0.8), t * E * 0.35); rx = E * 0.36 * (1 - 0.5 * t); break;
        case 'goat': p = V(T, side * t * E * 0.6, -t * E * 0.55, t * E * 0.15); rx = E * 0.22 * (1 - 0.6 * t); ry = E * 0.05; break;
        case 'deer': case 'deerwide': p = V(T, side * t * E * 0.75, t * E * 0.42, -t * E * 0.05); rx = E * (P.ear === 'deerwide' ? 0.36 : 0.28) * Math.sin(0.25 + t * 2.7) ; ry = E * 0.05; break;
        case 'marwari': { const tip = Math.max(0, t - 0.55) / 0.45; p = V(T, side * (t * E * 0.12 - tip * tip * E * 0.42), t * E, t * E * 0.12); rx = E * 0.25 * (1 - 0.85 * t); break; }
        case 'horse': p = V(T, side * t * E * 0.1, t * E, t * E * 0.12); rx = E * 0.25 * Math.sin(0.4 + t * 2.4) * (1 - t * 0.5); break;
        case 'rabbit': p = V(T, side * t * E * 0.15, t * E, -t * E * 0.25); rx = E * 0.22 * Math.sin(0.35 + t * 2.6); break;
        case 'petal': p = V(T, side * t * E * 0.6, t * E * 0.4, 0); rx = E * 0.5 * Math.sin(0.3 + t * 2.7); break;
        case 'small': p = V(T, side * t * E * 0.15, t * E, t * E * 0.12); rx = E * 0.4 * (1 - 0.85 * t); break;
        case 'tufted': p = V(T, side * t * E * 0.12, t * E * (1 + (t > 0.8 ? 0.4 : 0)), 0); rx = E * 0.38 * (1 - 0.9 * t); break;
        case 'catsmall': p = V(T, side * t * E * 0.35, t * E * 0.7, t * E * 0.2); rx = E * 0.4 * (1 - 0.9 * t); break;
        default: p = V(T, side * t * E * 0.18, t * E, t * E * 0.05); // erect / cat
      }
      secs.push({ c: base.clone().add(p), rx: Math.max(0.0015, rx), ry: Math.max(0.0012, ry), fur: P.ear === 'drop' || P.ear === 'long' ? 1.2 : 0.4, up: V(T, 0, 0, 1) });
    }
    if (P.ear === 'drop' || P.ear === 'long' || P.ear === 'goat') secs.forEach((s) => { s.up = V(T, side, 0, 0); });
    Bd.loft(secs, { part: 4, bones: [bi], radial: 8, boneWAll: true, loc: (t, ca, yy) => [ca * side, yy, t] });
  };
  earGeo(1, B.earL); earGeo(-1, B.earR);
  // legs
  for (const lg of legs) {
    const secs = []; const thick = P.leg; const n = hoofed ? 9 : 8;
    const top = lg.y + (lg.front ? D * 0.2 : D * 0.25);
    for (let i = 0; i <= n; i++) {
      const t = i / n; const y = top + (0.02 - top) * t + (hoofed && i === n ? sh * 0.05 : 0);
      let r;
      if (lg.front) r = (t < 0.35 ? W * 0.2 * (1 - t * 1.2) + sh * 0.035 : t < 0.6 ? sh * 0.04 : sh * 0.03) * thick;
      else r = (t < 0.45 ? W * 0.26 * (1 - t * 1.4) + sh * 0.04 : t < 0.65 ? sh * 0.035 : sh * 0.028) * thick;
      if (hoofed) r *= t > 0.7 ? 0.85 : 1;
      const fm = (P.feather && t > 0.2 && t < 0.7 ? 1.4 : t > 0.3 ? 0.3 : 0.8);
      secs.push({ c: V(T, lg.x * (1 + (t < 0.2 ? 0.15 * (1 - t / 0.2) : 0)), y, lg.z + (t < 0.3 && !lg.front ? -W * 0.08 * (1 - t / 0.3) : 0)), rx: r + inflate(fm), ry: r * (lg.front ? 1.15 : 1.35) + inflate(fm), fur: fm, up: V(T, 0, 0, 1) });
    }
    Bd.loft(secs, { part: 5, bones: [lg.ui, lg.li, lg.fi, lg.front ? B.chest : B.pelvis], radial: 10, capStart: false, loc: (t, ca, yy) => [ca, yy, t] });
    if (!hoofed) { // paw
      const pr = sh * 0.05 * thick * (cat ? 0.9 : 1); const pz = lg.z + pr * 0.5;
      Bd.loft([{ c: V(T, lg.x, pr * 0.6, lg.z - pr * 0.6), rx: pr * 0.6, ry: pr * 0.5 }, { c: V(T, lg.x, pr * 0.7, pz), rx: pr * 1.05, ry: pr * 0.7 }, { c: V(T, lg.x, pr * 0.45, pz + pr * 0.95), rx: pr * 0.75, ry: pr * 0.42 }], { part: 6, bones: [lg.fi], radial: 10, loc: (t, ca, yy) => [ca, yy, 1] });
    }
  }
  // tail
  if (tailBones.length) {
    const secs = []; const n = 10; const bushy = { plume: 2.4, fluff: 2.4, brush: 2.8, squirrel: 3.6, curl: 2, sickle: 1.6, cat: 1, otter: 1, stern: 1.1, tightcurl: 1.1, puff: 3 }[P.tail] || 1;
    const r0 = P.tail === 'otter' ? sh * 0.06 : P.tail === 'horse' ? sh * 0.035 : P.tail === 'puff' ? sh * 0.12 : sh * 0.035;
    const nT = P.tail === 'horse' ? 3 : n;
    for (let i = 0; i <= nT; i++) {
      const t = i / nT * (P.tail === 'horse' ? 0.35 : 1);
      const r = r0 * (1 - t * (P.tail === 'otter' ? 0.75 : 0.65)) * (P.tail === 'puff' ? Math.sin(0.2 + t * 2.9) : 1);
      const ex = Math.min(inflate(bushy), sh * 0.09); secs.push({ c: tailRoot.clone().add(tailCurve(t)), rx: r + ex, ry: r + ex, fur: bushy });
    }
    Bd.loft(secs, { part: 7, bones: tailBones.concat([B.pelvis]), radial: 10, loc: (t, ca, yy) => [ca, yy, t] });
    if (P.tail === 'horse') { // tail hair: a long tapering fall from the dock
      const hs = []; for (let i = 0; i <= 9; i++) { const t = 0.25 + i / 9 * 0.75; const r = sh * (0.03 + 0.025 * Math.sin(t * 3)) * (1 - (i === 9 ? 0.5 : 0)); hs.push({ c: tailRoot.clone().add(tailCurve(t)).add(V(T, 0, -(t - 0.25) * sh * 0.5, -(t - 0.25) * 0.1)), rx: r * 0.55, ry: r, fur: 2 }); }
      Bd.loft(hs, { part: 8, bones: tailBones, radial: 10, loc: (t, ca, yy) => [ca, yy, t] });
    }
  }
  // horse mane + forelock
  if (group === 'horse') {
    const ms = []; for (let i = 0; i <= 8; i++) { const t = i / 8; const c = neckSecs[0].c.clone().lerp(neckSecs[nN].c, t * 0.95); const rr = neckSecs[Math.round(t * nN)]; ms.push({ c: c.clone().addScaledVector(V(T, 0, 1, 0), rr.ry * 0.85).add(V(T, rr.rx * 0.35, 0, 0)), rx: sh * 0.018, ry: sh * 0.06 * (1 - t * 0.3), fur: 2.5 }); }
    Bd.loft(ms, { part: 8, bones: [B.chest, B.neck1, B.neck2, B.head], radial: 8, loc: (t, ca, yy) => [ca, yy, t] });
    const fl = hc(0.05, -chh * 0.2); Bd.loft([{ c: fl, rx: cw * 0.35, ry: chh * 0.12 }, { c: fl.clone().addScaledVector(hd, Hl * 0.18).addScaledVector(hup, chh * 0.25), rx: cw * 0.25, ry: chh * 0.08 }], { part: 8, bones: [B.head], radial: 8, up: hd, loc: (t, ca, yy) => [ca, yy, t] });
  }
  // goat beard
  if (P.beard) { const b0 = hc(0.75, chh * 1.0); Bd.loft([{ c: b0, rx: Hl * 0.04, ry: Hl * 0.04 }, { c: b0.clone().add(V(T, 0, -Hl * 0.25, -Hl * 0.05)), rx: Hl * 0.01, ry: Hl * 0.01 }], { part: 8, bones: [B.jaw], radial: 6, up: V(T, 0, 0, 1), loc: () => [0, 0, 1] }); }

  const geo = Bd.geometry(0);
  const nShellMax = opts.shells == null ? 12 : opts.shells;
  const furry = fur > 0.006 || group === 'horse';
  const shellGeo = furry && nShellMax > 0 ? Bd.geometry(nShellMax) : null;
  const mats = makeFurMaterial(T, opts.engine, spec, opts);
  const mesh = new T.SkinnedMesh(geo, mats.base); mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = true; mesh.name = 'fauna:' + spec.id;
  mesh.add(root); mesh.updateMatrixWorld(true);
  const skeleton = new T.Skeleton(bones); mesh.bind(skeleton);
  let shells = null;
  if (shellGeo) { shells = new T.SkinnedMesh(shellGeo, mats.shell); shells.bind(skeleton, mesh.bindMatrix); shells.castShadow = false; shells.frustumCulled = true; shells.userData.indexPer = Bd.idx.length; shells.userData.max = nShellMax; mesh.add(shells); }
  for (const b of bones) b.userData.rest = b.position.clone();

  /* ---- rigid parts on bones */
  const disp = [geo, mats.base, mats.shell]; if (shellGeo) disp.push(shellGeo);
  const toLocal = (bone, wp) => wp.clone().sub(bone.userData.world);
  const dark = new T.MeshStandardMaterial({ color: 0x141110, roughness: 0.45 }); disp.push(dark);
  // eyes
  const eyeCol = P.eyeColor || [group === 'horse' || group === 'deer' || group === 'goat' ? 0x2a1a10 : 0x4a2a12, group === 'horse' || group === 'deer' || group === 'goat' ? 0x2a1a10 : 0x4a2a12];
  const eyeR = Hl * (cat ? 0.105 : group === 'horse' ? 0.055 : group === 'deer' ? 0.075 : 0.065) * (P.eyeS || 1);
  const eyeT = Math.max(0.3, 1 - m - 0.08) - (cat ? 0.04 : 0); const lateral = hoofed || group === 'rabbit' || group === 'guinea' || group === 'squirrel';
  const eyes = []; const lids = [];
  const eyeMats = eyeCol.map((ic) => {
    const tex = eyeTexture(T, ic, cat, group === 'goat');
    const em = new T.MeshPhysicalMaterial({ map: tex, color: tex ? 0xffffff : ic, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02, emissive: new T.Color(cat || group === 'dog' ? 0x9fc23a : 0x000000), emissiveIntensity: 0 });
    disp.push(em); return em;
  });
  const eyeGeo = new T.SphereGeometry(eyeR, 16, 12); eyeGeo.rotateX(Math.PI / 2); disp.push(eyeGeo);
  const lidGeo = new T.SphereGeometry(eyeR * 1.12, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2); disp.push(lidGeo);
  const lidMat = new T.MeshStandardMaterial({ color: coatOf(spec, 'lid'), roughness: 0.8 }); disp.push(lidMat);
  const hwAt = (t) => { // half width of the head at t
    let a = headProf[0], b = headProf[headProf.length - 1]; for (let i = 0; i < headProf.length - 1; i++) if (t >= headProf[i][0] && t <= headProf[i + 1][0]) { a = headProf[i]; b = headProf[i + 1]; break; }
    const k = (t - a[0]) / Math.max(1e-4, b[0] - a[0]); return [a[1] + (b[1] - a[1]) * k + inflate(0.5), a[2] + (b[2] - a[2]) * k + inflate(0.5)];
  };
  const [ehw, ehh] = hwAt(eyeT);
  for (const s of [1, -1]) {
    const yaw = lateral ? 1.15 : cat ? 0.32 : group === 'dog' ? 0.42 : 0.6;
    const ang = lateral ? 0.15 : 0.62; // up from the side
    const wp = hc(eyeT).addScaledVector(V(T, 1, 0, 0), s * ehw * Math.cos(ang) * 0.86).addScaledVector(hup, ehh * Math.sin(ang) * 0.86);
    const e = new T.Mesh(eyeGeo, eyeMats[s > 0 ? 0 : 1]); e.position.copy(toLocal(head, wp)); e.rotation.set(-headPitch * 0.5, s * yaw, 0); head.add(e); eyes.push(e);
    const lid = new T.Mesh(lidGeo, lidMat); lid.rotation.x = -1.0; e.add(lid); lids.push(lid);
  }
  // nose
  if (!hoofed) {
    const nm = new T.MeshStandardMaterial({ color: coatOf(spec, 'nose'), roughness: 0.35 }); disp.push(nm);
    const ng = new T.SphereGeometry(1, 12, 8); disp.push(ng); const nose = new T.Mesh(ng, nm);
    nose.scale.set(mw * 0.62, mh * 0.42, mh * 0.35); nose.position.copy(toLocal(head, hc(1.0).addScaledVector(hup, mh * 0.18))); head.add(nose);
  } else {
    const nm = new T.MeshStandardMaterial({ color: 0x3a2a26, roughness: 0.6 }); disp.push(nm); const ng = new T.SphereGeometry(1, 10, 6); disp.push(ng);
    for (const s of [1, -1]) { const n = new T.Mesh(ng, nm); n.scale.set(mw * 0.18, mh * 0.2, mh * 0.12); n.position.copy(toLocal(head, hc(0.97).add(V(T, s * mw * 0.45, mh * 0.2, 0)))); head.add(n); }
  }
  // tongue (pink, or blue-black for the Chow)
  const tg = new T.BoxGeometry(mw * 0.9, mh * 0.12, Hl * m * 0.7); tg.translate(0, 0, Hl * m * 0.35); disp.push(tg);
  const tm = new T.MeshStandardMaterial({ color: P.tongue || 0xd8707a, roughness: 0.4 }); disp.push(tm);
  const tongue = new T.Mesh(tg, tm); tongue.position.copy(toLocal(jaw, hc(1 - m * 0.95, chh * 0.55 + mh * 0.55))); tongue.rotation.x = headPitch; jaw.add(tongue); tongue.visible = !hoofed;
  // hooves
  if (hoofed) {
    const hm = new T.MeshStandardMaterial({ color: group === 'horse' ? 0x2a2420 : 0x1e1a18, roughness: 0.55 }); disp.push(hm);
    for (const lg of legs) { const r = sh * 0.035 * P.leg; const hg = new T.CylinderGeometry(r * 0.95, r * 1.25, sh * 0.06, 12); disp.push(hg); const h = new T.Mesh(hg, hm); h.position.copy(toLocal(lg.f, V(T, lg.x, sh * 0.03, lg.z + r * 0.15))); lg.f.add(h); h.castShadow = true; }
  }
  // horns / antlers
  if (P.horns || P.antlers) {
    const am = new T.MeshStandardMaterial({ color: P.antlers ? 0x8a7458 : 0x6a5a48, roughness: 0.7 }); disp.push(am);
    const tube = (pts, r0, r1) => { const cur = new T.CatmullRomCurve3(pts); const g = new T.TubeGeometry(cur, 10, (r0 + r1) / 2, 6, false); disp.push(g); return g; };
    for (const s of [1, -1]) {
      const b0 = hc(0.16, chh * 0.55 - chh * 1.0).add(V(T, s * cw * 0.35, 0, 0)); const lb = toLocal(head, b0);
      const add = (pts, r) => { const mesh2 = new T.Mesh(tube(pts.map((p) => lb.clone().add(p)), r, r * 0.4), am); mesh2.castShadow = true; head.add(mesh2); };
      if (P.horns) add([V(T, 0, 0, 0), V(T, s * 0.02, Hl * 0.25, -Hl * 0.1), V(T, s * 0.05, Hl * 0.38, -Hl * 0.32)], Hl * 0.05);
      else {
        const H = P.antlers === 'sambar' ? Hl * 1.6 : Hl * 2.4;
        const main = [V(T, 0, 0, 0), V(T, s * H * 0.12, H * 0.35, -H * 0.12), V(T, s * H * 0.28, H * 0.7, -H * 0.12), V(T, s * H * 0.22, H, H * 0.05)];
        add(main, Hl * 0.05);
        add([V(T, s * H * 0.03, H * 0.1, -H * 0.03), V(T, s * H * 0.06, H * 0.2, H * 0.12), V(T, s * H * 0.07, H * 0.25, H * 0.25)], Hl * 0.035);
        add([V(T, s * H * 0.26, H * 0.66, -H * 0.12), V(T, s * H * 0.4, H * 0.82, -H * 0.2), V(T, s * H * 0.45, H * 0.95, -H * 0.18)], Hl * 0.03);
      }
    }
  }
  // saddle + bridle for riding horses
  let seat = null;
  if (spec.ride) {
    const lm = new T.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.55 }); const pad = new T.MeshStandardMaterial({ color: 0x2e4a6a, roughness: 0.9 }); disp.push(lm, pad);
    const sg = new T.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42); disp.push(sg);
    const seatW = V(T, 0, sh + D * 0.02, L * 0.12);
    const saddle = new T.Mesh(sg, lm); saddle.scale.set(W * 0.62, D * 0.35, L * 0.26); saddle.position.copy(toLocal(spine, seatW.clone().add(V(T, 0, -D * 0.33, 0)))); spine.add(saddle); saddle.castShadow = true;
    const blanket = new T.Mesh(sg, pad); blanket.scale.set(W * 0.66, D * 0.38, L * 0.3); blanket.position.copy(saddle.position).add(V(T, 0, -0.012, -0.01)); spine.add(blanket);
    const cant = new T.Mesh(new T.TorusGeometry(W * 0.22, 0.02, 6, 16, Math.PI), lm); disp.push(cant.geometry); cant.position.copy(saddle.position).add(V(T, 0, D * 0.3, -L * 0.2)); spine.add(cant);
    const pommel = new T.Mesh(new T.SphereGeometry(0.04, 8, 6), lm); disp.push(pommel.geometry); pommel.position.copy(saddle.position).add(V(T, 0, D * 0.33, L * 0.2)); spine.add(pommel);
    // stirrups
    const st = new T.TorusGeometry(0.06, 0.008, 6, 14); disp.push(st);
    const sm = new T.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 1, roughness: 0.35 }); disp.push(sm);
    for (const s of [1, -1]) { const strap = new T.Mesh(new T.BoxGeometry(0.02, D * 0.75, 0.035), lm); disp.push(strap.geometry); strap.position.copy(saddle.position).add(V(T, s * W * 0.6, -D * 0.25, 0)); spine.add(strap); const sp = new T.Mesh(st, sm); sp.position.copy(strap.position).add(V(T, s * 0.01, -D * 0.42, 0)); spine.add(sp); }
    // bridle: noseband + cheek straps + reins
    const bm = new T.MeshStandardMaterial({ color: 0x3a2010, roughness: 0.6 }); disp.push(bm);
    const nb = new T.Mesh(new T.TorusGeometry(1, 0.06, 6, 20), bm); disp.push(nb.geometry);
    const nbc = hc(0.72); nb.scale.set(mw * 1.2, mh * 1.15, mh * 1.15); nb.position.copy(toLocal(head, nbc)); nb.rotation.x = Math.PI / 2 - headPitch; nb.rotation.order = 'YXZ'; head.add(nb);
    for (const s of [1, -1]) { const cs = new T.Mesh(new T.BoxGeometry(0.012, 0.02, Hl * 0.58), bm); disp.push(cs.geometry); cs.position.copy(toLocal(head, hc(0.42).add(V(T, s * cw * 0.92, 0, 0)))); cs.rotation.x = headPitch * 0.2 - 0.6; head.add(cs); }
    seat = new T.Object3D(); seat.position.copy(toLocal(spine, seatW)); spine.add(seat);
  }

  /* ---- animation */
  const gait = G.createGait(spec.speeds || { walk: 1, trot: 2.4, canter: 4, gallop: 7 }, { legLen: (legs[0].a + legs[0].b + legs[0].c), hop: !!P.hop });
  const S = { blink: 2 + Math.random() * 3, blinkT: 0, earT: Math.random() * 4, earSide: 1, earAmt: 0, wag: 0, look: new T.Vector3(), lookW: 0, pose: { lie: 0, sit: 0, graze: 0, alertH: 0 }, shake: 0, t: 0, jawOpen: 0 };
  const lerp = (a, b, k) => a + (b - a) * k;
  const tailRest = tailBones.map(() => 0);
  /**
   * drive: { speed, state, dt, look: Vector3|null (world), wag 0..1, jaw 0..1, pant, eyesClosed, alert, earsBack, lie, sit, graze, shake, daylight }
   */
  function anim(dt, t, drv = {}) {
    S.t += dt;
    const gs = gait.update(drv.speed || 0, dt);
    const k = 1 - Math.exp(-dt * 4);
    S.pose.lie = lerp(S.pose.lie, drv.lie ? 1 : 0, k * 0.6); S.pose.sit = lerp(S.pose.sit, drv.sit ? 1 : 0, k * 0.8); S.pose.graze = lerp(S.pose.graze, drv.graze ? 1 : 0, k);
    S.pose.alertH = lerp(S.pose.alertH, drv.alert ? 1 : 0, k * 1.5);
    const lie = S.pose.lie, sit = S.pose.sit * (1 - lie), graze = S.pose.graze * (1 - lie) * (1 - sit);
    // body height & pitch
    const bob = gs.bob * (1 - lie);
    const legLen = legs[0].a + legs[0].b + legs[0].c;
    const lieDrop = lie * (legLen * 0.86); const sitDrop = sit * legLen * 0.45;
    root.position.set(0, bob - lieDrop - sitDrop * 0.5, 0);
    root.rotation.set(-gs.pitch * 0.6 - sit * 0.5, 0, 0);
    if (S.shake > 0 || drv.shake) { if (drv.shake && S.shake <= 0) S.shake = 1.4; }
    const shk = S.shake > 0 ? Math.sin(S.t * 52) * Math.min(1, S.shake) * 0.45 : 0; S.shake = Math.max(0, S.shake - dt);
    const und = gs.gait === 'walk' || gs.gait === 'trot' ? Math.sin(gs.phase * Math.PI * 2) * 0.05 : 0;
    pelvis.rotation.set(0, und, shk * 0.4);
    spine.rotation.set(gs.gait === 'gallop' ? Math.sin(gs.phase * Math.PI * 2) * 0.07 : 0, -und * 0.5, shk * 0.6);
    chest.rotation.set(sit * 0.25, -und * 0.5, shk);
    // breathing (faster when panting / after running)
    mats.uniforms.uBreath.value = Math.sin(S.t * (drv.pant ? 14 : 2.2)) * sh * (drv.pant ? 0.008 : 0.006);
    // legs: IK-planted feet (stance feet move back at body speed = planted on the ground)
    const fold = lie;
    for (let i = 0; i < 4; i++) {
      const lg = legs[[0, 1, 2, 3][i]]; const L = gs.legs[i]; const stride = gs.stride || 0;
      let fz = 0, fy = 0;
      if (gs.gait !== 'stand') {
        if (L.stance) fz = stride * 0.5 - L.u * stride; else { const e = L.u * L.u * (3 - 2 * L.u); fz = -stride * 0.5 + e * stride; fy = Math.sin(L.u * Math.PI) * legLen * (gs.gait === 'walk' ? 0.12 : 0.2); }
        fz *= 1 - lie;
      }
      const hipY = lg.y + root.position.y + (lg.front ? -lg.z * Math.sin(root.rotation.x) : -lg.z * Math.sin(root.rotation.x));
      let dx = fz + (lg.front ? 0 : -legLen * 0.04), dy = (fy + lg.c) - hipY * 0.94;
      if (!lg.front) dy += sit * legLen * 0.25;
      const [hA, kA] = G.twoBoneIK(lg.a, lg.b, dx, dy, lg.bend);
      const base = lg.front ? chest : pelvis;
      const parentPitch = (lg.front ? chest.rotation.x + spine.rotation.x : 0) + pelvis.rotation.x + root.rotation.x;
      let u = -hA - parentPitch, l = -kA, f = hA + kA;
      if (fold > 0.01) { // lying down: legs tucked
        u = lerp(u, lg.front ? -1.3 : 1.1, fold); l = lerp(l, lg.front ? 2.4 : -2.3, fold); f = lerp(f, lg.front ? -0.9 : 1.0, fold);
      }
      if (!lg.front && sit > 0.01) { u = lerp(u, 1.1, sit); l = lerp(l, -2.2, sit); f = lerp(f, 1.1, sit); }
      if (!L.stance && gs.gait !== 'stand') f += (lg.front ? 0.6 : -0.5) * Math.sin(L.u * Math.PI);
      lg.u.rotation.set(u, 0, 0); lg.l.rotation.set(l, 0, 0); lg.f.rotation.set(f, 0, 0);
      void base;
    }
    // neck & head: grazing lowers the head to the ground; look-at turns it
    let ny = 0, np = 0;
    if (drv.look && S.lookW >= 0) {
      const inv = mesh.matrixWorld.clone().invert(); const lp = drv.look.clone().applyMatrix4(inv); const hp = head.userData.world;
      ny = Math.atan2(lp.x - hp.x, lp.z - hp.z); np = -Math.atan2(lp.y - hp.y, Math.hypot(lp.x - hp.x, lp.z - hp.z));
      ny = Math.max(-1.1, Math.min(1.1, ny)); np = Math.max(-0.6, Math.min(0.6, np));
    }
    S.lookW = lerp(S.lookW, drv.look ? 1 : 0, k);
    const grazeP = graze * (hoofed ? 1.15 : 0.85) + (drv.sniff ? 0.5 : 0) - S.pose.alertH * 0.35;
    const groomY = drv.groom ? Math.sin(S.t * 0.7) * 1.2 : 0;
    neck1.rotation.set(grazeP * 0.75 + np * 0.3 * S.lookW + lie * 0.25, ny * 0.35 * S.lookW + groomY * 0.5, shk * 1.2);
    neck2.rotation.set(grazeP * 0.35 + np * 0.3 * S.lookW, ny * 0.3 * S.lookW + groomY * 0.4, 0);
    head.rotation.set(grazeP * 0.2 + np * 0.4 * S.lookW + (drv.eyesClosed ? 0.1 : 0) - sit * 0.3, ny * 0.35 * S.lookW, shk * 1.5 + (drv.tilt || 0));
    // jaw: chewing, barking, panting
    const chew = drv.chew ? (0.5 + 0.5 * Math.sin(S.t * 9)) * 0.25 : 0;
    S.jawOpen = lerp(S.jawOpen, Math.max(drv.jaw || 0, chew, drv.pant ? 0.35 + 0.05 * Math.sin(S.t * 14) : 0), 1 - Math.exp(-dt * 18));
    jaw.rotation.x = S.jawOpen * 0.5 + (gs.gait !== 'stand' ? Math.abs(Math.sin(gs.phase * Math.PI * 4)) * (P.jowl || 0) * 0.05 : 0);
    tongue.visible = !hoofed && (S.jawOpen > 0.15);
    tongue.rotation.x = headPitch + (drv.pant ? 0.25 : 0);
    // ears: flicks, perk when alert, back when fleeing or ridden fast
    S.earT -= dt; if (S.earT < 0) { S.earT = 1.5 + Math.random() * 5; S.earSide = Math.random() < 0.5 ? 1 : -1; S.earAmt = 1; }
    S.earAmt = Math.max(0, S.earAmt - dt * 5);
    const flick = Math.sin(S.earAmt * Math.PI) * 0.35;
    const back = drv.earsBack ? -0.7 : 0; const perk = S.pose.alertH * 0.3;
    earL.rotation.set(back + perk + (S.earSide > 0 ? flick : 0), 0, (drv.earsSoft ? 0.25 : 0));
    earR.rotation.set(back + perk + (S.earSide < 0 ? flick : 0), 0, -(drv.earsSoft ? 0.25 : 0));
    // tail: wag (dogs), sway with gait, swish (horses), flag (deer alarm), lowered when lying
    const wag = drv.wag || 0; S.wag = lerp(S.wag, wag, k);
    for (let i = 0; i < tailBones.length; i++) {
      const b = bones[tailBones[i]]; const ph = S.t * (group === 'dog' ? 12 : 3) - i * 0.6;
      const sway = Math.sin(gs.phase * Math.PI * 2 - i * 0.5) * 0.08 + Math.sin(S.t * 1.3 + i) * 0.05;
      const cattail = cat ? Math.sin(S.t * 1.1 - i * 0.8) * 0.18 * (1 + (drv.alert ? 2 : 0)) : 0;
      const swish = group === 'horse' ? Math.sin(S.t * 1.7 - i * 0.4) * 0.12 * (Math.sin(S.t * 0.31) > 0.6 ? 2 : 0.3) : 0;
      b.rotation.set(tailRest[i] + (group === 'deer' && drv.alert ? -0.6 : 0) + lie * 0.25, (Math.sin(ph) * 0.45 * S.wag) + sway + cattail + swish, 0);
    }
    // blink / eyes closed
    S.blink -= dt; if (S.blink < 0) { S.blink = 2 + Math.random() * 4; S.blinkT = 0.16; }
    S.blinkT = Math.max(0, S.blinkT - dt);
    const close = drv.eyesClosed ? 1 : S.blinkT > 0 ? Math.sin((S.blinkT / 0.16) * Math.PI) : 0;
    for (const lid of lids) lid.rotation.x = -1.05 + close * 1.55;
    // night eyeshine for cats and dogs (tapetum lucidum)
    const night = Math.max(0, 1 - (drv.daylight == null ? 1 : drv.daylight) * 1.6);
    if (cat || group === 'dog') for (const em of eyeMats) em.emissiveIntensity = night * (drv.facing || 0) * 0.9;
    mats.uniforms.uShake.value = shk;
  }
  function setShells(n) { if (!shells) return; const c = Math.max(0, Math.min(shells.userData.max, n | 0)); shells.visible = c > 0; shells.geometry.setDrawRange(0, shells.userData.indexPer * c); }
  setShells(nShellMax);
  const g2 = new T.Group(); g2.add(mesh);
  return {
    group: g2, mesh, shells, bones, named, legs, gait, seat, eyes, mats, setShells, anim, state: S,
    height: sh, length: L, headBone: head,
    dispose() { for (const d of disp) { try { d.dispose(); } catch (e) { /* ignore */ } } skeleton.dispose(); if (g2.parent) g2.parent.remove(g2); },
  };
}

function coatOf(spec, what) {
  const c = spec.coat || {}; const g = spec.group;
  if (what === 'nose') return g === 'cat' ? (c.points ? 0x3a2620 : c.base === 0x151313 ? 0x161212 : 0xc98a86) : g === 'rabbit' || g === 'guinea' ? 0xb88a86 : 0x161212;
  if (what === 'lid') return c.muzzle ? c.dark : c.base;
  return 0x222222;
}

module.exports = { buildQuadruped, makeFurMaterial, COAT_GLSL };
