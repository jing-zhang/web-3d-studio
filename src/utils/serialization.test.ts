import { describe, expect, it } from 'vitest';
import { parseProject } from './serialization';

describe('parseProject', () => {
  it('rejects unsupported project versions', () => {
    expect(() => parseProject(JSON.stringify({
      format: 'web3d-studio',
      version: 999,
      name: 'Test',
      scenes: [{ id: 'scene-1', name: 'Scene', objects: [], settings: {} }],
    }))).toThrow(/Unsupported project file version/);
  });

  it('returns a valid minimal project', () => {
    const project = parseProject(JSON.stringify({
      format: 'web3d-studio',
      version: 1,
      name: 'Test',
      scenes: [{ id: 'scene-1', name: 'Scene', objects: [], settings: {} }],
      activeSceneId: 'scene-1',
    }));
    expect(project.name).toBe('Test');
    expect(project.scenes).toHaveLength(1);
  });
});
