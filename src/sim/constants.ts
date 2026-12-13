import type { PlanetProfile } from "./types";

export const CAPSULE_MASS_KG = 300; // kg
export const INITIAL_FUEL_MASS_KG = 120; // kg
export const ENGINE_ISP_S = 220; // s
export const G0_MS2 = 9.80665; // m/s^2
export const CAPSULE_DRAG_AREA_M2 = 4; // m^2
export const CAPSULE_LIFT_AREA_M2 = 4; // m^2
export const LIFT_COEFF_PER_RAD = 0.85;
export const TILT_DRAG_COEFF = 1.2;
export const TILT_RATE_RAD_S = 1.2; // rad/s
export const MAX_TILT_RAD = 0.9; // rad
export const START_ALTITUDE_M = 180; // m
export const START_VX_MS = 8; // m/s
export const START_VY_MS = -20; // m/s
export const LAND_MAX_VY_MS = 5; // m/s
export const LAND_MAX_VX_MS = 3; // m/s
export const LAND_MAX_ANGLE_RAD = 0.2; // rad
export const LAND_ZONE_MIN_X_M = -40; // m
export const LAND_ZONE_MAX_X_M = 40; // m

export const EARTH_PROFILE: PlanetProfile = {
  id: 1,
  name: "TIERRA",
  gravityMs2: 9.81, // m/s^2
  rho0KgM3: 1.225, // kg/m^3
  scaleHeightM: 8500, // m
  windAtGroundMs: 1.0, // m/s
  windShearMsPerM: 0.02, // (m/s)/m
  parachuteDragAreaM2: 42, // m^2
  parachuteMaxSpeedMs: 28, // m/s
  engineThrustN: 9000, // N
};

export const MARS_PROFILE: PlanetProfile = {
  id: 2,
  name: "MARTE",
  gravityMs2: 3.71, // m/s^2
  rho0KgM3: 0.02, // kg/m^3
  scaleHeightM: 11100, // m
  windAtGroundMs: 0.4, // m/s
  windShearMsPerM: 0.006, // (m/s)/m
  parachuteDragAreaM2: 300, // m^2
  parachuteMaxSpeedMs: 40, // m/s
  engineThrustN: 4200, // N
};

export const TITAN_PROFILE: PlanetProfile = {
  id: 3,
  name: "TITÁN",
  gravityMs2: 1.35, // m/s^2
  rho0KgM3: 5.3, // kg/m^3
  scaleHeightM: 21000, // m
  windAtGroundMs: 1.8, // m/s
  windShearMsPerM: 0.004, // (m/s)/m
  parachuteDragAreaM2: 6, // m^2
  parachuteMaxSpeedMs: 18, // m/s
  engineThrustN: 1600, // N
};

export const PLANET_PROFILES: PlanetProfile[] = [
  EARTH_PROFILE,
  MARS_PROFILE,
  TITAN_PROFILE,
];

export const DEFAULT_PROFILE: PlanetProfile = EARTH_PROFILE;

export const GRAVITY_MS2 = EARTH_PROFILE.gravityMs2;
export const AIR_DENSITY_KG_M3 = EARTH_PROFILE.rho0KgM3;
export const PARACHUTE_DRAG_AREA_M2 = EARTH_PROFILE.parachuteDragAreaM2;
export const PARACHUTE_MAX_SPEED_MS = EARTH_PROFILE.parachuteMaxSpeedMs;
export const ENGINE_THRUST_N = EARTH_PROFILE.engineThrustN;
export const WIND_AT_GROUND_MS = EARTH_PROFILE.windAtGroundMs;
export const WIND_SHEAR_MS_PER_M = EARTH_PROFILE.windShearMsPerM;
