import * as THREE from 'three';
import type { GraphicsQuality, WeatherMode } from '../types';
import type { CityBuildResult } from './CityGenerator';

interface WeatherPreset {
  topColor: number;
  midColor: number;
  horizonColor: number;
  sunColor: number;
  sunBottomColor: number;
  sunOpacity: number;
  sunSize: number;
  sunDirection: [number, number, number];
  fogColor: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyLightColor: number;
  keyLightIntensity: number;
  rimLightColor: number;
  rimLightIntensity: number;
  roadRoughness: number;
  roadMetalness: number;
  roadEnvIntensity: number;
  roadTint: number;
  oceanColor: number;
  oceanEnvIntensity: number;
  buildingEmissive: number;
  lightPoolOpacity: number;
  headlightStrength: number;
  gripMultiplier: number;
  rainActive: boolean;
}

const WEATHER_PRESETS: Record<WeatherMode, WeatherPreset> = {
  sunset: {
    topColor: 0x11153a,
    midColor: 0x762676,
    horizonColor: 0xff6e68,
    sunColor: 0xffdc64,
    sunBottomColor: 0xff6d42,
    sunOpacity: 1.0,
    sunSize: 0.9865,
    sunDirection: [-0.86, 0.125, 0.48],
    fogColor: 0x4b214d,
    fogDensity: 0.00115,
    hemiSky: 0xff98b4,
    hemiGround: 0x0d2b38,
    hemiIntensity: 1.12,
    keyLightColor: 0xffa66b,
    keyLightIntensity: 1.65,
    rimLightColor: 0x00f0ff,
    rimLightIntensity: 0.72,
    roadRoughness: 0.24,
    roadMetalness: 0.46,
    roadEnvIntensity: 1.85,
    roadTint: 0x24263a,
    oceanColor: 0x16264a,
    oceanEnvIntensity: 1.65,
    buildingEmissive: 0.95,
    lightPoolOpacity: 0.42,
    headlightStrength: 0.65,
    gripMultiplier: 0.97,
    rainActive: false,
  },
  neon_night: {
    topColor: 0x040714,
    midColor: 0x0e1538,
    horizonColor: 0x2c1452,
    sunColor: 0x00f0ff,
    sunBottomColor: 0xb44cff,
    sunOpacity: 0.34,
    sunSize: 0.9925,
    sunDirection: [-0.55, 0.2, 0.81],
    fogColor: 0x090f22,
    fogDensity: 0.00155,
    hemiSky: 0x2f5098,
    hemiGround: 0x09111f,
    hemiIntensity: 0.82,
    keyLightColor: 0x74d2ff,
    keyLightIntensity: 0.95,
    rimLightColor: 0xff2a6d,
    rimLightIntensity: 0.92,
    roadRoughness: 0.2,
    roadMetalness: 0.52,
    roadEnvIntensity: 2.0,
    roadTint: 0x1b2236,
    oceanColor: 0x071a33,
    oceanEnvIntensity: 1.8,
    buildingEmissive: 1.25,
    lightPoolOpacity: 0.6,
    headlightStrength: 1.0,
    gripMultiplier: 0.98,
    rainActive: false,
  },
  rain: {
    topColor: 0x060c16,
    midColor: 0x11243a,
    horizonColor: 0x223c52,
    sunColor: 0x5bd9ff,
    sunBottomColor: 0x246b94,
    sunOpacity: 0.1,
    sunSize: 0.994,
    sunDirection: [-0.4, 0.32, 0.86],
    fogColor: 0x0d1d2d,
    fogDensity: 0.00245,
    hemiSky: 0x4f7ca2,
    hemiGround: 0x0a1622,
    hemiIntensity: 0.85,
    keyLightColor: 0x89cfff,
    keyLightIntensity: 0.9,
    rimLightColor: 0x00f0ff,
    rimLightIntensity: 1.02,
    roadRoughness: 0.1,
    roadMetalness: 0.65,
    roadEnvIntensity: 2.45,
    roadTint: 0x172234,
    oceanColor: 0x071828,
    oceanEnvIntensity: 2.1,
    buildingEmissive: 1.15,
    lightPoolOpacity: 0.78,
    headlightStrength: 1.25,
    gripMultiplier: 0.74,
    rainActive: true,
  },
};

export const WEATHER_LABELS: Record<WeatherMode, string> = {
  sunset: 'Закат',
  neon_night: 'Ночной неон',
  rain: 'Дождь',
};

const RAIN_COUNT = 460;
const RAIN_BOX_XZ = 68;
const RAIN_BOX_Y = 26;
const RAIN_STREAK_LEN = 1.45;

function toCssHex(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export class WeatherSystem {
  private readonly scene: THREE.Scene;
  private readonly city: CityBuildResult;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envCache = new Map<WeatherMode, THREE.WebGLRenderTarget>();

  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunBottomColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunOpacity: { value: number };
    uSunSize: { value: number };
  };
  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainMat: THREE.LineBasicMaterial;
  private readonly skyGeo: THREE.SphereGeometry;
  private readonly skyMat: THREE.ShaderMaterial;

  private mode: WeatherMode = 'sunset';
  private quality: GraphicsQuality = 'high';
  private activeRainCount = RAIN_COUNT;

  constructor(
    scene: THREE.Scene,
    city: CityBuildResult,
    renderer: THREE.WebGLRenderer,
    initialMode: WeatherMode = 'sunset',
  ) {
    this.scene = scene;
    this.city = city;
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.fog = new THREE.FogExp2(0x4b214d, 0.00115);
    this.scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(0xff98b4, 0x0d2b38, 1.12);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffa66b, 1.65);
    this.keyLight.position.set(-120, 95, 70);
    this.scene.add(this.keyLight, this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x00f0ff, 0.72);
    this.rimLight.position.set(160, 80, -180);
    this.scene.add(this.rimLight);

    // Procedural Miami Sunset-to-Twilight gradient sky dome (1 draw call)
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(0x11153a) },
      uMidColor: { value: new THREE.Color(0x762676) },
      uHorizonColor: { value: new THREE.Color(0xff6e68) },
      uSunColor: { value: new THREE.Color(0xffdc64) },
      uSunBottomColor: { value: new THREE.Color(0xff6d42) },
      uSunDir: { value: new THREE.Vector3(-0.86, 0.125, 0.48).normalize() },
      uSunOpacity: { value: 1.0 },
      uSunSize: { value: 0.9865 },
    };

    this.skyGeo = new THREE.SphereGeometry(2100, 28, 18);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunBottomColor;
        uniform vec3 uSunDir;
        uniform float uSunOpacity;
        uniform float uSunSize;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
          col = mix(col, uTopColor, smoothstep(0.24, 0.76, h));

          // Soft twilight horizon haze band
          float horizonBand = exp(-abs(dir.y) * 9.5) * 0.25;
          col += uHorizonColor * horizonBand;

          // Large golden-orange coastal sun disc + synthwave lower scanlines + broad glow halo
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = (pow(sunDot, 10.0) * 0.42 + pow(sunDot, 36.0) * 0.55) * uSunOpacity;
          float disc = smoothstep(uSunSize, uSunSize + 0.0022, sunDot) * uSunOpacity;
          float stripe = step(0.32, fract(dir.y * 64.0));
          float lowerSun = smoothstep(0.145, 0.035, dir.y);
          disc *= mix(1.0, stripe, lowerSun * 0.72);

          vec3 discCol = mix(uSunBottomColor, uSunColor, smoothstep(0.04, 0.21, dir.y));
          col += discCol * disc * 1.25 + uSunColor * halo;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(this.skyGeo, this.skyMat);
    this.scene.add(this.skyMesh);

    // Lightweight GPU-friendly rain streak system
    this.rainPositions = new Float32Array(RAIN_COUNT * 2 * 3);
    this.rainSpeeds = new Float32Array(RAIN_COUNT);

    for (let i = 0; i < RAIN_COUNT; i++) {
      const rx = (Math.random() - 0.5) * RAIN_BOX_XZ;
      const ry = Math.random() * RAIN_BOX_Y;
      const rz = (Math.random() - 0.5) * RAIN_BOX_XZ;
      this.rainSpeeds[i] = 28 + Math.random() * 14;
      const base = i * 6;
      this.rainPositions[base] = rx;
      this.rainPositions[base + 1] = ry;
      this.rainPositions[base + 2] = rz;
      this.rainPositions[base + 3] = rx - 0.16;
      this.rainPositions[base + 4] = ry - RAIN_STREAK_LEN;
      this.rainPositions[base + 5] = rz - 0.08;
    }

    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0x99e6ff,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    this.setMode(initialMode);
  }

  private getOrCreateEnvMap(mode: WeatherMode): THREE.Texture {
    const cached = this.envCache.get(mode);
    if (cached) return cached.texture;

    const p = WEATHER_PRESETS[mode];
    const w = 256;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Sky-to-horizon-to-water equirectangular gradient for wet mirror reflections
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, toCssHex(p.topColor));
    grad.addColorStop(0.28, toCssHex(p.midColor));
    grad.addColorStop(0.49, toCssHex(p.horizonColor));
    grad.addColorStop(0.52, toCssHex(p.oceanColor));
    grad.addColorStop(1.0, '#050c18');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Sun reflection hotspot along the horizon
    if (p.sunOpacity > 0.05) {
      const sunGrad = ctx.createRadialGradient(w * 0.25, h * 0.45, 2, w * 0.25, h * 0.45, 54);
      sunGrad.addColorStop(0, toCssHex(p.sunColor));
      sunGrad.addColorStop(0.45, 'rgba(255, 130, 80, 0.45)');
      sunGrad.addColorStop(1, 'rgba(255, 130, 80, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Subtle cyan & magenta neon horizon ribbons for wet-road streaks
    ctx.fillStyle = 'rgba(0, 240, 255, 0.34)';
    ctx.fillRect(0, h * 0.49, w, 2);
    ctx.fillStyle = 'rgba(255, 42, 109, 0.26)';
    ctx.fillRect(0, h * 0.505, w, 2);

    const equirect = new THREE.CanvasTexture(canvas);
    equirect.mapping = THREE.EquirectangularReflectionMapping;
    equirect.colorSpace = THREE.SRGBColorSpace;

    const rt = this.pmremGenerator.fromEquirectangular(equirect);
    equirect.dispose();
    this.envCache.set(mode, rt);
    return rt.texture;
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    const isHigh = quality === 'high';
    const isLow = quality === 'low';

    this.rimLight.visible = !isLow;
    this.city.lightPoolMaterial.visible = !isLow;
    this.activeRainCount = isLow ? 160 : quality === 'medium' ? 300 : RAIN_COUNT;
    this.rainGeo.setDrawRange(0, this.activeRainCount * 2);

    this.keyLight.castShadow = isHigh;
    if (isHigh) {
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 10;
      this.keyLight.shadow.camera.far = 220;
      const d = 26;
      this.keyLight.shadow.camera.left = -d;
      this.keyLight.shadow.camera.right = d;
      this.keyLight.shadow.camera.top = d;
      this.keyLight.shadow.camera.bottom = -d;
      this.keyLight.shadow.bias = -0.0008;
      this.keyLight.shadow.camera.updateProjectionMatrix();
    }

    const p = WEATHER_PRESETS[this.mode];
    this.fog.density = isLow ? p.fogDensity * 1.18 : p.fogDensity;
  }

  public getMode(): WeatherMode {
    return this.mode;
  }

  public getGripMultiplier(): number {
    return WEATHER_PRESETS[this.mode].gripMultiplier;
  }

  public getHeadlightStrength(): number {
    return WEATHER_PRESETS[this.mode].headlightStrength;
  }

  public setMode(mode: WeatherMode): void {
    this.mode = mode;
    const p = WEATHER_PRESETS[mode];

    this.scene.environment = this.getOrCreateEnvMap(mode);

    this.skyUniforms.uTopColor.value.setHex(p.topColor);
    this.skyUniforms.uMidColor.value.setHex(p.midColor);
    this.skyUniforms.uHorizonColor.value.setHex(p.horizonColor);
    this.skyUniforms.uSunColor.value.setHex(p.sunColor);
    this.skyUniforms.uSunBottomColor.value.setHex(p.sunBottomColor);
    this.skyUniforms.uSunDir.value.set(...p.sunDirection).normalize();
    this.skyUniforms.uSunOpacity.value = p.sunOpacity;
    this.skyUniforms.uSunSize.value = p.sunSize;

    this.fog.color.setHex(p.fogColor);
    this.fog.density = this.quality === 'low' ? p.fogDensity * 1.18 : p.fogDensity;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.keyLight.color.setHex(p.keyLightColor);
    this.keyLight.intensity = p.keyLightIntensity;
    this.keyLight.position.set(
      p.sunDirection[0] * 110,
      Math.max(p.sunDirection[1] * 110, 48),
      p.sunDirection[2] * 110,
    );

    this.rimLight.color.setHex(p.rimLightColor);
    this.rimLight.intensity = p.rimLightIntensity;

    this.city.roadMaterial.roughness = p.roadRoughness;
    this.city.roadMaterial.metalness = p.roadMetalness;
    this.city.roadMaterial.envMapIntensity = p.roadEnvIntensity;
    this.city.roadMaterial.color.setHex(p.roadTint);
    this.city.oceanMaterial.color.setHex(p.oceanColor);
    this.city.oceanMaterial.envMapIntensity = p.oceanEnvIntensity;
    this.city.buildingMaterial.emissiveIntensity = p.buildingEmissive;
    this.city.artDecoMaterial.emissiveIntensity = p.buildingEmissive * 0.9;
    this.city.lightPoolMaterial.opacity = p.lightPoolOpacity;

    this.rainLines.visible = p.rainActive;
  }

  public update(dt: number, focusX: number, focusZ: number): void {
    this.skyMesh.position.set(focusX, 0, focusZ);

    if (this.keyLight.castShadow) {
      const p = WEATHER_PRESETS[this.mode];
      this.keyLight.target.position.set(focusX, 0, focusZ);
      this.keyLight.target.updateMatrixWorld();
      this.keyLight.position.set(
        focusX + p.sunDirection[0] * 85,
        Math.max(p.sunDirection[1] * 85, 42),
        focusZ + p.sunDirection[2] * 85,
      );
    }

    if (!this.rainLines.visible) return;

    this.rainLines.position.set(focusX, 0, focusZ);
    const pos = this.rainPositions;
    const speeds = this.rainSpeeds;

    for (let i = 0; i < this.activeRainCount; i++) {
      const base = i * 6;
      let y = pos[base + 1] - speeds[i] * dt;
      if (y < 0.2) {
        y += RAIN_BOX_Y;
        const nx = (Math.random() - 0.5) * RAIN_BOX_XZ;
        const nz = (Math.random() - 0.5) * RAIN_BOX_XZ;
        pos[base] = nx;
        pos[base + 2] = nz;
        pos[base + 3] = nx - 0.16;
        pos[base + 5] = nz - 0.08;
      }
      pos[base + 1] = y;
      pos[base + 4] = y - RAIN_STREAK_LEN;
    }

    const attr = this.rainGeo.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.scene.environment = null;
    this.envCache.forEach((rt) => rt.dispose());
    this.envCache.clear();
    this.pmremGenerator.dispose();
    this.scene.remove(this.skyMesh, this.rainLines, this.hemiLight, this.keyLight, this.rimLight);
    this.skyGeo.dispose();
    this.skyMat.dispose();
    this.rainGeo.dispose();
    this.rainMat.dispose();
  }
}
