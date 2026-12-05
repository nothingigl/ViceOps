import * as THREE from 'three';
import type { GraphicsQuality, VehicleClassId } from '../types';
import type { CarTelemetry, CarTransformSnapshot } from './CarPhysics';

const TRAIL_SAMPLES = 16;
const SMOKE_POOL_SIZE = 48;
const SPARK_POOL_SIZE = 44;

interface TrailSample {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
}

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  rotZ: number;
}

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(232, 244, 255, 0.72)');
  grad.addColorStop(0.42, 'rgba(205, 224, 242, 0.36)');
  grad.addColorStop(1, 'rgba(180, 204, 228, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getClassAnchors(cls: VehicleClassId): {
  tailX: number;
  tailY: number;
  tailZ: number;
  rearWheelX: number;
  rearWheelZ: number;
} {
  if (cls === 'tactical_suv') {
    return { tailX: 0.94, tailY: 0.98, tailZ: -2.4, rearWheelX: 1.12, rearWheelZ: -1.48 };
  }
  if (cls === 'interceptor') {
    return { tailX: 0.86, tailY: 0.62, tailZ: -2.5, rearWheelX: 1.06, rearWheelZ: -1.52 };
  }
  return { tailX: 0.72, tailY: 0.68, tailZ: -2.26, rearWheelX: 0.99, rearWheelZ: -1.42 };
}

export class VehicleEffects {
  public readonly group = new THREE.Group();

  // Taillight motion trails (2 ribbons)
  private readonly trailMat: THREE.MeshBasicMaterial;
  private readonly leftTrailGeo: THREE.BufferGeometry;
  private readonly rightTrailGeo: THREE.BufferGeometry;
  private readonly leftTrailMesh: THREE.Mesh;
  private readonly rightTrailMesh: THREE.Mesh;
  private readonly leftSamples: TrailSample[] = [];
  private readonly rightSamples: TrailSample[] = [];
  private readonly leftPositions: Float32Array;
  private readonly rightPositions: Float32Array;
  private readonly leftColors: Float32Array;
  private readonly rightColors: Float32Array;
  private trailSampleAccum = 0;

  // Pooled white tire drift smoke
  private readonly smokeGeo: THREE.PlaneGeometry;
  private readonly smokeTex: THREE.CanvasTexture;
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private readonly smokeInst: THREE.InstancedMesh;
  private readonly smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;
  private smokeEmitAccum = 0;
  private smokeSideToggle = 1;

  // Pooled guardrail scrape sparks
  private readonly sparkGeo: THREE.BoxGeometry;
  private readonly sparkMat: THREE.MeshBasicMaterial;
  private readonly sparkInst: THREE.InstancedMesh;
  private readonly sparkPool: SparkParticle[] = [];
  private sparkCursor = 0;
  private sparkEmitAccum = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly lookVec = new THREE.Vector3();
  private quality: GraphicsQuality = 'high';
  private trailInitialized = false;

  constructor() {
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      this.leftSamples.push({ x: 0, y: 0.68, z: 0, rx: 1, rz: 0 });
      this.rightSamples.push({ x: 0, y: 0.68, z: 0, rx: 1, rz: 0 });
    }

    const vertCount = TRAIL_SAMPLES * 2;
    this.leftPositions = new Float32Array(vertCount * 3);
    this.rightPositions = new Float32Array(vertCount * 3);
    this.leftColors = new Float32Array(vertCount * 3);
    this.rightColors = new Float32Array(vertCount * 3);

    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.leftTrailGeo = new THREE.BufferGeometry();
    this.leftTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.leftPositions, 3));
    this.leftTrailGeo.setAttribute('color', new THREE.BufferAttribute(this.leftColors, 3));
    this.leftTrailGeo.setIndex(indices);

    this.rightTrailGeo = new THREE.BufferGeometry();
    this.rightTrailGeo.setAttribute('position', new THREE.BufferAttribute(this.rightPositions, 3));
    this.rightTrailGeo.setAttribute('color', new THREE.BufferAttribute(this.rightColors, 3));
    this.rightTrailGeo.setIndex(indices);

    this.trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.leftTrailMesh = new THREE.Mesh(this.leftTrailGeo, this.trailMat);
    this.rightTrailMesh = new THREE.Mesh(this.rightTrailGeo, this.trailMat);
    this.leftTrailMesh.frustumCulled = false;
    this.rightTrailMesh.frustumCulled = false;
    this.group.add(this.leftTrailMesh, this.rightTrailMesh);

    // Smoke pool (1 InstancedMesh)
    this.smokeGeo = new THREE.PlaneGeometry(1, 1);
    this.smokeTex = createSmokeTexture();
    this.smokeMat = new THREE.MeshBasicMaterial({
      map: this.smokeTex,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.smokeInst = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, SMOKE_POOL_SIZE);
    this.smokeInst.frustumCulled = false;
    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      this.smokePool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.8,
        startScale: 1,
        endScale: 3,
        rotZ: 0,
      });
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.smokeInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.smokeInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.smokeInst);

    // Spark pool (1 InstancedMesh)
    this.sparkGeo = new THREE.BoxGeometry(0.06, 0.06, 0.72);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffd15c,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, SPARK_POOL_SIZE);
    this.sparkInst.frustumCulled = false;
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      this.sparkPool.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.4,
      });
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.sparkInst.setMatrixAt(i, this.dummy.matrix);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkInst);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
  }

  public reset(transform: CarTransformSnapshot, vehicleClass: VehicleClassId): void {
    const a = getClassAnchors(vehicleClass);
    const sin = Math.sin(transform.heading);
    const cos = Math.cos(transform.heading);
    const rightX = -cos;
    const rightZ = sin;

    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const lx = transform.x + sin * a.tailZ - rightX * a.tailX;
      const lz = transform.z + cos * a.tailZ - rightZ * a.tailX;
      this.leftSamples[i].x = lx;
      this.leftSamples[i].y = a.tailY;
      this.leftSamples[i].z = lz;
      this.leftSamples[i].rx = rightX;
      this.leftSamples[i].rz = rightZ;

      const rx = transform.x + sin * a.tailZ + rightX * a.tailX;
      const rz = transform.z + cos * a.tailZ + rightZ * a.tailX;
      this.rightSamples[i].x = rx;
      this.rightSamples[i].y = a.tailY;
      this.rightSamples[i].z = rz;
      this.rightSamples[i].rx = rightX;
      this.rightSamples[i].rz = rightZ;
    }

    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      this.smokePool[i].active = false;
    }
    for (let i = 0; i < SPARK_POOL_SIZE; i++) {
      this.sparkPool[i].active = false;
    }

    this.trailInitialized = true;
    this.leftTrailMesh.visible = false;
    this.rightTrailMesh.visible = false;
  }

  public update(
    dt: number,
    transform: CarTransformSnapshot,
    telemetry: Readonly<CarTelemetry>,
    vehicleClass: VehicleClassId,
    cameraQuat: THREE.Quaternion,
  ): void {
    if (!this.trailInitialized) {
      this.reset(transform, vehicleClass);
    }

    const anchors = getClassAnchors(vehicleClass);
    const sin = Math.sin(transform.heading);
    const cos = Math.cos(transform.heading);
    const rightX = -cos;
    const rightZ = sin;

    // 1. Update Red Taillight Motion Trails
    const lx = transform.x + sin * anchors.tailZ - rightX * anchors.tailX;
    const lz = transform.z + cos * anchors.tailZ - rightZ * anchors.tailX;
    const rx = transform.x + sin * anchors.tailZ + rightX * anchors.tailX;
    const rz = transform.z + cos * anchors.tailZ + rightZ * anchors.tailX;

    if (dt > 0) {
      this.trailSampleAccum += dt;
      if (this.trailSampleAccum >= 0.018) {
        this.trailSampleAccum = 0;
        for (let i = TRAIL_SAMPLES - 1; i > 0; i--) {
          const pl = this.leftSamples[i - 1];
          const cl = this.leftSamples[i];
          cl.x = pl.x;
          cl.y = pl.y;
          cl.z = pl.z;
          cl.rx = pl.rx;
          cl.rz = pl.rz;

          const pr = this.rightSamples[i - 1];
          const cr = this.rightSamples[i];
          cr.x = pr.x;
          cr.y = pr.y;
          cr.z = pr.z;
          cr.rx = pr.rx;
          cr.rz = pr.rz;
        }
      }
      this.leftSamples[0].x = lx;
      this.leftSamples[0].y = anchors.tailY;
      this.leftSamples[0].z = lz;
      this.leftSamples[0].rx = rightX;
      this.leftSamples[0].rz = rightZ;

      this.rightSamples[0].x = rx;
      this.rightSamples[0].y = anchors.tailY;
      this.rightSamples[0].z = rz;
      this.rightSamples[0].rx = rightX;
      this.rightSamples[0].rz = rightZ;
    }

    const speedFactor = Math.max(0, Math.min(1, (telemetry.speedKmh - 55) / 150));
    const brakeBoost = telemetry.isBrakingLights ? 0.35 : 0;
    const trailIntensity = Math.min(1, speedFactor * (0.68 + telemetry.turboBoost * 0.45 + brakeBoost));
    const showTrails = trailIntensity > 0.04 && telemetry.speedKmh > 52;
    this.leftTrailMesh.visible = showTrails;
    this.rightTrailMesh.visible = showTrails;

    if (showTrails) {
      this.writeTrailBuffers(this.leftSamples, this.leftPositions, this.leftColors, trailIntensity);
      this.writeTrailBuffers(this.rightSamples, this.rightPositions, this.rightColors, trailIntensity);
      (this.leftTrailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.leftTrailGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      (this.rightTrailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.rightTrailGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }

    // 2. Emit & Step Tire Drift Smoke
    if (dt > 0) {
      const slip = telemetry.slipIntensity;
      const emittingSmoke = telemetry.isDrifting || (slip > 0.28 && telemetry.speedMs > 6);
      if (emittingSmoke) {
        const rate = this.quality === 'low' ? 14 : this.quality === 'medium' ? 24 : 34;
        this.smokeEmitAccum += dt * rate * (0.45 + slip * 0.75);
        while (this.smokeEmitAccum >= 1) {
          this.smokeEmitAccum -= 1;
          this.smokeSideToggle = -this.smokeSideToggle;
          const sx =
            transform.x +
            sin * anchors.rearWheelZ +
            rightX * (anchors.rearWheelX * this.smokeSideToggle);
          const sz =
            transform.z +
            cos * anchors.rearWheelZ +
            rightZ * (anchors.rearWheelX * this.smokeSideToggle);
          this.spawnSmoke(sx, 0.36, sz, telemetry.velocityX, telemetry.velocityZ);
        }
      } else {
        this.smokeEmitAccum = 0;
      }

      // 3. Emit & Step Guardrail Scrape Sparks
      const scraping = telemetry.isWallScraping || telemetry.impactImpulse > 0.16;
      if (scraping) {
        const intensity = Math.max(telemetry.wallScrapeIntensity, telemetry.impactImpulse);
        const rate = this.quality === 'low' ? 22 : 46;
        this.sparkEmitAccum += dt * rate * (0.4 + intensity * 0.8);
        while (this.sparkEmitAccum >= 1) {
          this.sparkEmitAccum -= 1;
          this.spawnSpark(
            telemetry.wallContactX,
            0.46,
            telemetry.wallContactZ,
            telemetry.wallNormalX,
            telemetry.wallNormalZ,
            telemetry.velocityX,
            telemetry.velocityZ,
          );
        }
      } else {
        this.sparkEmitAccum = 0;
      }

      // Advance smoke pool
      for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
        const p = this.smokePool[i];
        if (!p.active) continue;
        p.age += dt;
        if (p.age >= p.maxAge) {
          p.active = false;
          this.dummy.position.set(0, -50, 0);
          this.dummy.scale.set(0.001, 0.001, 0.001);
          this.dummy.updateMatrix();
          this.smokeInst.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= 0.96;
        p.vz *= 0.96;

        const life = p.age / p.maxAge;
        const fadeScale = life < 0.72 ? 1 : (1 - life) / 0.28;
        const size = (p.startScale + (p.endScale - p.startScale) * life) * Math.max(0.02, fadeScale);

        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.quaternion.copy(cameraQuat);
        this.dummy.rotateZ(p.rotZ + p.age * 0.45);
        this.dummy.scale.set(size, size, size);
        this.dummy.updateMatrix();
        this.smokeInst.setMatrixAt(i, this.dummy.matrix);
      }
      this.smokeInst.instanceMatrix.needsUpdate = true;

      // Advance spark pool
      for (let i = 0; i < SPARK_POOL_SIZE; i++) {
        const s = this.sparkPool[i];
        if (!s.active) continue;
        s.age += dt;
        if (s.age >= s.maxAge) {
          s.active = false;
          this.dummy.position.set(0, -50, 0);
          this.dummy.scale.set(0.001, 0.001, 0.001);
          this.dummy.updateMatrix();
          this.sparkInst.setMatrixAt(i, this.dummy.matrix);
          continue;
        }
        s.vy -= 22 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        if (s.y < 0.04) {
          s.y = 0.04;
          s.vy = Math.abs(s.vy) * 0.4;
        }

        const life = s.age / s.maxAge;
        const lenScale = Math.max(0.1, 1 - life);
        this.dummy.position.set(s.x, s.y, s.z);
        this.lookVec.set(s.x + s.vx, s.y + s.vy, s.z + s.vz);
        this.dummy.lookAt(this.lookVec);
        this.dummy.scale.set(1, 1, lenScale * 1.35);
        this.dummy.updateMatrix();
        this.sparkInst.setMatrixAt(i, this.dummy.matrix);
      }
      this.sparkInst.instanceMatrix.needsUpdate = true;
    }
  }

  private writeTrailBuffers(
    samples: readonly TrailSample[],
    positions: Float32Array,
    colors: Float32Array,
    intensity: number,
  ): void {
    const baseHalfWidth = 0.16 + intensity * 0.09;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const s = samples[i];
      const t = 1 - i / (TRAIL_SAMPLES - 1);
      const fade = t * t * intensity;
      const hw = baseHalfWidth * (0.45 + 0.55 * t);

      const vIdx = i * 6;
      positions[vIdx] = s.x - s.rx * hw;
      positions[vIdx + 1] = s.y;
      positions[vIdx + 2] = s.z - s.rz * hw;
      positions[vIdx + 3] = s.x + s.rx * hw;
      positions[vIdx + 4] = s.y;
      positions[vIdx + 5] = s.z + s.rz * hw;

      const r = 1.0 * fade;
      const g = 0.12 * fade;
      const b = 0.28 * fade;
      colors[vIdx] = r;
      colors[vIdx + 1] = g;
      colors[vIdx + 2] = b;
      colors[vIdx + 3] = r;
      colors[vIdx + 4] = g;
      colors[vIdx + 5] = b;
    }
  }

  private spawnSmoke(x: number, y: number, z: number, carVx: number, carVz: number): void {
    const p = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % SMOKE_POOL_SIZE;

    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.45;
    p.y = y;
    p.z = z + (Math.random() - 0.5) * 0.45;
    p.vx = carVx * 0.14 + (Math.random() - 0.5) * 2.4;
    p.vy = 0.75 + Math.random() * 0.85;
    p.vz = carVz * 0.14 + (Math.random() - 0.5) * 2.4;
    p.age = 0;
    p.maxAge = 0.68 + Math.random() * 0.36;
    p.startScale = 1.15 + Math.random() * 0.4;
    p.endScale = 3.2 + Math.random() * 1.4;
    p.rotZ = Math.random() * Math.PI * 2;
  }

  private spawnSpark(
    x: number,
    y: number,
    z: number,
    nx: number,
    nz: number,
    carVx: number,
    carVz: number,
  ): void {
    const s = this.sparkPool[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % SPARK_POOL_SIZE;

    s.active = true;
    s.x = x + (Math.random() - 0.5) * 0.3;
    s.y = y + Math.random() * 0.35;
    s.z = z + (Math.random() - 0.5) * 0.3;
    s.vx = -carVx * 0.35 + nx * (4 + Math.random() * 5.5) + (Math.random() - 0.5) * 3.2;
    s.vy = 2.6 + Math.random() * 5.2;
    s.vz = -carVz * 0.35 + nz * (4 + Math.random() * 5.5) + (Math.random() - 0.5) * 3.2;
    s.age = 0;
    s.maxAge = 0.25 + Math.random() * 0.22;
  }

  public dispose(): void {
    this.leftTrailGeo.dispose();
    this.rightTrailGeo.dispose();
    this.trailMat.dispose();
    this.smokeGeo.dispose();
    this.smokeTex.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
  }
}
