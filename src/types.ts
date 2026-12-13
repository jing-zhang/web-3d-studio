export type Vec3 = [number, number, number];
export type Shape = 'cube' | 'uvsphere' | 'icosphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'circle';
export type LightType = 'directional' | 'point' | 'spot' | 'ambient' | 'hemisphere';
export type Kind = 'mesh' | 'light' | 'camera' | 'group' | 'model';
export type Interp = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'constant';
export type Channel = 'position' | 'rotation' | 'scale' | 'visible' | 'color';
export type Shading = 'wireframe' | 'solid' | 'material' | 'rendered';
export type Tool = 'select' | 'translate' | 'rotate' | 'scale';

export interface Keyframe {
  f: number;
  /** Vec3 for transforms, [0|1] for visibility, [r,g,b] (0-1) for colour. */
  v: number[];
  /** Interpolation from this key to the next one. */
  i: Interp;
}
export interface MaterialData {
  color: string; metalness: number; roughness: number; opacity: number;
  transparent: boolean; wireframe: boolean; flat: boolean;
}
export interface LightData {
  type: LightType; color: string; groundColor: string; intensity: number; distance: number;
  angle: number; penumbra: number; castShadow: boolean; shadowBias: number; shadowSize: number; shadowRadius: number;
}
export interface CameraData { fov: number; near: number; far: number }
export interface ObjectData {
  id: string;
  name: string;
  kind: Kind;
  parentId: string | null;
  visible: boolean;
  locked: boolean;
  position: Vec3;
  /** Degrees, XYZ order. */
  rotation: Vec3;
  scale: Vec3;
  mesh?: { shape: Shape; params: Record<string, number> };
  material?: MaterialData;
  light?: LightData;
  camera?: CameraData;
  model?: { assetId: string; override: boolean };
  keys: Partial<Record<Channel, Keyframe[]>>;
}
export interface SceneSettings { start: number; end: number; fps: number; background: string; environment: number }
export interface SceneData {
  id: string; name: string; objects: ObjectData[]; activeCameraId: string | null; settings: SceneSettings;
}
export interface Asset { name: string; format: 'glb' | 'gltf' | 'obj' | 'stl'; data: string }
export interface Project {
  format: 'web3d-studio'; version: 1; name: string;
  scenes: SceneData[]; activeSceneId: string; assets: Record<string, Asset>;
}
