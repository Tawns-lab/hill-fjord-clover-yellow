import { i as __toESM } from "../_runtime.mjs";
import { a as require_jsx_runtime, o as require_react } from "../_libs/@radix-ui/react-collection+[...].mjs";
import { a as Minimize2, c as Circle, d as Activity, i as Pause, l as ChartColumn, o as Mic, r as Play, s as Maximize2, t as Upload, u as AudioLines } from "../_libs/lucide-react.mjs";
import { n as clsx, t as cva } from "../_libs/class-variance-authority+clsx.mjs";
import { t as twMerge } from "../_libs/tailwind-merge.mjs";
import { i as SliderTrack, n as SliderRange, r as SliderThumb, t as Slider$1 } from "../_libs/@radix-ui/react-slider+[...].mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-Bj28NqDK.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var MODES = [
	{
		id: "bars",
		label: "Bars"
	},
	{
		id: "orbit",
		label: "Orbit"
	},
	{
		id: "wave",
		label: "Wave"
	}
];
var DEFAULT_PREFS = {
	mode: "orbit",
	theme: "aurora",
	sensitivity: 1
};
var PREFS_KEY = "aura-prefs-v1";
function buildLogMap(barCount, binCount, sampleRate) {
	const minF = 28;
	const maxF = Math.min(sampleRate * .48, 17500);
	const map = new Uint16Array(barCount + 1);
	for (let i = 0; i <= barCount; i++) {
		const f = minF * (maxF / minF) ** (i / barCount);
		const bin = Math.round(f / (sampleRate / 2) * binCount);
		const prev = i === 0 ? 0 : map[i - 1];
		map[i] = Math.min(binCount - 1, Math.max(prev + (i === 0 ? 0 : 1), bin));
	}
	map[barCount] = binCount;
	return map;
}
function idleBin(t, i, n) {
	const x = i / Math.max(1, n - 1);
	const envelope = Math.sin(Math.PI * x) ** .65;
	const a = .48 + .26 * Math.sin(t * .62 + x * 4.1);
	const b = .18 * Math.sin(t * 1.07 + x * 9.4);
	const c = .1 * Math.sin(t * .33 + x * 2.2);
	return Math.max(0, (a + b + c) * envelope);
}
function bandMean(data, from, to) {
	const a = Math.max(0, Math.min(from, to));
	const b = Math.min(data.length, Math.max(from, to));
	if (b <= a) return 0;
	let sum = 0;
	for (let i = a; i < b; i++) sum += data[i] ?? 0;
	return sum / (b - a) / 255;
}
function audioContextCtor() {
	const w = window;
	const Ctor = w.AudioContext ?? w.webkitAudioContext;
	if (!Ctor) throw new Error("Web Audio is not supported in this browser.");
	return Ctor;
}
var AudioEngine = class {
	ctx = null;
	analyser = null;
	output = null;
	freqBytes = null;
	timeBytes = null;
	logMap = null;
	micStream = null;
	micNode = null;
	audioEl = null;
	fileNode = null;
	fileUrl = null;
	pulse = null;
	pulsePlaying = false;
	source = "none";
	title = null;
	bars = /* @__PURE__ */ new Float32Array(96);
	wave = /* @__PURE__ */ new Float32Array(256);
	ensureContext() {
		if (this.ctx) {
			if (this.ctx.state === "suspended") this.ctx.resume();
			return this.ctx;
		}
		const ctx = new (audioContextCtor())({ latencyHint: "playback" });
		const analyser = ctx.createAnalyser();
		analyser.fftSize = 2048;
		analyser.smoothingTimeConstant = .72;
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
		this.logMap = buildLogMap(96, analyser.frequencyBinCount, ctx.sampleRate);
		if (ctx.state === "suspended") ctx.resume();
		return ctx;
	}
	resume() {
		if (this.ctx?.state === "suspended") this.ctx.resume();
	}
	disconnectSources() {
		this.stopPulse();
		if (this.micNode) {
			try {
				this.micNode.disconnect();
			} catch {}
			this.micNode = null;
		}
		if (this.micStream) {
			for (const track of this.micStream.getTracks()) track.stop();
			this.micStream = null;
		}
		if (this.fileNode) try {
			this.fileNode.disconnect();
		} catch {}
		if (this.audioEl) this.audioEl.pause();
	}
	hear(on) {
		if (!this.output || !this.ctx) return;
		const now = this.ctx.currentTime;
		this.output.gain.setTargetAtTime(on ? 1 : 0, now, .03);
	}
	async startMic() {
		const ctx = this.ensureContext();
		if (!this.analyser) throw new Error("Analyser missing");
		this.disconnectSources();
		const stream = await navigator.mediaDevices.getUserMedia({ audio: {
			echoCancellation: false,
			noiseSuppression: false,
			autoGainControl: false
		} });
		this.micStream = stream;
		this.micNode = ctx.createMediaStreamSource(stream);
		this.micNode.connect(this.analyser);
		this.hear(false);
		this.source = "mic";
		this.title = "Microphone";
	}
	async startFile(file) {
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
		this.fileNode.connect(this.analyser);
		this.hear(true);
		this.source = "file";
		this.title = file.name.replace(/\.[^.]+$/, "");
		try {
			await this.audioEl.play();
		} catch {}
	}
	startPulse() {
		const ctx = this.ensureContext();
		if (!this.analyser) throw new Error("Analyser missing");
		this.disconnectSources();
		const out = ctx.createGain();
		out.gain.value = .2;
		const oscillators = [];
		const sources = [];
		const nodes = [out];
		const addOsc = (freq, type, gain) => {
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
			return {
				osc,
				g
			};
		};
		const bass = addOsc(55, "sine", .42);
		addOsc(82.5, "sine", .22);
		addOsc(110, "triangle", .09);
		addOsc(165, "sine", .05);
		const lfo = ctx.createOscillator();
		lfo.frequency.value = .18;
		const lfoGain = ctx.createGain();
		lfoGain.gain.value = .14;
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
			last = last * .95 + white * .05;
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
		ng.gain.value = .05;
		noise.connect(filter);
		filter.connect(ng);
		ng.connect(out);
		noise.start();
		sources.push(noise);
		nodes.push(filter, ng);
		const sweep = ctx.createOscillator();
		sweep.frequency.value = .06;
		const sweepG = ctx.createGain();
		sweepG.gain.value = 520;
		sweep.connect(sweepG);
		sweepG.connect(filter.frequency);
		sweep.start();
		oscillators.push(sweep);
		nodes.push(sweepG);
		out.connect(this.analyser);
		this.pulse = {
			nodes,
			oscillators,
			sources,
			out
		};
		this.pulsePlaying = true;
		this.hear(true);
		this.source = "pulse";
		this.title = "Ambient pulse";
	}
	stopPulse() {
		if (!this.pulse) return;
		for (const osc of this.pulse.oscillators) try {
			osc.stop();
			osc.disconnect();
		} catch {}
		for (const src of this.pulse.sources) try {
			src.stop();
			src.disconnect();
		} catch {}
		for (const node of this.pulse.nodes) try {
			node.disconnect();
		} catch {}
		this.pulse = null;
		this.pulsePlaying = false;
	}
	get playing() {
		if (this.source === "file") return !!this.audioEl && !this.audioEl.paused;
		if (this.source === "pulse") return this.pulsePlaying;
		if (this.source === "mic") return true;
		return false;
	}
	get currentTime() {
		return this.audioEl && this.source === "file" ? this.audioEl.currentTime : 0;
	}
	get duration() {
		const d = this.audioEl?.duration;
		return this.source === "file" && d && Number.isFinite(d) ? d : 0;
	}
	async play() {
		this.resume();
		if (this.source === "file" && this.audioEl) {
			await this.audioEl.play();
			this.hear(true);
		} else if (this.source === "pulse" && !this.pulsePlaying) this.startPulse();
	}
	pause() {
		if (this.source === "file" && this.audioEl) this.audioEl.pause();
		else if (this.source === "pulse" && this.pulse) {
			this.stopPulse();
			this.source = "pulse";
			this.title = "Ambient pulse";
		}
	}
	seek(time) {
		if (this.audioEl && this.source === "file") this.audioEl.currentTime = Math.max(0, time);
	}
	sample(out) {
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
		analyser.getByteFrequencyData(freqBytes);
		analyser.getByteTimeDomainData(timeBytes);
		for (let i = 0; i < 96; i++) {
			const a = map[i] ?? 0;
			const b = map[i + 1] ?? a + 1;
			let sum = 0;
			let n = 0;
			for (let k = a; k < b; k++) {
				sum += freqBytes[k] ?? 0;
				n++;
			}
			const mean = n ? sum / n / 255 : 0;
			out.freq[i] = Math.pow(mean, .82);
		}
		const step = Math.max(1, Math.floor(timeBytes.length / 256));
		for (let i = 0; i < 256; i++) {
			const v = timeBytes[i * step] ?? 128;
			out.wave[i] = (v - 128) / 128;
		}
		const bins = freqBytes.length;
		out.bass = bandMean(freqBytes, 1, Math.floor(bins * .06));
		out.mid = bandMean(freqBytes, Math.floor(bins * .06), Math.floor(bins * .24));
		out.high = bandMean(freqBytes, Math.floor(bins * .24), Math.floor(bins * .6));
		out.energy = out.bass * .5 + out.mid * .32 + out.high * .18;
	}
	onFileTime(cb) {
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
	dispose() {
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
			this.ctx.close();
			this.ctx = null;
		}
		this.analyser = null;
		this.output = null;
		this.source = "none";
		this.title = null;
	}
};
function isMode(v) {
	return v === "bars" || v === "orbit" || v === "wave";
}
function isTheme(v) {
	return v === "aurora" || v === "ember" || v === "tide" || v === "frost";
}
function loadPrefs() {
	if (typeof window === "undefined") return DEFAULT_PREFS;
	try {
		const raw = window.localStorage.getItem(PREFS_KEY);
		if (!raw) return DEFAULT_PREFS;
		const parsed = JSON.parse(raw);
		const sensitivity = typeof parsed.sensitivity === "number" && Number.isFinite(parsed.sensitivity) ? Math.min(2.4, Math.max(.4, parsed.sensitivity)) : DEFAULT_PREFS.sensitivity;
		return {
			mode: isMode(parsed.mode) ? parsed.mode : DEFAULT_PREFS.mode,
			theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme,
			sensitivity
		};
	} catch {
		return DEFAULT_PREFS;
	}
}
function savePrefs(prefs) {
	try {
		window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
	} catch {}
}
var THEMES = {
	aurora: {
		id: "aurora",
		name: "Aurora",
		bg: [
			7,
			8,
			12
		],
		stops: [
			[
				126,
				231,
				208
			],
			[
				91,
				159,
				212
			],
			[
				197,
				246,
				232
			]
		],
		glow: [
			126,
			231,
			208
		]
	},
	ember: {
		id: "ember",
		name: "Ember",
		bg: [
			12,
			8,
			7
		],
		stops: [
			[
				232,
				168,
				124
			],
			[
				196,
				84,
				68
			],
			[
				240,
				213,
				184
			]
		],
		glow: [
			232,
			168,
			124
		]
	},
	tide: {
		id: "tide",
		name: "Tide",
		bg: [
			7,
			9,
			12
		],
		stops: [
			[
				126,
				184,
				232
			],
			[
				61,
				110,
				168
			],
			[
				197,
				224,
				246
			]
		],
		glow: [
			126,
			184,
			232
		]
	},
	frost: {
		id: "frost",
		name: "Frost",
		bg: [
			8,
			8,
			8
		],
		stops: [
			[
				232,
				230,
				225
			],
			[
				168,
				166,
				161
			],
			[
				255,
				255,
				255
			]
		],
		glow: [
			232,
			230,
			225
		]
	}
};
var THEME_LIST = [
	THEMES.aurora,
	THEMES.ember,
	THEMES.tide,
	THEMES.frost
];
function rgb(c, a = 1) {
	if (a >= 1) return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
	return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}
function mix(a, b, t) {
	const k = Math.max(0, Math.min(1, t));
	return [
		a[0] + (b[0] - a[0]) * k,
		a[1] + (b[1] - a[1]) * k,
		a[2] + (b[2] - a[2]) * k
	];
}
function themeColor(theme, t) {
	const x = Math.max(0, Math.min(1, t));
	if (x <= .5) return mix(theme.stops[0], theme.stops[1], x * 2);
	return mix(theme.stops[1], theme.stops[2], (x - .5) * 2);
}
var VisualizerRenderer = class {
	bars = /* @__PURE__ */ new Float32Array(96);
	peaks = /* @__PURE__ */ new Float32Array(96);
	wave = /* @__PURE__ */ new Float32Array(256);
	kick = 0;
	lastBass = 0;
	t = 0;
	seeded = false;
	tick(dt, snapshot, sensitivity) {
		this.t += dt;
		const attack = 1 - Math.exp(-16 * dt);
		const release = 1 - Math.exp(-4.6 * dt);
		const peakFall = Math.exp(-1.8 * dt);
		const waveSmooth = 1 - Math.exp(-18 * dt);
		const live = snapshot?.active && (snapshot.energy > .012 || snapshot.bass > .02);
		for (let i = 0; i < 96; i++) {
			const idle = idleBin(this.t, i, 96);
			const audio = snapshot?.freq[i] ?? 0;
			const target = Math.min(1, (live ? Math.max(idle * .12, audio) : idle) * sensitivity);
			const cur = this.bars[i] ?? 0;
			const k = target > cur ? attack : release;
			const next = cur + (target - cur) * k;
			this.bars[i] = next;
			const peak = this.peaks[i] ?? 0;
			this.peaks[i] = target > peak ? target : peak * peakFall;
		}
		for (let i = 0; i < 256; i++) {
			const idle = Math.sin(this.t * 1.4 + i / 256 * Math.PI * 4) * .18 + Math.sin(this.t * .55 + i / 256 * Math.PI * 2) * .1;
			const audio = snapshot?.wave[i] ?? 0;
			const target = (live ? audio : idle) * Math.min(1.8, sensitivity);
			const cur = this.wave[i] ?? 0;
			this.wave[i] = cur + (target - cur) * waveSmooth;
		}
		const bass = snapshot?.bass ?? .15 + .08 * Math.sin(this.t * .7);
		const db = bass - this.lastBass;
		if (db > .045) this.kick = Math.min(1, this.kick + db * 3.2);
		this.kick *= Math.exp(-3.4 * dt);
		this.lastBass = bass;
	}
	draw(ctx, w, h, dt, mode, theme, snapshot) {
		const fade = this.seeded ? .18 + (1 - Math.min(1, (snapshot?.energy ?? .2) + .15)) * .08 : 1;
		ctx.fillStyle = rgb(theme.bg, fade);
		ctx.fillRect(0, 0, w, h);
		this.seeded = true;
		const bass = snapshot?.active ? snapshot.bass : .16 + .08 * Math.sin(this.t * .7);
		const energy = snapshot?.active ? snapshot.energy : .22 + .06 * Math.sin(this.t * .5);
		const glow = ctx.createRadialGradient(w * .5, h * .5, 0, w * .5, h * .5, Math.max(w, h) * .55);
		glow.addColorStop(0, rgb(theme.glow, .05 + bass * .14 + this.kick * .08));
		glow.addColorStop(1, rgb(theme.bg, 0));
		ctx.fillStyle = glow;
		ctx.fillRect(0, 0, w, h);
		if (mode === "bars") this.drawBars(ctx, w, h, theme, bass);
		else if (mode === "orbit") this.drawOrbit(ctx, w, h, theme, bass, energy, dt);
		else this.drawWave(ctx, w, h, theme, bass);
		if (this.kick > .02) {
			ctx.fillStyle = rgb(theme.stops[2], this.kick * .05);
			ctx.fillRect(0, 0, w, h);
		}
	}
	drawBars(ctx, w, h, theme, bass) {
		const count = 72;
		const marginX = w * .09;
		const usable = w - marginX * 2;
		const gap = Math.max(2, usable / count * .22);
		const barW = Math.max(2, (usable - gap * 71) / count);
		const radius = Math.min(barW * .45, 5);
		const baseY = h * .64;
		const maxH = h * .46;
		const step = 96 / count;
		for (let i = 0; i < count; i++) {
			const src = Math.min(95, Math.floor(i * step));
			const v = this.bars[src] ?? 0;
			const peak = this.peaks[src] ?? v;
			const bh = Math.max(3, v * maxH);
			const x = marginX + i * (barW + gap);
			const y = baseY - bh;
			const lifted = mix(themeColor(theme, i / 71), theme.stops[2], .15 + v * .35);
			ctx.fillStyle = rgb(lifted, .95);
			roundRect(ctx, x, y, barW, bh, radius);
			ctx.fill();
			if (barW >= 3) {
				ctx.fillStyle = rgb(theme.stops[2], .35 + v * .35);
				ctx.fillRect(x, y, barW, Math.max(1.5, Math.min(3, barW * .35)));
			}
			const py = baseY - Math.max(bh, peak * maxH) - 3;
			ctx.fillStyle = rgb(theme.glow, .55 + peak * .4);
			ctx.fillRect(x, py, barW, 2);
			ctx.fillStyle = rgb(lifted, .16 + bass * .08);
			const rh = bh * .42;
			roundRect(ctx, x, baseY + 8, barW, rh, radius);
			ctx.fill();
		}
	}
	rot = 0;
	drawOrbit(ctx, w, h, theme, bass, energy, dt) {
		const cx = w * .5;
		const cy = h * .5;
		const min = Math.min(w, h);
		this.rot += dt * (.12 + bass * .35);
		const inner = min * (.16 + bass * .05);
		const span = min * .34;
		const count = 120;
		const barW = Math.max(2, Math.PI * 2 * inner / count * .62);
		ctx.save();
		ctx.translate(cx, cy);
		const core = ctx.createRadialGradient(0, 0, inner * .15, 0, 0, inner * 1.8);
		core.addColorStop(0, rgb(theme.stops[2], .22 + bass * .35 + this.kick * .2));
		core.addColorStop(.55, rgb(theme.glow, .08 + energy * .12));
		core.addColorStop(1, rgb(theme.bg, 0));
		ctx.fillStyle = core;
		ctx.beginPath();
		ctx.arc(0, 0, inner * 1.8, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = rgb(theme.glow, .28 + bass * .25);
		ctx.lineWidth = 1.25;
		ctx.beginPath();
		ctx.arc(0, 0, inner, 0, Math.PI * 2);
		ctx.stroke();
		ctx.rotate(this.rot);
		for (let i = 0; i < count; i++) {
			const src = Math.floor(i / count * 96) % 96;
			const v = this.bars[src] ?? 0;
			const len = 6 + v * span;
			const ang = i / count * Math.PI * 2;
			ctx.save();
			ctx.rotate(ang);
			ctx.fillStyle = rgb(mix(themeColor(theme, i / count), theme.stops[2], v * .4), .9);
			roundRect(ctx, -barW / 2, inner + 4, barW, len, Math.min(barW / 2, 3));
			ctx.fill();
			ctx.restore();
		}
		ctx.rotate(-this.rot * 2.15);
		const innerCount = 48;
		const innerW = Math.max(1.5, barW * .7);
		for (let i = 0; i < innerCount; i++) {
			const src = Math.floor(i / innerCount * (96 * .35));
			const v = this.bars[src] ?? 0;
			const len = 4 + v * inner * .55;
			ctx.save();
			ctx.rotate(i / innerCount * Math.PI * 2);
			ctx.fillStyle = rgb(theme.stops[0], .45 + v * .4);
			ctx.fillRect(-innerW / 2, inner * .35, innerW, len);
			ctx.restore();
		}
		ctx.restore();
	}
	drawWave(ctx, w, h, theme, bass) {
		const mid = h * .5;
		const amp = h * (.22 + bass * .08);
		const pad = w * .04;
		const stroke = (scale, width, color, alpha) => {
			ctx.beginPath();
			for (let i = 0; i < 256; i++) {
				const x = pad + i / 255 * (w - pad * 2);
				const y = mid + (this.wave[i] ?? 0) * amp * scale;
				if (i === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.strokeStyle = rgb(color, alpha);
			ctx.lineWidth = width;
			ctx.lineJoin = "round";
			ctx.lineCap = "round";
			ctx.stroke();
		};
		ctx.beginPath();
		ctx.moveTo(pad, mid);
		for (let i = 0; i < 256; i++) {
			const x = pad + i / 255 * (w - pad * 2);
			const y = mid + (this.wave[i] ?? 0) * amp;
			ctx.lineTo(x, y);
		}
		ctx.lineTo(w - pad, mid);
		ctx.closePath();
		const fill = ctx.createLinearGradient(0, mid - amp, 0, mid + amp);
		fill.addColorStop(0, rgb(theme.glow, .22));
		fill.addColorStop(.5, rgb(theme.stops[1], .08));
		fill.addColorStop(1, rgb(theme.glow, .04));
		ctx.fillStyle = fill;
		ctx.fill();
		stroke(1, 2.4, theme.stops[0], .95);
		stroke(.62, 1.4, theme.stops[1], .55);
		stroke(1.25, 1, theme.stops[2], .28);
		ctx.strokeStyle = rgb(theme.glow, .18);
		ctx.lineWidth = 1;
		ctx.beginPath();
		ctx.moveTo(pad, mid);
		ctx.lineTo(w - pad, mid);
		ctx.stroke();
	}
};
function roundRect(ctx, x, y, w, h, r) {
	const radius = Math.max(0, Math.min(r, w / 2, h / 2));
	ctx.beginPath();
	if (typeof ctx.roundRect === "function") {
		ctx.roundRect(x, y, w, h, radius);
		return;
	}
	ctx.moveTo(x + radius, y);
	ctx.arcTo(x + w, y, x + w, y + h, radius);
	ctx.arcTo(x + w, y + h, x, y + h, radius);
	ctx.arcTo(x, y + h, x, y, radius);
	ctx.arcTo(x, y, x + w, y, radius);
	ctx.closePath();
}
function CanvasStage({ engineRef, mode, theme, sensitivity }) {
	const canvasRef = (0, import_react.useRef)(null);
	const settingsRef = (0, import_react.useRef)({
		mode,
		theme,
		sensitivity
	});
	settingsRef.current = {
		mode,
		theme,
		sensitivity
	};
	(0, import_react.useEffect)(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d", { alpha: false });
		if (!ctx) return;
		const renderer = new VisualizerRenderer();
		const snapshot = {
			freq: /* @__PURE__ */ new Float32Array(96),
			wave: /* @__PURE__ */ new Float32Array(256),
			bass: 0,
			mid: 0,
			high: 0,
			energy: 0,
			active: false
		};
		let raf = 0;
		let last = performance.now();
		const maxDpr = 2;
		const loop = (now) => {
			const dt = Math.min(.1, (now - last) / 1e3);
			last = now;
			const parent = canvas.parentElement;
			const cssW = parent?.clientWidth ?? window.innerWidth;
			const cssH = parent?.clientHeight ?? window.innerHeight;
			const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
			const pw = Math.max(1, Math.floor(cssW * dpr));
			const ph = Math.max(1, Math.floor(cssH * dpr));
			if (canvas.width !== pw || canvas.height !== ph) {
				canvas.width = pw;
				canvas.height = ph;
			}
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			const { mode: m, theme: themeId, sensitivity: sense } = settingsRef.current;
			const audio = engineRef.current;
			if (audio && audio.source !== "none") audio.sample(snapshot);
			else snapshot.active = false;
			renderer.tick(dt, snapshot.active ? snapshot : null, sense);
			renderer.draw(ctx, cssW, cssH, dt, m, THEMES[themeId], snapshot.active ? snapshot : null);
			raf = requestAnimationFrame(loop);
		};
		raf = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(raf);
	}, [engineRef]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("canvas", {
		ref: canvasRef,
		className: "absolute inset-0 size-full",
		"aria-hidden": "true"
	});
}
function cn(...inputs) {
	return twMerge(clsx(inputs));
}
var buttonVariants = cva("inline-flex items-center justify-center gap-2 font-medium select-none whitespace-nowrap outline-none disabled:pointer-events-none disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg active:not-disabled:scale-[0.96] transition-[scale,background-color,color,opacity,box-shadow] duration-(--motion-quick) ease-[var(--ease-out)]", {
	variants: {
		variant: {
			primary: "bg-accent text-accent-fg shadow-[var(--shadow-border)] hover:bg-accent-hover",
			ghost: "bg-transparent text-fg hover:bg-surface-hover",
			outline: "bg-transparent text-fg shadow-[var(--shadow-border)] hover:bg-surface-hover hover:shadow-[var(--shadow-border-hover)]",
			subtle: "bg-surface text-fg shadow-[var(--shadow-border)] hover:bg-surface-hover"
		},
		size: {
			md: "h-11 px-4 text-sm rounded-lg",
			sm: "h-9 px-3 text-sm rounded-md",
			icon: "size-11 rounded-lg",
			"icon-sm": "size-9 rounded-md"
		}
	},
	defaultVariants: {
		variant: "primary",
		size: "md"
	}
});
var Button = (0, import_react.forwardRef)(function Button({ className, variant, size, type = "button", ...props }, ref) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		ref,
		type,
		className: cn(buttonVariants({
			variant,
			size
		}), className),
		...props
	});
});
function Slider({ value, min = 0, max = 1, step = .01, onValueChange, className, disabled, ...rest }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Slider$1, {
		value: [value],
		min,
		max,
		step,
		disabled,
		onValueChange: (v) => {
			const next = v[0];
			if (typeof next === "number") onValueChange(next);
		},
		className: cn("relative flex h-11 w-28 touch-none items-center select-none", className),
		...rest,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SliderTrack, {
			className: "relative h-1 w-full grow rounded-full bg-fg/15",
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SliderRange, { className: "absolute h-full rounded-full bg-accent" })
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SliderThumb, { className: "relative block size-4 rounded-full bg-accent shadow-[var(--shadow-border)] outline-none after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2 focus-visible:ring-2 focus-visible:ring-accent/70" })]
	});
}
var MODE_ICON = {
	bars: ChartColumn,
	orbit: Circle,
	wave: Activity
};
function ControlDock(props) {
	const file = props.source === "file";
	const canTransport = props.source === "file" || props.source === "pulse";
	const showTime = file && props.duration > 0;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "dock-shell absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4",
		"data-hidden": props.hidden ? "true" : "false",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "flex w-full max-w-3xl flex-col gap-1 rounded-2xl bg-surface/95 p-2 shadow-[var(--shadow-border)]",
			children: [file && props.duration > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "px-2",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Slider, {
					"aria-label": "Seek",
					min: 0,
					max: props.duration,
					step: .1,
					value: Math.min(props.currentTime, props.duration),
					onValueChange: props.onSeek,
					className: "w-full"
				})
			}) : null, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex min-w-0 flex-1 items-center gap-1",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SourceButton, {
							label: "Microphone",
							active: props.source === "mic",
							onClick: props.onMic,
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mic, {
								className: "size-4",
								strokeWidth: 1.75
							})
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SourceButton, {
							label: "Upload a track",
							active: props.source === "file",
							onClick: props.onUpload,
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Upload, {
								className: "size-4",
								strokeWidth: 1.75
							})
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SourceButton, {
							label: "Ambient pulse",
							active: props.source === "pulse",
							onClick: props.onPulse,
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AudioLines, {
								className: "size-4",
								strokeWidth: 1.75
							})
						}),
						canTransport ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
							variant: "ghost",
							size: "icon-sm",
							"aria-label": props.playing ? "Pause" : "Play",
							onClick: props.onPlayPause,
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "relative size-4",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, {
									className: cn("absolute inset-0 size-4 origin-center ml-px transition-[opacity,transform,filter] duration-(--motion-fast) ease-[var(--ease-out)]", props.playing ? "scale-[0.25] opacity-0 blur-[4px]" : "scale-100 opacity-100 blur-0"),
									strokeWidth: 1.75,
									fill: "currentColor"
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pause, {
									className: cn("absolute inset-0 size-4 origin-center transition-[opacity,transform,filter] duration-(--motion-fast) ease-[var(--ease-out)]", props.playing ? "scale-100 opacity-100 blur-0" : "scale-[0.25] opacity-0 blur-[4px]"),
									strokeWidth: 1.75,
									fill: "currentColor"
								})]
							})
						}) : null,
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "min-w-0 flex-1 px-1",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "truncate text-sm text-fg",
								children: props.title ?? "No source"
							}), showTime ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
								className: "font-mono text-xs tabular-nums text-subtle",
								children: [
									formatTime(props.currentTime),
									" / ",
									formatTime(props.duration)
								]
							}) : props.source === "mic" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "text-xs text-subtle",
								children: "Listening"
							}) : props.source === "pulse" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "text-xs text-subtle",
								children: "Generated tone"
							}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
								className: "text-xs text-subtle",
								children: "Choose a source"
							})]
						})
					]
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex items-center justify-between gap-1 sm:justify-end",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "flex items-center gap-0.5",
							children: MODES.map((m) => {
								const Icon = MODE_ICON[m.id];
								const active = props.mode === m.id;
								return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
									variant: "ghost",
									size: "icon-sm",
									"aria-label": m.label,
									"aria-pressed": active,
									onClick: () => props.onMode(m.id),
									className: cn(active && "bg-surface-hover text-fg"),
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, {
										className: "size-4",
										strokeWidth: 1.75
									})
								}, m.id);
							})
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "flex items-center gap-1.5 px-1",
							role: "radiogroup",
							"aria-label": "Color theme",
							children: THEME_LIST.map((t) => {
								const active = props.theme === t.id;
								const [r, g, b] = t.glow;
								return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
									type: "button",
									role: "radio",
									"aria-checked": active,
									"aria-label": t.name,
									onClick: () => props.onTheme(t.id),
									className: cn("relative size-7 rounded-full transition-[box-shadow,transform] duration-(--motion-quick) ease-[var(--ease-out)] after:absolute after:inset-[-8px] after:content-[''] active:scale-[0.96]", active ? "shadow-[0_0_0_2px_var(--color-fg)]" : "shadow-[var(--shadow-border)]"),
									style: { backgroundColor: `rgb(${r},${g},${b})` }
								}, t.id);
							})
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-center gap-1 pl-1",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
								className: "hidden text-xs text-subtle lg:inline",
								children: "Sense"
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Slider, {
								"aria-label": "Sensitivity",
								min: .4,
								max: 2.4,
								step: .05,
								value: props.sensitivity,
								onValueChange: props.onSensitivity,
								className: "w-20 sm:w-28"
							})]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
							variant: "ghost",
							size: "icon-sm",
							"aria-label": props.fullscreen ? "Exit fullscreen" : "Enter fullscreen",
							onClick: props.onFullscreen,
							children: props.fullscreen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Minimize2, {
								className: "size-4",
								strokeWidth: 1.75
							}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Maximize2, {
								className: "size-4",
								strokeWidth: 1.75
							})
						})
					]
				})]
			})]
		})
	});
}
function SourceButton({ active, label, onClick, children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
		variant: active ? "primary" : "ghost",
		size: "icon-sm",
		"aria-label": label,
		"aria-pressed": active,
		onClick,
		children
	});
}
function formatTime(seconds) {
	if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
	const s = Math.floor(seconds);
	return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}
function StartGate({ visible, busy, error, onMic, onUpload, onPulse }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-5 pb-28 pt-16",
		"aria-hidden": !visible,
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "flex max-w-lg flex-col items-center text-center transition-[opacity,transform,filter] duration-(--motion-slow) ease-[var(--ease-smooth-out)]",
			style: {
				opacity: visible ? 1 : 0,
				transform: visible ? "translateY(0)" : "translateY(-8px)",
				filter: visible ? "blur(0)" : "blur(4px)",
				pointerEvents: visible ? "auto" : "none"
			},
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "gate-item text-xs font-medium tracking-[0.28em] text-muted uppercase",
					children: "Visualizer"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
					className: "gate-item mt-3 font-display text-3xl leading-tight tracking-(--tracking-display) text-balance italic",
					children: "AURA"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "gate-item mt-3 max-w-sm text-sm leading-normal text-pretty text-muted",
					children: "Sound, made visible. Use your microphone, drop in a track, or play a quiet ambient pulse."
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "gate-item mt-8 flex w-full max-w-md flex-col gap-2 sm:flex-row",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Button, {
							variant: "primary",
							className: "h-12 flex-1 rounded-xl",
							onClick: onMic,
							disabled: busy,
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mic, {
								className: "size-4",
								strokeWidth: 1.75
							}), "Microphone"]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Button, {
							variant: "outline",
							className: "h-12 flex-1 rounded-xl",
							onClick: onUpload,
							disabled: busy,
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Upload, {
								className: "size-4",
								strokeWidth: 1.75
							}), "Upload"]
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Button, {
							variant: "outline",
							className: "h-12 flex-1 rounded-xl",
							onClick: onPulse,
							disabled: busy,
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AudioLines, {
								className: "size-4",
								strokeWidth: 1.75
							}), "Ambient"]
						})
					]
				}),
				error ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-4 text-sm text-danger",
					role: "alert",
					children: error
				}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-4 text-xs text-subtle",
					children: "Drop an audio file anywhere. Space plays and pauses."
				})
			]
		})
	});
}
function micErrorMessage(err) {
	if (err && typeof err === "object" && "name" in err) {
		const name = String(err.name);
		if (name === "NotAllowedError" || name === "PermissionDeniedError") return "Microphone access was blocked. Allow it in the browser, or upload a track instead.";
		if (name === "NotFoundError") return "No microphone found. Upload a track or play the ambient pulse.";
		if (name === "NotSupportedError" || name === "SecurityError") return "Microphone needs a secure context. Try uploading a track instead.";
	}
	if (err instanceof Error && err.message) return err.message;
	return "Could not open the microphone.";
}
function VisualizerApp() {
	const engineRef = (0, import_react.useRef)(null);
	const fileRef = (0, import_react.useRef)(null);
	const idleTimer = (0, import_react.useRef)(0);
	const unsubTime = (0, import_react.useRef)(null);
	const [mode, setMode] = (0, import_react.useState)(DEFAULT_PREFS.mode);
	const [theme, setTheme] = (0, import_react.useState)(DEFAULT_PREFS.theme);
	const [sensitivity, setSensitivity] = (0, import_react.useState)(DEFAULT_PREFS.sensitivity);
	const [prefsReady, setPrefsReady] = (0, import_react.useState)(false);
	const [source, setSource] = (0, import_react.useState)("none");
	const [playing, setPlaying] = (0, import_react.useState)(false);
	const [title, setTitle] = (0, import_react.useState)(null);
	const [currentTime, setCurrentTime] = (0, import_react.useState)(0);
	const [duration, setDuration] = (0, import_react.useState)(0);
	const [busy, setBusy] = (0, import_react.useState)(false);
	const [error, setError] = (0, import_react.useState)(null);
	const [dockHidden, setDockHidden] = (0, import_react.useState)(false);
	const [fullscreen, setFullscreen] = (0, import_react.useState)(false);
	const [dragging, setDragging] = (0, import_react.useState)(false);
	const [cursorHidden, setCursorHidden] = (0, import_react.useState)(false);
	const engine = () => {
		if (!engineRef.current) engineRef.current = new AudioEngine();
		return engineRef.current;
	};
	const syncFromEngine = (0, import_react.useCallback)(() => {
		const e = engineRef.current;
		if (!e) return;
		setSource(e.source);
		setPlaying(e.playing);
		setTitle(e.title);
		setCurrentTime(e.currentTime);
		setDuration(e.duration);
	}, []);
	(0, import_react.useEffect)(() => {
		return () => {
			unsubTime.current?.();
			engineRef.current?.dispose();
			engineRef.current = null;
		};
	}, []);
	(0, import_react.useEffect)(() => {
		const p = loadPrefs();
		setMode(p.mode);
		setTheme(p.theme);
		setSensitivity(p.sensitivity);
		setPrefsReady(true);
	}, []);
	(0, import_react.useEffect)(() => {
		if (!prefsReady) return;
		savePrefs({
			mode,
			theme,
			sensitivity
		});
	}, [
		mode,
		theme,
		sensitivity,
		prefsReady
	]);
	(0, import_react.useEffect)(() => {
		const onVis = () => {
			if (document.visibilityState === "visible") engineRef.current?.resume();
		};
		document.addEventListener("visibilitychange", onVis);
		return () => document.removeEventListener("visibilitychange", onVis);
	}, []);
	(0, import_react.useEffect)(() => {
		const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
		document.addEventListener("fullscreenchange", onFs);
		return () => document.removeEventListener("fullscreenchange", onFs);
	}, []);
	const bumpIdle = (0, import_react.useCallback)(() => {
		setDockHidden(false);
		setCursorHidden(false);
		window.clearTimeout(idleTimer.current);
		const live = engineRef.current?.playing;
		idleTimer.current = window.setTimeout(() => {
			if (!engineRef.current?.playing) return;
			setDockHidden(true);
			setCursorHidden(true);
		}, 2800);
		return live;
	}, []);
	(0, import_react.useEffect)(() => {
		const onMove = () => {
			bumpIdle();
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerdown", onMove);
		window.addEventListener("keydown", onMove);
		bumpIdle();
		return () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerdown", onMove);
			window.removeEventListener("keydown", onMove);
			window.clearTimeout(idleTimer.current);
		};
	}, [
		bumpIdle,
		source,
		playing
	]);
	const startMic = (0, import_react.useCallback)(async () => {
		setBusy(true);
		setError(null);
		try {
			const e = engine();
			e.ensureContext();
			await e.startMic();
			syncFromEngine();
		} catch (err) {
			setError(micErrorMessage(err));
		} finally {
			setBusy(false);
		}
	}, [syncFromEngine]);
	const applyFile = (0, import_react.useCallback)(async (file) => {
		if (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|flac|m4a|aac|webm)$/i.test(file.name)) {
			setError("That file does not look like audio. Try an mp3, wav, or m4a.");
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const e = engine();
			e.ensureContext();
			await e.startFile(file);
			unsubTime.current?.();
			unsubTime.current = e.onFileTime(syncFromEngine);
			syncFromEngine();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not load that track.");
		} finally {
			setBusy(false);
		}
	}, [syncFromEngine]);
	const startPulse = (0, import_react.useCallback)(() => {
		setBusy(true);
		setError(null);
		try {
			const e = engine();
			e.ensureContext();
			e.startPulse();
			syncFromEngine();
		} catch (err) {
			setError(err instanceof Error ? err.message : "Could not start the ambient pulse.");
		} finally {
			setBusy(false);
		}
	}, [syncFromEngine]);
	const onPlayPause = (0, import_react.useCallback)(() => {
		const e = engineRef.current;
		if (!e) return;
		if (e.playing) e.pause();
		else e.play();
		syncFromEngine();
	}, [syncFromEngine]);
	const onFullscreen = (0, import_react.useCallback)(() => {
		const root = document.documentElement;
		if (!document.fullscreenElement) root.requestFullscreen?.().catch(() => {});
		else document.exitFullscreen?.();
	}, []);
	(0, import_react.useEffect)(() => {
		const onKey = (ev) => {
			const target = ev.target;
			if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
			if (ev.code === "Space") {
				ev.preventDefault();
				onPlayPause();
			} else if (ev.key === "f" || ev.key === "F") {
				ev.preventDefault();
				onFullscreen();
			} else if (ev.key === "1") setMode("bars");
			else if (ev.key === "2") setMode("orbit");
			else if (ev.key === "3") setMode("wave");
			else if (ev.key === "[") setSensitivity((s) => Math.max(.4, s - .1));
			else if (ev.key === "]") setSensitivity((s) => Math.min(2.4, s + .1));
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onPlayPause, onFullscreen]);
	(0, import_react.useEffect)(() => {
		const hasFiles = (e) => Boolean(e.dataTransfer?.types && [...e.dataTransfer.types].includes("Files"));
		const onOver = (e) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			setDragging(true);
		};
		const onLeave = (e) => {
			if (e.relatedTarget) return;
			setDragging(false);
		};
		const onDrop = (e) => {
			if (!hasFiles(e)) return;
			e.preventDefault();
			setDragging(false);
			const file = e.dataTransfer?.files[0];
			if (file) applyFile(file);
		};
		window.addEventListener("dragover", onOver);
		window.addEventListener("dragleave", onLeave);
		window.addEventListener("drop", onDrop);
		return () => {
			window.removeEventListener("dragover", onOver);
			window.removeEventListener("dragleave", onLeave);
			window.removeEventListener("drop", onDrop);
		};
	}, [applyFile]);
	const openFile = () => {
		engine().ensureContext();
		fileRef.current?.click();
	};
	const gateOpen = source === "none";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "relative h-dvh w-full overflow-hidden bg-bg text-fg",
		style: { cursor: cursorHidden && !gateOpen ? "none" : "auto" },
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "sr-only",
				children: "AURA music visualizer"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(CanvasStage, {
				engineRef,
				mode,
				theme,
				sensitivity
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "pointer-events-none absolute inset-0 z-[1]",
				style: { background: "radial-gradient(ellipse at center, transparent 42%, color-mix(in oklab, var(--color-bg) 72%, transparent) 100%)" }
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "pointer-events-none absolute inset-0 z-[2] opacity-[0.045] mix-blend-overlay",
				style: { backgroundImage: "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.55'/></svg>\")" }
			}),
			!gateOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "pointer-events-none absolute top-[max(1.25rem,env(safe-area-inset-top))] left-5 z-10 font-display text-xl italic tracking-(--tracking-display) text-fg/80 transition-opacity duration-(--motion-fast) ease-[var(--ease-out)]",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: dockHidden ? "opacity-0" : "opacity-100",
					children: "AURA"
				})
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(StartGate, {
				visible: gateOpen,
				busy,
				error,
				onMic: () => void startMic(),
				onUpload: openFile,
				onPulse: startPulse
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ControlDock, {
				hidden: dockHidden && !gateOpen,
				source,
				playing,
				title,
				currentTime,
				duration,
				mode,
				theme,
				sensitivity,
				fullscreen,
				onMic: () => void startMic(),
				onUpload: openFile,
				onPulse: startPulse,
				onPlayPause,
				onSeek: (t) => {
					engineRef.current?.seek(t);
					setCurrentTime(t);
				},
				onMode: setMode,
				onTheme: setTheme,
				onSensitivity: setSensitivity,
				onFullscreen
			}),
			error && !gateOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "absolute top-[max(1.25rem,env(safe-area-inset-top))] right-5 left-24 z-10 text-right text-sm text-danger",
				role: "alert",
				children: error
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-bg/55 transition-opacity duration-(--motion-fast) ease-[var(--ease-out)]",
				style: { opacity: dragging ? 1 : 0 },
				"aria-hidden": !dragging,
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-display text-2xl italic tracking-(--tracking-display)",
					children: "Drop audio to visualize"
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
				ref: fileRef,
				type: "file",
				accept: "audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.webm",
				className: "hidden",
				onChange: (e) => {
					const file = e.target.files?.[0];
					if (file) applyFile(file);
					e.target.value = "";
				}
			})
		]
	});
}
function Home() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(VisualizerApp, {});
}
//#endregion
export { Home as component };
