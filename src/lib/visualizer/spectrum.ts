import { BAR_COUNT } from "./types";

export function buildLogMap(
  barCount: number,
  binCount: number,
  sampleRate: number,
): Uint16Array {
  const minF = 28;
  const maxF = Math.min(sampleRate * 0.48, 17500);
  const map = new Uint16Array(barCount + 1);
  for (let i = 0; i <= barCount; i++) {
    const f = minF * (maxF / minF) ** (i / barCount);
    const bin = Math.round((f / (sampleRate / 2)) * binCount);
    const prev = i === 0 ? 0 : map[i - 1]!;
    map[i] = Math.min(binCount - 1, Math.max(prev + (i === 0 ? 0 : 1), bin));
  }
  map[barCount] = binCount;
  return map;
}

export function idleBin(t: number, i: number, n: number): number {
  const x = i / Math.max(1, n - 1);
  const envelope = Math.sin(Math.PI * x) ** 0.65;
  const a = 0.48 + 0.26 * Math.sin(t * 0.62 + x * 4.1);
  const b = 0.18 * Math.sin(t * 1.07 + x * 9.4);
  const c = 0.1 * Math.sin(t * 0.33 + x * 2.2);
  return Math.max(0, (a + b + c) * envelope);
}

export function bandMean(data: Uint8Array, from: number, to: number): number {
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(data.length, Math.max(from, to));
  if (b <= a) return 0;
  let sum = 0;
  for (let i = a; i < b; i++) sum += data[i] ?? 0;
  return sum / (b - a) / 255;
}

export { BAR_COUNT };
