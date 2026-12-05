import * as THREE from 'three';
import { TimeOfDay } from '../types/simulator';

const DUST_CAPACITY = 360;

// Reusable color helper (zero-GC)
const _tmpColor = new THREE.Color();

interface DustParticle {
  active: boolean;
  isSmoke: boolean;
  age: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  startSize: number;
  endSize: number;
  baseAlpha: number;
  rotation: number;
  rotSpeed: number;
  r: number;
  g: number;
  b: number;
}

function createDustPuffTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Multi-lobed soft organic dust puff kept strictly inside radius <= 0.34*size
  // so arbitrary UV rotation inside gl_PointCoord never clips at sprite corners.
  const cx = size * 0.5;
  const cy = size * 0.5;
  const lobes = 14;

  for (let i = 0; i < lobes; i++) {
    const angle = (i / lobes) * Math.PI * 2 + rand() * 0.6;
    const dist = (0.04 + rand() * 0.14) * size;
    const lx = cx + Math.cos(angle) * dist;
    const ly = cy + Math.sin(angle) * dist;
    const lr = (0.14 + rand() * 0.10) * size;

    const grad = ctx.createRadialGradient(lx, ly, lr * 0.08, lx, ly, lr);
    const alpha = 0.20 + rand() * 0.14;
    const shade = Math.round(230 + rand() * 25);
    grad.addColorStop(0, `rgba(${shade}, ${shade}, ${shade}, ${alpha})`);
    grad.addColorStop(0.55, `rgba(${shade - 10}, ${shade - 12}, ${shade - 14}, ${alpha * 0.45})`);
    grad.addColorStop(1, `rgba(${shade}, ${shade}, ${shade}, 0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft dense core
  const coreR = size * 0.31;
  const coreGrad = ctx.createRadialGradient(cx, cy, coreR * 0.05, cx, cy, coreR);
  coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.52)');
  coreGrad.addColorStop(0.5, 'rgba(242, 238, 232, 0.24)');
  coreGrad.addColorStop(1, 'rgba(242, 238, 232, 0)');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class BucketDustSystem {
  public readonly points: THREE.Points;

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly texture: THREE.CanvasTexture;

  private readonly positions: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly rotations: Float32Array;
  private readonly colors: Float32Array;

  private readonly posAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly rotAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;

  private readonly pool: DustParticle[] = [];
  private cursor = 0;
  private colorsDirty = false;

  constructor() {
    this.texture = createDustPuffTexture(128);

    this.positions = new Float32Array(DUST_CAPACITY * 3);
    this.sizes = new Float32Array(DUST_CAPACITY);
    this.alphas = new Float32Array(DUST_CAPACITY);
    this.rotations = new Float32Array(DUST_CAPACITY);
    this.colors = new Float32Array(DUST_CAPACITY * 3);

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    this.rotAttr = new THREE.BufferAttribute(this.rotations, 1);
    this.rotAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);
    this.geometry.setAttribute('aRotation', this.rotAttr);
    this.geometry.setAttribute('aColor', this.colAttr);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.texture },
        uScale: { value: 600.0 },
        uFogColor: { value: new THREE.Color(0xc9dae6) },
        uFogDensity: { value: 0.004 },
        uLightTint: { value: new THREE.Color(1.0, 0.98, 0.94) },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        attribute float aRotation;
        attribute vec3 aColor;

        uniform float uScale;

        varying float vAlpha;
        varying float vRotation;
        varying vec3 vColor;
        varying float vFogDepth;

        void main() {
          vAlpha = aAlpha;
          vRotation = aRotation;
          vColor = aColor;

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vFogDepth = max(0.0, -mvPosition.z);
          float ptSize = aSize * (uScale / max(-mvPosition.z, 0.25));
          gl_PointSize = aAlpha > 0.002 ? clamp(ptSize, 2.0, 260.0) : 0.0;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uLightTint;

        varying float vAlpha;
        varying float vRotation;
        varying vec3 vColor;
        varying float vFogDepth;

        void main() {
          if (vAlpha <= 0.002) discard;

          vec2 centered = gl_PointCoord - vec2(0.5);
          float c = cos(vRotation);
          float s = sin(vRotation);
          vec2 rotated = vec2(
            c * centered.x - s * centered.y,
            s * centered.x + c * centered.y
          ) + vec2(0.5);

          if (rotated.x < 0.0 || rotated.x > 1.0 || rotated.y < 0.0 || rotated.y > 1.0) {
            discard;
          }

          vec4 tex = texture2D(uMap, rotated);
          float alpha = tex.a * vAlpha;
          if (alpha <= 0.003) discard;

          vec3 col = tex.rgb * vColor * uLightTint;
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;

    for (let i = 0; i < DUST_CAPACITY; i++) {
      this.pool.push({
        active: false,
        isSmoke: false,
        age: 0,
        maxLife: 1,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        startSize: 0.4,
        endSize: 1.2,
        baseAlpha: 0,
        rotation: 0,
        rotSpeed: 0,
        r: 0.65,
        g: 0.47,
        b: 0.31,
      });
      this.positions[i * 3 + 1] = -100;
    }
  }

  public updateViewport(viewportHeightPx: number, pixelRatio: number, fovDeg: number): void {
    const halfTan = Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5);
    this.material.uniforms.uScale.value =
      (viewportHeightPx * pixelRatio * 0.5) / Math.max(halfTan, 0.1);
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    if (tod === 'daylight') {
      (this.material.uniforms.uFogColor.value as THREE.Color).setHex(0xc9dae6);
      this.material.uniforms.uFogDensity.value = 0.004;
      (this.material.uniforms.uLightTint.value as THREE.Color).setRGB(1.0, 0.98, 0.94);
    } else if (tod === 'golden') {
      (this.material.uniforms.uFogColor.value as THREE.Color).setHex(0xe2a882);
      this.material.uniforms.uFogDensity.value = 0.0046;
      (this.material.uniforms.uLightTint.value as THREE.Color).setRGB(1.04, 0.84, 0.68);
    } else {
      (this.material.uniforms.uFogColor.value as THREE.Color).setHex(0x1f2d42);
      this.material.uniforms.uFogDensity.value = 0.0052;
      (this.material.uniforms.uLightTint.value as THREE.Color).setRGB(0.46, 0.54, 0.66);
    }
  }

  /**
   * Spawn a single billowing dust puff at (x, y, z).
   * moisture in [0..1]: 0 = dry tan surface dust, 1 = darker damp excavated soil dust.
   */
  public emitPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    baseAlpha: number,
    moisture = 0.25,
  ): void {
    const idx = this.cursor;
    const p = this.pool[idx];
    this.cursor = (this.cursor + 1) % DUST_CAPACITY;

    p.active = true;
    p.isSmoke = false;
    p.age = 0;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.startSize = startSize;
    p.endSize = endSize;
    p.baseAlpha = baseAlpha;
    p.rotation = Math.random() * Math.PI * 2;
    p.rotSpeed = (Math.random() - 0.5) * 1.4;

    // Warm quarry soil dust palette (light dry tan -> moist deep earth brown)
    const dryR = 0.78;
    const dryG = 0.60;
    const dryB = 0.42;
    const dampR = 0.52;
    const dampG = 0.35;
    const dampB = 0.22;
    const m = THREE.MathUtils.clamp(moisture, 0, 1);
    const jitter = 0.90 + Math.random() * 0.20;
    _tmpColor.setRGB(
      THREE.MathUtils.lerp(dryR, dampR, m) * jitter,
      THREE.MathUtils.lerp(dryG, dampG, m) * jitter,
      THREE.MathUtils.lerp(dryB, dampB, m) * jitter,
    );
    p.r = _tmpColor.r;
    p.g = _tmpColor.g;
    p.b = _tmpColor.b;
    this.colorsDirty = true;
  }

  public emitWaterSplash(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize = 0.24,
    endSize = 0.68,
    maxLife = 0.58,
    baseAlpha = 0.42,
  ): void {
    const idx = this.cursor;
    const p = this.pool[idx];
    this.cursor = (this.cursor + 1) % DUST_CAPACITY;

    p.active = true;
    p.isSmoke = false;
    p.age = 0;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.startSize = startSize;
    p.endSize = endSize;
    p.baseAlpha = baseAlpha;
    p.rotation = Math.random() * Math.PI * 2;
    p.rotSpeed = (Math.random() - 0.5) * 2.4;

    const foam = Math.random();
    p.r = THREE.MathUtils.lerp(0.68, 0.94, foam);
    p.g = THREE.MathUtils.lerp(0.86, 0.97, foam);
    p.b = THREE.MathUtils.lerp(0.92, 1.0, foam);
    this.colorsDirty = true;
  }

  /**
   * Spawn a buoyant diesel exhaust smoke puff from the excavator muffler stack.
   * soot in [0..1]: 0 = light idle bluish-gray haze, 1 = thick dark soot during crank/heavy load.
   */
  public emitSmokePuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    startSize: number,
    endSize: number,
    maxLife: number,
    baseAlpha: number,
    soot = 0.35,
  ): void {
    const idx = this.cursor;
    const p = this.pool[idx];
    this.cursor = (this.cursor + 1) % DUST_CAPACITY;

    p.active = true;
    p.isSmoke = true;
    p.age = 0;
    p.maxLife = maxLife;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.startSize = startSize;
    p.endSize = endSize;
    p.baseAlpha = baseAlpha;
    p.rotation = Math.random() * Math.PI * 2;
    p.rotSpeed = (Math.random() - 0.5) * 2.1;

    const s = THREE.MathUtils.clamp(soot, 0, 1);
    const jitter = 0.90 + Math.random() * 0.20;
    _tmpColor.setRGB(
      THREE.MathUtils.lerp(0.62, 0.13, s) * jitter,
      THREE.MathUtils.lerp(0.65, 0.13, s) * jitter,
      THREE.MathUtils.lerp(0.70, 0.15, s) * jitter,
    );
    p.r = _tmpColor.r;
    p.g = _tmpColor.g;
    p.b = _tmpColor.b;
    this.colorsDirty = true;
  }

  /**
   * Spawn a burst of dust puffs around an origin (used for digging, scraping, or touchdown).
   */
  public emitBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    spreadRadius: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    speed: number,
    scale = 1.0,
    moisture = 0.3,
    opacity = 0.46,
  ): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * spreadRadius;
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.random() * spreadRadius * 0.35;
      const pz = z + Math.sin(ang) * rad;

      const radialSpeed = speed * (0.45 + Math.random() * 0.75);
      const vx = dirX * speed + Math.cos(ang) * radialSpeed * 0.65;
      const vy = dirY * speed + (0.35 + Math.random() * 0.75) * scale;
      const vz = dirZ * speed + Math.sin(ang) * radialSpeed * 0.65;

      const s0 = (0.36 + Math.random() * 0.28) * scale;
      const s1 = s0 * (2.3 + Math.random() * 1.1);
      const life = (0.85 + Math.random() * 0.75) * (0.85 + scale * 0.2);

      this.emitPuff(
        px,
        py,
        pz,
        vx,
        vy,
        vz,
        s0,
        s1,
        life,
        opacity * (0.8 + Math.random() * 0.35),
        moisture,
      );
    }
  }

  public update(dt: number, getGroundHeight?: (x: number, z: number) => number): void {
    let anyChange = false;
    const airDrag = Math.exp(-2.6 * dt);

    for (let i = 0; i < DUST_CAPACITY; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      anyChange = true;

      p.age += dt;
      if (p.age >= p.maxLife) {
        p.active = false;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        this.positions[i * 3 + 1] = -100;
        continue;
      }

      const t = p.age / p.maxLife;

      if (p.isSmoke) {
        // Hot diesel exhaust rises continuously with thermal buoyancy and diffuses in quarry breeze
        const smokeDrag = Math.exp(-1.9 * dt);
        p.vx = p.vx * smokeDrag + 0.44 * dt;
        p.vz = p.vz * smokeDrag + 0.20 * dt;
        p.vy = p.vy * smokeDrag + 1.55 * dt;

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      } else {
        // Air drag + subtle warm quarry breeze (+X, +Z) + soft buoyant lift then gentle settle
        p.vx = p.vx * airDrag + 0.32 * dt;
        p.vz = p.vz * airDrag + 0.14 * dt;
        p.vy = p.vy * airDrag + (0.48 * (1 - t * 1.35)) * dt;

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        // Keep billowing soil dust above ground surface rather than clipping underground
        if (getGroundHeight) {
          const gy = getGroundHeight(p.x, p.z) + 0.08;
          if (p.y < gy) {
            p.y = gy;
            if (p.vy < 0) p.vy *= -0.15;
            p.vx += (Math.random() - 0.5) * 0.25 * dt;
            p.vz += (Math.random() - 0.5) * 0.25 * dt;
          }
        }
      }

      p.rotation += p.rotSpeed * dt;

      // Smooth fade-in then natural dissipation
      const fadeIn = Math.min(1, t / 0.14);
      const fadeOut = Math.pow(Math.max(0, 1 - t), 1.55);
      const alpha = p.baseAlpha * fadeIn * fadeOut;

      // Expand rapidly at first, then gently diffuse
      const growT = 1 - Math.pow(1 - t, 1.8);
      const size = THREE.MathUtils.lerp(p.startSize, p.endSize, growT);

      const i3 = i * 3;
      this.positions[i3] = p.x;
      this.positions[i3 + 1] = p.y;
      this.positions[i3 + 2] = p.z;
      this.sizes[i] = size;
      this.alphas[i] = alpha;
      this.rotations[i] = p.rotation;
      this.colors[i3] = p.r;
      this.colors[i3 + 1] = p.g;
      this.colors[i3 + 2] = p.b;
    }

    if (anyChange) {
      this.posAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
      this.rotAttr.needsUpdate = true;
      if (this.colorsDirty) {
        this.colAttr.needsUpdate = true;
        this.colorsDirty = false;
      }
    }
  }

  public reset(): void {
    for (let i = 0; i < DUST_CAPACITY; i++) {
      this.pool[i].active = false;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
      this.positions[i * 3 + 1] = -100;
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
