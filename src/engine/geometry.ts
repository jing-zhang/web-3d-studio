import * as THREE from 'three';
import type { Shape } from '../types';

interface Param { key: string; label: string; value: number; min: number; max: number; int?: boolean }
interface ShapeDef { label: string; params: Param[]; build: (p: Record<string, number>) => THREE.BufferGeometry }

const num = (key: string, label: string, value: number, min = 0.01, max = 100): Param => ({ key, label, value, min, max });
const int = (key: string, label: string, value: number, min: number, max: number): Param => ({ key, label, value, min, max, int: true });

export const SHAPES: Record<Shape, ShapeDef> = {
  cube: { label: 'Cube', params: [num('size', 'Size', 2)], build: (p) => new THREE.BoxGeometry(p.size, p.size, p.size) },
  uvsphere: {
    label: 'UV Sphere', params: [num('radius', 'Radius', 1), int('segments', 'Segments', 32, 3, 128), int('rings', 'Rings', 16, 2, 128)],
    build: (p) => new THREE.SphereGeometry(p.radius, p.segments, p.rings),
  },
  icosphere: {
    label: 'Icosphere', params: [num('radius', 'Radius', 1), int('detail', 'Subdivisions', 2, 0, 6)],
    build: (p) => new THREE.IcosahedronGeometry(p.radius, p.detail),
  },
  cylinder: {
    label: 'Cylinder', params: [num('radius', 'Radius', 1), num('height', 'Height', 2), int('segments', 'Vertices', 32, 3, 128)],
    build: (p) => new THREE.CylinderGeometry(p.radius, p.radius, p.height, p.segments),
  },
  cone: {
    label: 'Cone', params: [num('radius', 'Radius', 1), num('height', 'Height', 2), int('segments', 'Vertices', 32, 3, 128)],
    build: (p) => new THREE.ConeGeometry(p.radius, p.height, p.segments),
  },
  torus: {
    label: 'Torus', params: [num('radius', 'Major radius', 1), num('tube', 'Minor radius', 0.3), int('segments', 'Major segments', 48, 3, 200), int('sides', 'Minor segments', 16, 3, 64)],
    build: (p) => new THREE.TorusGeometry(p.radius, p.tube, p.sides, p.segments).rotateX(Math.PI / 2),
  },
  plane: { label: 'Plane', params: [num('size', 'Size', 2, 0.01, 500)], build: (p) => new THREE.PlaneGeometry(p.size, p.size).rotateX(-Math.PI / 2) },
  circle: {
    label: 'Circle', params: [num('radius', 'Radius', 1), int('segments', 'Vertices', 32, 3, 128)],
    build: (p) => new THREE.CircleGeometry(p.radius, p.segments).rotateX(-Math.PI / 2),
  },
};
