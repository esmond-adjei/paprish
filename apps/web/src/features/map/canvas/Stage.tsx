"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { type MapStore, useMapStore } from "@/features/map/store";
import { LIFT, type Placed, type ViewLayout } from "@/features/map/views/types";
import type { GraphIndex } from "@/lib/graph";
import type { Palette } from "@/lib/palette";
import { type MapApi, useMapApi } from "./api";
import { Engine } from "./engine/engine";
import { loadMeasureFonts } from "./engine/fonts";
import {
  blend,
  clampDist,
  clampPitch,
  distForZoom,
  fitOrbit,
  type Orbit,
  PITCH_3D,
  pan,
  place,
  zoomForDist,
} from "./orbit";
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
  threeD?: boolean;
  /** Turns the 3D camera slowly around the map. */
  spin?: boolean;
}

export function Stage(props: StageProps) {
  // Passed in by hand: the canvas renders in its own React root.
  const map = useMapStore();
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
      <Bridge {...props} map={map} />
    </Canvas>
  );
}

const DOT_WORLD = 24;

/** Keeps the CSS dot grid behind the canvas lined up with the camera, doubling its step so dots stay 16 to 32 px apart. */
function moveDots(canvas: HTMLElement, x: number, y: number, zoom: number, w: number, h: number) {
  const host = canvas.closest<HTMLElement>("[data-map-dots]");
  if (!host) return;
  let step = DOT_WORLD * zoom;
  while (step < 16) step *= 2;
  while (step >= 32) step /= 2;
  const ox = (((-x * zoom + w / 2) % step) + step) % step;
  const oy = (((y * zoom + h / 2) % step) + step) % step;
  host.style.setProperty("--dot-step", `${step}px`);
  host.style.setProperty("--dot-x", `${ox - step / 2}px`);
  host.style.setProperty("--dot-y", `${oy - step / 2}px`);
}

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const PICK_PX = 14;

/** What the flat camera shows: its centre in world space and its zoom. */
interface View {
  x: number;
  y: number;
  zoom: number;
}

interface Flight {
  from: View;
  to: View;
  start: number;
  ms: number;
}

type Camera = OrthographicCamera;
type FlightRef = { current: Flight | null };

interface OrbitFlight {
  from: Orbit;
  to: Orbit;
  k0: number;
  k1: number;
  start: number;
  ms: number;
  done?: () => void;
}

/** Everything about the 3D camera; k runs 0 (flat) to 1 (full height) while tilting in or out. */
interface Depth {
  on: boolean;
  k: number;
  orbit: Orbit;
  flight: OrbitFlight | null;
}

const TILT_MS = 500;
/** Radians a second: one turn in about 40 seconds. */
const SPIN_SPEED = 0.16;
const corner = new Vector3();
interface Live {
  index: GraphIndex;
  layout: ViewLayout;
  pick: PickIndex;
  scene: Scene;
  size: { width: number; height: number };
  insets: Insets;
  threeD: boolean;
}

/** Opens a collapsed node, or closes an open one, and asks the workspace to frame the result. */
function toggle(map: MapStore, layout: ViewLayout, id: string) {
  const { collapsed, toggleCollapsed, frameBranch } = map.getState();
  if (!layout.placed.get(id)?.kids) return;
  const opening = collapsed.has(id);
  toggleCollapsed(id);
  if (opening) frameBranch(id);
}

function Bridge({
  index,
  layout,
  scene,
  palette,
  insets,
  fly,
  framing,
  threeD = false,
  spin = false,
  map,
}: StageProps & { map: MapStore }) {
  const { scene: root, camera, gl, size, invalidate, set } = useThree();
  const orthoRef = useRef(camera as Camera);
  const cam = orthoRef.current;
  const persp = useMemo(() => new PerspectiveCamera(), []);
  const depth = useRef<Depth>({
    on: false,
    k: 0,
    orbit: { tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0, dist: 1000 },
    flight: null,
  });
  const api = useMapApi();
  const flight = useRef<Flight | null>(null);
  const shownLayout = useRef<ViewLayout | null>(null);
  const flown = useRef(0);
  /** The pane size the whole map was last fitted to, or null once the camera has moved elsewhere. */
  const fitted = useRef<Live["size"] | null>(null);
  /** The view changed as the map went flat, so the camera lands on the new layout. */
  const landing = useRef(false);
  const spinning = useRef({ on: spin, last: 0 });
  const engine = useMemo(() => new Engine(() => invalidate()), [invalidate]);
  const pick = useMemo(() => new PickIndex(layout.placed.values()), [layout]);
  const live = useRef<Live>({ index, layout, pick, scene, size, insets, threeD });

  useEffect(() => {
    live.current = { index, layout, pick, scene, size, insets, threeD };
  });

  // Stable for the life of the canvas: they read only refs and fixed objects.
  const h = useMemo(() => {
    /** World position of a node's centre at full 3D height. */
    const worldOf = (id: string): [number, number, number] | null => {
      const p = live.current.layout.placed.get(id);
      return p ? [p.x + p.w / 2, -(p.y + p.h / 2), p.z ?? 0] : null;
    };
    const orbitFly = (to: Orbit, k1: number, ms = TILT_MS, done?: () => void) => {
      const d = depth.current;
      const instant = ms === 0 || reducedMotion();
      d.flight = {
        from: d.orbit,
        to,
        k0: d.k,
        k1,
        start: performance.now(),
        ms: instant ? 0 : ms,
        done,
      };
      invalidate();
    };
    /** Frames these nodes in 3D; `upright` also returns to the starting angle, as R does. */
    const fit3D = (ids: string[], animate: boolean, upright = false) => {
      const { layout: l, size: s } = live.current;
      const d = depth.current;
      const keep = d.on && !upright;
      const pitch = keep && d.orbit.pitch > 0.2 ? d.orbit.pitch : PITCH_3D;
      let pts = ids.flatMap((id) => {
        const p = l.placed.get(id);
        if (!p) return [];
        const z = p.z ?? 0;
        return [
          [p.x, -p.y, z],
          [p.x + p.w, -(p.y + p.h), z],
        ] as [number, number, number][];
      });
      const whole = ids.length >= l.placed.size;
      if (l.view === "stack" && whole) {
        const top = (l.planes ?? []).slice(0, 2);
        pts = top.flatMap((f) => [
          [f.x, -f.y, 0],
          [f.x + f.w, -(f.y + f.h), 0],
        ]);
      }
      const o = fitOrbit(pts, keep ? d.orbit.yaw : 0, pitch, s.width, s.height);
      if (!o) return;
      if (l.view === "stack" && whole) o.tz = 0;
      orbitFly(o, 1, animate ? TILT_MS : 0);
    };
    const fly3D = (id: string, closer = false) => {
      fitted.current = null;
      const w = worldOf(id);
      const p = live.current.layout.placed.get(id);
      if (!w || !p) return;
      const d = depth.current;
      const readable = distForZoom(1, live.current.size.height);
      const dist = closer ? readable : Math.min(d.orbit.dist, readable * 2.2);
      orbitFly({ ...d.orbit, tx: w[0], ty: w[1], tz: w[2], dist }, 1);
    };
    /** Client coordinates of a world point through the 3D camera, or null behind it. */
    const screenOf = (x: number, y: number, z: number) => {
      corner.set(x, y, z).project(persp);
      if (corner.z > 1) return null;
      const box = gl.domElement.getBoundingClientRect();
      return {
        x: box.left + ((corner.x + 1) / 2) * box.width,
        y: box.top + ((1 - corner.y) / 2) * box.height,
      };
    };
    /** A layout rect at height z, as the screen quad it covers. */
    const quadOf = (x: number, y: number, w: number, h: number, z: number) => {
      const out: { x: number; y: number }[] = [];
      for (const [cx, cy] of [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ] as const) {
        const q = screenOf(cx, -cy, z);
        if (!q) return null;
        out.push(q);
      }
      return out;
    };
    const cutOf = () => {
      const d = depth.current;
      return live.current.layout.view === "stack" ? d.orbit.tz + LIFT.stack * 0.5 : 1e9;
    };
    const show = (ids: string[], animate = true) => {
      fitted.current = null;
      if (depth.current.on) return fit3D(ids, animate);
      const to = framed(live.current, ids);
      if (to) startFlight(cam, flight, invalidate, to, animate ? 500 : 0);
    };
    /** Shows the whole map; `upright` also resets the 3D angle. */
    const fitAll = (animate: boolean, upright = true) => {
      const ids = [...live.current.layout.placed.keys()];
      if (depth.current.on) fit3D(ids, animate, upright);
      else show(ids, animate);
      fitted.current = live.current.size;
    };
    return { orbitFly, fit3D, fly3D, screenOf, quadOf, cutOf, show, fitAll };
  }, [cam, gl, persp, invalidate]);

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
    const el = gl.domElement;
    const redraw = () => invalidate();
    el.addEventListener("webglcontextrestored", redraw);
    return () => el.removeEventListener("webglcontextrestored", redraw);
  }, [gl, invalidate]);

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
    if (first) h.fitAll(false);
    else if (newView && depth.current.on && !live.current.threeD) landing.current = true;
    else if (newView) {
      // Another view puts the topics elsewhere: follow the selection there, or show the whole view.
      const selected = map.getState().selected.at(-1);
      if (selected && layout.placed.has(selected)) api.current?.flyTo(selected);
      else api.current?.fit(true);
    }
    invalidate();
  }, [engine, scene, layout, invalidate, api, map, h]);

  // Camera moves that depend on a new layout run here, after the canvas has that layout.
  useEffect(() => {
    const { refitFrom } = map.getState();
    if (refitFrom && refitFrom !== layout) {
      map.setState({ refitFrom: null });
      flown.current = fly.tick;
      api.current?.fit();
      return;
    }
    if (framing) {
      const kids = layout.links.filter(([a]) => a === framing).map(([, b]) => b);
      if (kids.length) {
        map.getState().frameBranch(null);
        h.show([framing, ...kids]);
        flown.current = fly.tick;
        return;
      }
    }
    if (fly.id && fly.tick !== flown.current && layout.placed.has(fly.id)) {
      flown.current = fly.tick;
      api.current?.flyTo(fly.id);
    }
  }, [layout, framing, fly.id, fly.tick, api, h, map]);

  // A map still shown whole stays whole when its pane changes size, once a dragged divider rests.
  useEffect(() => {
    if (!size.width || !size.height) return;
    const timer = setTimeout(() => {
      const at = fitted.current;
      if (at && (at.width !== size.width || at.height !== size.height)) h.fitAll(true, false);
    }, 250);
    return () => clearTimeout(timer);
  }, [size.width, size.height, h]);

  useEffect(() => {
    const in3D = () => depth.current.on;
    const impl: MapApi = {
      flyTo(id) {
        if (in3D()) return h.fly3D(id);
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
        fitted.current = null;
        startFlight(cam, flight, invalidate, centred(p, inset, zoom));
      },
      fit: (animate = true) => h.fitAll(animate),
      fitIds: h.show,
      zoomBy(f) {
        fitted.current = null;
        if (in3D()) {
          const o = depth.current.orbit;
          return h.orbitFly({ ...o, dist: clampDist(o.dist / f) }, 1, 180);
        }
        startFlight(
          cam,
          flight,
          invalidate,
          { x: cam.position.x, y: cam.position.y, zoom: cam.zoom * f },
          180,
        );
      },
      setView(x, y, zoom) {
        fitted.current = null;
        if (in3D()) {
          const d = depth.current;
          d.flight = null;
          d.orbit = {
            ...d.orbit,
            tx: x,
            ty: -y,
            dist: clampDist(distForZoom(zoom, live.current.size.height)),
          };
          return invalidate();
        }
        flight.current = null;
        cam.position.x = x;
        cam.position.y = -y;
        cam.zoom = clampZoom(zoom);
        cam.updateProjectionMatrix();
        invalidate();
      },
      zoom: () =>
        in3D() ? zoomForDist(depth.current.orbit.dist, live.current.size.height) : cam.zoom,
      tier: () => (in3D() ? "map" : tierOf(cam.zoom)),
      project(id) {
        const r = engine.rectOf(id);
        if (!r) return null;
        if (in3D()) {
          const q = h.quadOf(r.x, r.y, r.w, r.h, engine.zOf(id));
          if (!q) return null;
          const xs = q.map((p) => p.x);
          const ys = q.map((p) => p.y);
          const x = Math.min(...xs);
          const y = Math.min(...ys);
          return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
        }
        const box = gl.domElement.getBoundingClientRect();
        const x = box.left + box.width / 2 + (r.x - cam.position.x) * cam.zoom;
        const y = box.top + box.height / 2 + (r.y + cam.position.y) * cam.zoom;
        return { x, y, w: r.w * cam.zoom, h: r.h * cam.zoom };
      },
      projectBadge(id) {
        const c = engine.badgeAt(id);
        if (!c || !live.current.scene.badges.some((b) => b.id === id)) return null;
        if (in3D()) return h.screenOf(c[0], -c[1], engine.zOf(id));
        const box = gl.domElement.getBoundingClientRect();
        return {
          x: box.left + box.width / 2 + (c[0] - cam.position.x) * cam.zoom,
          y: box.top + box.height / 2 + (c[1] + cam.position.y) * cam.zoom,
        };
      },
      textCount: () => engine.textCount(),
      orbit: () => (in3D() ? { ...depth.current.orbit, k: depth.current.k } : null),
      setOrbit(o) {
        if (!in3D()) return;
        fitted.current = null;
        const d = depth.current;
        d.flight = null;
        d.k = 1;
        d.orbit = { ...d.orbit, ...o };
        invalidate();
      },
    };
    api.current = impl;
    return () => {
      if (api.current === impl) api.current = null;
    };
  }, [api, cam, engine, gl, invalidate, h]);

  // Tilting in starts from exactly what the flat camera shows; tilting out lands back on it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the 3D helpers read only refs
  useEffect(() => {
    const d = depth.current;
    if (threeD === d.on) return;
    const { width, height } = live.current.size;
    flight.current = null;
    if (threeD) {
      if (d.k === 0)
        d.orbit = {
          tx: cam.position.x,
          ty: cam.position.y,
          tz: 0,
          yaw: 0,
          pitch: 0,
          dist: distForZoom(cam.zoom, height),
        };
      d.on = true;
      place(persp, d.orbit, width, height);
      set({ camera: persp });
      engine.set3D(true);
      const selected = map.getState().selected.at(-1);
      if (selected && live.current.layout.placed.has(selected)) h.fly3D(selected);
      else h.fitAll(true, false);
    } else {
      d.on = false;
      const { layout: l, insets: inset } = live.current;
      const chosen = l.placed.get(map.getState().selected.at(-1) ?? "");
      const whole = landing.current ? !chosen : fitted.current !== null;
      const to =
        landing.current && chosen
          ? centred(chosen, inset, 1)
          : (whole && framed(live.current, l.placed.keys())) || {
              x: d.orbit.tx,
              y: d.orbit.ty,
              zoom: clampZoom(zoomForDist(d.orbit.dist, height)),
            };
      landing.current = false;
      fitted.current = whole ? live.current.size : null;
      const { zoom } = to;
      const flat: Orbit = {
        tx: to.x,
        ty: to.y,
        tz: 0,
        yaw: 0,
        pitch: 0,
        dist: distForZoom(zoom, height),
      };
      h.orbitFly(flat, 0, TILT_MS, () => {
        cam.position.set(flat.tx, flat.ty, 100);
        cam.zoom = zoom;
        cam.left = -width / 2;
        cam.right = width / 2;
        cam.top = height / 2;
        cam.bottom = -height / 2;
        cam.updateProjectionMatrix();
        set({ camera: cam });
        engine.set3D(false);
      });
    }
    invalidate();
  }, [threeD]);

  useEffect(() => {
    spinning.current = { on: spin, last: 0 };
    invalidate();
  }, [spin, invalidate]);

  useFrame(() => {
    const now = performance.now();
    const d = depth.current;
    const turn = spinning.current;
    if (turn.on && d.on && !d.flight) {
      const dt = turn.last ? Math.min(0.1, (now - turn.last) / 1000) : 0;
      d.orbit = { ...d.orbit, yaw: d.orbit.yaw + dt * SPIN_SPEED };
      turn.last = now;
    } else turn.last = 0;
    if (d.flight) {
      const f3 = d.flight;
      const t = f3.ms === 0 ? 1 : Math.min(1, (now - f3.start) / f3.ms);
      const k = ease(t);
      d.orbit = blend(f3.from, f3.to, k);
      d.k = f3.k0 + (f3.k1 - f3.k0) * k;
      if (t >= 1) {
        d.flight = null;
        f3.done?.();
      }
    }
    if (d.on || d.k > 0 || d.flight) {
      place(persp, d.orbit, size.width, size.height);
      engine.setSpread(ease(d.k));
      engine.setCut(h.cutOf());
      const zoom = zoomForDist(d.orbit.dist, size.height);
      const all = Number.POSITIVE_INFINITY;
      const animating = engine.frame(now, {
        zoom,
        depth: true,
        minX: -all,
        maxX: all,
        minY: -all,
        maxY: all,
      });
      map.getState().setZoom(Math.round(zoom * 100) / 100);
      for (const follow of api.drawn) follow();
      if (animating || d.flight || (turn.on && d.on)) invalidate();
      return;
    }
    engine.setSpread(0);
    engine.setCut(1e9);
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
    map.getState().setZoom(Math.round(cam.zoom * 100) / 100);
    for (const follow of api.drawn) follow();
    moveDots(gl.domElement, cam.position.x, cam.position.y, cam.zoom, size.width, size.height);
    if (animating || flight.current) invalidate();
  });

  useEffect(() => {
    const el = gl.domElement;
    let drag: { x: number; y: number; moved: boolean; id: number; pan: boolean } | null = null;
    /** Topics opened by the clicks of what may become a double click. */
    let opened: string[] = [];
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
    const inside = (q: { x: number; y: number }[], x: number, y: number) => {
      let sign = 0;
      for (let i = 0; i < 4; i++) {
        const a = q[i];
        const b = q[(i + 1) % 4];
        if (!a || !b) return false;
        const c = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
        if (c === 0) continue;
        if (sign === 0) sign = c;
        else if (c !== sign) return false;
      }
      return true;
    };
    /** In 3D: the nearest badge or node whose projected quad holds the pointer. */
    const hit3D = (clientX: number, clientY: number): { id: string; badge: boolean } | null => {
      const cut = h.cutOf();
      let best: { id: string; badge: boolean } | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      const consider = (
        id: string,
        badge: boolean,
        x: number,
        y: number,
        w: number,
        ht: number,
        z: number,
      ) => {
        if (z > cut + 60) return;
        const q = h.quadOf(x, y, w, ht, z);
        if (!q || !inside(q, clientX, clientY)) return;
        const dist = persp.position.distanceTo(corner.set(x + w / 2, -(y + ht / 2), z));
        // Badges sit on their node, so they win ties with it.
        if (dist - (badge ? 1 : 0) < bestDist) {
          bestDist = dist - (badge ? 1 : 0);
          best = { id, badge };
        }
      };
      for (const b of live.current.scene.badges) {
        const c = engine.badgeAt(b.id);
        if (c) consider(b.id, true, c[0] - b.hw, c[1] - b.r, b.hw * 2, b.r * 2, engine.zOf(b.id));
      }
      for (const v of live.current.scene.nodes) {
        const r = engine.rectOf(v.id);
        if (r) consider(v.id, false, r.x, r.y, r.w, r.h, engine.zOf(v.id));
      }
      return best;
    };
    /** What is under the pointer: a badge, a node, or nothing. */
    const hitAt = (clientX: number, clientY: number): { id: string; badge: boolean } | null => {
      if (depth.current.on) return hit3D(clientX, clientY);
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
      const d3 = depth.current.on;
      if (e.button !== 0 && e.button !== 1 && !(d3 && e.button === 2)) return;
      flight.current = null;
      if (d3) depth.current.flight = null;
      const panning = d3 && (e.button !== 0 || e.shiftKey);
      drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId, pan: panning };
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (!drag.moved) map.getState().hover(null);
        drag.moved = true;
        fitted.current = null;
        el.style.cursor = "grabbing";
        if (depth.current.on) {
          const d = depth.current;
          d.orbit = drag.pan
            ? pan(d.orbit, dx, dy, live.current.size.height)
            : {
                ...d.orbit,
                yaw: d.orbit.yaw - dx * 0.004,
                pitch: clampPitch(d.orbit.pitch - dy * 0.004),
              };
          drag.x = e.clientX;
          drag.y = e.clientY;
          invalidate();
          return;
        }
        cam.position.x -= dx / cam.zoom;
        cam.position.y += dy / cam.zoom;
        drag.x = e.clientX;
        drag.y = e.clientY;
        apply();
        return;
      }
      const hit = hitAt(e.clientX, e.clientY);
      el.style.cursor = hit ? "pointer" : "grab";
      map.getState().hover(hit?.id ?? null);
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const wasClick = !drag.moved;
      drag = null;
      el.style.cursor = "grab";
      if (!wasClick) return;
      const hit = hitAt(e.clientX, e.clientY);
      const store = map.getState();
      if (!hit) return store.select(null);
      if (hit.badge) return toggle(map, live.current.layout, hit.id);
      store.select(hit.id, { additive: e.shiftKey });
      if (!e.shiftKey && store.collapsed.has(hit.id)) {
        opened.push(hit.id);
        toggle(map, live.current.layout, hit.id);
      }
    };
    const onPress = (e: MouseEvent) => {
      if (e.detail === 1) opened = [];
    };
    const onLeave = () => map.getState().hover(null);
    const onDouble = (e: MouseEvent) => {
      const hit = hitAt(e.clientX, e.clientY);
      if (depth.current.on) {
        if (hit) h.fly3D(hit.id, true);
        return;
      }
      // Its first click opened the topic; its second stopped the camera on the way there.
      if (hit && opened.includes(hit.id)) return map.getState().frameBranch(hit.id);
      if (hit && !hit.badge && !map.getState().collapsed.has(hit.id)) {
        const layout = live.current.layout;
        if (layout.links.some(([a]) => a === hit.id) && hit.id !== layout.pivot)
          toggle(map, live.current.layout, hit.id);
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      flight.current = null;
      fitted.current = null;
      // Mouse wheels send whole-line or large integer steps; trackpads send small fractional deltas.
      const mouseWheel =
        e.deltaMode === 1 ||
        (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
      if (depth.current.on) {
        const d = depth.current;
        d.flight = null;
        const step = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        const l = live.current.layout;
        if (l.view === "stack" && !e.ctrlKey && !e.metaKey) {
          // Scrolling dives down through the floors, never past the top or bottom one.
          const floors = l.planes ?? [];
          const bottom = Math.min(0, ...floors.map((f) => f.z));
          d.orbit = { ...d.orbit, tz: Math.min(0, Math.max(bottom, d.orbit.tz - step * 1.6)) };
        } else if (e.ctrlKey || e.metaKey || mouseWheel) {
          d.orbit = {
            ...d.orbit,
            dist: clampDist(d.orbit.dist * Math.exp(step * (e.ctrlKey ? 0.01 : 0.0015))),
          };
        } else {
          d.orbit = pan(d.orbit, -e.deltaX, -e.deltaY, live.current.size.height);
        }
        invalidate();
        return;
      }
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

    const onMenu = (e: MouseEvent) => {
      if (depth.current.on) e.preventDefault();
    };
    el.style.cursor = "grab";
    el.addEventListener("contextmenu", onMenu);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("mousedown", onPress);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("dblclick", onDouble);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("contextmenu", onMenu);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("mousedown", onPress);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("dblclick", onDouble);
      el.removeEventListener("wheel", onWheel);
    };
  }, [gl, cam, engine, invalidate, h, persp, map]);

  return null;
}

function startFlight(cam: Camera, flight: FlightRef, invalidate: () => void, to: View, ms = 500) {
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

/** The view centred on one topic in the area the drawers leave free. */
function centred(p: Placed, insets: Insets, zoom: number): View {
  return {
    x: p.x + p.w / 2 - (insets.left - insets.right) / 2 / zoom,
    y: -(p.y + p.h / 2) - (insets.bottom ?? 0) / 2 / zoom,
    zoom,
  };
}

/** The view that shows the given nodes in the area the drawers leave free, never closer than 1:1. */
function framed(live: Live, ids: Iterable<string>): View | null {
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
  if (!Number.isFinite(minX)) return null;
  const bottom = live.insets.bottom ?? 0;
  const width = roomIn(live.size.width - live.insets.left - live.insets.right, 112);
  const height = roomIn(live.size.height - bottom, 160);
  const zoom = clampZoom(Math.min(width / (maxX - minX), height / (maxY - minY), 1));
  const shift = (live.insets.left - live.insets.right) / 2 / zoom;
  return { x: (minX + maxX) / 2 - shift, y: -(minY + maxY) / 2 - bottom / 2 / zoom, zoom };
}

/** A free stretch less its margins, which shrink with it so a small pane still shows the map. */
const roomIn = (free: number, margins: number) =>
  Math.max(60, free - Math.min(margins, free * 0.3));
