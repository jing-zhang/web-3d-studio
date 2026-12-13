import * as THREE from 'three';
import type { MaterialData, Shading } from '../types';

export const defaultMaterial = (): MaterialData => ({ color: '#b4b4b4', metalness: 0, roughness: 0.5, opacity: 1, transparent: false, wireframe: false, flat: false });

export function createStandard(d: MaterialData) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
  updateStandard(m, d);
  return m;
}
export function updateStandard(m: THREE.MeshStandardMaterial, d: MaterialData) {
  m.color.set(d.color);
  m.metalness = d.metalness;
  m.roughness = d.roughness;
  m.opacity = d.transparent ? d.opacity : 1;
  m.depthWrite = !d.transparent || d.opacity >= 1;
  m.wireframe = d.wireframe;
  if (m.transparent !== d.transparent || m.flatShading !== d.flat) {
    m.transparent = d.transparent;
    m.flatShading = d.flat;
    m.needsUpdate = true;
  }
}

const solid = new THREE.MeshMatcapMaterial({ color: 0xbdbdbd, side: THREE.DoubleSide });
const solidFlat = new THREE.MeshMatcapMaterial({ color: 0xbdbdbd, side: THREE.DoubleSide, flatShading: true });
const wire = new THREE.MeshBasicMaterial({ color: 0x9a9a9a, wireframe: true });

/** Pick the material a mesh shows in the given viewport shading mode. */
export function applyShading(mesh: THREE.Mesh, mode: Shading) {
  const real = mesh.userData.material as THREE.Material | THREE.Material[];
  if (mode === 'wireframe') mesh.material = wire;
  else if (mode === 'solid') {
    const m = Array.isArray(real) ? real[0] : real;
    const std = m as THREE.MeshStandardMaterial;
    mesh.material = std.wireframe ? wire : std.flatShading ? solidFlat : solid;
  } else mesh.material = real;
}
