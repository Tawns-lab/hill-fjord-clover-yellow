import { BAR_COUNT, WAVE_COUNT, type SourceKind } from "./types";
import { bandMean, buildLogMap } from "./spectrum";

export type EngineSnapshot = {
  freq: Float32Array;
  wave: Float32Array;
  bass: number;
  mid: number;
  high: number;
  energy: number;
  active: boolean;
};

type PulseGraph = {
  nodes: AudioNode[];
  oscillators: OscillatorNode[];
  sources: AudioBufferSourceNode[];
  out: GainNode;
};

function audioContextCtor(): typeof AudioContext {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error("Web Audio is not supported in this browser.");
  return Ctor;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private output: GainNode | null = null;
  private freqBytes: Uint8Array | null = null;
  private timeBytes: Uint8Array | null = null;
  private logMap: Uint16Array | null = null;
  private micStream: MediaStream | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private fileNode: MediaElementAudioSourceNode | null = null;
  private fileUrl: string | null = null;
  private pulse: PulseGraph | null = null;
  private pulsePlaying = false;
  private audible = false;
  private ducked = false;
  source: SourceKind = "none";
  title: string | null = null;

  readonly bars = new Float32Array(BAR_COUNT);
  readonly wave = new Float32Array(WAVE_COUNT);

  ensureContext(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return this.ctx;
    }
    const Ctor = audioContextCtor();
    const ctx = new Ctor({ latencyHint: "playback" });
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.72;
    analyser.minDecibels = -92;
    analyser.maxDecibels = -18;
    const output = ctx.createGain();
    output.gain.value = 0;
    analyser.connect(output);
    output.connect(ctx.destination);
    this.ctx = ctx;
    this.analyser = analyser;
    this.output = output;
    this.freqBytes = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.timeBytes = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    this.logMap = buildLogMap(BAR_COUNT, analyser.frequencyBinCount, ctx.sampleRate);
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  }

  resume(): void {
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  private disconnectSources(): void {
    this.stopPulse();
    if (this.micNode) {
      try {
        this.micNode.disconnect();
      } catch {
        /* already disconnected */
      }
      this.micNode = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) track.stop();
      this.micStream = null;
    }
    if (this.fileNode) {
      try {
        this.fileNode.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    if (this.audioEl) {
      this.audioEl.pause();
    }
  }

  private hear(on: boolean): void {
    this.audible = on;
    this.applyGain();
  }

  private applyGain(): void {
    if (!this.output || !this.ctx) return;
    const now = this.ctx.currentTime;
    const target = this.audible ? (this.ducked ? 0.22 : 1) : 0;
    this.output.gain.setTargetAtTime(target, now, 0.03);
  }

  /**
   * Lower playback (track / pulse) while the voice assistant listens or talks,
   * so speech recognition hears the user instead of the speakers. The analyser
   * sits before the output gain, so the visuals are unaffected.
   */
  duck(on: boolean): void {
    if (this.ducked === on) return;
    this.ducked = on;
    this.applyGain();
  }

  /**
   * False when the visualizer's mic stream was ended or muted by the OS/browser
   * (some platforms interrupt other captures while speech recognition runs).
   */
  get micAlive(): boolean {
    if (this.source !== "mic") return true;
    const track = this.micStream?.getAudioTracks()[0];
    return Boolean(track && track.readyState === "live" && !track.muted);
  }

  async startMic(): Promise<void> {
    const ctx = this.ensureContext();
    if (!this.analyser) throw new Error("Analyser missing");
    this.disconnectSources();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.micStream = stream;
    this.micNode = ctx.createMediaStreamSource(stream);
    this.micNode.connect(this.analyser);
    this.hear(false);
    this.source = "mic";
    this.title = "Microphone";
  }

  async startFile(file: File): Promise<void> {
    const ctx = this.ensureContext();
    if (!this.analyser) throw new Error("Analyser missing");
    this.disconnectSources();
    if (!this.audioEl) {
      const el = document.createElement("audio");
      el.setAttribute("playsinline", "true");
      el.loop = true;
      el.preload = "auto";
      el.setAttribute("aria-hidden", "true");
      el.style.display = "none";
      document.body.appendChild(el);
      this.audioEl = el;
      this.fileNode = ctx.createMediaElementSource(el);
    }
    if (this.fileUrl) URL.revokeObjectURL(this.fileUrl);
    this.fileUrl = URL.createObjectURL(file);
    this.audioEl.src = this.fileUrl;
    this.fileNode!.connect(this.analyser);
    this.hear(true);
    this.source = "file";
    this.title = file.name.replace(/\.[^.]+$/, "");
    try {
      await this.audioEl.play();
    } catch {
      /* gesture may have ended — user can press play */
    }
  }

  startPulse(): void {
    const ctx = this.ensureContext();
    if (!this.analyser) throw new Error("Analyser missing");
    this.disconnectSources();

    const out = ctx.createGain();
    out.gain.value = 0.2;

    const oscillators: OscillatorNode[] = [];
    const sources: AudioBufferSourceNode[] = [];
    const nodes: AudioNode[] = [out];

    const addOsc = (freq: number, type: OscillatorType, gain: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.value = gain;
      osc.connect(g);
      g.connect(out);
      osc.start();
      oscillators.push(osc);
      nodes.push(g);
      return { osc, g };
    };

    const bass = addOsc(55, "sine", 0.42);
    addOsc(82.5, "sine", 0.22);
    addOsc(110, "triangle", 0.09);
    addOsc(165, "sine", 0.05);

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.18;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.14;
    lfo.connect(lfoGain);
    lfoGain.connect(bass.g.gain);
    lfo.start();
    oscillators.push(lfo);
    nodes.push(lfoGain);

    const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.95 + white * 0.05;
      data[i] = last;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 780;
    filter.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    noise.connect(filter);
    filter.connect(ng);
    ng.connect(out);
    noise.start();
    sources.push(noise);
    nodes.push(filter, ng);

    const sweep = ctx.createOscillator();
    sweep.frequency.value = 0.06;
    const sweepG = ctx.createGain();
    sweepG.gain.value = 520;
    sweep.connect(sweepG);
    sweepG.connect(filter.frequency);
    sweep.start();
    oscillators.push(sweep);
    nodes.push(sweepG);

    out.connect(this.analyser);
    this.pulse = { nodes, oscillators, sources, out };
    this.pulsePlaying = true;
    this.hear(true);
    this.source = "pulse";
    this.title = "Ambient pulse";
  }

  private stopPulse(): void {
    if (!this.pulse) return;
    for (const osc of this.pulse.oscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        /* already stopped */
      }
    }
    for (const src of this.pulse.sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        /* already stopped */
      }
    }
    for (const node of this.pulse.nodes) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.pulse = null;
    this.pulsePlaying = false;
  }

  get playing(): boolean {
    if (this.source === "file") return !!this.audioEl && !this.audioEl.paused;
    if (this.source === "pulse") return this.pulsePlaying;
    if (this.source === "mic") return true;
    return false;
  }

  get currentTime(): number {
    return this.audioEl && this.source === "file" ? this.audioEl.currentTime : 0;
  }

  get duration(): number {
    const d = this.audioEl?.duration;
    return this.source === "file" && d && Number.isFinite(d) ? d : 0;
  }

  async play(): Promise<void> {
    this.resume();
    if (this.source === "file" && this.audioEl) {
      await this.audioEl.play();
      this.hear(true);
    } else if (this.source === "pulse" && !this.pulsePlaying) {
      this.startPulse();
    }
  }

  pause(): void {
    if (this.source === "file" && this.audioEl) {
      this.audioEl.pause();
    } else if (this.source === "pulse" && this.pulse) {
      this.stopPulse();
      this.source = "pulse";
      this.title = "Ambient pulse";
    }
  }

  seek(time: number): void {
    if (this.audioEl && this.source === "file") {
      this.audioEl.currentTime = Math.max(0, time);
    }
  }

  sample(out: EngineSnapshot): void {
    out.active = this.source !== "none";
    out.bass = 0;
    out.mid = 0;
    out.high = 0;
    out.energy = 0;
    const analyser = this.analyser;
    const freqBytes = this.freqBytes;
    const timeBytes = this.timeBytes;
    const map = this.logMap;
    if (!analyser || !freqBytes || !timeBytes || !map || this.source === "none") {
      out.freq.fill(0);
      out.wave.fill(0);
      return;
    }
    analyser.getByteFrequencyData(freqBytes as Uint8Array<ArrayBuffer>);
    analyser.getByteTimeDomainData(timeBytes as Uint8Array<ArrayBuffer>);

    for (let i = 0; i < BAR_COUNT; i++) {
      const a = map[i] ?? 0;
      const b = map[i + 1] ?? a + 1;
      let sum = 0;
      let n = 0;
      for (let k = a; k < b; k++) {
        sum += freqBytes[k] ?? 0;
        n++;
      }
      const mean = n ? sum / n / 255 : 0;
      out.freq[i] = Math.pow(mean, 0.82);
    }

    const step = Math.max(1, Math.floor(timeBytes.length / WAVE_COUNT));
    for (let i = 0; i < WAVE_COUNT; i++) {
      const v = timeBytes[i * step] ?? 128;
      out.wave[i] = (v - 128) / 128;
    }

    const bins = freqBytes.length;
    out.bass = bandMean(freqBytes, 1, Math.floor(bins * 0.06));
    out.mid = bandMean(freqBytes, Math.floor(bins * 0.06), Math.floor(bins * 0.24));
    out.high = bandMean(freqBytes, Math.floor(bins * 0.24), Math.floor(bins * 0.6));
    out.energy = out.bass * 0.5 + out.mid * 0.32 + out.high * 0.18;
  }

  onFileTime(cb: () => void): () => void {
    const el = this.audioEl;
    if (!el) return () => {};
    el.addEventListener("timeupdate", cb);
    el.addEventListener("durationchange", cb);
    el.addEventListener("play", cb);
    el.addEventListener("pause", cb);
    el.addEventListener("ended", cb);
    return () => {
      el.removeEventListener("timeupdate", cb);
      el.removeEventListener("durationchange", cb);
      el.removeEventListener("play", cb);
      el.removeEventListener("pause", cb);
      el.removeEventListener("ended", cb);
    };
  }

  dispose(): void {
    this.disconnectSources();
    if (this.fileUrl) {
      URL.revokeObjectURL(this.fileUrl);
      this.fileUrl = null;
    }
    if (this.audioEl) {
      this.audioEl.remove();
      this.audioEl = null;
      this.fileNode = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.analyser = null;
    this.output = null;
    this.source = "none";
    this.title = null;
  }
}
