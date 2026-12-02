'use strict';
/**
 * Tree renderer (B3): one shared wind/bark/leaf shader for every species, instanced per prototype + LOD,
 * dithered LOD cross-fades (no popping), captured billboard impostors for the far field, falling petals
 * (GPU-animated instanced particles) and petal carpets under flowering trees.
 *
 *   const ts = createTreeSystem(THREE, engine, { tier, parent, atlas: canvas, bark: {data,size,layers} })
 *   const p = ts.addPrototype(speciesId, lodsMeshData)   ·  ts.addTree({ proto, x, y, z, rot, scale, tint })
 *   yield* ts.finalize()   (time-sliced: builds meshes + captures impostors)
 *   ts.update(dt, camera)  ·  ts.dispose()  ·  ts.stats()
 *
 * Wind reads engine.globals (uTime, uWindDir, uWindSpeed, uGust, uWet, uCamPos) by reference — the weather
 * service drives them; defaults apply until it lands. Hierarchical: trunk bend (height²), branch sway (per-vertex
 * phase), leaf flutter (card tip weight), travelling gust wave across the campus.
 */
const SP = require('./species.js');

const GLSL_COMMON = /* glsl */`
attribute vec4 aWind;
attribute vec2 aKind;
uniform float uTime; uniform vec2 uWindDir; uniform float uWindSpeed; uniform float uGust; uniform float uWet;
uniform vec3 uCamPos; uniform vec4 uFade; uniform float uWindScale;
varying vec2 vKind; varying vec2 vFadeIO; varying vec2 vUvT; varying vec3 vWN; varying vec3 vWP;
vec3 treeWind(vec3 p, vec3 ip, float iph) {
  float ws = uWindSpeed * uWindScale;
  vec2 wd = normalize(uWindDir + vec2(1e-5));
  vec2 wp = vec2(-wd.y, wd.x);
  float wave = 0.5 + 0.5 * sin(dot(ip.xz, wd) * 0.07 - uTime * (0.9 + ws * 0.09));
  float str = ws * 0.05 * (0.5 + 0.7 * wave + 1.1 * uGust) + 0.012 * uWindScale;
  float tH = aWind.x; float lever = p.y;
  vec2 bend = wd * (str * 0.075 * lever * tH) * (1.0 + 0.35 * sin(uTime * (0.9 + 0.25 * iph) + iph * 6.2831));
  bend += wp * sin(uTime * 0.63 + iph * 9.0) * str * 0.02 * lever * tH;
  float ph = aWind.z * 6.2831 + iph * 6.2831;
  float sway = aWind.y * (0.05 + str * 0.65) * sin(uTime * (1.6 + 0.6 * aWind.z) + ph);
  vec3 off = vec3(bend.x, 0.0, bend.y);
  off += vec3(mix(wd, wp, 0.5 + 0.5 * sin(ph)) * sway, 0.0).xzy * vec3(1.0, 0.0, 1.0);
  off.y += sway * 0.35 * sin(ph * 1.3);
  float fl = aWind.w * (0.018 + str * 0.12) * sin(uTime * (7.0 + 4.0 * aWind.z) + ph * 7.0 + p.x * 2.1 + p.z * 1.7);
  off += normal * fl;
  off.y -= length(bend) * tH * 0.12;
  off.y -= aWind.w * uWet * 0.06;
  return off;
}
`;

const FRAG_COMMON = /* glsl */`
uniform sampler2D uLeafAtlas; uniform highp sampler2DArray uBark; uniform float uCapture; uniform float uTrans; uniform float uFloraWet;
varying vec2 vKind; varying vec2 vFadeIO; varying vec2 vUvT; varying vec3 vWN; varying vec3 vWP;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
vec3 bumpN(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
`;

function makeTreeMaterial(THREE, U, fade, opts) {
  opts = opts || {};
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  const uFade = { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) };
  m.userData.uFade = uFade;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uFade, uFloraWet: U.uWet });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_COMMON)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = vec3(position);
        vec3 ip = vec3(instanceMatrix[3]);
        float iph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float idist = length(ip.xz - uCamPos.xz);
        vFadeIO = vec2(smoothstep(uFade.x, uFade.y, idist), smoothstep(uFade.z, uFade.w, idist));
        vKind = aKind; vUvT = uv;
        mat3 fim = mat3(instanceMatrix); float s2 = dot(fim[0], fim[0]);
        vec3 woff = treeWind(position, ip, iph);
        transformed += (transpose(fim) * woff) / s2;
        vWN = normalize(fim * normal);
        vWP = (instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_COMMON)
      .replace('#include <map_fragment>', /* glsl */`
        vec4 leafT = texture2D(uLeafAtlas, vUvT);
        vec4 barkT = texture(uBark, vec3(vUvT, vKind.y));
        float barkH = barkT.a;
        vec2 dH = vec2(dFdx(barkH), dFdy(barkH));
        bool isBark = vKind.x < 0.5;
        vec4 texel = isBark ? vec4(barkT.rgb, 1.0) : leafT;
        if (isBark) {
          float mossN = vnoise(vWP.xz * 1.7 + vWP.y * 2.3) * 0.6 + vnoise(vWP.xz * 6.0 + vWP.y * 5.0) * 0.4;
          float moss = smoothstep(0.35, 0.8, -vWN.z * 0.55 + mossN * 0.7 - 0.1) * (1.0 - smoothstep(0.4, 3.2, vWP.y)) * smoothstep(0.25, 0.55, 1.0 - barkH * 0.6);
          texel.rgb = mix(texel.rgb, vec3(0.16, 0.24, 0.07), moss * 0.85);
        }
        diffuseColor *= texel;
        diffuseColor.rgb *= mix(1.0, 0.8, uFloraWet * (isBark ? 1.0 : 0.45));`)
      .replace('#include <alphatest_fragment>', /* glsl */`
        if (!isBark && diffuseColor.a < 0.5) discard;
        float dn = ign(gl_FragCoord.xy);
        if (vFadeIO.x <= dn || vFadeIO.y > dn) discard;`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float roughnessFactor = isBark ? 0.72 + 0.25 * (1.0 - barkH) : (vKind.x > 1.5 ? 0.62 : 0.5);
        roughnessFactor = mix(roughnessFactor, 0.18, uFloraWet * 0.8);`)
      .replace('#include <normal_fragment_maps>', /* glsl */`
        if (isBark) normal = bumpN(-vViewPosition, normal, dH * 2.2, faceDirection);
        else normal = normalize(vNormal);`)
      .replace('#include <opaque_fragment>', /* glsl */`
        #if NUM_DIR_LIGHTS > 0
        if (!isBark) {
          vec3 Ld = directionalLights[0].direction; vec3 Vd = normalize(vViewPosition);
          float back = pow(clamp(dot(-Vd, Ld), 0.0, 1.0), 3.0);
          float wrap = clamp(dot(-normal, Ld) * 0.5 + 0.5, 0.0, 1.0);
          outgoingLight += diffuseColor.rgb * directionalLights[0].color * (back * 1.4 + wrap * 0.18) * uTrans * vColor.r;
        }
        #endif
        #include <opaque_fragment>
        if (uCapture > 0.5) gl_FragColor = vec4(diffuseColor.rgb, 1.0);`);
  };
  m.customProgramCacheKey = () => 'zehn-tree-v1';
  return m;
}

function makeTreeDepthMaterial(THREE, U, fade, uFadeShared) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  const uFade = uFadeShared || { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uFade });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + GLSL_COMMON)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = vec3(position);
        vec3 ip = vec3(instanceMatrix[3]);
        float iph = fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453);
        float idist = length(ip.xz - uCamPos.xz);
        vFadeIO = vec2(smoothstep(uFade.x, uFade.y, idist), smoothstep(uFade.z, uFade.w, idist));
        vKind = aKind; vUvT = uv;
        mat3 fim = mat3(instanceMatrix); float s2 = dot(fim[0], fim[0]);
        transformed += (transpose(fim) * treeWind(position, ip, iph)) / s2;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uLeafAtlas;\nvarying vec2 vKind; varying vec2 vFadeIO; varying vec2 vUvT;\nfloat ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }')
      .replace('#include <alphatest_fragment>', /* glsl */`
        if (vKind.x > 0.5 && texture2D(uLeafAtlas, vUvT).a < 0.5) discard;
        float dn = ign(gl_FragCoord.xy);
        if (vFadeIO.x <= dn || vFadeIO.y > dn) discard;`);
  };
  m.customProgramCacheKey = () => 'zehn-tree-depth-v1';
  return m;
}

/* ------------------------------------------------------------ impostor material (cylindrical billboards) */
function makeImpostorMaterial(THREE, U, atlasTex, grid, fade) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  const uFade = { value: new THREE.Vector4(fade[0], fade[1], fade[2], fade[3]) };
  m.userData.uFade = uFade;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uCamPos: U.uCamPos, uTime: U.uTime, uWindSpeed: U.uWindSpeed, uWindDir: U.uWindDir, uImp: { value: atlasTex }, uGrid: { value: grid }, uFade });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aImpP; attribute vec3 aImpS; uniform vec3 uCamPos; uniform float uTime; uniform float uWindSpeed; uniform vec2 uWindDir; uniform float uGrid; uniform vec4 uFade;\nvarying vec2 vImpUv; varying vec2 vFadeIO; varying float vImpTint;')
      .replace('#include <beginnormal_vertex>', /* glsl */`
        vec3 ip = aImpP.xyz;
        float bw = aImpS.x, bh = aImpS.y;
        vec3 toCam = uCamPos - ip; toCam.y = 0.0; toCam = normalize(toCam + vec3(1e-4, 0.0, 0.0));
        vec3 rightV = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 objectNormal = normalize(rightV * position.x * 1.3 + vec3(0.0, 1.0, 0.0) * (position.y - 0.35) * 0.9 + toCam * 0.75);`)
      .replace('#include <begin_vertex>', /* glsl */`
        float sway = sin(uTime * 0.8 + ip.x * 0.3) * uWindSpeed * 0.006 * position.y * bh;
        vec3 transformed = ip + rightV * position.x * bw + vec3(0.0, 1.0, 0.0) * position.y * bh + vec3(uWindDir.x, 0.0, uWindDir.y) * sway;
        float cell = aImpP.w; vec2 cxy = vec2(mod(cell, uGrid), floor(cell / uGrid));
        vImpUv = (cxy + vec2(position.x + 0.5, position.y)) / uGrid;
        vImpTint = aImpS.z;
        float idist = length(ip.xz - uCamPos.xz);
        vFadeIO = vec2(smoothstep(uFade.x, uFade.y, idist), smoothstep(uFade.z, uFade.w, idist));`)
      .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize((viewMatrix * vec4(objectNormal, 0.0)).xyz);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uImp; varying vec2 vImpUv; varying vec2 vFadeIO; varying float vImpTint;\nfloat ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }')
      .replace('#include <map_fragment>', 'vec4 it = texture2D(uImp, vImpUv); diffuseColor *= it; diffuseColor.rgb *= vImpTint;')
      .replace('#include <alphatest_fragment>', 'if (diffuseColor.a < 0.4) discard; float dn = ign(gl_FragCoord.xy); if (vFadeIO.x <= dn || vFadeIO.y > dn) discard;');
  };
  m.customProgramCacheKey = () => 'zehn-tree-impostor-v2';
  return m;
}

function toGeometry(THREE, md) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(md.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(md.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(md.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(md.color, 3));
  g.setAttribute('aWind', new THREE.BufferAttribute(md.wind, 4));
  g.setAttribute('aKind', new THREE.BufferAttribute(md.kind, 2));
  g.setIndex(new THREE.BufferAttribute(md.index, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

function createTreeSystem(THREE, engine, opts) {
  const tier = SP.tierOf(opts.tier);
  const G = (engine && engine.globals) || {};
  const gu = (k, v) => G[k] || { value: v };
  const owned = { geos: [], mats: [], tex: [], rts: [] };
  const group = new THREE.Group(); group.name = 'flora:trees'; opts.parent.add(group);

  // shared textures
  const atlasTex = new THREE.CanvasTexture(opts.atlas); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = 4;
  atlasTex.minFilter = THREE.LinearMipmapLinearFilter; atlasTex.generateMipmaps = true; owned.tex.push(atlasTex);
  const bk = opts.bark;
  const barkTex = new THREE.DataArrayTexture(bk.data, bk.size, bk.size, bk.layers);
  barkTex.format = THREE.RGBAFormat; barkTex.type = THREE.UnsignedByteType; barkTex.colorSpace = THREE.SRGBColorSpace;
  barkTex.wrapS = barkTex.wrapT = THREE.RepeatWrapping; barkTex.minFilter = THREE.LinearMipmapLinearFilter; barkTex.magFilter = THREE.LinearFilter;
  barkTex.generateMipmaps = true; barkTex.needsUpdate = true; owned.tex.push(barkTex);

  const U = {
    uTime: gu('uTime', 0), uWindDir: gu('uWindDir', new THREE.Vector2(1, 0)), uWindSpeed: gu('uWindSpeed', 2), uGust: gu('uGust', 0), uWet: gu('uWet', 0),
    uCamPos: gu('uCamPos', new THREE.Vector3()), uWindScale: { value: 1 }, uLeafAtlas: { value: atlasTex }, uBark: { value: barkTex },
    uCapture: { value: 0 }, uTrans: { value: 0.55 },
  };
  const L = SP.LOD_DIST[tier], h = SP.LOD_BAND / 2;
  const fades = [[-2, -1, L[0] - h, L[0] + h], [L[0] - h, L[0] + h, L[1] - h, L[1] + h], [L[1] - h, L[1] + h, L[2] - h, L[2] + h]];
  const mats = fades.map((f) => makeTreeMaterial(THREE, U, f));
  const depthMats = fades.map((f, i) => makeTreeDepthMaterial(THREE, U, f, mats[i].userData.uFade));
  owned.mats.push(...mats, ...depthMats);

  const protos = []; const trees = [];
  let impostors = null, impCell = null, impGridN = 1;

  function addPrototype(speciesId, lods) {
    const p = { id: protos.length, species: speciesId, lods, geos: null, meshes: [], inst: [], height: lods[0].height, radius: lods[0].radius, perches: lods[0].perches };
    protos.push(p); return p.id;
  }
  function addTree(t) {
    const p = protos[t.proto];
    const m = new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y || 0, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot || 0), new THREE.Vector3(t.scale, t.scale, t.scale));
    const tr = { proto: t.proto, x: t.x, y: t.y || 0, z: t.z, rot: t.rot || 0, scale: t.scale, m: m.elements.slice(), tint: t.tint || new THREE.Color(1, 1, 1), radius: (p.radius + 1) * t.scale, height: p.height * t.scale, lodMask: 0 };
    trees.push(tr); p.inst.push(trees.length - 1); return tr;
  }

  function* finalize() {
    for (const p of protos) {
      p.geos = p.lods.map((md) => { const g = toGeometry(THREE, md); owned.geos.push(g); return g; });
      const n = Math.max(1, p.inst.length);
      p.meshes = p.geos.map((g, k) => {
        const im = new THREE.InstancedMesh(g, mats[k], n); im.name = 'tree:' + p.species + ':lod' + k;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.count = 0; im.visible = false;
        im.castShadow = k < 2; im.receiveShadow = true; im.customDepthMaterial = depthMats[k];
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
        group.add(im); return im;
      });
      p.lods = null; // free the typed arrays' JS references (geometry keeps them)
      yield 'proto:' + p.species;
    }
    yield* captureImpostors();
  }

  /** Render each prototype's LOD1 (wind off, unlit albedo) into an atlas cell; build one billboard InstancedMesh. */
  function* captureImpostors() {
    const r = engine && engine.renderer; if (!r || !protos.length) return;
    impGridN = Math.ceil(Math.sqrt(protos.length));
    const cell = tier === 'low' ? 128 : tier === 'medium' ? 192 : 256;
    const size = impGridN * cell;
    const rt = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    rt.texture.colorSpace = THREE.NoColorSpace; owned.rts.push(rt);
    const scn = new THREE.Scene(); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    const prevTarget = r.getRenderTarget(); const prevColor = new THREE.Color(); r.getClearColor(prevColor); const prevAlpha = r.getClearAlpha();
    const prevAuto = r.autoClear; const prevShadow = r.shadowMap.enabled;
    U.uCapture.value = 1; U.uWindScale.value = 0;
    impCell = [];
    try {
      r.shadowMap.enabled = false;
      r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(true, true, true);
      for (const p of protos) {
        const g = p.geos[1]; const bb = g.boundingBox;
        const halfW = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z)) * 1.02;
        const y0 = Math.min(0, bb.min.y), y1 = bb.max.y * 1.02; const H = y1 - y0;
        const ext = Math.max(halfW * 2, H);
        const im = new THREE.InstancedMesh(g, mats[0], 1); im.setMatrixAt(0, new THREE.Matrix4()); im.frustumCulled = false;
        // material 0 fades nothing within 0 m; camera position for fade uses uCamPos → keep idist small by placing uCamPos at origin
        const prevCam = U.uCamPos.value.clone(); U.uCamPos.value.set(0, 0, 0);
        scn.add(im);
        cam.left = -ext / 2; cam.right = ext / 2; cam.bottom = y0; cam.top = y0 + ext; cam.position.set(0, 0, 80); cam.lookAt(0, 0, 0); cam.position.set(0, 0, 80);
        cam.near = 1; cam.far = 200; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
        const cx = (p.id % impGridN) * cell, cy = Math.floor(p.id / impGridN) * cell;
        rt.viewport.set(cx, cy, cell, cell); rt.scissor.set(cx, cy, cell, cell); rt.scissorTest = true;
        r.setRenderTarget(rt);
        r.render(scn, cam);
        scn.remove(im); im.dispose();
        U.uCamPos.value.copy(prevCam);
        impCell.push({ w: ext, h: ext, y0 });
        yield 'impostor:' + p.species;
      }
    } finally {
      rt.scissorTest = false; rt.viewport.set(0, 0, size, size);
      U.uCapture.value = 0; U.uWindScale.value = 1;
      r.setRenderTarget(prevTarget); r.setClearColor(prevColor, prevAlpha); r.autoClear = prevAuto; r.shadowMap.enabled = prevShadow;
    }
    const plane = new THREE.PlaneGeometry(1, 1); plane.translate(0, 0.5, 0);
    const quad = new THREE.InstancedBufferGeometry(); quad.index = plane.index; quad.setAttribute('position', plane.attributes.position); quad.setAttribute('normal', plane.attributes.normal); quad.setAttribute('uv', plane.attributes.uv);
    owned.geos.push(quad, plane);
    const nT = Math.max(1, trees.length);
    const aP = new THREE.InstancedBufferAttribute(new Float32Array(nT * 4), 4); aP.setUsage(THREE.DynamicDrawUsage);
    const aS = new THREE.InstancedBufferAttribute(new Float32Array(nT * 3), 3); aS.setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute('aImpP', aP); quad.setAttribute('aImpS', aS); quad.instanceCount = 0; quad.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const impMat = makeImpostorMaterial(THREE, U, rt.texture, impGridN, [L[2] - h, L[2] + h, 1e5, 1e5 + 1]); owned.mats.push(impMat);
    impostors = new THREE.Mesh(quad, impMat); impostors.name = 'tree:impostors';
    impostors.frustumCulled = false; impostors.castShadow = false; impostors.receiveShadow = true; impostors.visible = false;
    impostors.userData.aP = aP; impostors.userData.aS = aS;
    group.add(impostors);
  }

  /* ---------- per-frame LOD + culling */
  const frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere(), _m = new THREE.Matrix4();
  let lastStats = { drawn: [0, 0, 0, 0] };
  function update(camera) {
    if (!camera || !protos.length || !protos[0].meshes.length) return;
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
    const cx = camera.position.x, cz = camera.position.z;
    for (const p of protos) for (const m of p.meshes) m.count = 0;
    let ni = 0; const drawn = [0, 0, 0, 0];
    const imp = impostors; const impP = imp ? imp.userData.aP.array : null; const impS = imp ? imp.userData.aS.array : null;
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i]; if (t.height === 0) continue; const d = Math.hypot(t.x - cx, t.z - cz);
      sph.center.set(t.x, t.y + t.height * 0.5, t.z); sph.radius = Math.max(t.radius, t.height * 0.6);
      if (d > 45 && !frustum.intersectsSphere(sph)) continue;
      const lods = SP.lodsFor(tier, d);
      const p = protos[t.proto];
      for (const k of lods) {
        if (k < 3) {
          const m = p.meshes[k]; const j = m.count++;
          m.instanceMatrix.array.set(t.m, j * 16); m.instanceColor.array[j * 3] = t.tint.r; m.instanceColor.array[j * 3 + 1] = t.tint.g; m.instanceColor.array[j * 3 + 2] = t.tint.b;
          drawn[k]++;
        } else if (imp && impCell) {
          const c = impCell[t.proto]; const s = t.scale;
          impP[ni * 4] = t.x; impP[ni * 4 + 1] = t.y + c.y0 * s; impP[ni * 4 + 2] = t.z; impP[ni * 4 + 3] = t.proto;
          impS[ni * 3] = c.w * s; impS[ni * 3 + 1] = c.h * s; impS[ni * 3 + 2] = (t.tint.r + t.tint.g + t.tint.b) / 3; ni++; drawn[3]++;
        }
      }
    }
    for (const p of protos) for (const m of p.meshes) { m.visible = m.count > 0; if (m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
    if (imp) { imp.geometry.instanceCount = ni; imp.visible = ni > 0; if (ni) { imp.userData.aP.needsUpdate = true; imp.userData.aS.needsUpdate = true; } }
    lastStats = { drawn };
  }

  function dispose() {
    for (const g of owned.geos) g.dispose(); for (const m of owned.mats) m.dispose(); for (const t of owned.tex) t.dispose(); for (const rt of owned.rts) rt.dispose();
    if (group.parent) group.parent.remove(group);
  }

  return {
    group, protos, trees, U, addPrototype, addTree, finalize, update, dispose,
    stats: () => ({ prototypes: protos.length, trees: trees.length, drawn: lastStats.drawn, triangles: protos.reduce((a, p) => a + (p.geos ? p.geos[0].index.count / 3 : 0), 0) }),
  };
}

/* ------------------------------------------------------------ falling petals (GPU animated) */
function createPetals(THREE, engine, opts) {
  const G = (engine && engine.globals) || {};
  const U = { uTime: G.uTime || { value: 0 }, uWindDir: G.uWindDir || { value: new THREE.Vector2(1, 0) }, uWindSpeed: G.uWindSpeed || { value: 2 }, uGust: G.uGust || { value: 0 }, uAtlas: { value: opts.atlasTex }, uRate: { value: 1 } };
  const n = opts.count;
  const base = new THREE.PlaneGeometry(0.06, 0.08);
  const geo = new THREE.InstancedBufferGeometry(); geo.index = base.index; geo.attributes.position = base.attributes.position; geo.attributes.normal = base.attributes.normal; geo.attributes.uv = base.attributes.uv;
  const aSrc = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); aSrc.setUsage(THREE.DynamicDrawUsage);
  const aRnd = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
  const aType = new THREE.InstancedBufferAttribute(new Float32Array(n), 1); aType.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n * 4; i++) aRnd.array[i] = Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
  geo.setAttribute('aSrc', aSrc); geo.setAttribute('aRnd', aRnd); geo.setAttribute('aType', aType); geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSrc; attribute vec4 aRnd; attribute float aType; uniform float uTime; uniform vec2 uWindDir; uniform float uWindSpeed; uniform float uGust;\nvarying vec2 vPUv; varying float vPFade;\nmat3 rotA(vec3 a, float t){ a = normalize(a); float c = cos(t), s = sin(t), k = 1.0 - c; return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }')
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float life = 11.0 + aRnd.x * 7.0;
        float ph = fract((uTime + aRnd.y * 97.0) / life);
        float tt = ph * life;
        float y0 = aSrc.z * (0.45 + 0.5 * aRnd.z);
        float vfall = 0.55 + 0.35 * aRnd.w;
        float tLand = y0 / vfall;
        float tf = min(tt, tLand);
        float ang = aRnd.x * 6.2831; float rr = aSrc.w * sqrt(aRnd.w);
        vec2 start = aSrc.xy + vec2(cos(ang), sin(ang)) * rr;
        vec2 wdir = normalize(uWindDir + vec2(1e-5));
        vec2 drift = wdir * (uWindSpeed * 0.32 + 0.15 + uGust * 0.8) * tf * (0.6 + 0.4 * aRnd.z) + vec2(sin(tf * 1.9 + aRnd.x * 6.0), cos(tf * 1.6 + aRnd.y * 6.0)) * 0.45;
        float landed = step(tLand, tt);
        float y = max(0.03, y0 - tf * vfall);
        vPFade = 1.0 - smoothstep(0.86, 1.0, ph);
        mat3 R = landed > 0.5 ? rotA(vec3(1.0, 0.0, 0.0), -1.5708) * rotA(vec3(0.0, 0.0, 1.0), aRnd.y * 6.28) : rotA(vec3(aRnd.x - 0.5, aRnd.y - 0.5, aRnd.z), tf * (2.5 + aRnd.w * 3.0));
        vec3 objectNormal = R * normal;
        vec2 cell = vec2(mod(aType, 2.0), floor(aType / 2.0));
        vPUv = vec2(0.75, 0.0) + (cell + uv) * 0.125;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = R * (position * (0.8 + 0.5 * aRnd.z) * vPFade) + vec3(start.x + drift.x, y, start.y + drift.y);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uAtlas; varying vec2 vPUv; varying float vPFade;')
      .replace('#include <map_fragment>', 'vec4 pt = texture2D(uAtlas, vPUv); if (pt.a < 0.5) discard; diffuseColor *= pt;');
  };
  mat.customProgramCacheKey = () => 'zehn-petals-v1';
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.name = 'flora:petals'; mesh.castShadow = false; mesh.receiveShadow = true;
  opts.parent.add(mesh);
  // petals atlas sub-cell (cell 15 occupies u 0.75..1, v 0..0.25 → 2×2 sub-cells of 0.125)
  const emitters = opts.emitters; // [{x,z,h,r,type,rate}]
  let lastX = 1e9, lastZ = 1e9;
  function assign(cx, cz) {
    const near = emitters.map((e) => ({ e, d: Math.hypot(e.x - cx, e.z - cz) })).filter((o) => o.d < 70).sort((a, b) => a.d - b.d).slice(0, 24);
    if (!near.length) { geo.instanceCount = 0; return; }
    let wsum = 0; for (const o of near) wsum += o.e.rate * (o.e.r + 1);
    let i = 0;
    for (const o of near) {
      const k = Math.round((n * o.e.rate * (o.e.r + 1)) / wsum);
      for (let j = 0; j < k && i < n; j++, i++) { aSrc.array.set([o.e.x, o.e.z, o.e.h, o.e.r], i * 4); aType.array[i] = o.e.type; }
    }
    geo.instanceCount = i; aSrc.needsUpdate = true; aType.needsUpdate = true;
  }
  return {
    mesh, U,
    update(camera) { if (!camera) return; const p = camera.position; if (Math.hypot(p.x - lastX, p.z - lastZ) > 15) { lastX = p.x; lastZ = p.z; assign(p.x, p.z); } },
    dispose() { geo.dispose(); base.dispose(); mat.dispose(); if (mesh.parent) mesh.parent.remove(mesh); },
    get count() { return geo.instanceCount; },
  };
}

module.exports = { createTreeSystem, createPetals, makeTreeMaterial, toGeometry };
