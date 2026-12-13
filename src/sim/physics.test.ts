import { describe, expect, it } from "vitest";
import {
  CAPSULE_DRAG_AREA_M2,
  CAPSULE_MASS_KG,
  EARTH_PROFILE,
  ENGINE_ISP_S,
  G0_MS2,
  INITIAL_FUEL_MASS_KG,
} from "./constants";
import { createInitialState, densityAtAltitude, step } from "./physics";
import type { CapsuleState, Controls, PlanetProfile } from "./types";

const noControl: Controls = { chute: false, thrust: false, tilt: 0 };

function run(
  s: CapsuleState,
  c: Controls,
  seconds: number,
  dt = 0.01,
): CapsuleState {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps && s.status === "flying"; i++) step(s, c, dt);
  return s;
}

describe("free fall without atmosphere", () => {
  it("vy = -g*t and y = y0 - 0.5*g*t^2 after 2 s", () => {
    const profile: PlanetProfile = { ...EARTH_PROFILE, rho0KgM3: 0 };
    const s = createInitialState(profile);
    s.x = 0;
    s.y = 500;
    s.vx = 0;
    s.vy = 0;
    run(s, noControl, 2, 0.001);
    expect(s.vy).toBeCloseTo(-profile.gravityMs2 * 2, 1);
    expect(s.y).toBeCloseTo(500 - 0.5 * profile.gravityMs2 * 4, 1);
  });
});

describe("terminal velocity with drag", () => {
  it("acceleration tends to zero when drag equals weight", () => {
    const profile: PlanetProfile = {
      ...EARTH_PROFILE,
      windAtGroundMs: 0,
      windShearMsPerM: 0,
    };
    const s = createInitialState(profile);
    s.x = 0;
    s.y = 3000;
    s.vx = 0;
    s.vy = 0;
    run(s, noControl, 60, 0.02);
    const vyBefore = s.vy;
    run(s, noControl, 0.02, 0.02);
    const accel = Math.abs((s.vy - vyBefore) / 0.02);
    const rho = densityAtAltitude(s.y, profile);
    const vt = Math.sqrt(
      (2 * CAPSULE_MASS_KG * profile.gravityMs2) /
        (rho * CAPSULE_DRAG_AREA_M2),
    );
    expect(accel).toBeLessThan(profile.gravityMs2 * 0.02);
    expect(Math.abs(s.vy)).toBeCloseTo(vt, 0);
  });
});

describe("parachute break", () => {
  it("sets chuteBroken and adds no braking force when q > maxQChute", () => {
    const profile = EARTH_PROFILE;
    const setup = (): CapsuleState => {
      const s = createInitialState(profile);
      s.x = 0;
      s.y = 500;
      s.vx = 0;
      s.vy = -40;
      s.angle = 0;
      return s;
    };
    const rho = densityAtAltitude(500, profile);
    const q = 0.5 * rho * 40 * 40;
    const maxQChute =
      0.5 * rho * profile.parachuteMaxSpeedMs * profile.parachuteMaxSpeedMs;
    expect(q).toBeGreaterThan(maxQChute);

    const broken = setup();
    const control = setup();
    step(broken, { chute: true, thrust: false, tilt: 0 }, 0.016);
    expect(broken.chuteBroken).toBe(true);
    expect(broken.chute).toBe(false);

    run(broken, { chute: true, thrust: false, tilt: 0 }, 1, 0.016);
    run(control, noControl, 1.016, 0.016);
    expect(broken.vy).toBeCloseTo(control.vy, 6);
    expect(broken.y).toBeCloseTo(control.y, 6);
  });
});

describe("propellant consumption", () => {
  it("decreases by thrust/(Isp*g0) per second while thrusting", () => {
    const s = createInitialState(EARTH_PROFILE);
    s.y = 1000;
    run(s, { chute: false, thrust: true, tilt: 0 }, 1, 0.01);
    const mdot =
      EARTH_PROFILE.engineThrustN / (ENGINE_ISP_S * G0_MS2);
    expect(s.fuelMass).toBeCloseTo(INITIAL_FUEL_MASS_KG - mdot, 6);
  });

  it("never drops below zero and stops thrusting when empty", () => {
    const profile: PlanetProfile = {
      ...EARTH_PROFILE,
      rho0KgM3: 0,
      windAtGroundMs: 0,
      windShearMsPerM: 0,
    };
    const s = createInitialState(profile);
    s.y = 1000;
    s.vx = 0;
    s.vy = 0;
    s.fuelMass = 0.001;
    step(s, { chute: false, thrust: true, tilt: 0 }, 1);
    expect(s.fuelMass).toBe(0);
    expect(s.engineOn).toBe(true);
    const vyAfterBurn = s.vy;
    step(s, { chute: false, thrust: true, tilt: 0 }, 1);
    expect(s.fuelMass).toBe(0);
    expect(s.engineOn).toBe(false);
    expect(s.vy).toBeCloseTo(vyAfterBurn - profile.gravityMs2, 6);
  });
});
