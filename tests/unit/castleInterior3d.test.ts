// @vitest-environment jsdom
import { Raycaster, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { createInitialState, INTERIOR_SPOTS, reduce } from '../../src/core';
import { CHEST_POS } from '../../src/rendering/castleActivityLayout';
import { CastleInterior3DView } from '../../src/rendering/castleInterior3d';

it('picks the actual palace furniture with a ray while the palace is visible', () => {
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const scene = new Scene();
  const view = new CastleInterior3DView(scene);
  const playing = reduce(createInitialState({ seed: 19 }), { type: 'start' });
  const entered = reduce(playing, { type: 'enter_castle', shelterId: 'shelter-castle-center' });
  const pick = ({ x, z }: { x: number; z: number }) =>
    view.pickActivity(new Raycaster(new Vector3(x, 16, z), new Vector3(0, -1, 0)));

  try {
    view.sync(entered);
    scene.updateMatrixWorld(true);
    expect(pick(CHEST_POS)).toBe('open_chest');
    expect(pick(INTERIOR_SPOTS.spellbook)).toBe('read_spellbook');
    expect(pick(INTERIOR_SPOTS.throne)).toBe('sit_throne');
    expect(pick({ x: 0, z: 5 })).toBeNull();

    view.sync(reduce(entered, { type: 'exit_castle' }));
    expect(pick(CHEST_POS)).toBeNull();
  } finally {
    view.dispose();
    canvas.mockRestore();
  }
});
