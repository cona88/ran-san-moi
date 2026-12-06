import {
  Group,
  MeshBasicMaterial,
  type BufferGeometry,
  type InstancedMesh,
  type Material,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createInitialLandmarks, getRegionAt } from '../../src/core/adventure';
import { DEFAULT_CONFIG } from '../../src/core/config';
import { createOutdoorActivities } from '../../src/core/outdoorActivities';
import { createInitialShelters } from '../../src/core/shelter';
import { createInitialStarTrails } from '../../src/core/starTrails';
import { distancePointToSegment } from '../../src/core/systems/collision';
import {
  buildKingdomDecorations,
  getKingdomDecorationSites,
} from '../../src/rendering/kingdomDecorations3d';

describe('Kingdom decorations', () => {
  it('groups scenery by region and keeps objectives clear at both map sizes', () => {
    for (const worldRadius of [DEFAULT_CONFIG.worldRadius, 140]) {
      const config = { ...DEFAULT_CONFIG, worldRadius };
      const landmarks = createInitialLandmarks(worldRadius);
      const shelters = createInitialShelters(worldRadius);
      const outdoorSites = createOutdoorActivities(config).sites;
      const courses = [
        ...outdoorSites.map((site) => [site.start, ...site.checkpoints]),
        ...createInitialStarTrails(config, landmarks).routes.map((route) => route.checkpoints),
      ];
      const sites = getKingdomDecorationSites(worldRadius, shelters, landmarks, [], outdoorSites);
      expect(sites.length).toBeGreaterThan(0);
      if (worldRadius === DEFAULT_CONFIG.worldRadius) {
        expect(new Set(sites.map((site) => site.region)).size).toBe(8);
      }
      for (const site of sites) {
        expect(getRegionAt(site, worldRadius).id).toBe(site.region);
        for (const course of courses) {
          for (let i = 1; i < course.length; i++) {
            expect(distancePointToSegment(site, course[i - 1]!, course[i]!)).toBeGreaterThan(6.5);
          }
        }
      }
    }
  });

  it('builds one solid and one lit batch per region with every planned display', () => {
    const { worldRadius } = DEFAULT_CONFIG;
    const sites = getKingdomDecorationSites(
      worldRadius,
      createInitialShelters(worldRadius),
      createInitialLandmarks(worldRadius),
      [],
      createOutdoorActivities(DEFAULT_CONFIG).sites,
    );
    const parent = new Group();
    const geometries: BufferGeometry[] = [];
    const materials: Material[] = [];
    const instances: InstancedMesh[] = [];
    buildKingdomDecorations(parent, sites, geometries, materials, instances);

    expect(parent.children).toHaveLength(1);
    expect(geometries).toHaveLength(16);
    expect(materials).toHaveLength(2);
    expect(instances.reduce((count, mesh) => count + mesh.count, 0)).toBe(2 * sites.length);
    for (const mesh of instances) {
      expect(mesh.geometry.index).not.toBeNull();
      expect(mesh.geometry.hasAttribute('normal')).toBe(
        !(mesh.material instanceof MeshBasicMaterial),
      );
      mesh.computeBoundingSphere();
      expect(Number.isFinite(mesh.boundingSphere?.radius)).toBe(true);
      mesh.dispose();
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  });
});
