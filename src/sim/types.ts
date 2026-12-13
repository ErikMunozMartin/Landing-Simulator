export type SimStatus = "flying" | "landed" | "crashed";

export type PlanetProfileId = 1 | 2 | 3;

export interface PlanetProfile {
  id: PlanetProfileId;
  name: string;
  gravityMs2: number; // m/s^2
  rho0KgM3: number; // kg/m^3
  scaleHeightM: number; // m
  windAtGroundMs: number; // m/s
  windShearMsPerM: number; // (m/s)/m
  parachuteDragAreaM2: number; // m^2
  parachuteMaxSpeedMs: number; // m/s
  engineThrustN: number; // N
}

export interface TelemetryPoint {
  altitudeM: number; // m
  speedMs: number; // m/s
  qPa: number; // Pa
  engineOn: boolean;
  timeS: number; // s
}

export interface AttemptTelemetry {
  points: TelemetryPoint[];
  chuteDeployIndex: number;
  timeS: number; // s
}

export interface CapsuleState {
  x: number; // m
  y: number; // m
  vx: number; // m/s
  vy: number; // m/s
  angle: number; // rad
  chute: boolean;
  chuteBroken: boolean;
  engineOn: boolean;
  fuelMass: number; // kg
  status: SimStatus;
  profile: PlanetProfile;
  telemetry: AttemptTelemetry;
}

export interface Controls {
  chute: boolean;
  thrust: boolean;
  tilt: -1 | 0 | 1;
}
