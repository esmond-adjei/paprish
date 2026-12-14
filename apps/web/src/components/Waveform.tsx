"use client";

import { useEffect, useRef } from "react";

const STEP = 4;
const SAMPLE_MS = 60;

/** How loud the microphone is now, from 0 to 1. */
export function loudness(analyser: AnalyserNode, data: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (const v of data) sum += ((v - 128) / 128) ** 2;
  return Math.min(1, Math.sqrt(sum / data.length) * 5);
}

/** The microphone's recent loudness, newest on the right: dots for quiet, bars for speech. */
export function Waveform({
  analyser,
  className = "",
}: {
  analyser: AnalyserNode | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const data = new Uint8Array(analyser?.fftSize ?? 0);
    const levels: number[] = [];
    let last = 0;
    let frame = 0;
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw);
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
      const count = Math.floor(width / STEP);
      if (t - last >= SAMPLE_MS) {
        last = t;
        levels.push(analyser ? loudness(analyser, data) : 0);
        if (levels.length > count) levels.splice(0, levels.length - count);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(canvas).color;
      const mid = height / 2;
      for (let i = 0; i < count; i++) {
        const level = levels[levels.length - count + i] ?? 0;
        const x = width - (count - i) * STEP + STEP / 2;
        const h = level * height;
        ctx.globalAlpha = h < 3 ? 0.5 : 1;
        ctx.beginPath();
        if (h < 3) ctx.arc(x, mid, 0.9, 0, Math.PI * 2);
        else ctx.roundRect(x - 1, mid - h / 2, 2, h, 1);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return <canvas ref={ref} aria-hidden className={className} />;
}
