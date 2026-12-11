"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { OrthographicCamera } from "three";
import type { GraphIndex } from "@/lib/graph";
import { useMap } from "@/state/store";
import type { MindLayout } from "@/views/mind/layout";
import { mindChildren } from "@/views/mind/layout";
import { type MapApi, useMapApi } from "./api";
import { Engine } from "./engine/engine";
import { loadMeasureFonts } from "./engine/fonts";
import { DOT_SIZE_PX } from "./engine/nodes";
import type { Palette } from "./palette";
import { PickIndex } from "./picking";
import type { Scene } from "./scene";
import { tierOf, ZOOM_MAX, ZOOM_MIN } from "./tiers";

interface StageProps {
  index: GraphIndex;
  layout: MindLayout;
  scene: Scene;
  palette: Palette;
  continuous?: boolean;
}

export function Stage(props: StageProps) {
  return (
    <Canvas
      orthographic
      linear
      flat
      dpr={[1, 2]}
      frameloop={props.continuous ? "always" : "demand"}
      camera={{ position: [0, 0, 100], zoom: 1, near: 0.1, far: 1000 }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      style={{ position: "absolute", inset: 0, touchAction: "none" }}
      aria-hidden
    >
      <Bridge {...props} />
    </Canvas>
  );
}

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Flight {
  from: { x: number; y: number; zoom: number };
  to: { x: number; y: number; zoom: number };
  start: number;
  ms: number;
}

function Bridge({ index, layout, scene, palette }: StageProps) {
  const { scene: root, camera, gl, size, invalidate } = useThree();
  const cam = camera as OrthographicCamera;
  const api = useMapApi();
  const flight = useRef<Flight | null>(null);
  const shownLayout = useRef<MindLayout | null>(null);
  const engine = useMemo(() => new Engine(index, () => invalidate()), [index, invalidate]);
  const pick = useMemo(() => new PickIndex(layout.placed.values()), [layout]);
  const live = useRef({ index, layout, pick, size });

  useEffect(() => {
    live.current = { index, layout, pick, size };
  });

  useEffect(() => {
    root.add(engine.group);
    return () => {
      root.remove(engine.group);
      engine.dispose();
    };
  }, [engine, root]);

  useEffect(() => {
    let live = true;
    loadMeasureFonts().then(() => {
      if (!live) return;
      engine.refreshText();
      invalidate();
    });
    return () => {
      live = false;
    };
  }, [engine, invalidate]);

  useEffect(() => {
    engine.setPalette(palette);
    invalidate();
  }, [engine, palette, invalidate]);

  useEffect(() => {
    const first = shownLayout.current === null;
    const changed = shownLayout.current !== layout;
    shownLayout.current = layout;
    engine.setScene(scene, changed, changed && !first && !reducedMotion(), performance.now());
    if (first) fitTo(cam, live.current, flight, invalidate, false);
    invalidate();
  }, [engine, scene, layout, cam, invalidate]);

  useEffect(() => {
    const impl: MapApi = {
      flyTo(id) {
        const p = live.current.layout.placed.get(id);
        if (!p) return;
        const cx = p.x + p.w / 2;
        const cy = p.y + p.h / 2;
        const { width, height } = live.current.size;
        const halfW = width / 2 / cam.zoom;
        const halfH = height / 2 / cam.zoom;
        const visible =
          Math.abs(cx - cam.position.x) < halfW - p.w / 2 &&
          Math.abs(-cy - cam.position.y) < halfH - p.h / 2;
        const zoom = tierOf(cam.zoom) === "far" ? 0.9 : cam.zoom;
        if (visible && zoom === cam.zoom) return;
        startFlight(cam, flight, invalidate, { x: cx, y: -cy, zoom });
      },
      fit: (animate = true) => fitTo(cam, live.current, flight, invalidate, animate),
      zoomBy(f) {
        startFlight(
          cam,
          flight,
          invalidate,
          { x: cam.position.x, y: cam.position.y, zoom: cam.zoom * f },
          180,
        );
      },
      setView(x, y, zoom) {
        flight.current = null;
        cam.position.x = x;
        cam.position.y = -y;
        cam.zoom = clampZoom(zoom);
        cam.updateProjectionMatrix();
        invalidate();
      },
      zoom: () => cam.zoom,
      tier: () => tierOf(cam.zoom),
      project(id) {
        const r = engine.rectOf(id);
        if (!r) return null;
        const box = gl.domElement.getBoundingClientRect();
        const far = tierOf(cam.zoom) === "far";
        const w = far ? DOT_SIZE_PX * 1.5 : r.w * cam.zoom;
        const h = far ? DOT_SIZE_PX * 1.5 : r.h * cam.zoom;
        const cx = box.left + box.width / 2 + (r.x + r.w / 2 - cam.position.x) * cam.zoom;
        const cy = box.top + box.height / 2 + (r.y + r.h / 2 + cam.position.y) * cam.zoom;
        return { x: cx - w / 2, y: cy - h / 2, w, h };
      },
      textCount: () => engine.textCount(),
    };
    api.current = impl;
    return () => {
      if (api.current === impl) api.current = null;
    };
  }, [api, cam, engine, gl, invalidate]);

  useFrame(() => {
    const now = performance.now();
    const f = flight.current;
    if (f) {
      const t = Math.min(1, (now - f.start) / f.ms);
      const k = ease(t);
      cam.position.x = f.from.x + (f.to.x - f.from.x) * k;
      cam.position.y = f.from.y + (f.to.y - f.from.y) * k;
      cam.zoom = f.from.zoom * (f.to.zoom / f.from.zoom) ** k;
      cam.updateProjectionMatrix();
      if (t >= 1) flight.current = null;
    }
    const halfW = size.width / 2 / cam.zoom;
    const halfH = size.height / 2 / cam.zoom;
    const animating = engine.frame(now, {
      zoom: cam.zoom,
      minX: cam.position.x - halfW,
      maxX: cam.position.x + halfW,
      minY: -cam.position.y - halfH,
      maxY: -cam.position.y + halfH,
    });
    useMap.getState().setZoom(Math.round(cam.zoom * 100) / 100);
    if (animating || flight.current) invalidate();
  });

  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number; moved: boolean; id: number } | null = null;
    const apply = () => {
      cam.updateProjectionMatrix();
      invalidate();
    };
    const toLayout = (clientX: number, clientY: number) => {
      const r = el.getBoundingClientRect();
      const sx = clientX - r.left - r.width / 2;
      const sy = clientY - r.top - r.height / 2;
      return { x: cam.position.x + sx / cam.zoom, y: -(cam.position.y - sy / cam.zoom) };
    };
    const hitAt = (clientX: number, clientY: number) => {
      const p = toLayout(clientX, clientY);
      const far = tierOf(cam.zoom) === "far";
      return live.current.pick.hit(p.x, p.y, far ? (DOT_SIZE_PX * 1.5) / cam.zoom : 0)?.id ?? null;
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 1) return;
      flight.current = null;
      drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (!drag.moved) useMap.getState().hover(null);
        drag.moved = true;
        el.style.cursor = "grabbing";
        cam.position.x -= dx / cam.zoom;
        cam.position.y += dy / cam.zoom;
        drag.x = e.clientX;
        drag.y = e.clientY;
        apply();
        return;
      }
      const id = hitAt(e.clientX, e.clientY);
      el.style.cursor = id ? "pointer" : "grab";
      useMap.getState().hover(id);
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const wasClick = !drag.moved;
      drag = null;
      el.style.cursor = "grab";
      if (wasClick) useMap.getState().select(hitAt(e.clientX, e.clientY), { additive: e.shiftKey });
    };
    const onLeave = () => useMap.getState().hover(null);
    const onDouble = (e: MouseEvent) => {
      const id = hitAt(e.clientX, e.clientY);
      if (!id) return;
      const { hideFailed, toggleCollapsed } = useMap.getState();
      if (mindChildren(live.current.index, id, { hideFailed }).length > 0) toggleCollapsed(id);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      flight.current = null;
      // Mouse wheels send whole-line or large integer steps; trackpads send small fractional deltas.
      const mouseWheel =
        e.deltaMode === 1 ||
        (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
      if (e.ctrlKey || e.metaKey || mouseWheel) {
        const before = toLayout(e.clientX, e.clientY);
        const step = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        cam.zoom = clampZoom(cam.zoom * Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0015)));
        cam.updateProjectionMatrix();
        const after = toLayout(e.clientX, e.clientY);
        cam.position.x += before.x - after.x;
        cam.position.y -= before.y - after.y;
      } else {
        cam.position.x += e.deltaX / cam.zoom;
        cam.position.y -= e.deltaY / cam.zoom;
      }
      apply();
    };

    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("dblclick", onDouble);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("dblclick", onDouble);
      el.removeEventListener("wheel", onWheel);
    };
  }, [gl, cam, invalidate]);

  return null;
}

type FlightRef = { current: Flight | null };
type Camera = OrthographicCamera;

function startFlight(
  cam: Camera,
  flight: FlightRef,
  invalidate: () => void,
  to: Flight["to"],
  ms = 500,
) {
  const target = { ...to, zoom: clampZoom(to.zoom) };
  if (ms === 0 || reducedMotion()) {
    cam.position.x = target.x;
    cam.position.y = target.y;
    cam.zoom = target.zoom;
    cam.updateProjectionMatrix();
    flight.current = null;
  } else {
    flight.current = {
      from: { x: cam.position.x, y: cam.position.y, zoom: cam.zoom },
      to: target,
      start: performance.now(),
      ms,
    };
  }
  invalidate();
}

function fitTo(
  cam: Camera,
  { layout, size }: { layout: MindLayout; size: { width: number; height: number } },
  flight: FlightRef,
  invalidate: () => void,
  animate: boolean,
) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of layout.placed.values()) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.w);
    maxY = Math.max(maxY, p.y + p.h);
  }
  if (!Number.isFinite(minX)) return;
  const pad = 40;
  const zoom = Math.min(
    (size.width - pad * 2) / (maxX - minX),
    (size.height - pad * 2) / (maxY - minY),
    1.2,
  );
  startFlight(
    cam,
    flight,
    invalidate,
    { x: (minX + maxX) / 2, y: -(minY + maxY) / 2, zoom },
    animate ? 500 : 0,
  );
}
