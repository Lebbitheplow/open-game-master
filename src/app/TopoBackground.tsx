"use client";

import { useEffect, useRef } from "react";
import { backdropCovered, onBackdropCover } from "@/lib/backdrop-cover";
import { useThemePrefs } from "@/lib/theme-mode";
import { useLowEffects, useReducedMotion } from "@/lib/effects-mode";

// Living topographic backdrop: faint gold contour lines traced from a 3D
// value-noise field whose time axis creeps forward, so the terrain slowly
// breathes behind the app. Self-contained (no deps), redrawn ten times a
// second, paused in hidden tabs and behind a screen that covers the whole
// window (src/lib/backdrop-cover.ts), and static under prefers-reduced-motion
// and under Lighter motion, as the dust beneath it is.

const CELL = 26; // css px between field samples
const LEVELS = [0.34, 0.42, 0.5, 0.58, 0.66, 0.74];
const INDEX_EVERY = 3; // every Nth level draws brighter, like map index contours
const SPEED = 0.05; // morph rate: terrain visibly reshapes over ~20s of watching
const DRIFT_X = 1.4; // css px per second the whole field crawls, for legible motion
const DRIFT_Y = 0.5;
// Redraw cadence. The field crawls 1.4 css px a second and is drawn soft at
// three quarters size, so a redraw moves a line a seventh of a pixel: ten a
// second reads exactly as twenty did, for half the drawing and half the
// window-sized texture uploads.
const FRAME_MS = 100;
const RENDER_SCALE = 0.75; // internal resolution; CSS stretch softens the lines

function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);

  return lerp(
    lerp(lerp(c000, c100, fx), lerp(c010, c110, fx), fy),
    lerp(lerp(c001, c101, fx), lerp(c011, c111, fx), fy),
    fz,
  );
}

function fbm(x: number, y: number, z: number): number {
  return valueNoise3(x, y, z) * 0.65 + valueNoise3(x * 2.1, y * 2.1, z * 1.7) * 0.35;
}

export default function TopoBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { appearance, mode, custom } = useThemePrefs();
  // Live, so picking Still in Settings stops the contours without a reload.
  const still = useReducedMotion();
  // Lighter motion drops the decorative half: the contours stand as drawn.
  const low = useLowEffects();

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      return;
    }

    const reducedMotion = still || low;
    const contourColor = getComputedStyle(document.documentElement).getPropertyValue("--color-amber-500").trim() || "#d4ab3a";
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cols = 0;
    let rows = 0;
    let field = new Float32Array(0);
    const started = performance.now();

    function resize() {
      if (!canvas) {
        return;
      }
      canvas.width = Math.ceil(window.innerWidth * RENDER_SCALE);
      canvas.height = Math.ceil(window.innerHeight * RENDER_SCALE);
      cols = Math.ceil(window.innerWidth / CELL) + 2;
      rows = Math.ceil(window.innerHeight / CELL) + 2;
      field = new Float32Array(cols * rows);
    }

    function draw(nowMs: number) {
      if (!canvas || !ctx) {
        return;
      }
      const elapsed = (nowMs - started) / 1000;
      const t = elapsed * SPEED;
      const freq = 1 / (CELL * 5.2); // field feature size in css px

      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          field[row * cols + col] = fbm(
            (col * CELL + elapsed * DRIFT_X) * freq,
            (row * CELL + elapsed * DRIFT_Y) * freq,
            t,
          );
        }
      }

      ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
      ctx.clearRect(0, 0, canvas.width / RENDER_SCALE, canvas.height / RENDER_SCALE);
      ctx.lineWidth = 1;

      LEVELS.forEach((iso, levelIndex) => {
        const isIndexLine = levelIndex % INDEX_EVERY === 1;
        ctx.strokeStyle = contourColor;
        ctx.globalAlpha = isIndexLine ? 0.115 : 0.065;
        ctx.beginPath();

        for (let row = 0; row < rows - 1; row += 1) {
          for (let col = 0; col < cols - 1; col += 1) {
            const tl = field[row * cols + col];
            const tr = field[row * cols + col + 1];
            const br = field[(row + 1) * cols + col + 1];
            const bl = field[(row + 1) * cols + col];
            const caseIndex =
              (tl > iso ? 8 : 0) | (tr > iso ? 4 : 0) | (br > iso ? 2 : 0) | (bl > iso ? 1 : 0);
            if (caseIndex === 0 || caseIndex === 15) {
              continue;
            }

            const x = col * CELL;
            const y = row * CELL;
            // Interpolated crossing points on the four cell edges, as plain
            // numbers: a point object and a segment list for each of a few
            // thousand cells, every redraw, kept the collector busy for the
            // whole time a page was open.
            const topX = x + (CELL * (iso - tl)) / (tr - tl);
            const bottomX = x + (CELL * (iso - bl)) / (br - bl);
            const bottomY = y + CELL;
            const leftY = y + (CELL * (iso - tl)) / (bl - tl);
            const rightX = x + CELL;
            const rightY = y + (CELL * (iso - tr)) / (br - tr);

            switch (caseIndex) {
              case 1: case 14: ctx.moveTo(x, leftY); ctx.lineTo(bottomX, bottomY); break;
              case 2: case 13: ctx.moveTo(bottomX, bottomY); ctx.lineTo(rightX, rightY); break;
              case 3: case 12: ctx.moveTo(x, leftY); ctx.lineTo(rightX, rightY); break;
              case 4: case 11: ctx.moveTo(topX, y); ctx.lineTo(rightX, rightY); break;
              case 5: ctx.moveTo(x, leftY); ctx.lineTo(topX, y); ctx.moveTo(bottomX, bottomY); ctx.lineTo(rightX, rightY); break;
              case 6: case 9: ctx.moveTo(topX, y); ctx.lineTo(bottomX, bottomY); break;
              case 7: case 8: ctx.moveTo(x, leftY); ctx.lineTo(topX, y); break;
              case 10: ctx.moveTo(topX, y); ctx.lineTo(rightX, rightY); ctx.moveTo(x, leftY); ctx.lineTo(bottomX, bottomY); break;
            }
          }
        }
        ctx.stroke();
      });
    }

    // One redraw, then a timer to the next: a frame callback asked for on
    // every frame only to find it was not yet time kept the browser
    // producing sixty frames a second for a picture that changes ten times.
    function frame(nowMs: number) {
      raf = 0;
      // Nothing of it shows behind a table: the loop stops until the screen
      // over it is gone. The field is a function of the time since the page
      // opened, so it comes back where it would have been had it never
      // stopped.
      if (backdropCovered() || document.hidden) {
        return;
      }
      draw(nowMs);
      timer = setTimeout(() => {
        timer = undefined;
        raf = window.requestAnimationFrame(frame);
      }, FRAME_MS);
    }

    function wake() {
      if (!raf && timer === undefined && !reducedMotion && !document.hidden && !backdropCovered()) {
        raf = window.requestAnimationFrame(frame);
      }
    }

    function sleep() {
      window.cancelAnimationFrame(raf);
      clearTimeout(timer);
      raf = 0;
      timer = undefined;
    }

    function onVisibility() {
      if (document.hidden) {
        sleep();
      } else {
        wake();
      }
    }

    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resize();
        draw(performance.now());
      }, 150);
    }

    resize();
    if (reducedMotion) {
      draw(started);
    } else {
      raf = window.requestAnimationFrame(frame);
      document.addEventListener("visibilitychange", onVisibility);
    }
    window.addEventListener("resize", onResize);
    const offCover = onBackdropCover(wake);

    return () => {
      offCover();
      sleep();
      clearTimeout(resizeTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
    };
  }, [appearance, mode, custom, still, low]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 h-full w-full"
    />
  );
}
