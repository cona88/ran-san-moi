import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const PANE_WIDTH = 240;
const PANE_HEIGHT = 440;
const PANE_ARCH = 112;

/** Hand-cut glass with leaded waves, an amber school of fish, and sea-glass coral. */
function paintReefPane(ctx: CanvasRenderingContext2D): void {
  ctx.scale(ctx.canvas.width / PANE_WIDTH, ctx.canvas.height / PANE_HEIGHT);
  const glass = ctx.createLinearGradient(0, 0, 0, PANE_HEIGHT);
  glass.addColorStop(0, '#bceec9');
  glass.addColorStop(0.45, '#42bbaa');
  glass.addColorStop(1, '#113e61');
  ctx.fillStyle = glass;
  ctx.fillRect(0, 0, PANE_WIDTH, PANE_HEIGHT);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Leaded fan panes meet behind the pearl at the crown of the window.
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#155463';
  const lightColors = ['#c5eac7', '#8bd6b8', '#a2dcd2', '#c7ecd2', '#83cfc4'];
  for (let i = 0; i < lightColors.length; i++) {
    const start = Math.PI + (i / lightColors.length) * Math.PI;
    const end = Math.PI + ((i + 1) / lightColors.length) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(120, 107);
    ctx.ellipse(120, PANE_ARCH, 115, 108, 0, start, end);
    ctx.closePath();
    ctx.fillStyle = lightColors[i]!;
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(120, 102, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#fff0c5';
  ctx.fill();
  ctx.stroke();

  const bands = ['#42b6b2', '#298a9b', '#216980', '#18465e'];
  for (let i = 0; i < bands.length; i++) {
    const y = 136 + i * 70;
    const curl = i % 2 === 0 ? 33 : -21;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(64, y - curl, 162, y + curl * 1.75, PANE_WIDTH, y - 13);
    ctx.lineTo(PANE_WIDTH, PANE_HEIGHT);
    ctx.lineTo(0, PANE_HEIGHT);
    ctx.closePath();
    ctx.fillStyle = bands[i]!;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(5, y + 12);
    ctx.bezierCurveTo(65, y - curl + 12, 160, y + curl * 1.75 + 11, 235, y - 1);
    ctx.strokeStyle = 'rgba(198, 247, 222, 0.46)';
    ctx.stroke();
    ctx.strokeStyle = '#155463';
  }

  const shoal = [
    [97, 197, 0.84],
    [158, 224, 1.03],
    [74, 262, 0.7],
    [135, 288, 0.83],
    [182, 263, 0.56],
  ] as const;
  for (const [x, y, scale] of shoal) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.12);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.moveTo(-29, -12);
    ctx.lineTo(-13, -3);
    ctx.quadraticCurveTo(3, -23, 29, 0);
    ctx.quadraticCurveTo(5, 21, -13, 4);
    ctx.lineTo(-29, 13);
    ctx.closePath();
    ctx.fillStyle = '#f8cf90';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.quadraticCurveTo(0, 0, 7, 11);
    ctx.stroke();
    ctx.fillStyle = '#164655';
    ctx.beginPath();
    ctx.arc(17, -2, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Each foreground coral fan is pieced from rose and lilac glass.
  const coral = [
    [51, -1, 1.22, '#e881a2'],
    [107, 1, 0.7, '#e5b0c4'],
    [184, 1, 1, '#b4a0da'],
  ] as const;
  for (const [x, direction, size, color] of coral) {
    ctx.save();
    ctx.translate(x, PANE_HEIGHT + 3);
    ctx.scale(direction * size, size);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-6, -56, 10, -93);
    ctx.moveTo(-2, -39);
    ctx.quadraticCurveTo(-21, -53, -23, -77);
    ctx.moveTo(1, -53);
    ctx.quadraticCurveTo(27, -56, 30, -80);
    ctx.moveTo(-15, -57);
    ctx.lineTo(-32, -64);
    ctx.moveTo(15, -58);
    ctx.lineTo(17, -74);
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#12394d';
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }

  // Glass mounted behind an inner line of polished mother-of-pearl.
  ctx.beginPath();
  ctx.moveTo(7, PANE_HEIGHT - 9);
  ctx.lineTo(7, PANE_ARCH);
  ctx.ellipse(120, PANE_ARCH, 113, 104, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(PANE_WIDTH - 7, PANE_HEIGHT - 9);
  ctx.closePath();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#134a54';
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#d9d8ac';
  ctx.stroke();
}

/** One batch for the arched back-wall and side-wall windows. */
export function createMermaidGlass() {
  const pane = new Shape();
  pane.moveTo(-0.5, -0.5);
  pane.lineTo(0.5, -0.5);
  const archBase = 0.5 - PANE_ARCH / PANE_HEIGHT;
  pane.lineTo(0.5, archBase);
  pane.absellipse(0, archBase, 0.5, 0.5 - archBase, 0, Math.PI, false, 0);
  pane.lineTo(-0.5, -0.5);
  const model = new ShapeGeometry(pane, 24);
  const uv = model.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + 0.5, uv.getY(i) + 0.5);

  const windows = [-16.5, -7.5, 7.5, 16.5].map((x) =>
    model.clone().scale(4.2, 7.7, 1).translate(x, 7.85, -23.91),
  );
  for (const side of [-1, 1] as const) {
    for (const z of [-16, -8, 0, 8, 16]) {
      windows.push(
        model
          .clone()
          .scale(4.4, 6.8, 1)
          .rotateY((-side * Math.PI) / 2)
          .translate(side * 22.8, 6.8, z),
      );
    }
  }
  const geometry = mergeGeometries(windows)!;
  model.dispose();
  for (const window of windows) window.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) paintReefPane(ctx);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const glass = new Mesh(geometry, new MeshBasicMaterial({ map, fog: false }));
  glass.name = 'mermaidReefStainedGlass';
  return glass;
}

/** Shell mosaics sit clear of the raised center aisle, one on each side of the hall. */
export function paintMermaidFloorInlay(ctx: CanvasRenderingContext2D, size: number): void {
  const designs = [
    [0.31, 0.55, -0.28],
    [0.69, 0.55, 0.28],
  ] as const;
  for (const [x, y, turn] of designs) {
    ctx.save();
    ctx.translate(size * x, size * y);
    ctx.rotate(turn);
    ctx.scale(size / 1024, size / 1024);
    ctx.lineJoin = 'round';
    const radius = 115;
    ctx.strokeStyle = '#84b8b7';
    ctx.lineWidth = 3;
    for (const ring of [radius, radius - 10]) {
      ctx.beginPath();
      ctx.arc(0, 0, ring, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 11; i++) {
      const angle = Math.PI * (1.08 + i * 0.084);
      const next = angle + Math.PI * 0.084;
      const middle = (angle + next) / 2;
      const tipX = Math.cos(middle);
      const tipY = Math.sin(middle);
      const pale = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(0, 47);
      ctx.quadraticCurveTo(Math.cos(angle) * 50, 35, Math.cos(angle) * 83, Math.sin(angle) * 77);
      ctx.quadraticCurveTo(tipX * 104, tipY * 94, Math.cos(next) * 83, Math.sin(next) * 77);
      ctx.quadraticCurveTo(Math.cos(next) * 50, 35, 0, 47);
      ctx.fillStyle = pale ? '#7dafa9' : '#628d9c';
      ctx.fill();
      ctx.strokeStyle = '#b1cbb6';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 53, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#e9d8ae';
    ctx.fill();
    ctx.restore();
  }
}
