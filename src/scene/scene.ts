import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import type { Plan, Rect } from '../model/types.ts';
import { type Frame, type Geo, openWalls, roofShape, wallFrame } from '../model/geometry.ts';
import { requiredYards } from '../model/rules.ts';
import { formatLength } from '../model/units.ts';
import type { Change } from '../model/versions.ts';
import { type Editing, type EditorEvents, createEditor } from './editor.ts';
import { buildHouse, seeThrough } from './house.ts';
import { buildLot } from './lot.ts';
import { type Materials, materials } from './materials.ts';
import { disposeGroup } from './shapes.ts';
import { buildSunroom } from './sunroom.ts';

/** What the 3D view shows: the house as it is now, the open version, or both with the new parts see-through. */
export type Show = 'now' | 'next' | 'both';
export type View = 'bird' | 'top' | 'street' | 'front' | 'back' | 'left' | 'right' | 'sunroom' | 'inside';
export interface Options {
  show: Show;
  dims: boolean;
  setbacks: boolean;
  month: number;
  hour: number;
}
export type Scene = ReturnType<typeof createScene>;
interface Snapshot {
  plan: Plan;
  geo: Geo;
}

const EYE = 1.62,
  LAT = 42.777,
  LON = -81.193; // St. Thomas
const rad = Math.PI / 180;

/** Sun height and compass direction (radians) at a clock hour in St. Thomas. */
export function sunPosition(month: number, hour: number) {
  const day = [15, 46, 74, 105, 135, 172, 196, 227, 258, 288, 319, 355][month];
  const b = (2 * Math.PI * (day - 81)) / 364;
  const eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const zone = month >= 2 && month <= 9 ? -4 : -5; // daylight time, March to October
  const solar = hour + (4 * (LON - 15 * zone) + eot) / 60;
  const dec = 23.45 * rad * Math.sin(b),
    H = 15 * (solar - 12) * rad,
    la = LAT * rad;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(
    -Math.sin(H) * Math.cos(dec),
    Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.sin(la) * Math.cos(H),
  );
  return { alt, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}

export function createScene(host: HTMLElement, options: Options, on: EditorEvents & { walk(walking: boolean): void }) {
  const ended = new AbortController(),
    { signal } = ended;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.6;
  host.append(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '3D model of the house');

  const scene = new THREE.Scene(),
    fog = (scene.fog = new THREE.Fog('#cfdbe2', 90, 230));
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
  const orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = true;
  orbit.maxPolarAngle = Math.PI / 2 - 0.01;
  orbit.minDistance = 1;
  orbit.maxDistance = 120;
  orbit.listenToKeyEvents(canvas as unknown as Window);

  const sky = new Sky();
  sky.scale.setScalar(900);
  sky.material.uniforms.rayleigh.value = 1.2;
  sky.material.uniforms.mieCoefficient.value = 0.008;
  sky.material.uniforms.mieDirectionalG.value = 0.8;
  scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff3df', 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 160 });
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight('#f3f1ea', '#7d7a66', 1.5);
  scene.add(hemi);
  const pmrem = new THREE.PMREMGenerator(renderer),
    envScene = new THREE.Scene(),
    envSky = new Sky();
  envSky.scale.setScalar(900);
  envSky.material.uniforms = sky.material.uniforms;
  envScene.add(envSky);
  let env: THREE.WebGLRenderTarget | null = null;

  let plan: Plan,
    geo: Geo,
    now: Snapshot,
    change: Change,
    M: Materials,
    overlay: THREE.Group | null = null,
    dirty = true,
    failing = new Set<string>();
  let parts: { lot: THREE.Group; house: THREE.Group; sunroom: THREE.Group; ghost: THREE.Group } | null = null,
    standing: { key: string; mats: Materials; group: THREE.Group } | null = null;
  const opts = { ...options };
  const room = () => opts.show !== 'now' && plan.sunroom.show;
  const seen = () => (opts.show === 'now' ? now : { plan, geo });
  const W = (x: number, z: number): [number, number] => [
    x - plan.property.lotWidth / 2,
    plan.property.lotDepth / 2 - z,
  ];

  function setSun() {
    const { alt, az } = sunPosition(opts.month, opts.hour);
    // The street is toward +z, which is `frontFaces` degrees clockwise from north.
    const rel = az - (plan?.property.frontFaces ?? 180) * rad;
    // Facing the street from the house, clockwise is to the viewer's right, which is -x in this scene.
    const dir = new THREE.Vector3(-Math.sin(rel) * Math.cos(alt), Math.sin(alt), Math.cos(rel) * Math.cos(alt));
    sun.position.copy(dir).multiplyScalar(70);
    const up = Math.max(0, Math.sin(alt)),
      low = Math.min(1, up / 0.35);
    sun.visible = alt > 0;
    sun.intensity = 4.6 * Math.min(1, up / 0.12);
    sun.color.set('#ffb570').lerp(new THREE.Color('#fff4e3'), low);
    hemi.intensity = 0.25 + 1.75 * Math.min(1, Math.max(0, (alt / rad + 6) / 18));
    sky.material.uniforms.sunPosition.value.copy(dir);
    fog.color.set('#20262e').lerp(new THREE.Color('#cfdbe2'), Math.min(1, Math.max(0, (alt / rad + 6) / 14)));
    env?.dispose();
    env = pmrem.fromScene(envScene, 0, 0.1, 1000);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.07;
    dirty = true;
  }

  function label(text: string, pos: THREE.Vector3, bad = false) {
    const c = document.createElement('canvas'),
      g = c.getContext('2d')!,
      font = '600 44px "Public Sans Variable", system-ui, sans-serif';
    g.font = font;
    const w = g.measureText(text).width + 44;
    c.width = w;
    c.height = 72;
    g.font = font;
    g.fillStyle = bad ? '#b3261e' : '#14263a';
    g.beginPath();
    g.roundRect(0, 0, w, 72, 14);
    g.fill();
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(text, 22, 38);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map, depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false }),
    );
    s.scale.set((0.026 * w) / 72, 0.026, 1);
    s.position.copy(pos);
    s.renderOrder = 10;
    return s;
  }
  const strip = (a: THREE.Vector3, b: THREE.Vector3, color: string, width = 0.06, y = 0.05, through = false) => {
    const len = a.distanceTo(b);
    if (len < 0.01) return new THREE.Group();
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.02, width),
      new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: false, depthTest: !through, transparent: through }),
    );
    m.renderOrder = through ? 9 : 0;
    m.position.copy(a).add(b).multiplyScalar(0.5).setY(y);
    m.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    return m;
  };
  function rebuildOverlay() {
    if (overlay) disposeGroup(overlay);
    const layer = (overlay = new THREE.Group());
    scene.add(layer);
    dirty = true;
    const lot = plan.property,
      u = plan.units,
      P = (x: number, z: number, y = 0) => {
        const [a, b] = W(x, z);
        return new THREE.Vector3(a, y, b);
      };
    const loop = (x0: number, x1: number, z0: number, z1: number, color: string, width: number) => {
      const c = [P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1)];
      c.forEach((p, i) => layer.add(strip(p, c[(i + 1) % 4], color, width)));
    };
    if (opts.setbacks || opts.dims) loop(0, lot.lotWidth, 0, lot.lotDepth, '#ffffff', 0.09);
    if (opts.setbacks) {
      const r = requiredYards(plan);
      loop(r.left, lot.lotWidth - r.right, r.front, lot.lotDepth - r.back, failing.size ? '#d93a2f' : '#1d6fd1', 0.12);
      layer.add(
        label(
          lot.measured ? 'Build inside this line' : 'Build inside this line (estimated lot)',
          P(lot.lotWidth / 2, lot.lotDepth - r.back, 0.3),
          failing.size > 0,
        ),
      );
    }
    if (opts.dims && !room()) {
      // the house on its own: every wall, the new doors and windows, then the roof heights
      const { house } = seen().plan,
        own = { ...house, sections: house.sections.filter((s) => !s.detached) },
        color = '#14263a';
      const across = (f: Frame, u0: number, u1: number, y: number, text: string) => {
        const at = (u: number) =>
            P(f.origin[0] + f.along[0] * u + f.out[0] * 0.25, f.origin[1] + f.along[1] * u + f.out[1] * 0.25, y),
          face = { at: at((u0 + u1) / 2), out: new THREE.Vector3(f.out[0], 0, -f.out[1]) };
        for (const o of [strip(at(u0), at(u1), color, 0.05, y, true), label(text, face.at)]) {
          o.userData.face = face;
          layer.add(o);
        }
      };
      for (const { frame, u0, u1, length } of openWalls(own)) across(frame, u0, u1, 0.35, formatLength(length, u));
      if (opts.show !== 'now')
        for (const o of change.drawn.openings) {
          const s = own.sections.find((q) => q.id === o.section);
          if (s)
            across(
              wallFrame(s, o.wall),
              o.offset,
              o.offset + o.width,
              house.floorHeight + o.sill + o.height * (o.type === 'window' ? 0.5 : 0.72),
              formatLength(o.width, u),
            );
        }
      for (const s of own.sections) {
        const r = roofShape(own, s),
          q = r.rect,
          side = s.ridge === 'side';
        if (s.roof === 'flat') continue;
        layer.add(
          label(
            `Peak ${formatLength(r.peak, u)}`,
            side ? P(q.x0, r.mid, r.peak + 0.25) : P(r.mid, q.z0, r.peak + 0.25),
          ),
          label(`Eaves ${formatLength(r.soffit, u)}`, side ? P(q.x0, q.z0, r.soffit) : P(q.x1, q.z0, r.soffit)),
        );
      }
    }
    if (opts.dims && room()) {
      const q = geo.rect,
        y = geo.roofTop + 0.3,
        cx = (q.x0 + q.x1) / 2,
        cz = (q.z0 + q.z1) / 2,
        L = (m: number) => formatLength(m, u);
      const back = plan.sunroom.wall !== 'front';
      layer.add(label(`${L(plan.sunroom.width)} × ${L(plan.sunroom.projection)}`, P(cx, cz + (q.z1 - q.z0) * 0.28, y)));
      const lines = {
        left: [P(0, cz), P(q.x0, cz)],
        right: [P(q.x1, cz), P(lot.lotWidth, cz)],
        back: [P(cx, q.z1), P(cx, lot.lotDepth)],
        front: [P(cx, 0), P(cx, q.z0)],
      };
      for (const s of ['left', 'right', back ? 'back' : 'front'] as const) {
        if (!Object.values(geo.walls).some((w) => w.faces === s)) continue;
        const [a, b] = lines[s],
          bad = failing.has(s);
        layer.add(strip(a, b, bad ? '#d93a2f' : '#14263a', 0.05, 0.07));
        layer.add(label(L(geo.own[s]), a.clone().add(b).multiplyScalar(0.5).setY(0.35), bad));
      }
    }
  }

  // Wall sizes only show for the walls that face the camera.
  const toCamera = new THREE.Vector3();
  function showFacing() {
    for (const o of [...(overlay?.children ?? []), ...editor.layer.children])
      if (o.userData.face)
        o.visible = toCamera.copy(camera.position).sub(o.userData.face.at).dot(o.userData.face.out) > 0;
  }

  function setPlan(p: Plan, g: Geo, current: Snapshot, changes: Change, bad = new Set<string>()) {
    plan = p;
    geo = g;
    now = current;
    change = changes;
    failing = bad;
    const old: Materials | undefined = M;
    M = materials(plan);
    for (const g of Object.values(parts ?? {})) disposeGroup(g);
    if (old) for (const m of Object.values(old)) m.dispose();
    // The current house rarely changes, so it's only rebuilt when it does.
    const key = JSON.stringify([now.plan.house, now.plan.property.lotWidth, now.plan.property.lotDepth]);
    if (standing?.key !== key) {
      if (standing) {
        disposeGroup(standing.group);
        for (const m of Object.values(standing.mats)) m.dispose();
      }
      const mats = materials(now.plan);
      standing = { key, mats, group: buildHouse(now.plan, now.geo, mats) };
      scene.add(standing.group);
    }
    parts = {
      lot: buildLot(plan, M),
      house: buildHouse(plan, geo, M),
      sunroom: buildSunroom(plan, geo, M),
      ghost: buildHouse(plan, geo, M, change),
    };
    if (plan.sunroom.show) parts.ghost.add(buildSunroom(plan, geo, M));
    seeThrough(parts.ghost, 0.68);
    showParts();
    scene.add(...Object.values(parts));
    setSunIfTurned();
    rebuildOverlay();
    editor.refresh();
  }
  // The sunroom takes the place of any porch it lands on.
  const showParts = () => {
    if (!parts || !standing) return;
    const is = opts.show;
    standing.group.visible = is !== 'next';
    parts.house.visible = is === 'next';
    parts.ghost.visible = is === 'both';
    parts.sunroom.visible = is === 'next' && plan.sunroom.show;
    for (const g of parts.house.children) if (g.userData.replaced) g.visible = false;
  };
  let turned: number | null = null;
  const setSunIfTurned = () => {
    if (turned !== plan.property.frontFaces) {
      turned = plan.property.frontFaces;
      setSun();
    }
  };

  // ---- Views ----
  const world = (x: number, z: number, y: number) => {
    const [a, b] = W(x, z);
    return new THREE.Vector3(a, y, b);
  };
  function viewSpec(name: View): { pos: THREE.Vector3; target: THREE.Vector3; wide?: boolean } {
    const withRoom = room(),
      ss = plan.house.sections.filter((s) => !s.detached || s === geo.host),
      rs = [
        ...ss.map((s) => ({ x0: s.x, x1: s.x + s.width, z0: s.z, z1: s.z + s.depth })),
        ...(withRoom ? [geo.rect] : []),
      ];
    const x0 = Math.min(...rs.map((r) => r.x0)),
      x1 = Math.max(...rs.map((r) => r.x1)),
      z0 = Math.min(...rs.map((r) => r.z0)),
      z1 = Math.max(...rs.map((r) => r.z1));
    const top = Math.max(...ss.map((s) => s.wallHeight)) + 2.5,
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      c = world(cx, cz, top * 0.4);
    const lens = Math.tan((45 * rad) / 2),
      fit = (w: number, h = top) => Math.max(h / 2 / lens, w / 2 / lens / camera.aspect) * 1.25; // not the current lens, which is wider while walking or inside
    const o = geo.frame.out,
      out = new THREE.Vector3(o[0], 0, -o[1]),
      along = new THREE.Vector3(geo.frame.along[0], 0, -geo.frame.along[1]);
    const middle = world((geo.rect.x0 + geo.rect.x1) / 2, (geo.rect.z0 + geo.rect.z1) / 2, geo.roofTop * 0.5),
      sr = plan.sunroom;
    // Look from the side that isn't blocked by a separate garage or shed.
    const blocks = plan.house.sections.some(
        (s) =>
          s.detached &&
          world(s.x + s.width / 2, s.z + s.depth / 2, 0)
            .sub(middle)
            .setY(0)
            .dot(along) > 0,
      ),
      beside = along.clone().multiplyScalar(blocks ? -1 : 1);
    const from = (v: THREE.Vector3, d: number, t = c) => ({
      pos: t.clone().add(v.normalize().multiplyScalar(d)),
      target: t,
    });
    switch (name) {
      // 45° down: over the sunroom, or over the front left corner when looking at the house as it is.
      case 'bird': {
        if (!withRoom) {
          const v = new THREE.Vector3(-0.5, 0, 1).normalize();
          v.y = 1;
          return from(v, fit(Math.hypot(x1 - x0, z1 - z0), Math.max(x1 - x0, z1 - z0) + 2.5));
        }
        const v = out.clone().add(beside.clone().multiplyScalar(0.45)).normalize();
        v.y = 1;
        return from(v, fit(Math.hypot(x1 - x0, z1 - z0), Math.max(x1 - x0, z1 - z0) + 3), c.clone().lerp(middle, 0.35));
      }
      case 'top':
        return from(
          new THREE.Vector3(0, 1, 0.0015),
          Math.max(fit(plan.property.lotWidth, plan.property.lotDepth) * 0.92, 15),
          world(plan.property.lotWidth / 2, plan.property.lotDepth / 2, 0),
        );
      case 'front':
        return from(new THREE.Vector3(0, 0.12, 1), fit(x1 - x0) + (z1 - z0) / 2);
      // Standing on the sidewalk, a little to the left, like the photos.
      case 'street': {
        const pos = world((x0 + x1) / 2 - (x1 - x0) * 0.62, z0 - 8.5, EYE),
          target = world(cx, z0 + 1.5, 2.1);
        return {
          pos: target
            .clone()
            .add(pos.sub(target).multiplyScalar(Math.max(1, 1.25 / camera.aspect)))
            .setY(EYE),
          target,
        };
      }
      case 'back':
        return from(new THREE.Vector3(0, 0.12, -1), fit(x1 - x0) + (z1 - z0) / 2);
      case 'left':
        return from(new THREE.Vector3(-1, 0.12, 0), fit(z1 - z0) + (x1 - x0) / 2);
      case 'right':
        return from(new THREE.Vector3(1, 0.12, 0), fit(z1 - z0) + (x1 - x0) / 2);
      case 'sunroom':
        return from(
          out
            .clone()
            .add(beside.clone().multiplyScalar(0.7))
            .add(new THREE.Vector3(0, 0.28, 0)),
          fit(Math.max(sr.width, sr.projection) + 2, 4) + sr.projection / 2,
          middle,
        );
      default: {
        // inside, looking out from beside the house wall
        const y = sr.floorHeight + EYE,
          at = middle
            .clone()
            .setY(y)
            .addScaledVector(out, -sr.projection / 2 + 0.35)
            .addScaledVector(along, sr.width / 2 - 0.5);
        return {
          pos: at,
          target: middle
            .clone()
            .setY(y - 0.35)
            .addScaledVector(out, sr.projection * 0.35)
            .addScaledVector(along, -sr.width * 0.25),
          wide: true,
        };
      }
    }
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let tween: {
      t: number;
      p0: THREE.Vector3;
      q0: THREE.Vector3;
      f0: number;
      p1: THREE.Vector3;
      q1: THREE.Vector3;
      f1: number;
    } | null = null,
    mode: 'orbit' | 'walk' = 'orbit';
  function goTo(name: View, instant = reduced.matches) {
    if (mode === 'walk') stopWalk();
    const v = viewSpec(name),
      fov = v.wide ? 68 : 45;
    orbit.minDistance = v.wide ? 0.2 : 1;
    orbit.enabled = true;
    if (instant) {
      camera.position.copy(v.pos);
      orbit.target.copy(v.target);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      orbit.update();
      dirty = true;
      return;
    }
    tween = {
      t: 0,
      p0: camera.position.clone(),
      q0: orbit.target.clone(),
      f0: camera.fov,
      p1: v.pos,
      q1: v.target,
      f1: fov,
    };
  }
  canvas.addEventListener('pointerdown', () => {
    tween = null;
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener(
    'wheel',
    () => {
      tween = null;
    },
    { passive: true },
  );

  // ---- Walking ----
  const keys = new Set<string>();
  let yaw = 0,
    pitch = 0,
    dragging = false,
    lift = 0;
  const MOVE: Record<string, string> = {
    ArrowUp: 'f',
    KeyW: 'f',
    ArrowDown: 'b',
    KeyS: 'b',
    ArrowLeft: 'l',
    KeyA: 'l',
    ArrowRight: 'r',
    KeyD: 'r',
    KeyE: 'u',
    PageUp: 'u',
    KeyQ: 'd',
    PageDown: 'd',
    ShiftLeft: 'run',
    ShiftRight: 'run',
  };
  function startWalk() {
    tween = null;
    mode = 'walk';
    orbit.enabled = false;
    lift = 0;
    keys.clear();
    camera.fov = 62;
    camera.updateProjectionMatrix();
    const o = geo.frame.out,
      along = geo.frame.along,
      d = plan.sunroom.projection + 6,
      r = geo.rect;
    let x = (r.x0 + r.x1) / 2 + (o[0] * d) / 1.4 + along[0] * 4,
      z = (r.z0 + r.z1) / 2 + (o[1] * d) / 1.4 + along[1] * 4;
    let look = [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
    if (!room()) {
      const m = plan.house.sections[0];
      x = m.x;
      z = Math.min(...plan.house.sections.map((s) => s.z)) - 5;
      look = [m.x + m.width / 2, m.z];
    } // from the street
    camera.position.copy(world(x, z, EYE));
    const t = world(look[0], look[1], 1.8).sub(camera.position);
    yaw = Math.atan2(-t.x, -t.z);
    pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
    canvas.focus({ preventScroll: true });
    dirty = true;
    on.walk(true);
    editor.refresh();
  }
  function stopWalk() {
    mode = 'orbit';
    keys.clear();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    on.walk(false);
  }
  canvas.addEventListener('click', () => {
    if (mode === 'walk' && document.pointerLockElement !== canvas) {
      Promise.resolve(canvas.requestPointerLock?.()).catch(() => {
        /* dragging still works */
      });
    }
  });
  canvas.addEventListener('pointerdown', () => {
    dragging = true;
  });
  addEventListener(
    'pointerup',
    () => {
      dragging = false;
    },
    { signal },
  );
  addEventListener(
    'pointermove',
    (e) => {
      if (mode !== 'walk' || !(dragging || document.pointerLockElement === canvas)) return;
      const s = document.pointerLockElement === canvas ? 0.0022 : 0.004;
      yaw -= e.movementX * s;
      pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * s));
      dirty = true;
    },
    { signal },
  );
  addEventListener(
    'keydown',
    (e) => {
      if (
        mode !== 'walk' ||
        !MOVE[e.code] ||
        e.metaKey ||
        e.ctrlKey ||
        /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')
      )
        return;
      keys.add(MOVE[e.code]);
      e.preventDefault();
    },
    { signal },
  );
  addEventListener('keyup', (e) => keys.delete(MOVE[e.code]), { signal });
  addEventListener('blur', () => keys.clear(), { signal });
  const inside = (r: Rect, x: number, z: number, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
  function porchAt(x: number, z: number) {
    for (const p of seen().geo.porches) {
      if (room() && geo.blockedPorches.includes(p)) continue;
      if (inside(p.rect, x, z)) return p.height;
      const s = p.stepRect;
      if (!inside(s, x, z)) continue;
      const down = { front: s.z1 - z, back: z - s.z0, left: s.x1 - x, right: x - s.x0 }[p.faces];
      return p.height * (1 - Math.min(1, (Math.floor(down / p.stepRun) + 1) / p.risers));
    }
    return 0;
  }
  function groundAt(x: number, z: number) {
    if (!room()) return porchAt(x, z);
    if (inside(geo.rect, x, z)) return plan.sunroom.floorHeight;
    const s = geo.stepRect;
    if (!s || !inside(s, x, z)) return porchAt(x, z);
    const f = geo.walls[plan.sunroom.door.wall].faces,
      dist = { back: z - s.z0, front: s.z1 - z, left: s.x1 - x, right: x - s.x0 }[f];
    return (
      plan.sunroom.floorHeight *
      (1 - Math.max(0, Math.min(1, (dist - geo.steps.landing) / Math.max(0.1, geo.steps.out - geo.steps.landing))))
    );
  }
  function blocked(x: number, z: number) {
    return (
      camera.position.y < 8 &&
      seen().plan.house.sections.some((s) =>
        inside({ x0: s.x, x1: s.x + s.width, z0: s.z, z1: s.z + s.depth }, x, z, 0.25),
      )
    );
  }
  function walk(dt: number) {
    const f = (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0),
      r = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0),
      sp = ((keys.has('run') ? 6 : 2.6) * dt) / (f && r ? Math.SQRT2 : 1);
    const lx = camera.position.x + plan.property.lotWidth / 2,
      lz = plan.property.lotDepth / 2 - camera.position.z;
    let dx = (-Math.sin(yaw) * f + Math.cos(yaw) * r) * sp,
      dz = (Math.cos(yaw) * f + Math.sin(yaw) * r) * sp; // lot axes
    const stuck = blocked(lx, lz);
    if (!stuck && blocked(lx + dx, lz)) dx = 0;
    if (!stuck && blocked(lx + dx, lz + dz)) dz = 0;
    lift = Math.max(0, Math.min(25, lift + ((keys.has('u') ? 1 : 0) - (keys.has('d') ? 1 : 0)) * 3 * dt));
    camera.position.x += dx;
    camera.position.z -= dz;
    const y = groundAt(lx + dx, lz + dz) + EYE + lift,
      gap = y - camera.position.y;
    camera.position.y += gap * Math.min(1, dt * 12);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    if (f || r || Math.abs(gap) > 0.001 || keys.size) dirty = true;
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const watch = new ResizeObserver(resize);
  watch.observe(host);
  resize();
  orbit.addEventListener('change', () => {
    dirty = true;
  });
  const editor = createEditor(
    {
      host,
      canvas,
      camera,
      orbit,
      label,
      strip,
      world,
      get plan() {
        return plan;
      },
      get geo() {
        return geo;
      },
      get materials() {
        return M;
      },
      get house() {
        return parts?.house ?? null;
      },
      get sunroom() {
        return parts?.sunroom.visible ? parts.sunroom : null;
      },
      get ghost() {
        return parts?.ghost ?? null;
      },
      get walking() {
        return mode === 'walk';
      },
      redraw() {
        dirty = true;
      },
    },
    on,
    signal,
  );
  scene.add(editor.layer);

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!plan) return;
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / 0.9);
      const e = 1 - (1 - tween.t) ** 4;
      camera.position.lerpVectors(tween.p0, tween.p1, e);
      orbit.target.lerpVectors(tween.q0, tween.q1, e);
      camera.fov = tween.f0 + (tween.f1 - tween.f0) * e;
      camera.updateProjectionMatrix();
      if (tween.t === 1) tween = null;
      dirty = true;
    }
    if (mode === 'walk') walk(dt);
    else orbit.update();
    if (dirty) {
      dirty = false;
      showFacing();
      renderer.render(scene, camera);
    }
  });

  return {
    setPlan,
    goTo,
    startWalk,
    camera,
    set<K extends keyof Options>(key: K, value: Options[K]) {
      if (opts[key] === value) return;
      opts[key] = value;
      if (key === 'month' || key === 'hour') setSun();
      else if (parts) {
        showParts();
        rebuildOverlay();
      }
    },
    edit: (state: Editing) => editor.set(state),
    cancelDrag: () => editor.cancelDrag(),
    /** Labels are drawn as pictures, so they need redrawing once the font has loaded. */
    relabel() {
      if (parts) {
        rebuildOverlay();
        editor.refresh();
      }
    },
    picture: () =>
      new Promise<Blob | null>((ok) => {
        renderer.render(scene, camera);
        canvas.toBlob(ok, 'image/png');
      }),
    dispose() {
      ended.abort();
      renderer.setAnimationLoop(null);
      watch.disconnect();
      orbit.dispose();
      for (const g of [...Object.values(parts ?? {}), standing?.group, overlay, editor.layer]) if (g) disposeGroup(g);
      env?.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
