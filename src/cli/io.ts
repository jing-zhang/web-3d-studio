/** Project file access for the CLI. Writes go to a temp file and are renamed, so a crash never leaves a half-written project. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseProject, serializeProject } from '../utils/serialization';
import type { ObjectData, Project, SceneData } from '../types';

export class CliError extends Error {}

export function loadProject(file: string): Project {
  if (!existsSync(file)) throw new CliError(`no project file at ${file} (create one with: studio new ${file})`);
  try {
    return parseProject(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new CliError(`cannot read ${file}: ${(e as Error).message}`);
  }
}

export function saveProject(file: string, p: Project) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, serializeProject(p));
  renameSync(tmp, file);
}

export const activeScene = (p: Project): SceneData => p.scenes.find((s) => s.id === p.activeSceneId) ?? p.scenes[0];
export const withScene = (p: Project, scene: SceneData): Project => ({ ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? scene : s)) });

/** Accepts an id, an exact name, or a case-insensitive name. Refuses ambiguous names. */
export function findObject(scene: SceneData, ref: string): ObjectData {
  const exact = scene.objects.filter((o) => o.id === ref || o.name === ref);
  const loose = exact.length ? exact : scene.objects.filter((o) => o.name.toLowerCase() === ref.toLowerCase());
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) throw new CliError(`"${ref}" matches ${loose.length} objects; use an id: ${loose.map((o) => o.id).join(', ')}`);
  throw new CliError(`no object "${ref}" in scene "${scene.name}"`);
}
