import {
  BufferAttribute,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  type MeshStandardMaterial,
} from 'three';

const FACE_WIDTH = 0.227;
const FACE_HEIGHT = 0.299;
const FACE_DEPTH = 0.236;
const EYE_X = 0.091;
const EYE_Y = 0.023;
const BROW_Y = 0.078;
const IRIS_HAZEL = 0x79523d;
const CHEEK_ROSE = 0xea9b97;
const LIP_ROSE = 0xca7486;
const LIP_HALF_WIDTH = 0.047;

function bell(t: number): number {
  return Math.exp(-t * t);
}

function jawWidth(y: number): number {
  return 1 - 0.28 * Math.max(0, -y) ** 1.23 - 0.045 * Math.max(0, y);
}

function shapeFaceHeight(y: number): number {
  return y + 0.031 * (Math.min(0, y) / FACE_HEIGHT) ** 2;
}

function sculptFront(x: number, y: number): number {
  const side = Math.abs(x);
  const socket = -0.011 * bell((side - EYE_X) / 0.064) * bell((y - EYE_Y) / 0.046);
  const cheekbone = 0.009 * bell((side - 0.13) / 0.062) * bell((y + 0.04) / 0.057);
  const bridge = 0.021 * bell(x / 0.025) * bell((y + 0.024) / 0.081);
  const noseTip = 0.019 * bell(x / 0.023) * bell((y + 0.076) / 0.024);
  const nostrilWing = 0.006 * bell((side - 0.022) / 0.012) * bell((y + 0.083) / 0.02);
  const mouthVolume = 0.008 * bell(x / 0.069) * bell((y + 0.134) / 0.041);
  const chin = 0.01 * bell(x / 0.066) * bell((y + 0.218) / 0.046);
  return socket + cheekbone + bridge + noseTip + nostrilWing + mouthVolume + chin;
}

function faceSurface(x: number, y: number): number {
  const ny = y / FACE_HEIGHT;
  const nx = x / (FACE_WIDTH * jawWidth(ny));
  const depth = FACE_DEPTH * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  return depth + sculptFront(x, y) * Math.min(1, depth / 0.076);
}

function blinkAt(phase: number, start: number): number {
  const t = (phase - start) / 0.19;
  if (t <= 0 || t >= 1) return 0;
  const scan = t < 0.4 ? t / 0.4 : (1 - t) / 0.6;
  return scan * scan * (3 - 2 * scan);
}

function blinkAtTime(elapsed: number): number {
  const phase = (elapsed + 0.45) % 12.8;
  return Math.max(
    blinkAt(phase, 2.15),
    blinkAt(phase, 5.7),
    blinkAt(phase, 6.02),
    blinkAt(phase, 10.6),
  );
}

export class PrincessFace3D {
  readonly group = new Group();
  private readonly eyes = [new Group(), new Group()];
  private readonly pupils = [new Group(), new Group()];
  private readonly brows = [new Group(), new Group()];
  private readonly smile = new Group();
  private readonly mouth: Mesh;
  private readonly cheekLift: number[];
  private readonly lipLift: number[];
  private readonly irisMat = new MeshBasicMaterial({ vertexColors: true });
  private readonly headMat: MeshStandardMaterial;
  private readonly cheekTint = new Color();
  private readonly cheekWeights: Float32Array;
  private readonly skinShadows: Float32Array;
  private readonly faceColors: BufferAttribute;
  private readonly lipsMat = new MeshBasicMaterial({ vertexColors: true });

  constructor(skinMat: MeshStandardMaterial) {
    this.headMat = skinMat.clone();
    this.headMat.vertexColors = true;
    const headGeo = new SphereGeometry(1, 112, 72);
    const headPos = headGeo.getAttribute('position');
    const smileOffsets = new Float32Array(headPos.count * 3);
    this.cheekWeights = new Float32Array(headPos.count);
    this.skinShadows = new Float32Array(headPos.count);
    this.faceColors = new BufferAttribute(new Float32Array(headPos.count * 3), 3);
    for (let i = 0; i < headPos.count; i++) {
      const ny = headPos.getY(i);
      const x = headPos.getX(i) * FACE_WIDTH * jawWidth(ny);
      const y = ny * FACE_HEIGHT;
      const rawDepth = headPos.getZ(i) * FACE_DEPTH;
      const z = rawDepth > 0 ? faceSurface(x, y) : rawDepth;
      headPos.setXYZ(i, x, shapeFaceHeight(y), z);
      if (z <= 0) continue;
      const side = Math.abs(x);
      this.cheekWeights[i] =
        0.37 * bell((side - 0.131) / 0.063) * bell((y + 0.062 - (side - 0.137) * 0.32) / 0.039);
      // Lift the cheek below each eye, fading into the temple and nose.
      const cheek = bell((side - 0.113) / 0.059) * bell((y + 0.049) / 0.045);
      smileOffsets[i * 3 + 1] = cheek * 0.014;
      smileOffsets[i * 3 + 2] = cheek * 0.009;
      const eyelid = 0.12 * bell((side - EYE_X) / 0.051) * bell((y - 0.055) / 0.019);
      const nose = 0.09 * bell((side - 0.019) / 0.01) * bell((y + 0.094) / 0.012);
      const contour = 0.07 * bell((side - 0.123) / 0.089) * bell((y + 0.153) / 0.055);
      this.skinShadows[i] = eyelid + nose + contour;
    }
    headGeo.computeVertexNormals();
    headGeo.setAttribute('color', this.faceColors);
    this.setMakeup();
    headGeo.morphTargetsRelative = true;
    headGeo.morphAttributes.position = [new BufferAttribute(smileOffsets, 3)];
    const head = new Mesh(headGeo, this.headMat);
    this.cheekLift = head.morphTargetInfluences!;
    this.group.add(head);

    const scleraMat = new MeshBasicMaterial({ color: 0xfff6ef, vertexColors: true });
    const pupilMat = new MeshBasicMaterial({ color: 0x28222a });
    const catchlightMat = new MeshBasicMaterial({ color: 0xfffaf3 });
    const lashMat = new MeshBasicMaterial({ color: 0x473035 });
    const browMat = new MeshBasicMaterial({ color: 0x664136 });
    const earInnerMat = new MeshBasicMaterial({ color: 0xd78272 });
    const earringMat = new MeshBasicMaterial({ color: 0xf6cf78 });

    const eyeGeo = new SphereGeometry(1, 26, 16);
    const eyePos = eyeGeo.getAttribute('position');
    const scleraColors = new Float32Array(eyePos.count * 3);
    for (let i = 0; i < eyePos.count; i++) {
      const x = eyePos.getX(i);
      const y = eyePos.getY(i);
      const shade = 1 - Math.max(0, y) * 0.11 - Math.abs(x) ** 4 * 0.16;
      eyePos.setXYZ(i, x * 0.057, y * (1 - x * x * 0.64) * 0.0305, eyePos.getZ(i) * 0.016);
      scleraColors.set([shade, shade * 0.98, shade * 0.97], i * 3);
    }
    eyeGeo.setAttribute('color', new BufferAttribute(scleraColors, 3));

    // The shaded iris rim and faint radial detail also pick up the royal makeup color.
    const irisGeo = new SphereGeometry(1, 28, 18);
    const irisPos = irisGeo.getAttribute('position');
    const irisColors = new Float32Array(irisPos.count * 3);
    for (let i = 0; i < irisPos.count; i++) {
      const x = irisPos.getX(i);
      const y = irisPos.getY(i);
      const z = irisPos.getZ(i);
      const glow = 0.87 - y * 0.19 + 0.08 * Math.cos(Math.atan2(y, x) * 14);
      const shade = glow * (0.32 + 0.68 * Math.min(1, Math.abs(z) * 2.6));
      const amber = 0.11 * bell((Math.abs(z) - 0.79) / 0.16);
      irisColors.set([shade * (0.91 + amber), shade, shade * (0.99 - amber)], i * 3);
    }
    irisGeo.setAttribute('color', new BufferAttribute(irisColors, 3));

    const earGeo = new SphereGeometry(1, 16, 12);
    const earPos = earGeo.getAttribute('position');
    for (let i = 0; i < earPos.count; i++) {
      const taper = 0.94 - earPos.getY(i) * 0.55;
      earPos.setX(i, earPos.getX(i) * taper);
      earPos.setZ(i, earPos.getZ(i) * taper);
    }
    earGeo.computeVertexNormals();
    const detailGeo = new SphereGeometry(1, 12, 10);

    for (const [index, side] of [-1, 1].entries()) {
      const eye = this.eyes[index]!;
      const pupilRig = this.pupils[index]!;
      const brow = this.brows[index]!;
      const eyeX = side * EYE_X;
      eye.position.set(eyeX, EYE_Y, faceSurface(eyeX, EYE_Y) + 0.001);
      eye.rotation.y = side * 0.36;
      eye.rotation.z = side * 0.082;

      const iris = new Mesh(irisGeo, this.irisMat);
      iris.scale.set(0.0275, 0.0255, 0.0065);
      iris.position.z = 0.014;
      const pupil = new Mesh(detailGeo, pupilMat);
      pupil.scale.set(0.0135, 0.0155, 0.003);
      pupil.position.z = 0.0205;
      const glint = new Mesh(detailGeo, catchlightMat);
      glint.scale.set(0.0054, 0.006, 0.0017);
      glint.position.set(-0.007, 0.009, 0.023);
      const smallGlint = new Mesh(detailGeo, catchlightMat);
      smallGlint.scale.set(0.0026, 0.003, 0.0013);
      smallGlint.position.set(0.008, -0.009, 0.023);
      pupilRig.add(iris, pupil, glint, smallGlint);

      const lashOutline = new Shape();
      lashOutline.moveTo(-side * 0.054, -0.004);
      lashOutline.bezierCurveTo(-side * 0.038, 0.027, side * 0.015, 0.043, side * 0.053, 0.014);
      lashOutline.quadraticCurveTo(side * 0.06, 0.016, side * 0.066, 0.022);
      lashOutline.quadraticCurveTo(side * 0.063, 0.012, side * 0.055, 0.007);
      lashOutline.bezierCurveTo(side * 0.019, 0.033, -side * 0.034, 0.023, -side * 0.054, -0.004);
      const lashGeo = new ShapeGeometry(lashOutline, 12);
      const lashPos = lashGeo.getAttribute('position');
      for (let i = 0; i < lashPos.count; i++) {
        lashPos.setZ(i, 0.0125 - (lashPos.getX(i) / 0.066) ** 2 * 0.009);
      }
      const lash = new Mesh(lashGeo, lashMat);
      eye.add(new Mesh(eyeGeo, scleraMat), pupilRig, lash);
      this.group.add(eye);

      const browOutline = new Shape();
      browOutline.moveTo(-side * 0.051, -0.005);
      browOutline.quadraticCurveTo(side * 0.004, 0.023, side * 0.053, -0.01);
      browOutline.quadraticCurveTo(side * 0.007, 0.011, -side * 0.049, -0.012);
      browOutline.quadraticCurveTo(-side * 0.054, -0.013, -side * 0.051, -0.005);
      const eyebrow = new Mesh(new ShapeGeometry(browOutline, 12), browMat);
      brow.position.set(eyeX, BROW_Y, faceSurface(eyeX, BROW_Y) + 0.004);
      brow.rotation.y = side * 0.42;
      brow.rotation.x = -0.32;
      eyebrow.scale.set(1.07, 0.82, 1);
      brow.add(eyebrow);
      this.group.add(brow);

      const ear = new Group();
      ear.position.set(side * 0.215, -0.012, -0.004);
      ear.rotation.z = -side * 1.12;
      ear.rotation.y = side * 0.28;
      const outerEar = new Mesh(earGeo, skinMat);
      outerEar.scale.set(0.042, 0.085, 0.029);
      const innerEar = new Mesh(earGeo, earInnerMat);
      innerEar.scale.set(0.022, 0.052, 0.009);
      innerEar.position.set(0, 0.016, 0.026);
      const stud = new Mesh(detailGeo, earringMat);
      stud.scale.set(0.01, 0.012, 0.009);
      stud.position.set(side * 0.023, -0.023, 0.03);
      ear.add(outerEar, innerEar, stud);
      this.group.add(ear);
    }

    const lips = new Shape();
    lips.moveTo(-LIP_HALF_WIDTH, 0.003);
    lips.bezierCurveTo(-0.026, 0.006, -0.012, 0.017, 0, 0.011);
    lips.bezierCurveTo(0.013, 0.016, 0.025, 0.006, LIP_HALF_WIDTH, 0.004);
    lips.bezierCurveTo(0.023, -0.012, 0.012, -0.021, 0, -0.019);
    lips.bezierCurveTo(-0.015, -0.019, -0.028, -0.011, -LIP_HALF_WIDTH, 0.003);
    const lipGeo = new ShapeGeometry(lips, 16);
    const lipPos = lipGeo.getAttribute('position');
    const cornerOffsets = new Float32Array(lipPos.count * 3);
    const lipColors = new Float32Array(lipPos.count * 3);
    for (let i = 0; i < lipPos.count; i++) {
      const x = lipPos.getX(i);
      const y = lipPos.getY(i);
      const edge = (x / LIP_HALF_WIDTH) ** 2;
      const lowerLip = bell((y + 0.012) / 0.011) * (1 - edge);
      const shade = 0.85 - 0.14 * edge + 0.19 * lowerLip;
      cornerOffsets[i * 3 + 1] = 0.011 * edge;
      lipPos.setZ(i, 0.006 * (1 - edge));
      lipColors.set([shade, shade * (0.89 + lowerLip * 0.14), shade * 0.99], i * 3);
    }
    lipGeo.setAttribute('color', new BufferAttribute(lipColors, 3));
    lipGeo.morphTargetsRelative = true;
    lipGeo.morphAttributes.position = [new BufferAttribute(cornerOffsets, 3)];
    const lipsMesh = new Mesh(lipGeo, this.lipsMat);
    this.lipLift = lipsMesh.morphTargetInfluences!;
    this.smile.add(lipsMesh);

    const mouthShape = new Shape();
    mouthShape.moveTo(-0.036, 0.003);
    mouthShape.quadraticCurveTo(0, 0.001, 0.036, 0.004);
    mouthShape.bezierCurveTo(0.019, -0.022, -0.014, -0.023, -0.036, 0.003);
    this.mouth = new Mesh(
      new ShapeGeometry(mouthShape, 12),
      new MeshBasicMaterial({ color: 0x783a49 }),
    );
    this.mouth.position.z = 0.0065;
    const lipY = -0.134;
    this.smile.position.set(0, shapeFaceHeight(lipY), faceSurface(0, lipY) + 0.003);
    this.smile.rotation.x = 0.39;
    this.smile.add(this.mouth);
    this.group.add(this.smile);
  }

  setMakeup(style?: {
    readonly irisHex: number;
    readonly blushHex: number;
    readonly lipHex: number;
  }): void {
    this.irisMat.color.setHex(style?.irisHex ?? IRIS_HAZEL);
    this.setCheekColor(style?.blushHex ?? CHEEK_ROSE);
    this.lipsMat.color.setHex(style?.lipHex ?? LIP_ROSE);
  }

  setEmissiveIntensity(intensity: number): void {
    this.headMat.emissiveIntensity = intensity;
  }

  private setCheekColor(hex: number): void {
    const { r, g, b } = this.cheekTint.setHex(hex);
    for (let i = 0; i < this.cheekWeights.length; i++) {
      const tint = this.cheekWeights[i]!;
      const light = 1 - this.skinShadows[i]!;
      this.faceColors.setXYZ(
        i,
        light * (1 + (r - 1) * tint),
        light * (1 + (g - 1) * tint),
        light * (1 + (b - 1) * tint),
      );
    }
    this.faceColors.needsUpdate = true;
  }

  animate(elapsed: number, happy: number, mouthOpen: number, glance: number, lookUp: number): void {
    const squint = Math.min(1, happy);
    const restingSmile = 0.37 + 0.06 * Math.sin(elapsed * 0.87);
    const warmth = (restingSmile + (1 - restingSmile) * squint) * (1 - 0.68 * mouthOpen);
    this.cheekLift[0] = warmth;
    this.lipLift[0] = warmth;
    const gazeX =
      Math.max(-0.008, Math.min(0.008, glance * 0.018)) + Math.sin(elapsed * 1.9) * 0.0015;
    const gazeY = 0.002 + lookUp * 0.003;
    for (let i = 0; i < this.eyes.length; i++) {
      const blink = blinkAtTime(elapsed - i * 0.012);
      const open = (1 - warmth * 0.11 - squint * 0.16) * (1 - blink * 0.94);
      // Raise the lower edge more than the upper edge as the cheeks rise.
      this.eyes[i]!.position.y = EYE_Y + warmth * 0.005;
      this.eyes[i]!.scale.y = open;
      this.pupils[i]!.position.set(gazeX, gazeY, 0);
      this.pupils[i]!.visible = open > 0.18;
      const lift = Math.sin(elapsed * 1.45 + i * 0.9) * 0.003 + mouthOpen * 0.006;
      this.brows[i]!.position.y = BROW_Y + lift - warmth * 0.004;
      this.brows[i]!.rotation.z = (i === 0 ? 1 : -1) * warmth * 0.045;
    }
    this.smile.scale.set(1.03 + squint * 0.14 - mouthOpen * 0.08, 1.08 + mouthOpen * 0.85, 1);
    this.mouth.scale.set(1, Math.max(0.02, mouthOpen), 1);
    this.mouth.visible = mouthOpen > 0.025;
  }
}
