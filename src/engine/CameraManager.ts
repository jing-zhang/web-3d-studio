import * as THREE from 'three';
import type { CameraData } from '../types';

export const RENDER_ASPECT = 16 / 9;
export const focalFromFov = (fov: number) => 12 / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
export const fovFromFocal = (mm: number) => THREE.MathUtils.radToDeg(2 * Math.atan(12 / mm));

export function updateCamera(cam: THREE.PerspectiveCamera, d: CameraData) {
  cam.fov = d.fov;
  cam.near = d.near;
  cam.far = Math.max(d.far, d.near + 0.01);
  cam.aspect = RENDER_ASPECT;
  cam.updateProjectionMatrix();
}

export function cameraHelper(d: CameraData, active: boolean) {
  const depth = 1;
  const h = Math.tan(THREE.MathUtils.degToRad(d.fov) / 2) * depth, w = h * RENDER_ASPECT;
  const c = [[-w, -h], [w, -h], [w, h], [-w, h]];
  const pts: number[] = [];
  c.forEach(([x, y], i) => {
    const [nx, ny] = c[(i + 1) % 4];
    pts.push(0, 0, 0, x, y, -depth, x, y, -depth, nx, ny, -depth);
  });
  // "Up" marker triangle.
  pts.push(-w * 0.5, h * 1.1, -depth, 0, h * 1.6, -depth, 0, h * 1.6, -depth, w * 0.5, h * 1.1, -depth, w * 0.5, h * 1.1, -depth, -w * 0.5, h * 1.1, -depth);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: active ? 0xffffff : 0x777777 }));
}

export type ViewName = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';
export const VIEW_DIRS: Record<ViewName, [number, number, number]> = {
  front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001],
};
