import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Group,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearMipmapNearestFilter,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardMaterial,
  MirroredRepeatWrapping,
  NearestFilter,
  NearestMipmapLinearFilter,
  NearestMipmapNearestFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
} from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

type Accessor = {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
};
type BufferView = {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: { EXT_meshopt_compression?: { buffer: number; byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } };
};
type MaterialDef = {
  name?: string;
  alphaMode?: string;
  doubleSided?: boolean;
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
    metallicFactor?: number;
    roughnessFactor?: number;
    metallicRoughnessTexture?: { index: number };
  };
};
type Json = {
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; translation?: number[]; scale?: number[]; rotation?: number[]; matrix?: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number; material?: number }[] }[];
  accessors: Accessor[];
  bufferViews: BufferView[];
  materials: MaterialDef[];
  textures: { source?: number; sampler?: number; extensions?: { EXT_texture_webp?: { source: number } } }[];
  images: { bufferView: number; mimeType?: string }[];
  samplers?: { magFilter?: number; minFilter?: number; wrapS?: number; wrapT?: number }[];
};

const COMPONENTS: Record<number, { ctor: any; bytes: number }> = {
  5120: { ctor: Int8Array, bytes: 1 },
  5121: { ctor: Uint8Array, bytes: 1 },
  5122: { ctor: Int16Array, bytes: 2 },
  5123: { ctor: Uint16Array, bytes: 2 },
  5125: { ctor: Uint32Array, bytes: 4 },
  5126: { ctor: Float32Array, bytes: 4 },
};
const ITEM_SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const WRAPS: Record<number, any> = { 33071: ClampToEdgeWrapping, 33648: MirroredRepeatWrapping, 10497: RepeatWrapping };
const MAG_FILTERS: Record<number, any> = { 9728: NearestFilter, 9729: LinearFilter };
const MIN_FILTERS: Record<number, any> = {
  9728: NearestFilter,
  9729: LinearFilter,
  9984: NearestMipmapNearestFilter,
  9985: LinearMipmapNearestFilter,
  9986: NearestMipmapLinearFilter,
  9987: LinearMipmapLinearFilter,
};

async function decodeImage(bytes: Uint8Array, mime: string): Promise<any> {
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    } catch { /* try without options, then <img> fallback (older Safari) */ }
    try {
      return await createImageBitmap(blob);
    } catch { /* fall through to HTMLImageElement */ }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('texture decode failed')); };
    img.src = url;
  });
}

export async function loadPhoneModel(url: string): Promise<Group> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`model fetch ${response.status}`);
  const glb = await response.arrayBuffer();
  const dv = new DataView(glb);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not glb');
  let offset = 12;
  let json: Json | null = null;
  let bin: Uint8Array | null = null;
  while (offset < glb.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const start = offset + 8;
    if (type === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, start, len)));
    } else if (type === 0x004e4942) {
      bin = new Uint8Array(glb, start, len);
    }
    offset = start + len;
  }
  if (!json || !bin) throw new Error('invalid glb');

  await MeshoptDecoder.ready;
  const decodedViews = new Map<number, Uint8Array>();
  const decodeView = (index: number): Uint8Array => {
    const cached = decodedViews.get(index);
    if (cached) return cached;
    const view = json!.bufferViews[index];
    let bytes: Uint8Array;
    const ext = view.extensions?.EXT_meshopt_compression;
    if (ext) {
      const source = new Uint8Array(bin!.buffer, bin!.byteOffset + (ext.byteOffset ?? 0), ext.byteLength);
      const target = new Uint8Array(ext.count * ext.byteStride);
      (MeshoptDecoder as any).decodeGltfBuffer(target, ext.count, ext.byteStride, source, ext.mode, ext.filter);
      bytes = target;
    } else {
      bytes = new Uint8Array(bin!.buffer, bin!.byteOffset + (view.byteOffset ?? 0), view.byteLength);
    }
    decodedViews.set(index, bytes);
    return bytes;
  };

  // Decode all embedded WebP textures once.
  const imageCache = new Map<number, Promise<any>>();
  const textureCache = new Map<number, Texture>();
  const backColor = (v: number[] | undefined) => {
    const c = new Color();
    if (v) c.setRGB(v[0], v[1], v[2], LinearSRGBColorSpace);
    else c.setRGB(1, 1, 1, LinearSRGBColorSpace);
    return c;
  };
  const getTexture = (texIndex: number, srgb: boolean): Texture => {
    const key = texIndex * 2 + (srgb ? 1 : 0);
    const cached = textureCache.get(key);
    if (cached) return cached;
    const def = json!.textures[texIndex];
    const source = def.extensions?.EXT_texture_webp?.source ?? def.source ?? 0;
    let imgPromise = imageCache.get(source);
    if (!imgPromise) {
      const im = json!.images[source];
      const view = json!.bufferViews[im.bufferView];
      const bytes = new Uint8Array(bin!.buffer, bin!.byteOffset + (view.byteOffset ?? 0), view.byteLength);
      imgPromise = decodeImage(bytes, im.mimeType || 'image/webp');
      imageCache.set(source, imgPromise);
    }
    // Synchronous placeholder filled once the bitmap resolves; materials are
    // finished in finishTextures() before the model is handed to the scene.
    const tex = new Texture();
    tex.flipY = false;
    tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    const sampler = def.sampler !== undefined ? json!.samplers?.[def.sampler] : undefined;
    if (sampler) {
      tex.wrapS = WRAPS[sampler.wrapS ?? 10497] ?? RepeatWrapping;
      tex.wrapT = WRAPS[sampler.wrapT ?? 10497] ?? RepeatWrapping;
      tex.magFilter = MAG_FILTERS[sampler.magFilter ?? 9729] ?? LinearFilter;
      tex.minFilter = MIN_FILTERS[sampler.minFilter ?? 9987] ?? LinearMipmapLinearFilter;
    }
    // stash promise for awaiting below
    (tex as any).__ready = imgPromise;
    textureCache.set(key, tex);
    return tex;
  };

  const materials: MeshStandardMaterial[] = json.materials.map((def) => {
    const pbr = def.pbrMetallicRoughness || {};
    const mat = new MeshStandardMaterial();
    mat.name = def.name || '';
    mat.color.copy(backColor(pbr.baseColorFactor));
    mat.opacity = pbr.baseColorFactor?.[3] ?? 1;
    mat.metalness = pbr.metallicFactor ?? 1;
    mat.roughness = pbr.roughnessFactor ?? 1;
    if (pbr.baseColorTexture) mat.map = getTexture(pbr.baseColorTexture.index, true);
    if (pbr.metallicRoughnessTexture) {
      const tex = getTexture(pbr.metallicRoughnessTexture.index, false);
      mat.roughnessMap = tex;
      mat.metalnessMap = tex;
    }
    mat.side = def.doubleSided === false ? 0 : DoubleSide;
    if (def.alphaMode === 'BLEND') {
      mat.transparent = true;
      mat.depthWrite = false;
    }
    mat.envMapIntensity = 1.05;
    return mat;
  });

  const makeAttribute = (index: number): BufferAttribute | InterleavedBufferAttribute => {
    const acc = json!.accessors[index];
    const view = json!.bufferViews[acc.bufferView];
    const comp = COMPONENTS[acc.componentType];
    const itemSize = ITEM_SIZES[acc.type];
    const bytes = decodeView(acc.bufferView);
    const byteOffset = acc.byteOffset ?? 0;
    const stride = view.byteStride ?? itemSize * comp.bytes;
    const elemStride = stride / comp.bytes;
    if (elemStride > itemSize) {
      const raw = new comp.ctor(bytes.buffer, bytes.byteOffset, bytes.byteLength / comp.bytes);
      const ib = new InterleavedBuffer(raw, elemStride);
      return new InterleavedBufferAttribute(ib, itemSize, byteOffset / comp.bytes, !!acc.normalized);
    }
    const arr = new comp.ctor(bytes.buffer, bytes.byteOffset + byteOffset, acc.count * itemSize);
    return new BufferAttribute(arr, itemSize, !!acc.normalized);
  };

  const makeIndex = (index: number): BufferAttribute => {
    const acc = json!.accessors[index];
    const comp = COMPONENTS[acc.componentType];
    const bytes = decodeView(acc.bufferView);
    const arr = new comp.ctor(bytes.buffer, bytes.byteOffset + (acc.byteOffset ?? 0), acc.count);
    return new BufferAttribute(arr, 1, false);
  };

  const root = new Group();
  const node: NonNullable<Json['nodes']>[number] = json.nodes?.[json.scenes?.[0]?.nodes?.[0] ?? 0] ?? {};
  if (node.matrix) {
    root.matrixAutoUpdate = false;
    root.matrix.fromArray(node.matrix);
  } else {
    if (node.translation) root.position.fromArray(node.translation);
    if (node.scale) root.scale.fromArray(node.scale);
    if (node.rotation) {
      root.quaternion.set(node.rotation[0], node.rotation[1], node.rotation[2], node.rotation[3]);
    }
  }

  const meshDef = json.meshes[node.mesh ?? 0];
  for (const prim of meshDef.primitives) {
    const geo = new BufferGeometry();
    for (const [gltfName, idx] of Object.entries(prim.attributes)) {
      // glTF uses POSITION/NORMAL/TEXCOORD_0; Three's shaders expect position/normal/uv.
      const name = gltfName === 'POSITION' ? 'position' : gltfName === 'NORMAL' ? 'normal' : gltfName === 'TEXCOORD_0' ? 'uv' : gltfName;
      geo.setAttribute(name, makeAttribute(idx));
    }
    if (prim.indices !== undefined) geo.setIndex(makeIndex(prim.indices));
    const mesh = new Mesh(geo, materials[prim.material ?? 0]);
    mesh.frustumCulled = false;
    root.add(mesh);
  }

  // Wait for every texture bitmap to be decoded; attach to textures.
  const pending: Promise<any>[] = [];
  const complete = new Map<Texture, Promise<any>>();
  for (const mat of materials) {
    for (const tex of [mat.map, mat.roughnessMap]) {
      if (!tex || complete.has(tex)) continue;
      const pr = (tex as any).__ready as Promise<any> | undefined;
      if (pr) {
        complete.set(tex, pr);
        pending.push(pr.then((bmp) => {
          tex.image = bmp;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          delete (tex as any).__ready;
        }));
      }
    }
  }
  await Promise.all(pending);
  return root;
}
