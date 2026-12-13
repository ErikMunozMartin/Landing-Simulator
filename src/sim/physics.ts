import {
  CAPSULE_DRAG_AREA_M2,
  CAPSULE_LIFT_AREA_M2,
  CAPSULE_MASS_KG,
  DEFAULT_PROFILE,
  ENGINE_ISP_S,
  G0_MS2,
  INITIAL_FUEL_MASS_KG,
  LAND_MAX_ANGLE_RAD,
  LAND_MAX_VX_MS,
  LAND_MAX_VY_MS,
  LAND_ZONE_MAX_X_M,
  LAND_ZONE_MIN_X_M,
  LIFT_COEFF_PER_RAD,
  MAX_TILT_RAD,
  START_ALTITUDE_M,
  START_VX_MS,
  START_VY_MS,
  TILT_DRAG_COEFF,
  TILT_RATE_RAD_S,
} from "./constants";
import type {
  AttemptTelemetry,
  CapsuleState,
  Controls,
  PlanetProfile,
} from "./types";

// rho(y) = rho0 * exp(-y/H)
export function densityAtAltitude(y: number, profile: PlanetProfile): number {
  const alt = Number.isFinite(y) ? Math.max(0, y) : 0;
  const rho0 =
    profile && Number.isFinite(profile.rho0KgM3) ? profile.rho0KgM3 : 0;
  const h =
    profile && Number.isFinite(profile.scaleHeightM) && profile.scaleHeightM > 0
      ? profile.scaleHeightM
      : DEFAULT_PROFILE.scaleHeightM;
  return rho0 * Math.exp(-alt / h);
}

export function windAtAltitude(y: number, profile: PlanetProfile): number {
  const alt = Number.isFinite(y) ? Math.max(0, y) : 0;
  const p = profile ?? DEFAULT_PROFILE;
  return p.windAtGroundMs + p.windShearMsPerM * alt;
}

// v_rel = v - wind(y)
export function relativeVelocity(s: CapsuleState): { vx: number; vy: number } {
  const p = s.profile ?? DEFAULT_PROFILE;
  return { vx: s.vx - windAtAltitude(s.y, p), vy: s.vy };
}

function ensureTelemetry(s: CapsuleState): AttemptTelemetry {
  if (!s.telemetry)
    s.telemetry = { points: [], chuteDeployIndex: -1, timeS: 0 };
  return s.telemetry;
}

function recordTelemetryPoint(s: CapsuleState): void {
  const profile = s.profile ?? DEFAULT_PROFILE;
  const speed = Math.hypot(s.vx, s.vy);
  const rho = densityAtAltitude(s.y, profile);
  const telemetry = ensureTelemetry(s);
  telemetry.points.push({
    altitudeM: s.y,
    speedMs: speed,
    qPa: 0.5 * rho * speed * speed,
    engineOn: s.engineOn,
    timeS: telemetry.timeS,
  });
}

export function createInitialState(
  profile: PlanetProfile = DEFAULT_PROFILE,
): CapsuleState {
  const speed = Math.hypot(START_VX_MS, START_VY_MS);
  const rho = densityAtAltitude(START_ALTITUDE_M, profile);
  return {
    x: 0,
    y: START_ALTITUDE_M,
    vx: START_VX_MS,
    vy: START_VY_MS,
    angle: 0,
    chute: false,
    chuteBroken: false,
    engineOn: false,
    fuelMass: INITIAL_FUEL_MASS_KG,
    status: "flying",
    profile,
    telemetry: {
      points: [
        {
          altitudeM: START_ALTITUDE_M,
          speedMs: speed,
          qPa: 0.5 * rho * speed * speed,
          engineOn: false,
          timeS: 0,
        },
      ],
      chuteDeployIndex: -1,
      timeS: 0,
    },
  };
}

export function step(s: CapsuleState, c: Controls, dt: number): void {
  if (s.status !== "flying" || dt <= 0) return;
  const profile = s.profile ?? DEFAULT_PROFILE;
  const rho = densityAtAltitude(s.y, profile);
  ensureTelemetry(s).timeS += dt;

  if (c.chute && !s.chute && !s.chuteBroken) {
    const speed = Math.hypot(s.vx, s.vy);
    if (speed > profile.parachuteMaxSpeedMs) s.chuteBroken = true;
    else {
      s.chute = true;

      const telemetry = ensureTelemetry(s);
      if (telemetry.chuteDeployIndex < 0) {
        telemetry.chuteDeployIndex =
          telemetry.points.length > 0 ? telemetry.points.length - 1 : 0;
      }
    }
  }

  const rel = relativeVelocity(s);
  const relSpeed = Math.hypot(rel.vx, rel.vy);
  const sinTilt = Math.sin(s.angle);

  const capsuleDragArea =
    CAPSULE_DRAG_AREA_M2 * (1 + TILT_DRAG_COEFF * sinTilt * sinTilt);
  const dragArea =
    capsuleDragArea + (s.chute ? profile.parachuteDragAreaM2 : 0);
  const drag = 0.5 * rho * relSpeed * relSpeed * dragArea;

  let fx = relSpeed > 0 ? (-rel.vx / relSpeed) * drag : 0;
  let fy =
    -CAPSULE_MASS_KG * profile.gravityMs2 +
    (relSpeed > 0 ? (-rel.vy / relSpeed) * drag : 0);

  // L ⊥ v_rel
  if (relSpeed > 0 && sinTilt !== 0) {
    const lift =
      0.5 *
      rho *
      relSpeed *
      relSpeed *
      CAPSULE_LIFT_AREA_M2 *
      LIFT_COEFF_PER_RAD *
      sinTilt;
    fx += (-rel.vy / relSpeed) * lift;
    fy += (rel.vx / relSpeed) * lift;
  }

  if (s.fuelMass === undefined || !Number.isFinite(s.fuelMass))
    s.fuelMass = INITIAL_FUEL_MASS_KG;
  s.engineOn = c.thrust && s.fuelMass > 0;
  if (s.engineOn) {
    s.fuelMass = Math.max(
      0,
      s.fuelMass - (profile.engineThrustN / (ENGINE_ISP_S * G0_MS2)) * dt,
    );
    fx += Math.sin(s.angle) * profile.engineThrustN;
    fy += Math.cos(s.angle) * profile.engineThrustN;
  }

  s.vx += (fx / CAPSULE_MASS_KG) * dt;
  s.vy += (fy / CAPSULE_MASS_KG) * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.angle = Math.max(-MAX_TILT_RAD, Math.min(MAX_TILT_RAD, s.angle + c.tilt * TILT_RATE_RAD_S * dt));

  if (s.y <= 0) {
    s.y = 0;
    const inZone = s.x >= LAND_ZONE_MIN_X_M && s.x <= LAND_ZONE_MAX_X_M;
    const ok =
      inZone &&
      Math.abs(s.vy) <= LAND_MAX_VY_MS &&
      Math.abs(s.vx) <= LAND_MAX_VX_MS &&
      Math.abs(s.angle) <= LAND_MAX_ANGLE_RAD;
    s.status = ok ? "landed" : "crashed";

    recordTelemetryPoint(s);
    s.vx = 0;
    s.vy = 0;
    s.engineOn = false;
  } else {
    recordTelemetryPoint(s);
  }
}

export function predictTrajectory(
  state: CapsuleState,
  params: PlanetProfile = state.profile ?? DEFAULT_PROFILE,
): Array<{ x: number; y: number }> {
  if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) return [];
  const profile = params ?? state.profile ?? DEFAULT_PROFILE;
  if (state.status !== "flying") return [{ x: state.x, y: state.y }];

  const sim: CapsuleState = {
    ...state,
    profile,
    engineOn: false,
    status: "flying",

    telemetry: {
      points: state.telemetry ? [...state.telemetry.points] : [],
      chuteDeployIndex: state.telemetry?.chuteDeployIndex ?? -1,
      timeS: state.telemetry?.timeS ?? 0,
    },
  };
  const points: Array<{ x: number; y: number }> = [
    { x: sim.x, y: sim.y },
  ];
  const dt = 0.05;
  const maxSteps = 2400;
  for (let i = 1; i <= maxSteps; i++) {
    step(sim, { chute: sim.chute, thrust: false, tilt: 0 }, dt);
    if (i % 4 === 0 || sim.status !== "flying") {
      points.push({ x: sim.x, y: sim.y });
    }
    if (sim.status !== "flying") break;
  }
  return points;
}
