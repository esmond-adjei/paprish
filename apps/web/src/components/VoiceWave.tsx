"use client";

import { useEffect, useRef } from "react";
import { useVoice } from "@/stores/voice";

const BARS = 23;
const GAP = 3;

/** The voice being read, as bars mirrored about the middle: low notes in the centre, fading out to the edges. */
export function VoiceWave({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const levels = new Array<number>(BARS).fill(0);
    let data = new Uint8Array(0);
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
      if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);

      const voice = useVoice.getState();
      const analyser = voice.status === "speaking" ? voice.analyser() : null;
      const half = Math.ceil(BARS / 2);
      if (analyser) {
        if (data.length !== analyser.frequencyBinCount)
          data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
      }
      for (let i = 0; i < half; i++) {
        // Speech lives in the lower bins, so the bars spread over the first third of them.
        const bin = Math.floor((i / half) * data.length * 0.35);
        const target = analyser ? ((data[bin] ?? 0) / 255) ** 1.4 : 0;
        const now = levels[i] ?? 0;
        levels[i] = still ? target : now + (target - now) * (target > now ? 0.5 : 0.15);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(canvas).color;
      const w = Math.max(1.5, (width - GAP * (BARS - 1)) / BARS);
      const mid = height / 2;
      for (let j = 0; j < BARS; j++) {
        const i = Math.abs(j - (half - 1));
        const level = levels[i] ?? 0;
        const h = Math.max(w, level * height);
        const x = j * (w + GAP);
        ctx.globalAlpha = 0.35 + 0.65 * (1 - i / half);
        ctx.beginPath();
        ctx.roundRect(x, mid - h / 2, w, h, w / 2);
        ctx.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} aria-hidden className={className} />;
}
