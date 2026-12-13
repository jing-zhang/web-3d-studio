import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { Asset } from '../types';

const cache = new Map<string, Promise<THREE.Object3D>>();

export function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;

async function parse(asset: Asset): Promise<THREE.Object3D> {
  const buffer = fromBase64(asset.data);
  if (asset.format === 'stl') {
    const geo = new STLLoader().parse(buffer);
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xb4b4b4 }));
  }
  if (asset.format === 'obj') {
    const root = new OBJLoader().parse(new TextDecoder().decode(buffer));
    root.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh) m.material = new THREE.MeshStandardMaterial({ color: 0xb4b4b4, side: THREE.DoubleSide });
    });
    return root;
  }
  const gltf = await new GLTFLoader().parseAsync(asset.format === 'gltf' ? new TextDecoder().decode(buffer) : buffer, '');
  return gltf.scene;
}

export function loadAsset(id: string, asset: Asset) {
  let p = cache.get(id);
  if (!p) {
    p = parse(asset);
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}
