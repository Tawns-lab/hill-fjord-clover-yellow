import { rgb, themeColor, mix } from "./themes";
import { idleBin } from "./spectrum";
import { BAR_COUNT, WAVE_COUNT, type Theme, type VizMode } from "./types";
import type { EngineSnapshot } from "./audio-engine";

export class VisualizerRenderer {
  private readonly bars = new Float32Array(BAR_COUNT);
  private readonly peaks = new Float32Array(BAR_COUNT);
  private readonly wave = new Float32Array(WAVE_COUNT);
  private kick = 0;
  private lastBass = 0;
  private t = 0;
  private seeded = false;

  tick(dt: number, snapshot: EngineSnapshot | null, sensitivity: number): void {
    this.t += dt;
    const attack = 1 - Math.exp(-16 * dt);
    const release = 1 - Math.exp(-4.6 * dt);
    const peakFall = Math.exp(-1.8 * dt);
    const waveSmooth = 1 - Math.exp(-18 * dt);
    const live = snapshot?.active && (snapshot.energy > 0.012 || snapshot.bass > 0.02);

    for (let i = 0; i < BAR_COUNT; i++) {
      const idle = idleBin(this.t, i, BAR_COUNT);
      const audio = snapshot?.freq[i] ?? 0;
      const target = Math.min(1, (live ? Math.max(idle * 0.12, audio) : idle) * sensitivity);
      const cur = this.bars[i] ?? 0;
      const k = target > cur ? attack : release;
      const next = cur + (target - cur) * k;
      this.bars[i] = next;
      const peak = this.peaks[i] ?? 0;
      this.peaks[i] = target > peak ? target : peak * peakFall;
    }

    for (let i = 0; i < WAVE_COUNT; i++) {
      const idle =
        Math.sin(this.t * 1.4 + (i / WAVE_COUNT) * Math.PI * 4) * 0.18 +
        Math.sin(this.t * 0.55 + (i / WAVE_COUNT) * Math.PI * 2) * 0.1;
      const audio = snapshot?.wave[i] ?? 0;
      const target = (live ? audio : idle) * Math.min(1.8, sensitivity);
      const cur = this.wave[i] ?? 0;
      this.wave[i] = cur + (target - cur) * waveSmooth;
    }

    const bass = snapshot?.bass ?? 0.15 + 0.08 * Math.sin(this.t * 0.7);
    const db = bass - this.lastBass;
    if (db > 0.045) this.kick = Math.min(1, this.kick + db * 3.2);
    this.kick *= Math.exp(-3.4 * dt);
    this.lastBass = bass;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    mode: VizMode,
    theme: Theme,
    snapshot: EngineSnapshot | null,
  ): void {
    const fade = this.seeded ? 0.18 + (1 - Math.min(1, (snapshot?.energy ?? 0.2) + 0.15)) * 0.08 : 1;
    ctx.fillStyle = rgb(theme.bg, fade);
    ctx.fillRect(0, 0, w, h);
    this.seeded = true;

    const bass = snapshot?.active ? snapshot.bass : 0.16 + 0.08 * Math.sin(this.t * 0.7);
    const energy = snapshot?.active ? snapshot.energy : 0.22 + 0.06 * Math.sin(this.t * 0.5);

    const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.55);
    glow.addColorStop(0, rgb(theme.glow, 0.05 + bass * 0.14 + this.kick * 0.08));
    glow.addColorStop(1, rgb(theme.bg, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    if (mode === "bars") this.drawBars(ctx, w, h, theme, bass);
    else if (mode === "orbit") this.drawOrbit(ctx, w, h, theme, bass, energy, dt);
    else this.drawWave(ctx, w, h, theme, bass);

    if (this.kick > 0.02) {
      ctx.fillStyle = rgb(theme.stops[2], this.kick * 0.05);
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawBars(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    theme: Theme,
    bass: number,
  ): void {
    const count = 72;
    const marginX = w * 0.09;
    const usable = w - marginX * 2;
    const gap = Math.max(2, usable / count * 0.22);
    const barW = Math.max(2, (usable - gap * (count - 1)) / count);
    const radius = Math.min(barW * 0.45, 5);
    const baseY = h * 0.64;
    const maxH = h * 0.46;
    const step = BAR_COUNT / count;

    for (let i = 0; i < count; i++) {
      const src = Math.min(BAR_COUNT - 1, Math.floor(i * step));
      const v = this.bars[src] ?? 0;
      const peak = this.peaks[src] ?? v;
      const bh = Math.max(3, v * maxH);
      const x = marginX + i * (barW + gap);
      const y = baseY - bh;
      const color = themeColor(theme, i / (count - 1));
      const lifted = mix(color, theme.stops[2], 0.15 + v * 0.35);

      ctx.fillStyle = rgb(lifted, 0.95);
      roundRect(ctx, x, y, barW, bh, radius);
      ctx.fill();

      if (barW >= 3) {
        ctx.fillStyle = rgb(theme.stops[2], 0.35 + v * 0.35);
        ctx.fillRect(x, y, barW, Math.max(1.5, Math.min(3, barW * 0.35)));
      }

      const py = baseY - Math.max(bh, peak * maxH) - 3;
      ctx.fillStyle = rgb(theme.glow, 0.55 + peak * 0.4);
      ctx.fillRect(x, py, barW, 2);

      ctx.fillStyle = rgb(lifted, 0.16 + bass * 0.08);
      const rh = bh * 0.42;
      roundRect(ctx, x, baseY + 8, barW, rh, radius);
      ctx.fill();
    }
  }

  private rot = 0;

  private drawOrbit(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    theme: Theme,
    bass: number,
    energy: number,
    dt: number,
  ): void {
    const cx = w * 0.5;
    const cy = h * 0.5;
    const min = Math.min(w, h);
    this.rot += dt * (0.12 + bass * 0.35);
    const inner = min * (0.16 + bass * 0.05);
    const span = min * 0.34;
    const count = 120;
    const barW = Math.max(2, (Math.PI * 2 * inner) / count * 0.62);

    ctx.save();
    ctx.translate(cx, cy);

    const core = ctx.createRadialGradient(0, 0, inner * 0.15, 0, 0, inner * 1.8);
    core.addColorStop(0, rgb(theme.stops[2], 0.22 + bass * 0.35 + this.kick * 0.2));
    core.addColorStop(0.55, rgb(theme.glow, 0.08 + energy * 0.12));
    core.addColorStop(1, rgb(theme.bg, 0));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, inner * 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgb(theme.glow, 0.28 + bass * 0.25);
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, inner, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(this.rot);
    for (let i = 0; i < count; i++) {
      const src = Math.floor((i / count) * BAR_COUNT) % BAR_COUNT;
      const v = this.bars[src] ?? 0;
      const len = 6 + v * span;
      const ang = (i / count) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ang);
      const color = themeColor(theme, i / count);
      ctx.fillStyle = rgb(mix(color, theme.stops[2], v * 0.4), 0.9);
      roundRect(ctx, -barW / 2, inner + 4, barW, len, Math.min(barW / 2, 3));
      ctx.fill();
      ctx.restore();
    }

    ctx.rotate(-this.rot * 2.15);
    const innerCount = 48;
    const innerW = Math.max(1.5, barW * 0.7);
    for (let i = 0; i < innerCount; i++) {
      const src = Math.floor((i / innerCount) * (BAR_COUNT * 0.35));
      const v = this.bars[src] ?? 0;
      const len = 4 + v * inner * 0.55;
      ctx.save();
      ctx.rotate((i / innerCount) * Math.PI * 2);
      ctx.fillStyle = rgb(theme.stops[0], 0.45 + v * 0.4);
      ctx.fillRect(-innerW / 2, inner * 0.35, innerW, len);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawWave(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    theme: Theme,
    bass: number,
  ): void {
    const mid = h * 0.5;
    const amp = h * (0.22 + bass * 0.08);
    const pad = w * 0.04;

    const stroke = (scale: number, width: number, color: [number, number, number], alpha: number) => {
      ctx.beginPath();
      for (let i = 0; i < WAVE_COUNT; i++) {
        const x = pad + (i / (WAVE_COUNT - 1)) * (w - pad * 2);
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
    for (let i = 0; i < WAVE_COUNT; i++) {
      const x = pad + (i / (WAVE_COUNT - 1)) * (w - pad * 2);
      const y = mid + (this.wave[i] ?? 0) * amp;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w - pad, mid);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, mid - amp, 0, mid + amp);
    fill.addColorStop(0, rgb(theme.glow, 0.22));
    fill.addColorStop(0.5, rgb(theme.stops[1], 0.08));
    fill.addColorStop(1, rgb(theme.glow, 0.04));
    ctx.fillStyle = fill;
    ctx.fill();

    stroke(1, 2.4, theme.stops[0], 0.95);
    stroke(0.62, 1.4, theme.stops[1], 0.55);
    stroke(1.25, 1, theme.stops[2], 0.28);

    ctx.strokeStyle = rgb(theme.glow, 0.18);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, mid);
    ctx.lineTo(w - pad, mid);
    ctx.stroke();
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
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
