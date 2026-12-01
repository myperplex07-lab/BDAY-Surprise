import * as Tone from 'tone';

export interface AudioEnergy {
  bass: number;
  mid: number;
  high: number;
  overall: number;
}

const PENTATONIC_NOTES = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6'];

// ─── Audio Engine ───

class AudioEngine {
  private static _instance: AudioEngine | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private enabled = true;

  // Master buses
  private preMaster: Tone.Gain | null = null;
  private waitingBus: Tone.Gain | null = null;
  private scoreBus: Tone.Gain | null = null;
  private masterGain: Tone.Gain | null = null;
  private limiter: Tone.Limiter | null = null;
  private compressor: Tone.Compressor | null = null;
  private analyser: Tone.Analyser | null = null;
  private reverb: Tone.Reverb | null = null;
  private delay: Tone.FeedbackDelay | null = null;

  // Waiting / tension layers
  private ambientSynth: Tone.PolySynth | null = null;
  private ambientNoise: Tone.Noise | null = null;
  private ambientFilter: Tone.AutoFilter | null = null;
  private ambientLoop: Tone.Loop | null = null;
  private ambientRunning = false;
  private tensionOsc: Tone.FMSynth | null = null;
  private tensionFilter: Tone.Filter | null = null;
  private tensionLfo: Tone.LFO | null = null;

  // Score layers
  private scoreSynth: Tone.PolySynth | null = null;
  private scorePad: Tone.PolySynth | null = null;
  private scoreArp: Tone.Synth | null = null;
  private scoreLoop: Tone.Loop | null = null;
  private arpLoop: Tone.Loop | null = null;
  private currentPhase = '';

  // Hold / gather feedback
  private gatherGain: Tone.Gain | null = null;
  private gatherSynth: Tone.Synth | null = null;
  private gatherActive = false;
  private lastImpactTs = 0;

  // Smoothed audio energy
  private energy: AudioEnergy = { bass: 0, mid: 0, high: 0, overall: 0 };

  // Optional isolated microphone input (never routed to speakers)
  private micStream: MediaStream | null = null;
  private micContext: AudioContext | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micBuffer: Uint8Array<ArrayBuffer> | null = null;
  private micSmoothed = 0;

  static getInstance(): AudioEngine {
    if (!AudioEngine._instance) {
      AudioEngine._instance = new AudioEngine();
    }
    return AudioEngine._instance;
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  isRunning(): boolean {
    return this.initialized && Tone.getContext().state === 'running';
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async init(): Promise<void> {
    if (this.initialized) {
      try {
        if (Tone.getContext().state !== 'running') {
          await Promise.race([
            Tone.start(),
            new Promise<void>((r) => setTimeout(r, 600)),
          ]);
        }
      } catch {
        // ignore
      }
      return;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        await Promise.race([
          Tone.start(),
          new Promise<void>((r) => setTimeout(r, 900)),
        ]);

        // Only build & start Tone audio nodes if context actually started or resumed
        if (Tone.getContext().state !== 'running') {
          return;
        }

        // Master chain: preMaster -> analyser -> masterGain -> compressor -> limiter -> destination
        this.preMaster = new Tone.Gain(1);
        this.analyser = new Tone.Analyser('fft', 128);
        this.analyser.smoothing = 0.82;
        this.masterGain = new Tone.Gain(this.enabled ? 0.75 : 0);
        this.compressor = new Tone.Compressor({
          threshold: -20,
          ratio: 4,
          attack: 0.005,
          release: 0.25,
        });
        this.limiter = new Tone.Limiter(-2);

        this.preMaster.chain(
          this.analyser,
          this.masterGain,
          this.compressor,
          this.limiter,
          Tone.getDestination(),
        );

        // Sub-buses routed into preMaster
        this.waitingBus = new Tone.Gain(1).connect(this.preMaster);
        this.scoreBus = new Tone.Gain(1).connect(this.preMaster);

        // Shared spatial effects wired ONCE into preMaster
        this.reverb = new Tone.Reverb({ decay: 4.5, preDelay: 0.03, wet: 0.45 });
        await Promise.race([
          this.reverb.generate(),
          new Promise<void>((r) => setTimeout(r, 900)),
        ]);
        this.reverb.connect(this.preMaster);

        this.delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.28, wet: 0.25 });
        this.delay.connect(this.reverb);
        this.delay.connect(this.preMaster);

        this.initialized = true;
      } catch (e) {
        console.warn('Audio init failed:', e);
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (this.masterGain) {
      this.masterGain.gain.rampTo(v ? 0.75 : 0, 0.25);
    }
  }

  private ensureTransport(): void {
    const transport = Tone.getTransport();
    if (transport.state !== 'started') {
      transport.start();
    }
  }

  playTestTone(): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb) return;
    const synth = new Tone.Synth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.04, decay: 0.35, sustain: 0, release: 0.6 },
      volume: -14,
    });
    synth.connect(this.preMaster);
    synth.connect(this.reverb);
    synth.triggerAttackRelease('C5', '8n');
    setTimeout(() => synth.dispose(), 2200);
  }

  startAmbient(): void {
    if (!this.isRunning() || !this.waitingBus || !this.reverb || this.ambientRunning) return;
    this.ambientRunning = true;

    this.waitingBus.gain.cancelScheduledValues(Tone.now());
    this.waitingBus.gain.rampTo(1, 0.5);

    this.ambientSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine4' },
      envelope: { attack: 3.2, decay: 2, sustain: 0.55, release: 4.5 },
      volume: -24,
    });
    this.ambientSynth.connect(this.waitingBus);
    this.ambientSynth.connect(this.reverb);

    this.ambientFilter = new Tone.AutoFilter({
      frequency: 0.08,
      baseFrequency: 180,
      octaves: 2,
      depth: 0.55,
    }).connect(this.waitingBus);
    this.ambientFilter.start();

    this.ambientNoise = new Tone.Noise({ type: 'brown', volume: -34 });
    this.ambientNoise.connect(this.ambientFilter);
    this.ambientNoise.start();

    const chords = [
      ['C3', 'G3', 'B3', 'D4'],
      ['A2', 'E3', 'G3', 'C4'],
      ['F2', 'C3', 'E3', 'A3'],
      ['G2', 'D3', 'F3', 'B3'],
    ];
    let chordIdx = 0;

    this.ambientLoop = new Tone.Loop((time) => {
      if (this.ambientSynth && this.ambientRunning) {
        this.ambientSynth.triggerAttackRelease(chords[chordIdx % chords.length], '2m', time);
        chordIdx++;
      }
    }, '2m');
    this.ambientLoop.start(0);

    this.ensureTransport();
  }

  setTension(progress: number): void {
    if (!this.isRunning() || !this.waitingBus || !this.reverb) return;
    const clamped = Math.max(0, Math.min(1, progress));

    if (!this.tensionFilter) {
      this.tensionFilter = new Tone.Filter({
        type: 'lowpass',
        frequency: 180,
        rolloff: -24,
      });
      this.tensionFilter.connect(this.waitingBus);
      this.tensionFilter.connect(this.reverb);

      this.tensionOsc = new Tone.FMSynth({
        harmonicity: 1.5,
        modulationIndex: 2,
        oscillator: { type: 'sine' },
        modulation: { type: 'triangle' },
        envelope: { attack: 0.6, decay: 0.5, sustain: 1, release: 1.5 },
        volume: -28,
      });
      this.tensionOsc.connect(this.tensionFilter);
      this.tensionOsc.triggerAttack('C2');

      this.tensionLfo = new Tone.LFO({ frequency: 0.4, min: 0.5, max: 10 });
      this.tensionLfo.connect(this.tensionOsc.modulationIndex);
      this.tensionLfo.start();
    }

    this.tensionFilter.frequency.rampTo(180 + clamped * 2200, 0.3);
    this.tensionOsc?.volume.rampTo(-28 + clamped * 14, 0.3);
    this.tensionLfo?.frequency.rampTo(0.4 + clamped * 4.5, 0.3);
    this.ambientNoise?.volume.rampTo(-34 + clamped * 10, 0.3);
  }

  fadeToSilence(durationSec = 0.25): void {
    if (!this.initialized || !this.waitingBus) return;
    this.waitingBus.gain.rampTo(0, durationSec);
  }

  stopAmbient(): void {
    this.ambientRunning = false;
    try {
      this.ambientLoop?.stop();
      this.ambientLoop?.dispose();
      this.ambientLoop = null;
      this.ambientSynth?.releaseAll();
      this.ambientSynth?.dispose();
      this.ambientSynth = null;
      this.ambientNoise?.stop();
      this.ambientNoise?.dispose();
      this.ambientNoise = null;
      this.ambientFilter?.stop();
      this.ambientFilter?.dispose();
      this.ambientFilter = null;
      this.tensionOsc?.triggerRelease();
      this.tensionOsc?.dispose();
      this.tensionOsc = null;
      this.tensionFilter?.dispose();
      this.tensionFilter = null;
      this.tensionLfo?.stop();
      this.tensionLfo?.dispose();
      this.tensionLfo = null;
    } catch {
      // ignore cleanup errors
    }
  }

  playCountdownBeat(n: number): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb || !this.delay) return;

    const intensity = (10 - n) / 10;
    const synth = new Tone.MembraneSynth({
      pitchDecay: 0.025,
      octaves: 4,
      envelope: { attack: 0.001, decay: 0.22, sustain: 0, release: 0.35 },
      volume: -14 + intensity * 6,
    });
    synth.connect(this.preMaster);
    synth.connect(this.reverb);

    const freq = 55 + (10 - n) * 6;
    synth.triggerAttackRelease(freq, '8n');

    const tick = new Tone.Synth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.12 },
      volume: -14 + intensity * 4,
    });
    tick.connect(this.delay);
    tick.connect(this.preMaster);
    tick.triggerAttackRelease(1600 + (10 - n) * 140, '32n');

    setTimeout(() => {
      synth.dispose();
      tick.dispose();
    }, 3000);
  }

  playImpact(): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb) return;
    const now = Date.now();
    if (now - this.lastImpactTs < 1500) return;
    this.lastImpactTs = now;

    this.stopAmbient();

    // Deep sub boom
    const boom = new Tone.MembraneSynth({
      pitchDecay: 0.1,
      octaves: 6,
      envelope: { attack: 0.002, decay: 1.8, sustain: 0, release: 3.5 },
      volume: -6,
    });
    boom.connect(this.preMaster);
    boom.connect(this.reverb);
    boom.triggerAttackRelease('C1', '1n');

    // Warm air swell
    const burstFilter = new Tone.Filter({ type: 'lowpass', frequency: 2400, rolloff: -12 });
    burstFilter.connect(this.reverb);
    burstFilter.connect(this.preMaster);

    const burstEnv = new Tone.AmplitudeEnvelope({
      attack: 0.005,
      decay: 0.9,
      sustain: 0,
      release: 2.0,
    }).connect(burstFilter);

    const burst = new Tone.Noise({ type: 'pink', volume: -10 }).connect(burstEnv);
    burst.start();
    burstEnv.triggerAttackRelease(0.9);
    burstFilter.frequency.rampTo(280, 1.8);

    // Golden harmonic bloom
    const shimmer = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine4' },
      envelope: { attack: 0.35, decay: 2.2, sustain: 0.35, release: 4.5 },
      volume: -15,
    });
    shimmer.connect(this.reverb);
    shimmer.connect(this.preMaster);
    shimmer.triggerAttackRelease(['C4', 'G4', 'D5', 'E5', 'B5'], '1m');

    setTimeout(() => {
      boom.dispose();
      burst.stop();
      burst.dispose();
      burstEnv.dispose();
      burstFilter.dispose();
      shimmer.dispose();
    }, 9000);
  }

  startScore(phase: string): void {
    if (!this.isRunning() || !this.scoreBus || !this.reverb || !this.delay) return;
    if (this.currentPhase === phase) return;
    this.currentPhase = phase;

    this.ensureTransport();

    if (this.scoreLoop) {
      this.scoreLoop.stop();
      this.scoreLoop.dispose();
      this.scoreLoop = null;
    }
    if (this.arpLoop) {
      this.arpLoop.stop();
      this.arpLoop.dispose();
      this.arpLoop = null;
    }
    this.scoreSynth?.releaseAll();
    this.scorePad?.releaseAll();

    if (!this.scoreSynth) {
      this.scoreSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.9, decay: 1.2, sustain: 0.45, release: 2.5 },
        volume: -18,
      });
      this.scoreSynth.connect(this.delay);
      this.scoreSynth.connect(this.reverb);
      this.scoreSynth.connect(this.scoreBus);
    }

    if (!this.scorePad) {
      this.scorePad = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine4' },
        envelope: { attack: 2.2, decay: 2.5, sustain: 0.6, release: 4.5 },
        volume: -22,
      });
      this.scorePad.connect(this.reverb);
      this.scorePad.connect(this.scoreBus);
    }

    if (!this.scoreArp) {
      this.scoreArp = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.02, decay: 0.45, sustain: 0, release: 0.8 },
        volume: -24,
      });
      this.scoreArp.connect(this.delay);
      this.scoreArp.connect(this.reverb);
    }

    const progressions: Record<string, string[][]> = {
      crossing: [
        ['C4', 'G4', 'D5'],
        ['A3', 'E4', 'B4'],
      ],
      act1: [
        ['C4', 'E4', 'G4', 'B4'],
        ['A3', 'C4', 'E4', 'G4'],
        ['F3', 'A3', 'C4', 'E4'],
        ['G3', 'B3', 'D4', 'G4'],
      ],
      act2: [
        ['D4', 'F#4', 'A4', 'C#5'],
        ['G3', 'B3', 'D4', 'F#4'],
        ['B3', 'D4', 'F#4', 'A4'],
        ['A3', 'C#4', 'E4', 'A4'],
      ],
      act3: [
        ['F4', 'A4', 'C5', 'E5'],
        ['G4', 'B4', 'D5', 'F#5'],
        ['E4', 'G4', 'B4', 'D5'],
        ['C4', 'E4', 'G4', 'B4', 'D5'],
      ],
      afterglow: [
        ['C4', 'E4', 'G4', 'B4'],
        ['A3', 'E4', 'G4', 'C5'],
        ['F3', 'C4', 'E4', 'A4'],
        ['G3', 'D4', 'F#4', 'B4'],
      ],
    };

    const chords = progressions[phase] || progressions.afterglow;
    let idx = 0;

    const padRoots: Record<string, string[]> = {
      crossing: ['C2', 'G2'],
      act1: ['C3', 'G3'],
      act2: ['D3', 'A3'],
      act3: ['F3', 'C4'],
      afterglow: ['C3', 'G3'],
    };
    this.scorePad.triggerAttackRelease(padRoots[phase] || ['C3', 'G3'], '4m');

    this.scoreLoop = new Tone.Loop((time) => {
      if (this.scoreSynth) {
        const chord = chords[idx % chords.length];
        this.scoreSynth.triggerAttackRelease(chord, '2m', time);
        idx++;
      }
    }, '2m');
    this.scoreLoop.start(0);

    // Subtle delicate crystalline arpeggios in act2, act3, and afterglow
    if (phase === 'act2' || phase === 'act3' || phase === 'afterglow') {
      let step = 0;
      const arpNotes = phase === 'act2'
        ? ['D5', 'F#5', 'A5', 'C#6', 'A5', 'F#5']
        : phase === 'act3'
        ? ['C5', 'E5', 'G5', 'B5', 'D6', 'B5']
        : ['C5', 'G5', 'B5', 'E6', 'G5', 'D6'];

      this.arpLoop = new Tone.Loop((time) => {
        if (this.scoreArp && Math.random() > 0.25) {
          this.scoreArp.triggerAttackRelease(arpNotes[step % arpNotes.length], '8n', time);
        }
        step++;
      }, '2n');
      this.arpLoop.start('+2n');
    }
  }

  playChime(index = 0): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb || !this.delay) return;
    const note = PENTATONIC_NOTES[Math.abs(index) % PENTATONIC_NOTES.length];
    const synth = new Tone.Synth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.006, decay: 0.55, sustain: 0.05, release: 1.4 },
      volume: -17,
    });
    synth.connect(this.delay);
    synth.connect(this.reverb);
    synth.connect(this.preMaster);
    synth.triggerAttackRelease(note, '8n');
    setTimeout(() => synth.dispose(), 2800);
  }

  setGatherHold(active: boolean, progress = 0): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb) return;

    if (active && !this.gatherActive) {
      this.gatherActive = true;
      if (!this.gatherGain) {
        this.gatherGain = new Tone.Gain(0);
        this.gatherGain.connect(this.reverb);
        this.gatherGain.connect(this.preMaster);
      }
      if (!this.gatherSynth) {
        this.gatherSynth = new Tone.Synth({
          oscillator: { type: 'triangle4' },
          envelope: { attack: 0.4, decay: 0.4, sustain: 1, release: 1.2 },
          volume: -18,
        }).connect(this.gatherGain);
        this.gatherSynth.triggerAttack('G3');
      }
      this.gatherGain.gain.rampTo(0.85, 0.35);
    } else if (!active && this.gatherActive) {
      this.gatherActive = false;
      this.gatherGain?.gain.rampTo(0, 0.5);
    }

    if (active && this.gatherSynth) {
      const freq = 196 + Math.max(0, Math.min(1, progress)) * 196; // G3 up an octave to G4
      this.gatherSynth.frequency.rampTo(freq, 0.15);
    }
  }

  playInteraction(type: string): void {
    if (!this.isRunning() || !this.preMaster || !this.reverb) return;

    if (type === 'chime') {
      this.playChime(Math.floor(Math.random() * PENTATONIC_NOTES.length));
      return;
    }

    const synth = new Tone.Synth({
      oscillator: { type: type === 'drag' ? 'triangle' : 'sine' },
      envelope: { attack: 0.004, decay: 0.14, sustain: 0, release: 0.25 },
      volume: type === 'drag' ? -25 : -21,
    });
    synth.connect(this.reverb);
    synth.connect(this.preMaster);
    synth.triggerAttackRelease(type === 'drag' ? 'C5' : 'G5', '32n');
    setTimeout(() => synth.dispose(), 1200);
  }

  // ─── Microphone (Optional Participation, Isolated From Output) ───

  async enableMicrophone(): Promise<boolean> {
    if (this.micAnalyser) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      // Intentionally NOT connected to ctx.destination (zero speaker feedback)
      source.connect(analyser);

      this.micStream = stream;
      this.micContext = ctx;
      this.micAnalyser = analyser;
      this.micBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      return true;
    } catch {
      return false;
    }
  }

  disableMicrophone(): void {
    try {
      this.micStream?.getTracks().forEach((t) => t.stop());
      this.micContext?.close().catch(() => {});
    } catch {
      // ignore
    }
    this.micStream = null;
    this.micContext = null;
    this.micAnalyser = null;
    this.micBuffer = null;
    this.micSmoothed = 0;
  }

  getMicLevel(): number {
    if (!this.micAnalyser || !this.micBuffer) return 0;
    this.micAnalyser.getByteTimeDomainData(this.micBuffer);
    let sumSq = 0;
    for (let i = 0; i < this.micBuffer.length; i++) {
      const normalized = (this.micBuffer[i] - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / this.micBuffer.length);
    const boosted = Math.min(1, rms * 4.5);
    this.micSmoothed += (boosted - this.micSmoothed) * 0.25;
    return this.micSmoothed;
  }

  // ─── Audio-Reactive Energy Bands ───

  getAudioEnergy(): AudioEnergy {
    if (!this.analyser || !this.isRunning()) {
      this.energy.bass *= 0.9;
      this.energy.mid *= 0.9;
      this.energy.high *= 0.9;
      this.energy.overall *= 0.9;
      return this.energy;
    }

    const values = this.analyser.getValue();
    if (!(values instanceof Float32Array) || values.length === 0) {
      return this.energy;
    }

    const len = values.length;
    const bassEnd = Math.max(2, Math.floor(len * 0.15));
    const midEnd = Math.max(bassEnd + 2, Math.floor(len * 0.5));

    const bandAvg = (start: number, end: number) => {
      let sum = 0;
      for (let i = start; i < end; i++) {
        // Tone FFT returns dB typically [-100, 0]
        const norm = Math.max(0, Math.min(1, (values[i] + 95) / 70));
        sum += norm;
      }
      return sum / Math.max(1, end - start);
    };

    const bass = bandAvg(0, bassEnd);
    const mid = bandAvg(bassEnd, midEnd);
    const high = bandAvg(midEnd, len);
    const overall = bass * 0.45 + mid * 0.35 + high * 0.2;

    this.energy.bass += (bass - this.energy.bass) * 0.22;
    this.energy.mid += (mid - this.energy.mid) * 0.22;
    this.energy.high += (high - this.energy.high) * 0.22;
    this.energy.overall += (overall - this.energy.overall) * 0.22;

    return this.energy;
  }

  getFrequencyData(): Uint8Array {
    if (!this.analyser) return new Uint8Array(128);
    const values = this.analyser.getValue();
    if (values instanceof Float32Array) {
      const normalized = new Uint8Array(values.length);
      for (let i = 0; i < values.length; i++) {
        normalized[i] = Math.max(0, Math.min(255, (values[i] + 100) * 2.55));
      }
      return normalized;
    }
    return new Uint8Array(128);
  }

  dispose(): void {
    this.stopAmbient();
    this.disableMicrophone();
    try {
      this.scoreLoop?.stop();
      this.scoreLoop?.dispose();
      this.arpLoop?.stop();
      this.arpLoop?.dispose();
      this.scoreSynth?.releaseAll();
      this.scoreSynth?.dispose();
      this.scorePad?.releaseAll();
      this.scorePad?.dispose();
      this.scoreArp?.dispose();
      this.gatherSynth?.triggerRelease();
      this.gatherSynth?.dispose();
      this.gatherGain?.dispose();
      this.reverb?.dispose();
      this.delay?.dispose();
      this.waitingBus?.dispose();
      this.scoreBus?.dispose();
      this.preMaster?.dispose();
      this.compressor?.dispose();
      this.limiter?.dispose();
      this.analyser?.dispose();
      this.masterGain?.dispose();
    } catch {
      // ignore cleanup errors
    }
    this.initialized = false;
    this.currentPhase = '';
    AudioEngine._instance = null;
  }
}

export { AudioEngine };
