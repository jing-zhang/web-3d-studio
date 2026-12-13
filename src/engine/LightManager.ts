import * as THREE from 'three';
import type { LightData, LightType, ObjectData } from '../types';

export const LIGHT_NAMES: Record<LightType, string> = { directional: 'Sun', point: 'Point Light', spot: 'Spot Light', ambient: 'Ambient Light', hemisphere: 'Hemisphere Light' };
const INTENSITY: Record<LightType, number> = { directional: 2.5, point: 40, spot: 80, ambient: 0.6, hemisphere: 1 };

export const defaultLight = (type: LightType): LightData => ({
  type, color: '#ffffff', groundColor: '#554433', intensity: INTENSITY[type], distance: 0,
  angle: 30, penumbra: 0.25, castShadow: type !== 'ambient' && type !== 'hemisphere',
  shadowBias: -0.0005, shadowSize: 1024, shadowRadius: 2,
});

export function createLight(d: LightData): THREE.Light {
  if (d.type === 'ambient') return new THREE.AmbientLight();
  if (d.type === 'hemisphere') return new THREE.HemisphereLight();
  if (d.type === 'point') return new THREE.PointLight();
  const light = d.type === 'spot' ? new THREE.SpotLight() : new THREE.DirectionalLight();
  // Direction follows the object's local -Z axis, matching cameras and glTF.
  light.target.position.set(0, 0, -1);
  light.add(light.target);
  light.position.set(0, 0, 0);
  return light;
}

export function updateLight(light: THREE.Light, d: LightData) {
  light.color.set(d.color);
  light.intensity = d.intensity;
  if (light instanceof THREE.HemisphereLight) light.groundColor.set(d.groundColor);
  if (light instanceof THREE.PointLight || light instanceof THREE.SpotLight) light.distance = d.distance;
  if (light instanceof THREE.SpotLight) { light.angle = THREE.MathUtils.degToRad(d.angle); light.penumbra = d.penumbra; }
  const shadow = (light as THREE.DirectionalLight).shadow;
  if (!shadow) return;
  light.castShadow = d.castShadow;
  shadow.bias = d.shadowBias;
  shadow.normalBias = 0.02;
  shadow.radius = d.shadowRadius;
  if (shadow.mapSize.x !== d.shadowSize) {
    shadow.mapSize.set(d.shadowSize, d.shadowSize);
    shadow.map?.dispose();
    shadow.map = null;
  }
  if (light instanceof THREE.DirectionalLight) {
    const c = light.shadow.camera;
    c.left = c.bottom = -15; c.right = c.top = 15; c.near = -50; c.far = 80;
    c.updateProjectionMatrix();
  }
}

const lines = (pts: number[], color: number) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }));
};
const ring = (pts: number[], r: number, z: number, n = 20) => {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
    pts.push(Math.cos(a) * r, Math.sin(a) * r, z, Math.cos(b) * r, Math.sin(b) * r, z);
  }
};

/** Wireframe icon shown in the editor viewport only. */
export function lightHelper(o: ObjectData) {
  const d = o.light!;
  const pts: number[] = [];
  ring(pts, 0.22, 0);
  if (d.type === 'directional') {
    for (const x of [-0.15, 0, 0.15]) pts.push(x, 0, 0, x, 0, -1.4);
  } else if (d.type === 'spot') {
    const r = Math.tan(THREE.MathUtils.degToRad(d.angle)) * 1.6;
    ring(pts, r, -1.6, 32);
    for (const [x, y] of [[r, 0], [-r, 0], [0, r], [0, -r]]) pts.push(0, 0, 0, x, y, -1.6);
  } else {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      pts.push(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0);
    }
    pts.push(0, -0.45, 0, 0, 0.45, 0, 0, 0, -0.45, 0, 0, 0.45);
  }
  return lines(pts, 0xffd666);
}
