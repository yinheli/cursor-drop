import {
  AmbientLight,
  Box3,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderer,
} from 'three';
import { loadPhoneModel } from './glb';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { phoneStateAt } from './timeline';

const SCREEN_W = 2.912;
const SCREEN_H = 6.328;
const SCREEN_Z = 0.178;
const DOM_W = 440;
const DOM_H = 956;
const FOV = 26;
const CAM_Z = 17;
const VISIBLE_H = 2 * CAM_Z * Math.tan((FOV * Math.PI) / 360);

const MODELS = {
  glacier: './hero/models/iphone18-pro-max-glacier.glb',
  burgundy: './hero/models/iphone18-pro-max-burgundy.glb',
} as const;
export type PhoneColor = keyof typeof MODELS;

function addLightformer(
  envScene: Scene,
  parent: Scene,
  geo: PlaneGeometry | CircleGeometry,
  color: string,
  intensity: number,
  position: [number, number, number],
  scale: [number, number, number],
  rotation?: [number, number, number],
) {
  const mat = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity), side: DoubleSide, toneMapped: false });
  const mesh = new Mesh(geo, mat);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
  else mesh.lookAt(0, 0, 0);
  envScene.add(mesh);
  void parent;
  return { mesh, mat };
}

function buildEnvironment(renderer: WebGLRenderer): Texture | null {
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader?.();
  const envScene = new Scene();
  const plane = new PlaneGeometry(1, 1);
  const circle = new CircleGeometry(0.5, 64);
  const items = [
    addLightformer(envScene, envScene, plane, '#fffaf0', 5, [4, 5, 6], [9, 9, 1]),
    addLightformer(envScene, envScene, plane, '#d9efe2', 3.4, [-6, 2, 2], [3.2, 9, 1], [0, Math.PI / 2, 0]),
    addLightformer(envScene, envScene, plane, '#c8ded4', 1.4, [0, -7, 3], [10, 3, 1], [Math.PI / 2, 0, 0]),
    addLightformer(envScene, envScene, circle, '#ffffff', 4, [2, 7, -2], [2.5, 2.5, 2.5]),
  ];
  // Soften the hard-edged lightformers so polished metal edges get smooth highlights.
  const target = pmrem.fromScene(envScene, 0.06, 0.1, 100);
  // dispose the tiny virtual scene resources immediately; keep the PMREM texture
  for (const it of items) it.mat.dispose();
  envScene.clear();
  plane.dispose();
  circle.dispose();
  pmrem.dispose();
  return target.texture;
}

function makeShadow() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(21, 30, 26, 0.32)');
  g.addColorStop(0.55, 'rgba(21, 30, 26, 0.12)');
  g.addColorStop(1, 'rgba(21, 30, 26, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function quadToMatrix3d(quad: number[]): string {
  const p0x = quad[0], p0y = quad[1], p1x = quad[2], p1y = quad[3], p2x = quad[4], p2y = quad[5], p3x = quad[6], p3y = quad[7];
  const sx = p0x - p1x + p3x - p2x;
  const sy = p0y - p1y + p3y - p2y;
  const dx1 = p1x - p3x;
  const dx2 = p2x - p3x;
  const dy1 = p1y - p3y;
  const dy2 = p2y - p3y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  const a = p1x - p0x + g * p1x;
  const b = p2x - p0x + h * p2x;
  const c = p0x;
  const d = p1y - p0y + g * p1y;
  const e = p2y - p0y + h * p2y;
  const f = p0y;
  const m = [a / DOM_W, d / DOM_W, 0, g / DOM_W, b / DOM_H, e / DOM_H, 0, h / DOM_H, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${m.map((n) => Number(n.toFixed(8))).join(',')})`;
}

export interface Phone3DHandle {
  update(frame: number): void;
  dispose(): void;
}

export function createPhone3D(opts: {
  canvas: HTMLCanvasElement;
  screenDom: HTMLElement;
  color: PhoneColor;
  onReady?: () => void;
  onError?: () => void;
}): Phone3DHandle | null {
  const { canvas, screenDom, color } = opts;
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power', stencil: false, depth: true });
  } catch (err) {
    console.error('WebGL init failed', err);
    opts.onError?.();
    return null;
  }
  renderer.toneMapping = NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    opts.onError?.();
  }, { once: true });

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.set(0, 0, CAM_Z);

  const env = buildEnvironment(renderer);
  if (env) scene.environment = env;
  scene.add(new AmbientLight(0xffffff, 0.28));
  const keyLight = new DirectionalLight(0xfff8ee, 2.0);
  keyLight.position.set(4, 6, 8);
  scene.add(keyLight);
  const fillLight = new DirectionalLight(0xb9ddc9, 0.85);
  fillLight.position.set(-5, 1, 4);
  scene.add(fillLight);

  const group = new Group();
  const shadowMat = new MeshBasicMaterial({ map: makeShadow(), transparent: true, depthWrite: false, toneMapped: false });
  const shadow = new Mesh(new PlaneGeometry(1, 1), shadowMat);
  shadow.renderOrder = -1;
  shadow.visible = false;
  scene.add(shadow);
  scene.add(group);
  group.visible = false;

  let modelReady = false;
  let disposed = false;
  let width = 0;
  let height = 0;
  let lastDpr = 0;
  let aspect = 1;
  let narrow = false;
  let pointerX = 0;
  let pointerY = 0;

  // last applied pose for change detection
  const last = { x: NaN, y: NaN, s: NaN, rx: NaN, ry: NaN, rz: NaN, px: NaN, py: NaN, w: -1, h: -1 };
  let lastVisible = false;
  let rafPending = 0;
  let currentFrame = 0;

  const corners = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const quad = new Array<number>(8).fill(0);

  function applySize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const isNarrow = w / h < 0.95;
    // Keep the CSS-projected screen sharp; the 3D bezel/body can render below native DPR to save GPU/memory.
    const maxDpr = isNarrow ? 2 : 1.75;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    if (w === width && h === height && dpr === lastDpr) return;
    width = w;
    height = h;
    lastDpr = dpr;
    aspect = w / h;
    narrow = w < 1000;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    last.w = -1;
  }

  function renderNow() {
    if (disposed) return;
    applySize();
    if (!modelReady) {
      if (lastVisible) {
        lastVisible = false;
        group.visible = false;
        shadow.visible = false;
        canvas.style.visibility = 'hidden';
        screenDom.style.visibility = 'hidden';
      }
      return;
    }
    const frame = currentFrame;
    const pose = phoneStateAt(frame, aspect, narrow, height);
    const px = narrow ? 0 : pointerX;
    const py = narrow ? 0 : pointerY;

    if (!pose.visible) {
      if (lastVisible) {
        lastVisible = false;
        group.visible = false;
        shadow.visible = false;
        canvas.style.visibility = 'hidden';
        screenDom.style.visibility = 'hidden';
      }
      return;
    }
    const wasVisible = lastVisible;
    if (!lastVisible) {
      lastVisible = true;
      canvas.style.visibility = 'visible';
    }

    // Pointer tilt only changes when the pointer moves; tiny trig-free easing keeps CPU near zero.
    const rx = pose.rotX - py * 0.032;
    const ry = pose.rotY + px * 0.05;
    const rz = pose.rotZ;
    const s = pose.scale;
    const fleeX = pose.x;
    const fleeY = pose.y;
    if (
      wasVisible &&
      last.x === fleeX && last.y === fleeY && last.s === s &&
      last.rx === rx && last.ry === ry && last.rz === rz &&
      last.px === px && last.py === py && last.w === width && last.h === height
    ) {
      return;
    }
    last.x = fleeX; last.y = fleeY; last.s = s; last.rx = rx; last.ry = ry; last.rz = rz; last.px = px; last.py = py; last.w = width; last.h = height;

    group.visible = true;
    group.position.set(pose.x, pose.y, 0);
    group.scale.setScalar(s);
    group.rotation.set(rx, ry, rz);
    group.updateMatrixWorld(true);

    shadow.visible = true;
    shadow.position.set(pose.x - (narrow ? 0 : 0.35), pose.y - 0.12, -1.4);
    shadow.scale.set(5.2 * s, 7.4 * s, 1);

    // Project the screen quad to the DOM overlay.
    const w = width, h = height;
    // corners in local screen plane -> group -> camera -> NDC -> CSS px
    const hw = SCREEN_W / 2, hh = SCREEN_H / 2;
    const local: [number, number, number][] = [
      [-hw, hh, SCREEN_Z], [hw, hh, SCREEN_Z], [-hw, -hh, SCREEN_Z], [hw, -hh, SCREEN_Z],
    ];
    for (let i = 0; i < 4; i++) {
      const c = corners[i];
      c.set(local[i][0], local[i][1], local[i][2]);
      c.applyMatrix4(group.matrixWorld);
      c.project(camera);
      quad[i * 2] = (c.x * 0.5 + 0.5) * w;
      quad[i * 2 + 1] = (-c.y * 0.5 + 0.5) * h;
    }
    screenDom.style.transform = quadToMatrix3d(quad);
    screenDom.style.visibility = 'visible';

    // Render only the rectangle around the phone + shadow; keep the full canvas clear.
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    const pxWorld = h / VISIBLE_H;
      // project phone center for scissor placement
    const center = corners[0].set(0, 0, 0).applyMatrix4(group.matrixWorld).project(camera);
    const centerX = (center.x * 0.5 + 0.5) * w;
    const centerY = (-center.y * 0.5 + 0.5) * h;
    const sw = Math.min(w, 6.4 * s * pxWorld + 56);
    const sh = Math.min(h, 8.6 * s * pxWorld + 56);
    const sx = Math.max(0, Math.min(w - sw, centerX - sw / 2 - 0.2 * s * pxWorld));
    const syTop = Math.max(0, Math.min(h - sh, centerY - sh / 2 - 0.1 * s * pxWorld));
    const sy = h - syTop - sh;
    renderer.setScissor(sx, sy, sw, sh);
    renderer.render(scene, camera);
  }

  function requestRender() {
    if (rafPending) return;
    rafPending = requestAnimationFrame(() => {
      rafPending = 0;
      renderNow();
    });
  }

  const update = (frame: number) => {
    currentFrame = frame;
    renderNow();
  };

  // pointer parallax (desktop)
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const x = (e.clientX / window.innerWidth) * 2 - 1;
    const y = -((e.clientY / window.innerHeight) * 2 - 1);
    if (Math.abs(x - pointerX) < 0.0005 && Math.abs(y - pointerY) < 0.0005) return;
    pointerX = x;
    pointerY = y;
    requestRender();
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  const onResize = () => {
    last.w = -1;
    requestRender();
  };
  window.addEventListener('resize', onResize);

  applySize();
  canvas.style.visibility = 'hidden';
  screenDom.style.visibility = 'hidden';

  const onModelLoaded = (model: Group) => {
    if (disposed) return;
    // Match the real iPhone's slim body depth without shrinking the frame around the
    // screen quad; keep the front plane where the DOM screen overlay expects it.
    const bounds = new Box3().setFromObject(model);
    const oldFrontZ = bounds.max.z;
    model.scale.z *= 0.65;
    model.updateMatrixWorld(true);
    const slimmed = new Box3().setFromObject(model);
    model.position.z += oldFrontZ - slimmed.max.z;
    model.updateMatrixWorld(true);
    model.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) (mat as MeshStandardMaterial).envMapIntensity = 1.05;
    });
    group.add(model);
    modelReady = true;
    try { sessionStorage.removeItem('cd-gl-auto-retry'); } catch { /* ignore */ }
    opts.onReady?.();
    last.x = NaN; last.y = NaN; last.s = NaN; last.rx = NaN; last.ry = NaN; last.rz = NaN; last.px = NaN; last.py = NaN; last.w = -1;
    lastVisible = false;
    renderNow();
  };
  // If the tiny hand-rolled loader ever hits a browser-specific edge case,
  // dynamically fall back to Three's GLTFLoader (extra chunk fetched only then).
  const loadFallback = async (): Promise<Group> => {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(MODELS[color]);
    gltf.scene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const m = mat as MeshStandardMaterial;
        if (m.transparent) { m.depthWrite = false; m.side = DoubleSide; }
        if (m.map) m.map.anisotropy = 4;
      }
    });
    return gltf.scene;
  };
  loadPhoneModel(MODELS[color]).catch(() => loadFallback()).then(
    onModelLoaded,
    (err) => {
      console.error('Phone model failed to load', err);
      opts.onError?.();
    },
  );

  return {
    update,
    dispose() {
      disposed = true;
      if (rafPending) cancelAnimationFrame(rafPending);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    },
  };
}
