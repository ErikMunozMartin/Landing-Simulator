import {
  CAPSULE_DRAG_AREA_M2,
  CAPSULE_MASS_KG,
  LAND_MAX_VX_MS,
  LAND_MAX_VY_MS,
  MAX_TILT_RAD,
  TILT_DRAG_COEFF,
} from "./constants";
import { densityAtAltitude, windAtAltitude } from "./physics";
import type { CapsuleState, PlanetProfile } from "./types";

export interface InputState {
  pitchRad: number; // rad
  deployChute: boolean;
  throttle: number; // 0..1
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

export function computeAutopilotInput(
  s: CapsuleState,
  params: PlanetProfile,
): InputState {
  const zero: InputState = { pitchRad: 0, deployChute: false, throttle: 0 };
  if (
    s.status !== "flying" ||
    !Number.isFinite(s.x) ||
    !Number.isFinite(s.y) ||
    !Number.isFinite(s.vx) ||
    !Number.isFinite(s.vy) ||
    !Number.isFinite(s.angle)
  ) {
    return zero;
  }
  const p = params ?? s.profile;
  const rho = densityAtAltitude(s.y, p);
  const relVx = s.vx - windAtAltitude(s.y, p);
  const relVy = s.vy;
  const relSpeed = Math.hypot(relVx, relVy);
  const groundSpeed = Math.hypot(s.vx, s.vy);
  const q = 0.5 * rho * groundSpeed * groundSpeed; // Pa
  const qMaxChute = 0.5 * rho * p.parachuteMaxSpeedMs * p.parachuteMaxSpeedMs; // Pa

  const deployChute =
    !s.chute &&
    !s.chuteBroken &&
    s.y > 12 &&
    q <= 0.75 * qMaxChute &&
    groundSpeed <= 0.9 * p.parachuteMaxSpeedMs;

  const desVx = clamp(-s.x * 0.1, -2.2, 2.2); // m/s
  const vxErr = desVx - s.vx;
  const pitchLimit = clamp(0.12 + 0.65 * (s.y / 60), 0.12, 0.8); // rad
  let pitchRad = clamp(
    vxErr * 0.3,
    -Math.min(pitchLimit, MAX_TILT_RAD),
    Math.min(pitchLimit, MAX_TILT_RAD),
  );
  pitchRad *= clamp(s.y / 12, 0.15, 1);

  const dragArea =
    CAPSULE_DRAG_AREA_M2 * (1 + TILT_DRAG_COEFF * Math.sin(s.angle) ** 2) +
    (s.chute ? p.parachuteDragAreaM2 : 0);
  const dragMag = 0.5 * rho * relSpeed * relSpeed * dragArea;
  const dragAy =
    relSpeed > 0 ? (-relVy / relSpeed) * (dragMag / CAPSULE_MASS_KG) : 0;
  // a_brake = T*cos(angle)/m - g + dragY/m ; d = (vy^2 - vt^2) / (2*a_brake)
  const aBrake =
    (p.engineThrustN * Math.cos(s.angle)) / CAPSULE_MASS_KG -
    p.gravityMs2 +
    dragAy;
  const vt = LAND_MAX_VY_MS * 0.7; // m/s
  let throttle = 0;
  if (s.vy < -vt && aBrake > 0.5) {
    const dBrake = (s.vy * s.vy - vt * vt) / (2 * aBrake); // m
    if (s.y <= dBrake * 2.2 + 3) throttle = 1;
  }
  if (Math.abs(vxErr) > 2.2 && s.vy < -1) throttle = 1;
  if (
    s.y < 15 &&
    (s.vy < -LAND_MAX_VY_MS * 0.9 || Math.abs(s.vx) > LAND_MAX_VX_MS * 0.9)
  ) {
    throttle = 1;
  }

  return { pitchRad, deployChute, throttle };
}
