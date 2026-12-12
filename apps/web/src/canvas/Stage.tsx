"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type { OrthographicCamera } from "three";
import type { GraphIndex } from "@/lib/graph";
import { useMap } from "@/state/store";
import type { ViewLayout } from "@/views/types";
import { type MapApi, useMapApi } from "./api";
import { Engine } from "./engine/engine";
import { loadMeasureFonts } from "./engine/fonts";
import type { Palette } from "./palette";
import { PickIndex } from "./picking";
import type { Scene } from "./scene";
import { tierOf, ZOOM_MAX, ZOOM_MIN } from "./tiers";

export interface Insets {
  left: number;
  right: number;
  bottom?: number;
}

interface StageProps {
  index: GraphIndex;
  layout: ViewLayout;
  scene: Scene;
  palette: Palette;
  insets: Insets;
  /** Primary selection and a counter bumped when the camera should fly to it. */
  fly: { id: string | null; tick: number };
  /** A node just opened, to frame with its children once they are laid out. */
  framing: string | null;
  continuous?: boolean;
}

export function Stage(props: StageProps) {
  return (
    // legacy + linear: CSS hex colours reach the screen unchanged, matching the DOM around the canvas.
    <Canvas
      orthographic
      legacy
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
const PICK_PX = 14;

interface Flight {
  from: { x: number; y: number; zoom: number };
  to: { x: number; y: number; zoom: number };
  start: number;
  ms: number;
}

type Camera = OrthographicCamera;
type FlightRef = { current: Flight | null };
interface Live {
  index: GraphIndex;
  layout: ViewLayout;
  pick: PickIndex;
  scene: Scene;
  size: { width: number; height: number };
  insets: Insets;
}

/** Opens a collapsed node, or closes an open one, and asks the workspace to frame the result. */
function toggle(layout: ViewLayout, id: string) {
  const { collapsed, toggleCollapsed, frameBranch } = useMap.getState();
  if (!layout.placed.get(id)?.kids) return;
  const opening = collapsed.has(id);
  toggleCollapsed(id);
  if (opening) frameBranch(id);
}

function Bridge({ index, layout, scene, palette, insets, fly, framing }: StageProps) {
  const { scene: root, camera, gl, size, invalidate } = useThree();
  const cam = camera as Camera;
  const api = useMapApi();
  const flight = useRef<Flight | null>(null);
  const shownLayout = useRef<ViewLayout | null>(null);
  const flown = useRef(0);
  const engine = useMemo(() => new Engine(() => invalidate()), [invalidate]);
  const pick = useMemo(() => new PickIndex(layout.placed.values()), [layout]);
  const live = useRef<Live>({ index, layout, pick, scene, size, insets });

  useEffect(() => {
    live.current = { index, layout, pick, scene, size, insets };
  });

  useEffect(() => {
    root.add(engine.group);
    return () => {
      root.remove(engine.group);
      engine.dispose();
    };
  }, [engine, root]);

  useEffect(() => {
    let alive = true;
    loadMeasureFonts().then(() => {
      if (!alive) return;
      engine.refreshText();
      invalidate();
    });
    return () => {
      alive = false;
    };
  }, [engine, invalidate]);

  useEffect(() => {
    engine.setPalette(palette);
    invalidate();
  }, [engine, palette, invalidate]);

  useEffect(() => {
    const first = shownLayout.current === null;
    const changed = shownLayout.current !== layout;
    const newView = !first && shownLayout.current?.view !== layout.view;
    shownLayout.current = layout;
    engine.setScene(scene, changed, changed && !first && !reducedMotion(), performance.now());
    if (first) frame(cam, live.current, flight, invalidate, [...layout.placed.keys()], false);
    else if (newView) {
      // Another view puts the topics elsewhere: follow the selection there, or show the whole view.
      const selected = useMap.getState().selected.at(-1);
      if (selected && layout.placed.has(selected)) api.current?.flyTo(selected);
      else frame(cam, live.current, flight, invalidate, [...layout.placed.keys()], true);
    }
    invalidate();
  }, [engine, scene, layout, cam, invalidate, api]);

  // Camera moves that depend on a new layout run here, after the canvas has that layout.
  useEffect(() => {
    if (framing) {
      const kids = layout.links.filter(([a]) => a === framing).map(([, b]) => b);
      if (kids.length) {
        useMap.getState().frameBranch(null);
        frame(cam, live.current, flight, invalidate, [framing, ...kids], true);
        flown.current = fly.tick;
        return;
      }
    }
    if (fly.id && fly.tick !== flown.current && layout.placed.has(fly.id)) {
      flown.current = fly.tick;
      api.current?.flyTo(fly.id);
    }
  }, [layout, framing, fly.id, fly.tick, cam, invalidate, api]);

  useEffect(() => {
    const impl: MapApi = {
      flyTo(id) {
        const p = live.current.layout.placed.get(id);
        if (!p) return;
        const { size: s, insets: inset } = live.current;
        const cx = p.x + p.w / 2;
        const cy = p.y + p.h / 2;
        const sx = (cx - cam.position.x) * cam.zoom + s.width / 2;
        const sy = (cy + cam.position.y) * cam.zoom + s.height / 2;
        const margin = 40;
        const inView =
          sx - (p.w * cam.zoom) / 2 > inset.left + margin &&
          sx + (p.w * cam.zoom) / 2 < s.width - inset.right - margin &&
          sy > margin &&
          sy < s.height - (inset.bottom ?? 0) - margin;
        const zoom = tierOf(cam.zoom) === "far" ? 1 : cam.zoom;
        if (inView && zoom === cam.zoom) return;
        const shift = (inset.left - inset.right) / 2 / zoom;
        startFlight(cam, flight, invalidate, {
          x: cx - shift,
          y: -cy - (inset.bottom ?? 0) / 2 / zoom,
          zoom,
        });
      },
      fit: (animate = true) =>
        frame(
          cam,
          live.current,
          flight,
          invalidate,
          [...live.current.layout.placed.keys()],
          animate,
        ),
      fitIds: (ids, animate = true) => frame(cam, live.current, flight, invalidate, ids, animate),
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
        const x = box.left + box.width / 2 + (r.x - cam.position.x) * cam.zoom;
        const y = box.top + box.height / 2 + (r.y + cam.position.y) * cam.zoom;
        return { x, y, w: r.w * cam.zoom, h: r.h * cam.zoom };
      },
      projectBadge(id) {
        const c = engine.badgeAt(id);
        if (!c || !live.current.scene.badges.some((b) => b.id === id)) return null;
        const box = gl.domElement.getBoundingClientRect();
        return {
          x: box.left + box.width / 2 + (c[0] - cam.position.x) * cam.zoom,
          y: box.top + box.height / 2 + (c[1] + cam.position.y) * cam.zoom,
        };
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
    /** What is under the pointer: a badge, a node, or nothing. */
    const hitAt = (clientX: number, clientY: number): { id: string; badge: boolean } | null => {
      const p = toLayout(clientX, clientY);
      for (const b of live.current.scene.badges) {
        const c = engine.badgeAt(b.id);
        const slack = 3 / cam.zoom;
        if (c && Math.abs(c[0] - p.x) <= b.hw + slack && Math.abs(c[1] - p.y) <= b.r + slack)
          return { id: b.id, badge: true };
      }
      const near = tierOf(cam.zoom) === "far" ? PICK_PX / cam.zoom : 0;
      const hit = live.current.pick.hit(p.x, p.y, near);
      return hit ? { id: hit.id, badge: false } : null;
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
      const hit = hitAt(e.clientX, e.clientY);
      el.style.cursor = hit ? "pointer" : "grab";
      useMap.getState().hover(hit?.id ?? null);
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const wasClick = !drag.moved;
      drag = null;
      el.style.cursor = "grab";
      if (!wasClick) return;
      const hit = hitAt(e.clientX, e.clientY);
      const store = useMap.getState();
      if (!hit) return store.select(null);
      if (hit.badge) return toggle(live.current.layout, hit.id);
      store.select(hit.id, { additive: e.shiftKey });
      if (!e.shiftKey && store.collapsed.has(hit.id)) toggle(live.current.layout, hit.id);
    };
    const onLeave = () => useMap.getState().hover(null);
    const onDouble = (e: MouseEvent) => {
      const hit = hitAt(e.clientX, e.clientY);
      // A single click already opened a collapsed node; double-click closes an open one.
      if (hit && !hit.badge && !useMap.getState().collapsed.has(hit.id)) {
        const layout = live.current.layout;
        if (layout.links.some(([a]) => a === hit.id) && hit.id !== layout.pivot)
          toggle(live.current.layout, hit.id);
      }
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
  }, [gl, cam, engine, invalidate]);

  return null;
}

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

/** Frames the given nodes inside the area the drawers leave free, never zooming past 1:1. */
function frame(
  cam: Camera,
  live: Live,
  flight: FlightRef,
  invalidate: () => void,
  ids: string[],
  animate: boolean,
) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const p = live.layout.placed.get(id);
    if (!p) continue;
    minX = Math.min(minX, p.x - 30);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x + p.w + 30);
    maxY = Math.max(maxY, p.y + p.h);
  }
  if (!Number.isFinite(minX)) return;
  const pad = 56;
  const width = live.size.width - live.insets.left - live.insets.right - pad * 2;
  const bottom = live.insets.bottom ?? 0;
  const height = live.size.height - bottom - pad * 2 - 48;
  const zoom = clampZoom(Math.min(width / (maxX - minX), height / (maxY - minY), 1));
  const shift = (live.insets.left - live.insets.right) / 2 / zoom;
  startFlight(
    cam,
    flight,
    invalidate,
    { x: (minX + maxX) / 2 - shift, y: -(minY + maxY) / 2 - bottom / 2 / zoom, zoom },
    animate ? 500 : 0,
  );
}
