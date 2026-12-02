import { Frustum, InstancedMesh, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { createInitialState } from '../../src/core/game';
import type { WorldOrb } from '../../src/core/types';
import { FoodView } from '../../src/rendering/food';

it('culls distant orb chunks without dropping nearby or prioritized loot', () => {
  const scene = new Scene();
  const food = new FoodView(scene, 280);
  const state = createInitialState({ seed: 19 });
  const cluster: WorldOrb[] = Array.from({ length: 1500 }, (_, id) => ({
    id,
    x: 6,
    z: 0,
    colorHex: 0xffc000,
    value: 1,
    isLoot: false,
  }));
  const loot: WorldOrb = {
    ...cluster[0]!,
    id: 1500,
    x: 240,
    z: 240,
    isLoot: true,
  };

  food.sync({ ...state, orbs: [...cluster, loot] });
  food.animate(4, 1 / 60);
  const chunks = scene.children.filter((item) => item instanceof InstancedMesh);
  expect(chunks.map(({ count }) => count).sort((a, b) => a - b)).toEqual([1, 1499]);

  const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1550);
  camera.position.set(0, 21, 25);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const clip = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new Frustum().setFromProjectionMatrix(clip);
  const visible = chunks.filter((item) => frustum.intersectsObject(item));
  expect(visible.map(({ count }) => count)).toEqual([1499]);

  const lootMesh = chunks.find(({ count }) => count === 1)!;
  const transform = new Matrix4();
  lootMesh.getMatrixAt(0, transform);
  const lootPosition = new Vector3().setFromMatrixPosition(transform);
  expect(lootPosition.toArray()).toEqual([loot.x, expect.any(Number), loot.z]);
  expect(lootMesh.boundingSphere?.containsPoint(lootPosition)).toBe(true);
  expect(lootMesh.castShadow).toBe(true);

  let removed = false;
  lootMesh.addEventListener('dispose', () => (removed = true));
  food.sync({ ...state, orbs: cluster });
  expect(removed).toBe(true);
  food.dispose();
  expect(scene.children).toEqual([]);
});
