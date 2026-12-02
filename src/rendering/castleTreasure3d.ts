import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import type { CastleTreasure } from '../core/castleTreasures';

function extrudeTreasureShape(shape: Shape, depth: number): ExtrudeGeometry {
  return new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 12,
  }).translate(0, 0, -depth / 2);
}

export function buildCastleTreasureModel(treasure: CastleTreasure) {
  const group = new Group();
  group.name = `castle-treasure-${treasure.model}`;
  const makeMat = (color: number, metalness: number) =>
    new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.5,
      roughness: 0.32,
      metalness,
      fog: false,
    });
  const primary = makeMat(treasure.colorHex, 0.24);
  const accent = makeMat(treasure.accentHex, 0.39);
  const pearl = makeMat(0xfff7e6, 0.14);
  const materials = [primary, accent, pearl];
  const geometries: BufferGeometry[] = [];
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial, x = 0, y = 0, z = 0) => {
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const sphere = (
    material: MeshStandardMaterial,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
  ) => {
    const mesh = add(new SphereGeometry(1, 14, 10), material, x, y, z);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  };

  switch (treasure.model) {
    case 'signet': {
      add(new TorusGeometry(0.48, 0.11, 10, 32), accent, 0, -0.2).rotation.y = 0.45;
      add(new CylinderGeometry(0.35, 0.28, 0.2, 8), accent, 0, 0.27);
      add(new IcosahedronGeometry(0.38), primary, 0, 0.48).scale.set(1.2, 0.66, 0.9);
      break;
    }
    case 'butterfly': {
      sphere(pearl, 0, 0, 0.04, 0.105, 0.43, 0.1);
      for (const side of [-1, 1]) {
        sphere(primary, side * 0.38, 0.23, 0, 0.28, 0.52, 0.09).rotation.z = -side * 0.65;
        sphere(accent, side * 0.33, -0.22, 0, 0.23, 0.36, 0.08).rotation.z = side * 0.6;
        sphere(pearl, side * 0.52, 0.36, 0.08, 0.105, 0.15, 0.045).rotation.z = -side * 0.65;
        sphere(accent, side * 0.12, 0.49, 0, 0.027, 0.15, 0.028).rotation.z = -side * 0.42;
      }
      break;
    }
    case 'pearl': {
      sphere(primary, 0, -0.33, 0.06, 0.69, 0.22, 0.45);
      for (let i = -3; i <= 3; i++) {
        const angle = i * 0.32;
        const rib = sphere(
          i % 2 === 0 ? accent : primary,
          Math.sin(angle) * 0.34,
          Math.cos(angle) * 0.34 - 0.16,
          -0.17,
          0.14,
          0.51,
          0.11,
        );
        rib.rotation.z = -angle;
      }
      sphere(pearl, 0, 0.06, 0.19, 0.3, 0.3, 0.3);
      break;
    }
    case 'macaron': {
      sphere(primary, 0, -0.24, 0, 0.66, 0.22, 0.53);
      sphere(accent, 0, 0.22, 0, 0.66, 0.24, 0.53);
      sphere(pearl, 0, -0.02, 0, 0.65, 0.1, 0.51);
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        add(
          new BoxGeometry(0.15, 0.055, 0.055),
          i % 2 === 0 ? pearl : primary,
          Math.cos(angle) * 0.37,
          0.414,
          Math.sin(angle) * 0.28,
        ).rotation.y = angle;
      }
      break;
    }
    case 'blossom': {
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        sphere(
          primary,
          Math.sin(angle) * 0.38,
          Math.cos(angle) * 0.38,
          0,
          0.24,
          0.37,
          0.13,
        ).rotation.z = -angle;
        sphere(
          accent,
          Math.sin(angle) * 0.38,
          Math.cos(angle) * 0.38,
          0.105,
          0.105,
          0.19,
          0.052,
        ).rotation.z = -angle;
      }
      sphere(pearl, 0, 0, 0.16, 0.18, 0.18, 0.13);
      break;
    }
    case 'crystal': {
      add(new OctahedronGeometry(0.66), primary).scale.set(0.7, 1.3, 0.66);
      for (const side of [-1, 1]) {
        const shard = add(new OctahedronGeometry(0.4), accent, side * 0.39, -0.26, 0.08);
        shard.scale.set(0.6, 1.23, 0.55);
        shard.rotation.z = -side * 0.4;
      }
      break;
    }
    case 'crescent': {
      const moon = new Shape();
      moon.moveTo(0.35, 0.66);
      moon.bezierCurveTo(-0.65, 0.94, -0.98, -0.32, -0.28, -0.64);
      moon.bezierCurveTo(0.06, -0.81, 0.48, -0.63, 0.62, -0.29);
      moon.bezierCurveTo(-0.02, -0.62, -0.4, 0.2, 0.35, 0.66);
      add(extrudeTreasureShape(moon, 0.2), accent);
      const star = new Shape();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = i % 2 === 0 ? 0.34 : 0.15;
        const x = Math.sin(a) * r;
        const y = Math.cos(a) * r;
        if (i === 0) star.moveTo(x, y);
        else star.lineTo(x, y);
      }
      star.closePath();
      add(extrudeTreasureShape(star, 0.13), primary, 0.35, 0.17, 0.1);
      break;
    }
    case 'mushroom': {
      sphere(pearl, 0, -0.29, 0, 0.23, 0.47, 0.23);
      add(
        new SphereGeometry(0.66, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        primary,
        0,
        0.02,
      ).scale.y = 0.85;
      sphere(accent, 0, 0, 0, 0.65, 0.085, 0.65);
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const radius = i % 2 === 0 ? 0.4 : 0.51;
        sphere(
          pearl,
          Math.cos(angle) * radius,
          i % 2 === 0 ? 0.46 : 0.36,
          Math.sin(angle) * radius,
          0.11,
          0.06,
          0.1,
        );
      }
      break;
    }
    case 'heart': {
      const heart = new Shape();
      heart.moveTo(0, -0.65);
      heart.bezierCurveTo(-0.2, -0.43, -0.74, -0.1, -0.74, 0.27);
      heart.bezierCurveTo(-0.74, 0.66, -0.24, 0.82, 0, 0.45);
      heart.bezierCurveTo(0.24, 0.82, 0.74, 0.66, 0.74, 0.27);
      heart.bezierCurveTo(0.74, -0.1, 0.2, -0.43, 0, -0.65);
      add(extrudeTreasureShape(heart, 0.18), accent);
      add(extrudeTreasureShape(heart, 0.18), primary, 0, 0.025, 0.1).scale.setScalar(0.77);
      add(new OctahedronGeometry(0.12), pearl, 0, 0.11, 0.23);
      break;
    }
    case 'acorn': {
      sphere(primary, 0, -0.2, 0, 0.44, 0.57, 0.44);
      sphere(accent, 0, 0.22, 0, 0.55, 0.33, 0.55);
      add(new CylinderGeometry(0.08, 0.115, 0.29, 8), accent, 0.05, 0.58).rotation.z = -0.3;
      for (let i = 0; i < 10; i++) {
        const angle = (i / 10) * Math.PI * 2;
        const dot = add(
          new OctahedronGeometry(0.08),
          primary,
          Math.cos(angle) * 0.5,
          0.29,
          Math.sin(angle) * 0.5,
        );
        dot.rotation.y = -angle;
      }
      break;
    }
    case 'firefly': {
      const glass = new MeshStandardMaterial({
        color: treasure.accentHex,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: DoubleSide,
        roughness: 0.15,
        fog: false,
      });
      materials.push(glass);
      add(new CylinderGeometry(0.53, 0.57, 1.2, 24, 1, true), glass);
      add(new CylinderGeometry(0.56, 0.56, 0.17, 24), accent, 0, 0.6);
      add(new CylinderGeometry(0.57, 0.54, 0.1, 24), accent, 0, -0.58);
      sphere(primary, 0, -0.16, 0, 0.17, 0.24, 0.15);
      sphere(accent, 0, 0.13, 0, 0.13, 0.15, 0.14);
      sphere(pearl, 0, -0.29, 0.03, 0.12, 0.13, 0.11);
      for (const side of [-1, 1]) {
        sphere(accent, side * 0.2, 0.03, -0.05, 0.13, 0.27, 0.05).rotation.z = -side * 0.95;
        sphere(pearl, side * 0.06, 0.28, 0, 0.02, 0.1, 0.02).rotation.z = -side * 0.5;
      }
      break;
    }
    case 'snowflake': {
      add(new IcosahedronGeometry(0.22), accent);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        add(
          new CylinderGeometry(0.046, 0.07, 0.64, 6),
          primary,
          Math.sin(a) * 0.4,
          Math.cos(a) * 0.4,
        ).rotation.z = -a;
        for (const side of [-1, 1]) {
          const branchAngle = a + side * 0.8;
          add(
            new CylinderGeometry(0.033, 0.05, 0.26, 6),
            accent,
            Math.sin(a) * 0.42 + Math.sin(branchAngle) * 0.11,
            Math.cos(a) * 0.42 + Math.cos(branchAngle) * 0.11,
          ).rotation.z = -branchAngle;
        }
      }
      break;
    }
    case 'prism': {
      const prism = add(new CylinderGeometry(0.61, 0.61, 0.65, 3), primary);
      prism.rotation.set(Math.PI / 2, 0, Math.PI / 6);
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        const glint = add(
          new ConeGeometry(0.105, 0.37, 4),
          i === 1 ? accent : pearl,
          Math.sin(angle) * 0.73,
          Math.cos(angle) * 0.73,
        );
        glint.rotation.z = -angle;
      }
      break;
    }
  }

  return { group, geometries, materials };
}
