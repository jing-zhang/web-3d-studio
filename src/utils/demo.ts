import type { Project, Vec3, ObjectData, Keyframe, Interp } from '../types';
import { createCamera, createLight, createMesh, lookRotation, newProject } from '../engine/ObjectManager';

const k = (f: number, v: number[], i: Interp = 'easeInOut'): Keyframe => ({ f, v, i });

/** A small animated scene that exercises keyframes, lights, shadows and a moving camera. */
export function demoProject(): Project {
  const p = newProject();
  const mesh = (shape: Parameters<typeof createMesh>[0], name: string, color: string, position: Vec3, extra: Partial<ObjectData> = {}) => {
    const o = createMesh(shape);
    Object.assign(o, { name, position, ...extra });
    o.material = { ...o.material!, color, roughness: 0.35 };
    return o;
  };
  const ground = mesh('plane', 'Ground', '#6d7480', [0, 0, 0], { locked: true });
  ground.mesh!.params.size = 30;
  ground.material!.roughness = 0.9;

  const ball = mesh('uvsphere', 'Ball', '#e8743b', [-3, 4, 0]);
  const pos: Keyframe[] = [], scl: Keyframe[] = [];
  [1, 49, 97, 145].forEach((f, i) => {
    const x = -3 + i * 2;
    pos.push(k(f, [x, 4 - i * 0.7, 0], 'easeIn'), k(f + 24, [x + 1, 1, 0], 'easeOut'));
    scl.push(k(f + 18, [1, 1, 1], 'linear'), k(f + 24, [1.3, 0.7, 1.3], 'linear'), k(f + 30, [1, 1, 1], 'linear'));
  });
  pos.push(k(193, [5, 1.6, 0]), k(250, [-3, 4, 0]));
  ball.keys = { position: pos, scale: scl };

  const ring = mesh('torus', 'Ring', '#4aa3df', [0, 2.2, -3]);
  ring.material!.metalness = 0.8;
  ring.keys = { rotation: [k(1, [90, 0, 0], 'linear'), k(250, [90, 720, 0], 'linear')], color: [k(1, [0.07, 0.36, 0.73]), k(125, [0.7, 0.08, 0.4]), k(250, [0.07, 0.36, 0.73])] };

  const cube = mesh('cube', 'Cube', '#8bc34a', [3.5, 1, -2.5]);
  cube.keys = { rotation: [k(1, [0, 0, 0]), k(125, [0, 180, 0]), k(250, [0, 360, 0])] };

  const cam = createCamera();
  const at = (f: number, from: Vec3) => ({ p: k(f, from), r: k(f, lookRotation(from, [0, 1.5, -1])) });
  const stops = [at(1, [-6, 4, 11]), at(125, [0, 5, 12]), at(250, [7, 4, 10])];
  cam.position = stops[0].p.v as Vec3;
  cam.rotation = stops[0].r.v as Vec3;
  cam.keys = { position: stops.map((s) => s.p), rotation: stops.map((s) => s.r) };

  const sun = createLight('directional');
  sun.light!.intensity = 2.2;
  const lamp = createLight('point');
  lamp.position = [-3, 3, -2];
  lamp.light = { ...lamp.light!, color: '#ff9d5c', intensity: 20 };

  const scene = p.scenes[0];
  scene.objects = [cam, sun, lamp, ground, ball, ring, cube];
  scene.activeCameraId = cam.id;
  scene.settings.background = '#1c2230';
  p.name = 'Demo';
  return p;
}
