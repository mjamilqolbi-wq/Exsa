import { EngineState } from '../types/simulator';

/**
 * 100% Procedural Web Audio API Synthesizer for 1:1 Turbo-Diesel Excavator Audio:
 * - 6-Cylinder Diesel Rumble + Firing-Cadence Combustion Thump + Exhaust Bark (WaveShaper)
 * - Ignition Starter Solenoid Click + Rhythmic Compression Cranking Sound
 * - Load-Sensitive Turbocharger Spool Whine (strengthens when lifting heavy soil)
 * - Pressurized Hydraulic Pump & Relief Valve Hum
 * - Earth/Rock Soil Cutting Crunch & Reverse Safety Beep
 */
export class ExcavatorAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Diesel engine layers
  private subOsc: OscillatorNode | null = null;
  private mainOsc: OscillatorNode | null = null;
  private exhaustOsc: OscillatorNode | null = null;
  private firingLfo: OscillatorNode | null = null;
  private firingLfoGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private exhaustGain: GainNode | null = null;

  // Turbocharger spool whistle
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  // Hydraulic pump & soil scrape
  private hydroFilter: BiquadFilterNode | null = null;
  private hydroGain: GainNode | null = null;
  private digFilter: BiquadFilterNode | null = null;
  private digGain: GainNode | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  // Emergency ambulance two-tone / wail siren
  private sirenOscA: OscillatorNode | null = null;
  private sirenOscB: OscillatorNode | null = null;
  private sirenFilter: BiquadFilterNode | null = null;
  private sirenGain: GainNode | null = null;

  private beepTimer = 0;
  private muted = false;
  private initialized = false;
  private smoothLoad = 0;
  private smoothSoilLoad = 0;

  private createDieselSaturationCurve(): Float32Array<ArrayBuffer> {
    const samples = 256;
    const buffer = new ArrayBuffer(samples * 4);
    const curve = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    return curve;
  }

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.44;
      this.masterGain.connect(ctx.destination);

      // 1. Heavy 6-Cylinder Diesel Low-End Rumble & Firing-Cadence Thump
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 128;
      this.engineFilter.Q.value = 2.8;

      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0001;

      this.subOsc = ctx.createOscillator();
      this.subOsc.type = 'triangle';
      this.subOsc.frequency.value = 30;

      this.mainOsc = ctx.createOscillator();
      this.mainOsc.type = 'sawtooth';
      this.mainOsc.frequency.value = 60.4;

      // Cylinder combustion chug modulation (LFO modulates filter cutoff for real diesel firing pulse)
      this.firingLfo = ctx.createOscillator();
      this.firingLfo.type = 'triangle';
      this.firingLfo.frequency.value = 13.5;

      this.firingLfoGain = ctx.createGain();
      this.firingLfoGain.gain.value = 26;
      this.firingLfo.connect(this.firingLfoGain);
      this.firingLfoGain.connect(this.engineFilter.frequency);

      this.subOsc.connect(this.engineFilter);
      this.mainOsc.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      // 2. Diesel Exhaust Bark Layer (soft-saturated midrange growl that roars under heavy soil load)
      const shaper = ctx.createWaveShaper();
      shaper.curve = this.createDieselSaturationCurve();
      shaper.oversample = '2x';

      this.exhaustFilter = ctx.createBiquadFilter();
      this.exhaustFilter.type = 'bandpass';
      this.exhaustFilter.frequency.value = 165;
      this.exhaustFilter.Q.value = 1.4;

      this.exhaustGain = ctx.createGain();
      this.exhaustGain.gain.value = 0.0001;

      this.exhaustOsc = ctx.createOscillator();
      this.exhaustOsc.type = 'sawtooth';
      this.exhaustOsc.frequency.value = 90.5;

      this.exhaustOsc.connect(shaper);
      shaper.connect(this.exhaustFilter);
      this.exhaustFilter.connect(this.exhaustGain);
      this.exhaustGain.connect(this.masterGain);

      // 3. Turbocharger Spool Whine (audibly spools up when engine pulls heavy dirt load)
      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 680;

      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0;

      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.masterGain);

      this.subOsc.start();
      this.mainOsc.start();
      this.exhaustOsc.start();
      this.firingLfo.start();
      this.turboOsc.start();

      // 4. Shared Filtered White Noise Buffer for Hydraulic Whine & Earth Cutting Crunch
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.sharedNoiseBuffer = noiseBuffer;

      const hydroNoise = ctx.createBufferSource();
      hydroNoise.buffer = noiseBuffer;
      hydroNoise.loop = true;

      this.hydroFilter = ctx.createBiquadFilter();
      this.hydroFilter.type = 'bandpass';
      this.hydroFilter.frequency.value = 920;
      this.hydroFilter.Q.value = 4.6;

      this.hydroGain = ctx.createGain();
      this.hydroGain.gain.value = 0;

      hydroNoise.connect(this.hydroFilter);
      this.hydroFilter.connect(this.hydroGain);
      this.hydroGain.connect(this.masterGain);
      hydroNoise.start();

      const digNoise = ctx.createBufferSource();
      digNoise.buffer = noiseBuffer;
      digNoise.loop = true;

      this.digFilter = ctx.createBiquadFilter();
      this.digFilter.type = 'bandpass';
      this.digFilter.frequency.value = 360;
      this.digFilter.Q.value = 1.5;

      this.digGain = ctx.createGain();
      this.digGain.gain.value = 0;

      digNoise.connect(this.digFilter);
      this.digFilter.connect(this.digGain);
      this.digGain.connect(this.masterGain);
      digNoise.start();

      this.initialized = true;
    } catch {
      // Ignore if AudioContext blocked
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.44, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public update(
    dt: number,
    hydraulicLoad: number,
    driveSpeed: number,
    digIntensity: number,
    reversing: boolean,
    soilWeightLoad = 0,
    engineState: EngineState = 'running',
  ): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (engineState !== 'running') {
      this.smoothLoad = Math.max(0, this.smoothLoad - dt * 2.5);
      this.smoothSoilLoad = Math.max(0, this.smoothSoilLoad - dt * 2.5);
      const decay = engineState === 'starting' ? 0.14 : 0.10;
      if (this.engineGain) this.engineGain.gain.setTargetAtTime(0.0001, now, decay);
      if (this.exhaustGain) this.exhaustGain.gain.setTargetAtTime(0.0001, now, decay);
      if (this.turboGain) this.turboGain.gain.setTargetAtTime(0.0001, now, decay);
      if (this.hydroGain) this.hydroGain.gain.setTargetAtTime(0.0001, now, decay);
      if (this.digGain) this.digGain.gain.setTargetAtTime(0.0001, now, 0.05);
      this.beepTimer = 0;
      return;
    }

    const rawStrain = Math.min(
      1.35,
      hydraulicLoad * 0.62 + Math.abs(driveSpeed) * 0.55 + digIntensity * 0.45 + soilWeightLoad * 0.72,
    );
    const alpha = 1 - Math.exp(-7.5 * dt);
    this.smoothLoad += (Math.min(1, rawStrain) - this.smoothLoad) * alpha;
    this.smoothSoilLoad += (Math.min(1, soilWeightLoad) - this.smoothSoilLoad) * alpha;

    const s = this.smoothLoad;
    const heavy = this.smoothSoilLoad;

    // RPM & diesel harmonics swell dramatically as soil weight load increases
    if (
      this.subOsc &&
      this.mainOsc &&
      this.exhaustOsc &&
      this.firingLfo &&
      this.firingLfoGain &&
      this.engineFilter &&
      this.engineGain &&
      this.exhaustFilter &&
      this.exhaustGain
    ) {
      const subFreq = 28 + s * 24 + heavy * 8;
      this.subOsc.frequency.setTargetAtTime(subFreq, now, 0.07);
      this.mainOsc.frequency.setTargetAtTime(subFreq * 2.01, now, 0.07);
      this.exhaustOsc.frequency.setTargetAtTime(subFreq * 3.01, now, 0.07);

      // Cylinder combustion cadence speeds up with RPM and punches harder under heavy dirt load
      this.firingLfo.frequency.setTargetAtTime(12.5 + s * 13.5 + heavy * 4.5, now, 0.07);
      this.firingLfoGain.gain.setTargetAtTime(22 + s * 45 + heavy * 38, now, 0.07);

      this.engineFilter.frequency.setTargetAtTime(115 + s * 220 + heavy * 125, now, 0.07);
      this.engineGain.gain.setTargetAtTime(0.24 + s * 0.22 + heavy * 0.14, now, 0.07);

      // Exhaust bark roars strongly when lifting heavy soil
      this.exhaustFilter.frequency.setTargetAtTime(145 + s * 175 + heavy * 130, now, 0.07);
      this.exhaustGain.gain.setTargetAtTime(0.06 + s * 0.14 + heavy * 0.18, now, 0.07);
    }

    // Turbocharger whistle kicks in cleanly under hydraulic & soil weight strain
    if (this.turboOsc && this.turboGain) {
      const turboDrive = Math.max(0, s * 0.6 + heavy * 0.7 - 0.22);
      this.turboOsc.frequency.setTargetAtTime(640 + s * 780 + heavy * 520, now, 0.09);
      this.turboGain.gain.setTargetAtTime(Math.min(0.045, turboDrive * 0.045), now, 0.09);
    }

    // Pressurized hydraulic whine deepens when holding/lifting loaded bucket
    if (this.hydroGain && this.hydroFilter) {
      const pumpLoad = Math.min(1, hydraulicLoad * 0.8 + heavy * 0.55);
      this.hydroGain.gain.setTargetAtTime(pumpLoad * 0.125, now, 0.06);
      this.hydroFilter.frequency.setTargetAtTime(760 + pumpLoad * 720, now, 0.06);
    }

    // Soil & rock cutting crunch
    if (this.digGain && this.digFilter) {
      this.digGain.gain.setTargetAtTime(digIntensity * 0.30, now, 0.04);
      this.digFilter.frequency.setTargetAtTime(270 + digIntensity * 280, now, 0.05);
    }

    // Reverse safety chime
    if (reversing && !this.muted) {
      this.beepTimer -= dt;
      if (this.beepTimer <= 0) {
        this.beepTimer = 0.75;
        this.triggerReverseBeep();
      }
    } else {
      this.beepTimer = 0;
    }
  }

  public triggerStarterCrank(): void {
    this.init();
    if (!this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const t = this.ctx.currentTime;

    // 1. Ignition relay solenoid clack
    const relayOsc = this.ctx.createOscillator();
    const relayGain = this.ctx.createGain();
    relayOsc.type = 'triangle';
    relayOsc.frequency.setValueAtTime(1150, t);
    relayOsc.frequency.exponentialRampToValueAtTime(280, t + 0.04);
    relayGain.gain.setValueAtTime(0.14, t);
    relayGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    relayOsc.connect(relayGain);
    relayGain.connect(this.masterGain);
    relayOsc.start(t);
    relayOsc.stop(t + 0.05);

    // 2. Electric starter gear whine modulated by diesel compression strokes
    const motorOsc = this.ctx.createOscillator();
    const motorGain = this.ctx.createGain();
    motorOsc.type = 'sawtooth';
    motorOsc.frequency.setValueAtTime(195, t + 0.03);
    motorOsc.frequency.linearRampToValueAtTime(275, t + 0.85);

    const motorFilter = this.ctx.createBiquadFilter();
    motorFilter.type = 'bandpass';
    motorFilter.frequency.value = 460;
    motorFilter.Q.value = 2.2;

    motorGain.gain.setValueAtTime(0.001, t);
    motorGain.gain.linearRampToValueAtTime(0.085, t + 0.08);
    motorGain.gain.setValueAtTime(0.085, t + 0.76);
    motorGain.gain.exponentialRampToValueAtTime(0.001, t + 0.92);

    motorOsc.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(this.masterGain);
    motorOsc.start(t + 0.02);
    motorOsc.stop(t + 0.94);

    // 3. Rhythmic 4-stroke compression chugs ("chug-chug-chug-VROOOM")
    const crankOffsets = [0.06, 0.25, 0.44, 0.63];
    for (let i = 0; i < crankOffsets.length; i++) {
      const ct = t + crankOffsets[i];
      const chugOsc = this.ctx.createOscillator();
      const chugGain = this.ctx.createGain();
      chugOsc.type = 'sawtooth';
      chugOsc.frequency.setValueAtTime(34 + i * 3, ct);
      chugOsc.frequency.exponentialRampToValueAtTime(22, ct + 0.14);

      const chugFilter = this.ctx.createBiquadFilter();
      chugFilter.type = 'lowpass';
      chugFilter.frequency.value = 185;

      chugGain.gain.setValueAtTime(0.001, ct);
      chugGain.gain.linearRampToValueAtTime(0.24, ct + 0.03);
      chugGain.gain.exponentialRampToValueAtTime(0.005, ct + 0.16);

      chugOsc.connect(chugFilter);
      chugFilter.connect(chugGain);
      chugGain.connect(this.masterGain);
      chugOsc.start(ct);
      chugOsc.stop(ct + 0.17);
    }

    // 4. Diesel ignition combustion catch flare at 0.82s
    const catchTime = t + 0.82;
    const catchOsc = this.ctx.createOscillator();
    const catchGain = this.ctx.createGain();
    catchOsc.type = 'sawtooth';
    catchOsc.frequency.setValueAtTime(52, catchTime);
    catchOsc.frequency.exponentialRampToValueAtTime(38, catchTime + 0.35);

    const catchFilter = this.ctx.createBiquadFilter();
    catchFilter.type = 'lowpass';
    catchFilter.frequency.value = 260;

    catchGain.gain.setValueAtTime(0.001, catchTime);
    catchGain.gain.linearRampToValueAtTime(0.28, catchTime + 0.06);
    catchGain.gain.exponentialRampToValueAtTime(0.001, catchTime + 0.42);

    catchOsc.connect(catchFilter);
    catchFilter.connect(catchGain);
    catchGain.connect(this.masterGain);
    catchOsc.start(catchTime);
    catchOsc.stop(catchTime + 0.44);
  }

  public triggerEngineShutdown(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(75, t);
    osc.frequency.exponentialRampToValueAtTime(18, t + 0.34);
    gain.gain.setValueAtTime(0.18, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  public triggerSwitchClick(): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.035);
    gain.gain.setValueAtTime(0.09, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.045);
  }

  private triggerReverseBeep(): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1120;
    const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.14, t + 0.02);
    gain.gain.setValueAtTime(0.14, t + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  public triggerImpactSound(
    intensity = 0.7,
    kind: 'metal' | 'wood' | 'stone' | 'worker' | 'rollover' = 'metal',
  ): void {
    if (this.muted) return;
    if (!this.initialized) {
      this.init();
    }
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    const t = this.ctx.currentTime;
    const clamped = Math.max(0.28, Math.min(1.3, intensity));

    if (kind === 'worker') {
      const thud = this.ctx.createOscillator();
      const thudGain = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(115, t);
      thud.frequency.exponentialRampToValueAtTime(34, t + 0.19);
      thudGain.gain.setValueAtTime(0.32, t);
      thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
      thud.connect(thudGain);
      thudGain.connect(this.masterGain);
      thud.start(t);
      thud.stop(t + 0.25);

      for (let i = 0; i < 2; i++) {
        const at = t + i * 0.22;
        const siren = this.ctx.createOscillator();
        const sGain = this.ctx.createGain();
        siren.type = 'sawtooth';
        siren.frequency.setValueAtTime(680 - i * 110, at);
        sGain.gain.setValueAtTime(0.001, at);
        sGain.gain.linearRampToValueAtTime(0.14, at + 0.02);
        sGain.gain.exponentialRampToValueAtTime(0.001, at + 0.18);
        siren.connect(sGain);
        sGain.connect(this.masterGain);
        siren.start(at);
        siren.stop(at + 0.2);
      }
      return;
    }

    if (kind === 'wood') {
      const thud = this.ctx.createOscillator();
      const thudGain = this.ctx.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(185, t);
      thud.frequency.exponentialRampToValueAtTime(46, t + 0.18);
      thudGain.gain.setValueAtTime(0.36 * clamped, t);
      thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
      thud.connect(thudGain);
      thudGain.connect(this.masterGain);
      thud.start(t);
      thud.stop(t + 0.23);

      if (this.sharedNoiseBuffer) {
        const crackSrc = this.ctx.createBufferSource();
        crackSrc.buffer = this.sharedNoiseBuffer;
        const crackFilter = this.ctx.createBiquadFilter();
        crackFilter.type = 'bandpass';
        crackFilter.frequency.setValueAtTime(840, t);
        crackFilter.Q.value = 1.6;
        const crackGain = this.ctx.createGain();
        crackGain.gain.setValueAtTime(0.28 * clamped, t);
        crackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
        crackSrc.connect(crackFilter);
        crackFilter.connect(crackGain);
        crackGain.connect(this.masterGain);
        crackSrc.start(t, Math.random() * 0.8, 0.14);
      }
      return;
    }

    const isRollover = kind === 'rollover';
    const isStone = kind === 'stone';
    const durScale = isRollover ? 2.1 : 1.0;

    // 1. Heavy Chassis / Rock Impact Thud
    const bass = this.ctx.createOscillator();
    const bassGain = this.ctx.createGain();
    bass.type = isStone ? 'triangle' : 'sawtooth';
    bass.frequency.setValueAtTime(isRollover ? 96 : isStone ? 112 : 148, t);
    bass.frequency.exponentialRampToValueAtTime(isStone ? 26 : 32, t + 0.24 * durScale);
    bassGain.gain.setValueAtTime((isRollover ? 0.52 : 0.40) * clamped, t);
    bassGain.gain.exponentialRampToValueAtTime(0.001, t + 0.27 * durScale);
    bass.connect(bassGain);
    bassGain.connect(this.masterGain);
    bass.start(t);
    bass.stop(t + 0.29 * durScale);

    // 2. Resonant Steel Clang Harmonics (unmistakable metallic crash vs dull stone strike)
    const clangPitch = (isRollover ? 265 : isStone ? 225 : 355) * (0.94 + Math.random() * 0.12);
    const clang = this.ctx.createOscillator();
    const clangGain = this.ctx.createGain();
    clang.type = isStone ? 'triangle' : 'square';
    clang.frequency.setValueAtTime(clangPitch, t);
    clang.frequency.exponentialRampToValueAtTime(clangPitch * 0.42, t + 0.18 * durScale);
    clangGain.gain.setValueAtTime((isStone ? 0.11 : 0.18) * clamped, t);
    clangGain.gain.exponentialRampToValueAtTime(0.001, t + 0.20 * durScale);
    clang.connect(clangGain);
    clangGain.connect(this.masterGain);
    clang.start(t);
    clang.stop(t + 0.22 * durScale);

    if (!isStone) {
      const ring = this.ctx.createOscillator();
      const ringGain = this.ctx.createGain();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(clangPitch * 1.94, t);
      ring.frequency.exponentialRampToValueAtTime(clangPitch * 0.92, t + 0.16 * durScale);
      ringGain.gain.setValueAtTime(0.14 * clamped, t);
      ringGain.gain.exponentialRampToValueAtTime(0.001, t + 0.18 * durScale);
      ring.connect(ringGain);
      ringGain.connect(this.masterGain);
      ring.start(t);
      ring.stop(t + 0.20 * durScale);
    }

    // 3. Sharp Crunch / Debris Impact Noise Transient (cuts cleanly above diesel engine rumble)
    if (this.sharedNoiseBuffer) {
      const crunchSrc = this.ctx.createBufferSource();
      crunchSrc.buffer = this.sharedNoiseBuffer;
      const crunchFilter = this.ctx.createBiquadFilter();
      crunchFilter.type = 'bandpass';
      crunchFilter.frequency.setValueAtTime(isStone ? 490 : isRollover ? 720 : 1120, t);
      crunchFilter.frequency.exponentialRampToValueAtTime(isStone ? 220 : 380, t + 0.18 * durScale);
      crunchFilter.Q.value = isStone ? 1.1 : 1.4;
      const crunchGain = this.ctx.createGain();
      crunchGain.gain.setValueAtTime((isRollover ? 0.46 : isStone ? 0.42 : 0.36) * clamped, t);
      crunchGain.gain.exponentialRampToValueAtTime(0.001, t + 0.19 * durScale);
      crunchSrc.connect(crunchFilter);
      crunchFilter.connect(crunchGain);
      crunchGain.connect(this.masterGain);
      crunchSrc.start(t, Math.random() * 0.8, 0.21 * durScale);
    }
  }

  private ensureSirenNodes(): void {
    if (!this.ctx || !this.masterGain || this.sirenGain) return;

    this.sirenFilter = this.ctx.createBiquadFilter();
    this.sirenFilter.type = 'lowpass';
    this.sirenFilter.frequency.value = 1850;
    this.sirenFilter.Q.value = 2.0;

    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;

    this.sirenOscA = this.ctx.createOscillator();
    this.sirenOscA.type = 'sawtooth';
    this.sirenOscA.frequency.value = 660;

    this.sirenOscB = this.ctx.createOscillator();
    this.sirenOscB.type = 'triangle';
    this.sirenOscB.frequency.value = 666;

    this.sirenOscA.connect(this.sirenFilter);
    this.sirenOscB.connect(this.sirenFilter);
    this.sirenFilter.connect(this.sirenGain);
    this.sirenGain.connect(this.masterGain);

    this.sirenOscA.start();
    this.sirenOscB.start();
  }

  public updateAmbulanceSiren(active: boolean, distanceMeters: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    if (!active && !this.sirenGain) return;

    this.ensureSirenNodes();
    if (!this.sirenGain || !this.sirenOscA || !this.sirenOscB || !this.sirenFilter) return;

    const t = this.ctx.currentTime;
    if (!active || this.muted) {
      this.sirenGain.gain.setTargetAtTime(0, t, 0.08);
      return;
    }

    // Authentic Indonesian ambulance hi-lo / sweeping siren (~1.35 Hz cadence)
    const cycle = (t * 1.35) % 1;
    const smoothSweep = Math.sin(t * 8.4) * 18;
    const baseFreq = cycle < 0.5 ? 935 : 655;
    const targetFreq = baseFreq + smoothSweep;

    this.sirenOscA.frequency.setTargetAtTime(targetFreq, t, 0.028);
    this.sirenOscB.frequency.setTargetAtTime(targetFreq * 1.009, t, 0.028);
    this.sirenFilter.frequency.setTargetAtTime(cycle < 0.5 ? 2100 : 1550, t, 0.04);

    const distAtten = Math.max(0.16, Math.min(1.0, 1.0 - distanceMeters / 95));
    const targetVol = distAtten * 0.20;
    this.sirenGain.gain.setTargetAtTime(targetVol, t, 0.06);
  }

  public dispose(): void {
    if (this.sirenOscA) {
      try {
        this.sirenOscA.stop();
        this.sirenOscA.disconnect();
      } catch {
        // ignore
      }
      this.sirenOscA = null;
    }
    if (this.sirenOscB) {
      try {
        this.sirenOscB.stop();
        this.sirenOscB.disconnect();
      } catch {
        // ignore
      }
      this.sirenOscB = null;
    }
    this.sirenFilter = null;
    this.sirenGain = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.sharedNoiseBuffer = null;
    this.initialized = false;
  }
}
