import {
  DEFAULT_PROFILE,
  LAND_MAX_VY_MS,
  LAND_ZONE_MAX_X_M,
  LAND_ZONE_MIN_X_M,
  START_ALTITUDE_M,
  START_VX_MS,
  START_VY_MS,
} from "../sim/constants";
import {
  densityAtAltitude,
  predictTrajectory,
  relativeVelocity,
} from "../sim/physics";
import type { CapsuleState } from "../sim/types";

export const PAPER = "#F2EDE2";
export const INK = "#1E2226";
export const BLUE = "#2B5B84";
export const RED = "#B83A2D";

const VISIBLE_M = 220;
const ZOOM_START_M = 250;
const ZOOM_MIN_VISIBLE_M = 70;
const HEADER_H = 54;
const PLOT_TOP = 68;
const GROUND_MARGIN = 38;
const HEAT_Q_FRACTION = 0.62;

interface Point {
  x: number;
  y: number;
}

const trail: Point[] = [];
let fuel = 100;
let lastSeen: Point | null = null;
let lastDrawMs: number | null = null;

const MAX_PAST_ATTEMPTS = 3;
const pastTrails: Point[][] = [];
let qMaxLive = 0;
let lastVyLive = 0;
let sealed = false;
let sealedInPast = false;
let finalVy = 0;
let finalQ = 0;
let finalFuel = 100;
let lastProfileId = 0;

interface ButtonRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
let restartBtnRect: ButtonRect | null = null;
let chartBtnRect: ButtonRect | null = null;
let expandedChartOpen = false;

export function closeExpandedChart(): void {
  expandedChartOpen = false;
}

export function handlePaperClick(x: number, y: number): string | null {
  if (!sealed) return null;
  const hit = (r: ButtonRect | null) =>
    r !== null && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  if (hit(restartBtnRect)) return "restart";
  if (hit(chartBtnRect)) {
    expandedChartOpen = !expandedChartOpen;
    return "toggle-chart";
  }
  return null;
}

let lastCssW = 0;
let lastCssH = 0;
let lastBackingW = 0;
let lastBackingH = 0;

interface FlowStreak {
  x: number;
  y: number;
}
const FLOW_COUNT = 26;
const FLOW_SPEED_FACTOR = 2.2;
const flowStreaks: FlowStreak[] = [];
let lastFlowMs: number | null = null;

let chuteWasOpen = false;
let chuteOpenedAtMs = 0;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

let grainPattern: CanvasPattern | null = null;
let grainTried = false;
function getGrainPattern(
  ctx: CanvasRenderingContext2D,
): CanvasPattern | null {
  if (grainPattern || grainTried) return grainPattern;
  grainTried = true;
  try {
    if (typeof document === "undefined") return null;
    const tile = document.createElement("canvas");
    tile.width = 128;
    tile.height = 128;
    const g = tile.getContext("2d");
    if (!g) return null;
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      if (Math.random() < 0.75) {
        g.fillStyle = `rgba(30,34,38,${0.03 + Math.random() * 0.06})`;
      } else {
        g.fillStyle = `rgba(255,252,240,${0.04 + Math.random() * 0.05})`;
      }
      g.fillRect(x, y, 1, 1);
    }
    g.strokeStyle = "rgba(30,34,38,0.035)";
    g.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6);
      g.stroke();
    }
    grainPattern = ctx.createPattern(tile, "repeat");
    return grainPattern;
  } catch {
    return null;
  }
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function drawHorizon(
  ctx: CanvasRenderingContext2D,
  profileId: number,
  camX: number,
  scale: number,
  vw: number,
  groundY: number,
): void {
  const offsetPx = -camX * scale * 0.35;
  const unitPx = 48;
  ctx.strokeStyle = BLUE;
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;

  if (profileId === 3) {

    const bands: Array<[number, number]> = [
      [30, 0.06],
      [52, 0.045],
      [80, 0.03],
    ];
    ctx.lineWidth = 7;
    for (const [h, alpha] of bands) {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(0, groundY - h);
      ctx.lineTo(vw, groundY - h);
      ctx.stroke();
    }
    ctx.lineWidth = 1;
    for (let pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = pass === 0 ? 0.28 : 0.17;
      ctx.beginPath();
      for (let sx = -20; sx <= vw + 20; sx += 10) {
        const u = (sx - offsetPx) / unitPx;
        const y =
          groundY -
          (5 + pass * 5) -
          (2.2 * Math.sin(u * 2.6 + pass * 1.8) +
            1.2 * Math.sin(u * 6.1 + pass));
        if (sx === -20) ctx.moveTo(sx, y);
        else ctx.lineTo(sx, y);
      }
      ctx.stroke();
    }
  } else {
    ctx.globalAlpha = profileId === 2 ? 0.26 : 0.3;
    ctx.beginPath();
    for (let sx = -20; sx <= vw + 20; sx += 8) {
      const u = (sx - offsetPx) / unitPx;
      let h: number;
      if (profileId === 2) {

        const seg = Math.floor(u / 2.5);
        const f = u / 2.5 - seg;
        const heights = [11, 18, 26, 33];
        h = heights[Math.floor(hash01(seg * 3.1) * 4)];
        if (hash01(seg * 7.7) < 0.45 && f > 0.3 && f < 0.7) {
          h -= Math.sin(((f - 0.3) / 0.4) * Math.PI) * 6;
        }
      } else {

        h =
          17 +
          9 * Math.sin(u * 0.85) +
          5.5 * Math.sin(u * 2.1 + 1.7) +
          3 * Math.sin(u * 4.7 + 0.6);
        h = clamp(h, 5, 38);
      }
      const y = groundY - h;
      if (sx === -20) ctx.moveTo(sx, y);
      else ctx.lineTo(sx, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawTelemetryChart(
  ctx: CanvasRenderingContext2D,
  s: CapsuleState,
  vw: number,
): void {
  const points = (s.telemetry?.points ?? []).filter(
    (p) =>
      Number.isFinite(p.altitudeM) &&
      Number.isFinite(p.speedMs) &&
      Number.isFinite(p.qPa),
  );
  if (points.length < 2 || vw < 280) return;

  const chartW = vw < 520 ? 154 : 196;
  const chartH = vw < 520 ? 126 : 156;
  const chartX = vw - 14 - chartW;
  const chartY = PLOT_TOP + 46;
  const px0 = chartX + 30;
  const px1 = chartX + chartW - 10;
  const py0 = chartY + 16;
  const py1 = chartY + chartH - 22;

  let speedMax = 10;
  let altMax = 10;
  for (const p of points) {
    if (p.speedMs > speedMax) speedMax = p.speedMs;
    if (p.altitudeM > altMax) altMax = p.altitudeM;
  }
  speedMax *= 1.05;
  altMax *= 1.05;
  const mapX = (speed: number) => px0 + (speed / speedMax) * (px1 - px0);
  const mapY = (alt: number) => py1 - (alt / altMax) * (py1 - py0);

  ctx.fillStyle = PAPER;
  ctx.fillRect(chartX, chartY, chartW, chartH);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(chartX, chartY, chartW, chartH);
  ctx.stroke();

  ctx.strokeStyle = BLUE;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px0, (py0 + py1) / 2);
  ctx.lineTo(px1, (py0 + py1) / 2);
  ctx.moveTo((px0 + px1) / 2, py0);
  ctx.lineTo((px0 + px1) / 2, py1);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px0, py0);
  ctx.lineTo(px0, py1);
  ctx.lineTo(px1, py1);
  ctx.stroke();

  const stride = Math.max(1, Math.ceil(points.length / 700));
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < points.length; i += stride) {
    const x = mapX(points[i].speedMs);
    const y = mapY(points[i].altitudeM);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  if (started) ctx.stroke();

  const deployIndex = s.telemetry?.chuteDeployIndex ?? -1;
  if (deployIndex >= 0 && deployIndex < points.length) {
    const p = points[deployIndex];
    ctx.strokeStyle = RED;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mapX(p.speedMs), mapY(p.altitudeM), 4, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = BLUE;
  ctx.font = "bold 9px monospace";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";
  ctx.fillText("VELOCIDAD (M/S)", (px0 + px1) / 2, py1 + 15);
  ctx.textAlign = "right";
  ctx.fillStyle = INK;
  ctx.font = "8px monospace";
  ctx.fillText(String(Math.round(altMax)), px0 - 4, py0 + 3);
  ctx.fillText("0", px0 - 4, py1 + 3);
  ctx.fillText(String(Math.round(speedMax)), px1, py1 + 11);
  ctx.save();
  ctx.translate(chartX + 10, (py0 + py1) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = BLUE;
  ctx.font = "bold 9px monospace";
  ctx.textAlign = "center";
  ctx.fillText("ALTITUD (M)", 0, 3);
  ctx.restore();

  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

function drawExpandedChart(
  ctx: CanvasRenderingContext2D,
  s: CapsuleState,
  vw: number,
  vh: number,
  summary: { vy: number; q: number; fuel: number },
): void {
  const points = (s.telemetry?.points ?? []).filter(
    (p) =>
      Number.isFinite(p.altitudeM) &&
      Number.isFinite(p.speedMs) &&
      Number.isFinite(p.qPa),
  );
  if (points.length < 2) return;
  const fmt = (v: number, digits = 1) =>
    (Number.isFinite(v) ? v : 0).toFixed(digits);

  const panelW = Math.min(vw - 32, 760);
  const panelH = Math.min(vh - HEADER_H - 24, 520);
  const panelX = (vw - panelW) / 2;
  const panelY = HEADER_H + Math.max(8, (vh - HEADER_H - panelH) / 2);
  const px0 = panelX + 58;
  const px1 = panelX + panelW - 24;
  const py0 = panelY + 36;
  const py1 = panelY + panelH - 92;

  ctx.fillStyle = PAPER;
  ctx.fillRect(panelX, panelY, panelW, panelH);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.rect(panelX, panelY, panelW, panelH);
  ctx.stroke();

  let speedMax = 10;
  let altMax = 10;
  for (const p of points) {
    if (p.speedMs > speedMax) speedMax = p.speedMs;
    if (p.altitudeM > altMax) altMax = p.altitudeM;
  }
  speedMax *= 1.05;
  altMax *= 1.05;
  const niceStep = (max: number) =>
    [1, 2, 5, 10, 20, 25, 50, 100, 200].find((m) => m >= max / 4) ?? 200;
  const speedStep = niceStep(speedMax);
  const altStep = niceStep(altMax);
  const mapX = (speed: number) => px0 + (speed / speedMax) * (px1 - px0);
  const mapY = (alt: number) => py1 - (alt / altMax) * (py1 - py0);

  const grid = (minor: boolean) => {
    ctx.strokeStyle = BLUE;
    ctx.globalAlpha = minor ? 0.06 : 0.16;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const aStep = minor ? altStep / 5 : altStep;
    const sStep = minor ? speedStep / 5 : speedStep;
    for (let a = aStep; a < altMax; a += aStep) {
      ctx.moveTo(px0, mapY(a));
      ctx.lineTo(px1, mapY(a));
    }
    for (let v = sStep; v < speedMax; v += sStep) {
      ctx.moveTo(mapX(v), py0);
      ctx.lineTo(mapX(v), py1);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  grid(true);
  grid(false);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px0, py0);
  ctx.lineTo(px0, py1);
  ctx.lineTo(px1, py1);
  ctx.stroke();

  const stride = Math.max(1, Math.ceil(points.length / 900));
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < points.length; i += stride) {
    const x = mapX(points[i].speedMs);
    const y = mapY(points[i].altitudeM);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  if (started) ctx.stroke();

  ctx.strokeStyle = RED;
  ctx.lineWidth = 2.5;
  let runStart = -1;
  for (let i = 0; i <= points.length; i++) {
    const on = i < points.length && points[i].engineOn;
    if (on && runStart < 0) runStart = i;
    if (!on && runStart >= 0) {
      const from = Math.max(0, runStart - 1);
      const to = Math.min(points.length - 1, i);
      ctx.beginPath();
      for (let j = from; j <= to; j++) {
        const x = mapX(points[j].speedMs);
        const y = mapY(points[j].altitudeM);
        if (j === from) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      runStart = -1;
    }
  }

  const deployIndex = s.telemetry?.chuteDeployIndex ?? -1;
  if (deployIndex >= 0 && deployIndex < points.length) {
    const p = points[deployIndex];
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mapX(p.speedMs), mapY(p.altitudeM), 6, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = INK;
  ctx.font = "10px monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (let a = 0; a <= altMax; a += altStep) {
    ctx.fillText(String(Math.round(a)), px0 - 6, mapY(a));
  }
  ctx.textAlign = "center";
  for (let v = 0; v <= speedMax; v += speedStep) {
    ctx.fillText(String(Math.round(v)), mapX(v), py1 + 12);
  }
  ctx.fillStyle = BLUE;
  ctx.font = "bold 10px monospace";
  ctx.fillText("VELOCIDAD (M/S)", (px0 + px1) / 2, py1 + 27);
  ctx.textAlign = "left";
  ctx.fillText("ALTITUD / VELOCIDAD", panelX + 14, panelY + 17);
  ctx.save();
  ctx.translate(panelX + 13, (py0 + py1) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillText("ALTITUD (M)", 0, 0);
  ctx.restore();

  const totalTime = points[points.length - 1].timeS ?? 0;
  const line = `VY FINAL ${fmt(summary.vy)}  Q MAX ${fmt(summary.q, 0)}  FUEL ${fmt(summary.fuel, 0)}  TIEMPO ${fmt(totalTime)} S`;
  ctx.fillStyle = INK;
  ctx.font = panelW < 420 ? "bold 9px monospace" : "bold 11px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(line, panelX + panelW / 2, panelY + panelH - 14);

  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

function drawAirFlow(
  ctx: CanvasRenderingContext2D,
  vx: number,
  vy: number,
  relSpeed: number,
  scale: number,
  active: boolean,
  vw: number,
  groundY: number,
): void {
  const now =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  const dt =
    lastFlowMs === null || !Number.isFinite(now)
      ? 0
      : clamp((now - lastFlowMs) / 1000, 0, 0.1);
  lastFlowMs = now;
  if (!active || !(relSpeed > 0.5) || !(vw > 0) || !(groundY > HEADER_H)) {
    return;
  }

  const plotH = Math.max(1, groundY - HEADER_H);
  if (flowStreaks.length === 0) {
    for (let i = 0; i < FLOW_COUNT; i++) {
      flowStreaks.push({
        x: Math.random() * vw,
        y: HEADER_H + Math.random() * plotH,
      });
    }
  }

  const vxPx = -vx * scale * FLOW_SPEED_FACTOR;
  const vyPx = vy * scale * FLOW_SPEED_FACTOR;
  const len = clamp(relSpeed * scale * 0.45, 5, 20);
  const dx = (-vx / relSpeed) * len;
  const dy = (vy / relSpeed) * len;

  ctx.strokeStyle = BLUE;
  ctx.globalAlpha = 0.16 * clamp(relSpeed / 25, 0.4, 1);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const p of flowStreaks) {
    p.x += vxPx * dt;
    p.y += vyPx * dt;
    p.x = ((p.x % vw) + vw) % vw;
    p.y = HEADER_H + (((p.y - HEADER_H) % plotH) + plotH) % plotH;
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + dx, p.y + dy);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function isStart(s: CapsuleState): boolean {
  return (
    Math.abs(s.x) < 0.5 &&
    Math.abs(s.y - START_ALTITUDE_M) < 0.5 &&
    Math.abs(s.vx - START_VX_MS) < 0.5 &&
    Math.abs(s.vy - START_VY_MS) < 0.5 &&
    Math.abs(s.angle) < 0.01 &&
    s.status === "flying"
  );
}

function archiveCurrentTrail(): boolean {
  if (trail.length < 2) return false;
  pastTrails.push(trail.map((p) => ({ x: p.x, y: p.y })));
  while (pastTrails.length > MAX_PAST_ATTEMPTS) pastTrails.shift();
  return true;
}

function updateHistory(s: CapsuleState): void {
  const now =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) {
    trail.length = 0;
    lastSeen = null;
    lastDrawMs = now;
    return;
  }
  const jumped =
    lastSeen !== null &&
    Math.hypot(s.x - lastSeen.x, s.y - lastSeen.y) > 40;
  const profileChanged = (s.profile?.id ?? 0) !== lastProfileId;
  if (profileChanged) {

    lastProfileId = s.profile?.id ?? 0;
    pastTrails.length = 0;
    trail.length = 0;
    trail.push({ x: s.x, y: s.y });
    fuel = 100;
    qMaxLive = 0;
    lastVyLive = 0;
    sealed = false;
    sealedInPast = false;
    finalVy = 0;
    finalQ = 0;
    finalFuel = 100;
  } else if (trail.length === 0 || isStart(s) || jumped) {

    if (!sealed) archiveCurrentTrail();
    trail.length = 0;
    trail.push({ x: s.x, y: s.y });
    fuel = 100;
    qMaxLive = 0;
    lastVyLive = 0;
    sealed = false;
    sealedInPast = false;
    finalVy = 0;
    finalQ = 0;
    finalFuel = 100;
  } else {
    const rawDt =
      lastDrawMs === null ? 0 : (now - lastDrawMs) / 1000;
    const dt = Number.isFinite(rawDt) ? clamp(rawDt, 0, 0.1) : 0;
    if (s.engineOn) fuel = Math.max(0, fuel - 4 * dt);
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 1.5) {
      trail.push({ x: s.x, y: s.y });
      if (trail.length > 2000) trail.splice(0, 500);
    }
  }

  const rhoNow = densityAtAltitude(s.y, s.profile ?? DEFAULT_PROFILE);
  const qNow =
    Number.isFinite(s.vx) && Number.isFinite(s.vy)
      ? 0.5 * rhoNow * (s.vx * s.vx + s.vy * s.vy)
      : 0;
  qMaxLive = Math.max(qMaxLive, qNow);
  if (s.status === "flying" && Number.isFinite(s.vy)) lastVyLive = s.vy;

  if (s.status !== "flying" && !sealed) {
    sealed = true;
    finalVy =
      lastVyLive !== 0
        ? lastVyLive
        : Number.isFinite(s.vy)
          ? s.vy
          : 0;
    finalQ = qMaxLive;
    finalFuel = fuel;
    const last = trail[trail.length - 1];
    if (!last || last.x !== s.x || last.y !== s.y) {
      trail.push({ x: s.x, y: s.y });
    }
    sealedInPast = archiveCurrentTrail();
  }

  lastSeen = { x: s.x, y: s.y };
  lastDrawMs = now;
}

export function draw(
  ctx: CanvasRenderingContext2D,
  s: CapsuleState,
  w: number,
  h: number,
  autopilotOn = false,
): void {
  const rawDpr =
    typeof window !== "undefined" ? window.devicePixelRatio : 1;
  const dpr =
    Number.isFinite(rawDpr) && rawDpr > 0 ? Math.min(rawDpr, 3) : 1;
  const canvas = ctx.canvas as HTMLCanvasElement | undefined;

  let vw = Number.isFinite(w) && w > 0 ? w : 0;
  let vh = Number.isFinite(h) && h > 0 ? h : 0;
  const winW =
    typeof window !== "undefined" && Number.isFinite(window.innerWidth)
      ? window.innerWidth
      : 0;
  const winH =
    typeof window !== "undefined" && Number.isFinite(window.innerHeight)
      ? window.innerHeight
      : 0;
  const syncedToWindow =
    winW > 0 &&
    winH > 0 &&
    !!canvas &&
    ((canvas.width === winW && canvas.height === winH) ||
      (canvas.clientWidth === winW && canvas.clientHeight === winH));
  if (syncedToWindow) {
    vw = winW;
    vh = winH;
  } else if (
    lastBackingW > 0 &&
    w === lastBackingW &&
    h === lastBackingH &&
    lastCssW > 0 &&
    lastCssH > 0
  ) {

    vw = lastCssW;
    vh = lastCssH;
  } else if (vw === 0 && lastCssW > 0) {
    vw = lastCssW;
    vh = lastCssH;
  }

  if (vw > 0 && vh > 0) {
    const bw = Math.max(1, Math.round(vw * dpr));
    const bh = Math.max(1, Math.round(vh * dpr));
    if (canvas && typeof canvas.width === "number") {
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      if (canvas.style) {
        if (canvas.style.width !== `${vw}px`) {
          canvas.style.width = `${vw}px`;
        }
        if (canvas.style.height !== `${vh}px`) {
          canvas.style.height = `${vh}px`;
        }
      }
    }
    lastCssW = vw;
    lastCssH = vh;
    lastBackingW = bw;
    lastBackingH = bh;
  }

  if (typeof ctx.setTransform === "function") {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, vw, vh);
  if (!(vw > 0 && vh > 0)) return;
  const grain = getGrainPattern(ctx);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, vw, vh);
  }

  updateHistory(s);
  if (!sealed) {
    restartBtnRect = null;
    chartBtnRect = null;
  }

  const safeX = Number.isFinite(s.x) ? s.x : 0;
  const safeY = Number.isFinite(s.y) ? s.y : 0;
  const angle = Number.isFinite(s.angle) ? s.angle : 0;

  const groundY = Math.min(vh, Math.max(PLOT_TOP + 1, vh - GROUND_MARGIN));
  const plotH = groundY - PLOT_TOP;

  const zoomRaw = clamp(1 - safeY / ZOOM_START_M, 0, 1);
  const zoomT = zoomRaw * zoomRaw * (3 - 2 * zoomRaw);
  const visibleM = VISIBLE_M + (ZOOM_MIN_VISIBLE_M - VISIBLE_M) * zoomT;
  const scale = plotH > 0 ? plotH / visibleM : 0.1;
  const rulerX = vw < 420 ? 44 : 60;
  let camX = safeX * (1 - zoomT / 2);
  if (scale > 0) {
    const maxOffM = (vw * 0.35) / scale;
    camX = clamp(camX, safeX - maxOffM, safeX + maxOffM);
  }
  const toScreenX = (x: number) => vw / 2 + (x - camX) * scale;
  const toScreenY = (y: number) => groundY - y * scale;
  const cx = clamp(toScreenX(safeX), 0, vw);
  const cy = clamp(toScreenY(safeY), HEADER_H, groundY);
  const rel = relativeVelocity(s);
  const relSpeed = Math.hypot(rel.vx, rel.vy);
  const profile = s.profile ?? DEFAULT_PROFILE;
  const rho = densityAtAltitude(safeY, profile);
  const qLimit = 0.5 * rho * profile.parachuteMaxSpeedMs * profile.parachuteMaxSpeedMs;
  const qBarMax = qLimit * 1.3;
  const heatQ = qLimit * HEAT_Q_FRACTION;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, HEADER_H, vw, Math.max(0, vh - HEADER_H));
  ctx.clip();

  if (scale > 0) {
    const gridStep = [10, 20, 25, 50].find((m) => m * scale >= 56) ?? 50;
    ctx.strokeStyle = BLUE;
    ctx.globalAlpha = 0.055;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const gridAltMax = Math.floor(visibleM / gridStep) * gridStep;
    for (let alt = gridStep; alt <= gridAltMax; alt += gridStep) {
      const y = toScreenY(alt);
      ctx.moveTo(0, y);
      ctx.lineTo(vw, y);
    }
    const gridX0 =
      Math.ceil((camX - vw / scale / 2) / gridStep) * gridStep;
    for (let x = gridX0; x <= camX + vw / scale / 2; x += gridStep) {
      const sx = toScreenX(x);
      ctx.moveTo(sx, HEADER_H);
      ctx.lineTo(sx, groundY);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawHorizon(ctx, profile.id, camX, scale, vw, groundY);

  ctx.strokeStyle = BLUE;
  ctx.fillStyle = BLUE;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.font = "9px monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  const atmoMarks: Array<[string, number]> = [
    ["ALTA ATM", Math.max(20, visibleM * 0.85)],
    ["DENSIDAD MAX", 12],
  ];
  ctx.beginPath();
  for (const [, alt] of atmoMarks) {
    const y = toScreenY(alt);
    ctx.moveTo(vw - 32, y);
    ctx.lineTo(vw - 14, y);
  }
  ctx.stroke();
  for (const [label, alt] of atmoMarks) {
    ctx.fillText(label, vw - 34, toScreenY(alt));
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  ctx.strokeStyle = BLUE;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const guideMax = Math.floor(visibleM / 50) * 50;
  for (let alt = 50; alt <= guideMax; alt += 50) {
    const y = toScreenY(alt);
    ctx.moveTo(rulerX, y);
    ctx.lineTo(vw, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  drawAirFlow(ctx, rel.vx, rel.vy, relSpeed, scale, s.status === "flying", vw, groundY);

  if (s.status === "flying") {
    const predicted = predictTrajectory(s, profile);
    if (predicted.length > 1) {
      ctx.strokeStyle = BLUE;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      let started = false;
      for (const p of predicted) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        const sx = toScreenX(p.x);
        const sy = toScreenY(p.y);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      if (started) ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      const last = predicted[predicted.length - 1];
      if (Number.isFinite(last.x)) {
        const inkX = toScreenX(last.x);
        const inZone =
          last.x >= LAND_ZONE_MIN_X_M && last.x <= LAND_ZONE_MAX_X_M;
        ctx.strokeStyle = inZone ? BLUE : RED;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(inkX - 5, groundY - 5);
        ctx.lineTo(inkX + 5, groundY + 5);
        ctx.moveTo(inkX + 5, groundY - 5);
        ctx.lineTo(inkX - 5, groundY + 5);
        ctx.stroke();
      }
    }
  }

  const ghostTrails =
    sealed && sealedInPast ? pastTrails.slice(0, -1) : pastTrails;
  if (ghostTrails.length > 0) {
    ctx.strokeStyle = BLUE;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 1;
    for (const ghost of ghostTrails) {
      if (ghost.length < 2) continue;
      ctx.beginPath();
      let started = false;
      for (const p of ghost) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        const sx = toScreenX(p.x);
        const sy = toScreenY(p.y);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      if (started) ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  if (trail.length > 1) {
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    for (const p of trail) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const sx = toScreenX(p.x);
      const sy = toScreenY(p.y);
      if (!started) {
        ctx.moveTo(sx, sy);
        started = true;
      } else {
        ctx.lineTo(sx, sy);
      }
    }
    if (started) ctx.lineTo(cx, cy);
    ctx.stroke();
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(vw, groundY);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  const hatchEveryM =
    [1, 2, 5, 10].find((m) => m * scale >= 14) ?? 10;
  const x0 = Math.floor((camX - vw / scale / 2) / hatchEveryM) * hatchEveryM;
  for (let x = x0; x < camX + vw / scale / 2; x += hatchEveryM) {
    const sx = toScreenX(x);
    ctx.moveTo(sx, groundY);
    ctx.lineTo(sx - 8, groundY + 11);
  }
  ctx.stroke();

  if (s.engineOn && fuel > 0 && safeY < 45) {
    const nowMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const intensity = clamp(1 - safeY / 45, 0, 1);
    const flicker = 0.85 + 0.15 * Math.sin(nowMs * 0.045);
    const reach = (26 + 30 * intensity) * flicker;
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 1;
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ctx.globalAlpha = 0.34 - i * 0.08;
        const endX = cx + dir * reach * (0.65 + i * 0.22);
        const endY = groundY - 2 - i * 4 - intensity * 3;
        ctx.beginPath();
        ctx.moveTo(cx, groundY - 1);
        ctx.quadraticCurveTo(
          cx + dir * reach * 0.5,
          groundY - 3 - i * 3,
          endX,
          endY,
        );
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  const beaconH = 30 + 12 * zoomT;
  const zoneLeftX = toScreenX(LAND_ZONE_MIN_X_M);
  const zoneRightX = toScreenX(LAND_ZONE_MAX_X_M);
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const bx of [zoneLeftX, zoneRightX]) {
    ctx.moveTo(bx, groundY);
    ctx.lineTo(bx, groundY - beaconH);
    ctx.moveTo(bx - 4, groundY - beaconH);
    ctx.lineTo(bx + 4, groundY - beaconH);
  }
  ctx.stroke();
  ctx.fillStyle = BLUE;
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("ZONA TOMA", (zoneLeftX + zoneRightX) / 2, groundY - 8);

  const noseTipY = -36;
  const noseTip = {
    x: cx - noseTipY * Math.sin(angle),
    y: cy + noseTipY * Math.cos(angle),
  };
  const chuteNow =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  if (s.chute && !chuteWasOpen) chuteOpenedAtMs = chuteNow;
  chuteWasOpen = s.chute;
  if (s.chute) {

    const inflRaw =
      chuteOpenedAtMs > 0
        ? clamp((chuteNow - chuteOpenedAtMs) / 450, 0, 1)
        : 1;
    const infl = 1 - (1 - inflRaw) * (1 - inflRaw) * (1 - inflRaw);
    const canopyR = 36 * (0.3 + 0.7 * infl);
    const canopyY = cy - 92 + (1 - infl) * 10;
    const vxClamped = clamp(Number.isFinite(s.vx) ? s.vx : 0, -15, 15);
    const swayX =
      -vxClamped * 1.1 +
      Math.sin(chuteNow * 0.0035) * Math.min(3, Math.abs(vxClamped) * 0.15);
    const canopyCx = cx + swayX;
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(canopyCx, canopyY, canopyR, Math.PI, 0);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(canopyCx - canopyR, canopyY);
    ctx.lineTo(noseTip.x, noseTip.y);
    ctx.moveTo(canopyCx - canopyR * 0.33, canopyY - canopyR * 0.92);
    ctx.lineTo(noseTip.x, noseTip.y);
    ctx.moveTo(canopyCx + canopyR * 0.33, canopyY - canopyR * 0.92);
    ctx.lineTo(noseTip.x, noseTip.y);
    ctx.moveTo(canopyCx + canopyR, canopyY);
    ctx.lineTo(noseTip.x, noseTip.y);
    ctx.stroke();
  } else if (s.chuteBroken) {
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 52);
    ctx.lineTo(cx + 10, cy - 36);
    ctx.moveTo(cx + 10, cy - 52);
    ctx.lineTo(cx - 10, cy - 36);
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = PAPER;
  ctx.strokeStyle = INK;

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-10, -9);
  ctx.quadraticCurveTo(-16.5, -3, -19.5, 2.5);
  ctx.lineTo(-10.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(10, -9);
  ctx.quadraticCurveTo(16.5, -3, 19.5, 2.5);
  ctx.lineTo(10.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, noseTipY);
  ctx.quadraticCurveTo(8.5, -27, 10.5, -16);
  ctx.quadraticCurveTo(11, -8, 11, 0);
  ctx.lineTo(-11, 0);
  ctx.quadraticCurveTo(-11, -8, -10.5, -16);
  ctx.quadraticCurveTo(-8.5, -27, 0, noseTipY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-10.5, -16);
  ctx.quadraticCurveTo(0, -12, 10.5, -16);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-11, -2.5);
  ctx.lineTo(11, -2.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -7, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, -7, 2.8, 0, Math.PI * 2);
  ctx.stroke();

  const legRaw = clamp((80 - safeY) / 30, 0, 1);
  const legT = legRaw * legRaw * (3 - 2 * legRaw);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  for (const sign of [-1, 1]) {
    const hx = sign * 10;
    const hy = -3;
    const fx = sign * (11 + 7 * legT);
    const fy = -15 + 22 * legT;
    const kx = (hx + fx) / 2 + sign * (2 + 3 * legT);
    const ky = (hy + fy) / 2;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(kx, ky);
    ctx.lineTo(fx, fy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx - 3, fy);
    ctx.lineTo(fx + 3, fy);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(hx, hy, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = PAPER;

  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(5, 0);
  ctx.lineTo(8, 6);
  ctx.lineTo(-8, 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (s.engineOn && fuel > 0) {

    const nowMs =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const flameLen =
      16 + Math.sin(nowMs * 0.08) * 1.8 + Math.sin(nowMs * 0.021 + 1.3) * 1.2;
    const flameTipX = Math.sin(nowMs * 0.06) * 0.8;
    ctx.fillStyle = RED;
    ctx.beginPath();
    ctx.moveTo(-6, 6);
    ctx.quadraticCurveTo(-4, 6 + flameLen * 0.55, flameTipX, 6 + flameLen);
    ctx.quadraticCurveTo(4, 6 + flameLen * 0.55, 6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.moveTo(-3, 6);
    ctx.quadraticCurveTo(-2, 6 + flameLen * 0.3, flameTipX, 6 + flameLen * 0.55);
    ctx.quadraticCurveTo(2, 6 + flameLen * 0.3, 3, 6);
    ctx.closePath();
    ctx.fill();
  }
  if (s.status === "flying" && Number.isFinite(s.vy) && s.vy < 0) {
    const qRel = 0.5 * rho * relSpeed * relSpeed;
    if (Number.isFinite(qRel) && qRel >= heatQ) {
      ctx.strokeStyle = RED;
      ctx.globalAlpha = clamp(
        0.35 + (qRel - heatQ) / Math.max(1e-9, qLimit - heatQ),
        0.35,
        1,
      );
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, -26, 31, 0.955, Math.PI - 0.955);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  if (s.status === "flying") {
    if (Number.isFinite(relSpeed) && relSpeed > 1) {
      const len = Math.min(44, Math.max(10, relSpeed * scale * 0.7));
      const dx = rel.vx / relSpeed;
      const dy = -rel.vy / relSpeed;
      const tipX = cx + dx * len;
      const tipY = cy + dy * len;
      const ang = Math.atan2(dy, dx);
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tipX, tipY);
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - 6 * Math.cos(ang - 2.6), tipY - 6 * Math.sin(ang - 2.6));
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - 6 * Math.cos(ang + 2.6), tipY - 6 * Math.sin(ang + 2.6));
      ctx.stroke();
    }
  }
  ctx.restore();

  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rulerX, PLOT_TOP);
  ctx.lineTo(rulerX, groundY);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.font = "11px monospace";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  const tickStep = [1, 2, 5, 10, 20, 50].find((m) => m * scale >= 14) ?? 50;
  const labelStep =
    [5, 10, 20, 50, 100].find((m) => m * scale >= 54) ?? 100;
  const altMaxTick = Math.floor(visibleM / tickStep) * tickStep;
  ctx.beginPath();
  for (let alt = 0; alt <= altMaxTick; alt += tickStep) {
    const y = toScreenY(alt);
    const major = alt % labelStep === 0;
    ctx.moveTo(rulerX, y);
    ctx.lineTo(rulerX + (major ? 16 : 8), y);
  }
  ctx.stroke();
  const altMaxLabel = Math.floor(visibleM / labelStep) * labelStep;
  for (let alt = 0; alt <= altMaxLabel; alt += labelStep) {
    ctx.fillText(String(alt), rulerX - 8, toScreenY(alt));
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  {
    const gx = rulerX + 38;
    const gy = PLOT_TOP + 20;
    const gr = 18;
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(gx, gy);
    ctx.rotate(-angle);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-gr, 0);
    ctx.lineTo(gr, 0);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = BLUE;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx - 9, gy);
    ctx.lineTo(gx - 3, gy);
    ctx.moveTo(gx + 3, gy);
    ctx.lineTo(gx + 9, gy);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = "9px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(
      `${Math.round((angle * 180) / Math.PI)}°`,
      gx,
      gy + gr + 10,
    );
  }

  const fmt = (v: number, digits = 1) =>
    (Number.isFinite(v) ? v : 0).toFixed(digits);
  const speed2 = s.vx * s.vx + s.vy * s.vy;
  const q = 0.5 * rho * speed2;
  const fields: Array<[string, string]> = [
    ["ALT", fmt(s.y)],
    ["VY", fmt(s.vy)],
    ["VX", fmt(s.vx)],
    ["Q", fmt(q, 0)],
    ["FUEL", fmt(fuel, 0)],
  ];
  const colW = vw / fields.length;
  const barY = 47;
  fields.forEach(([label, value], i) => {
    const x = i * colW + 14;
    ctx.fillStyle = BLUE;
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(label, x, 16);
    ctx.fillStyle = INK;
    ctx.font = "bold 17px monospace";
    ctx.fillText(value, x, 38);

    if (label === "VY" || label === "Q" || label === "FUEL") {
      const barW = Math.max(10, colW - 28);
      ctx.strokeStyle = INK;
      ctx.globalAlpha = 0.18;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, barY);
      ctx.lineTo(x + barW, barY);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (label === "Q") {
        const frac = qBarMax > 0 ? clamp(q / qBarMax, 0, 1) : 0;
        ctx.strokeStyle = q > qLimit ? RED : BLUE;
        ctx.beginPath();
        ctx.moveTo(x, barY);
        ctx.lineTo(x + barW * frac, barY);
        ctx.stroke();
        const tickX = x + barW * (qLimit / qBarMax);
        ctx.strokeStyle = RED;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tickX, barY - 2);
        ctx.lineTo(tickX, barY + 2);
        ctx.stroke();
      } else if (label === "VY") {

        const vyMin = -25;
        const pos = (v: number) =>
          x + barW * ((clamp(v, vyMin, 0) - vyMin) / -vyMin);
        const safeXPos = pos(-5);
        ctx.strokeStyle = RED;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, barY);
        ctx.lineTo(safeXPos, barY);
        ctx.stroke();
        if (s.vy > -5) {
          ctx.strokeStyle = BLUE;
          ctx.beginPath();
          ctx.moveTo(safeXPos, barY);
          ctx.lineTo(pos(s.vy), barY);
          ctx.stroke();
        }
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(pos(s.vy), barY - 3);
        ctx.lineTo(pos(s.vy), barY + 3);
        ctx.stroke();
      } else {
        const frac = clamp(fuel / 100, 0, 1);
        ctx.strokeStyle = BLUE;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, barY);
        ctx.lineTo(x + barW * frac, barY);
        ctx.stroke();
      }
    }
  });
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, HEADER_H);
  ctx.lineTo(vw, HEADER_H);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, HEADER_H + 4);
  ctx.lineTo(vw, HEADER_H + 4);
  ctx.stroke();

  {
    const boxW = vw < 420 ? 140 : 164;
    const boxX = vw - 14 - boxW;
    const boxY = PLOT_TOP + 3;
    ctx.fillStyle = PAPER;
    ctx.fillRect(boxX, boxY, boxW, 40);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(boxX, boxY, boxW, 40);
    ctx.stroke();
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = autopilotOn ? BLUE : INK;
    ctx.fillText(autopilotOn ? "GNC: AUTO [P]" : "GNC: MANUAL [P]", vw - 22, boxY + 11);
    ctx.fillStyle = BLUE;
    ctx.fillText(
      `PERFIL: ${String(profile.id).padStart(2, "0")} ${profile.name}`,
      vw - 22,
      boxY + 22,
    );
    ctx.globalAlpha = 0.6;
    ctx.font = "8px monospace";
    ctx.fillText("[1/2/3] PLANETA", vw - 22, boxY + 33);
    ctx.globalAlpha = 1;
  }

  ctx.strokeStyle = INK;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [mx, my] of [
    [7, 7],
    [vw - 7, 7],
    [7, vh - 7],
    [vw - 7, vh - 7],
  ] as Array<[number, number]>) {
    ctx.moveTo(mx - 6, my);
    ctx.lineTo(mx + 6, my);
    ctx.moveTo(mx, my - 6);
    ctx.lineTo(mx, my + 6);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;

  if (sealed) {
    if (!expandedChartOpen) drawTelemetryChart(ctx, s, vw);
    const outOfZone = s.x < LAND_ZONE_MIN_X_M || s.x > LAND_ZONE_MAX_X_M;
    const landed = s.status === "landed" && !outOfZone;
    const reason = outOfZone
      ? "FUERA DE ZONA"
      : !landed && Math.abs(finalVy) > LAND_MAX_VY_MS
        ? "EXCESO VY"
        : "";
    const col = landed ? BLUE : RED;
    const stampW = 158;
    const stampH = 36;
    const stampX = vw - stampW - 16;
    const stampY = groundY - stampH - 12 - (reason ? 18 : 0);
    const finals: Array<[string, string]> = [
      ["VY", fmt(finalVy)],
      ["Q", fmt(finalQ, 0)],
      ["FUEL", fmt(finalFuel, 0)],
    ];
    finals.forEach(([label, value], i) => {
      const y = stampY - 42 + i * 17;
      ctx.fillStyle = BLUE;
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "right";
      ctx.fillText(label, vw - 16 - 76, y);
      ctx.fillStyle = INK;
      ctx.font = "bold 15px monospace";
      ctx.fillText(value, vw - 16, y);
    });

    ctx.save();
    ctx.translate(stampX + stampW / 2, stampY + stampH / 2);
    ctx.rotate(-0.05);
    ctx.strokeStyle = col;
    const rectPath = (rw: number, rh: number) => {
      ctx.beginPath();
      ctx.moveTo(-rw / 2, -rh / 2);
      ctx.lineTo(rw / 2, -rh / 2);
      ctx.lineTo(rw / 2, rh / 2);
      ctx.lineTo(-rw / 2, rh / 2);
      ctx.closePath();
    };
    ctx.lineWidth = 2;
    rectPath(stampW, stampH);
    ctx.stroke();
    ctx.lineWidth = 1;
    rectPath(stampW - 8, stampH - 8);
    ctx.stroke();
    ctx.fillStyle = col;
    ctx.font = "bold 19px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(landed ? "TOMA" : "IMPACTO", 0, 1);
    ctx.restore();
    if (reason) {
      ctx.fillStyle = RED;
      ctx.font = "bold 10px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(reason, stampX + stampW / 2, stampY + stampH + 16);
    }

    if (expandedChartOpen) {
      drawExpandedChart(ctx, s, vw, vh, {
        vy: finalVy,
        q: finalQ,
        fuel: finalFuel,
      });
    }

    const btnH = 26;
    const btnY = groundY - btnH - 14;
    const btnW1 = 132;
    const btnW2 = 158;
    let btnX = rulerX + 26;
    const totalBtnW = btnW1 + 10 + btnW2;
    if (btnX + totalBtnW > vw - 8) btnX = Math.max(8, vw - totalBtnW - 8);
    restartBtnRect = { x: btnX, y: btnY, w: btnW1, h: btnH };
    chartBtnRect = { x: btnX + btnW1 + 10, y: btnY, w: btnW2, h: btnH };
    const drawButton = (r: ButtonRect, label: string) => {
      ctx.fillStyle = PAPER;
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 1);
    };
    drawButton(restartBtnRect, "REINICIAR [R]");
    drawButton(
      chartBtnRect,
      expandedChartOpen ? "CERRAR GRÁFICA" : "AMPLIAR GRÁFICA",
    );
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
}
