# SIMULADOR ATERRIZAJE (EDL 2D)

2D simulation of the atmospheric entry, descent and landing phase of a capsule.
Each flight is recorded with continuous telemetry and an altitude-velocity diagram at the end of the attempt.

## Planetary profiles

Parameters defined in `src/sim/constants.ts`:

| Profile | Gravity g (m/s²) | Surface density ρ0 (kg/m³) | Scale height H (m) |
|---|---|---:|---:|
| 1 · EARTH | 9.81 | 1.225 | 8500 |
| 2 · MARS | 3.71 | 0.020 | 11100 |
| 3 · TITAN | 1.35 | 5.3 | 21000 |

Each profile also includes surface wind and linear shear, parachute drag area and maximum deployment speed, and engine thrust, adjusted per planet.

## Physical model

Exponential atmosphere and air-relative velocity:

```
ρ(y) = ρ0 · exp(-y/H)          v_rel = v - wind(y)
```

1. Dynamic pressure:

```
q = ½ · ρ · |v_rel|²                              [Pa]
```

2. Aerodynamic drag, opposite to `v_rel`:

```
D = ½ · ρ · |v_rel|² · CdA_eff                    [N]
F_D = -D · v_rel / |v_rel|
CdA_eff = CdA_capsule · (1 + 1.2 · sin²θ) + CdA_parachute
```

3. Engine mass flow:

```
ṁ = T / (Isp · g0)                                [kg/s]
Isp = 220 s,  g0 = 9.80665 m/s²
```

4. Force balance (gravity, drag, lift `L ⊥ v_rel` and thrust along the vehicle axis):

```
m · dv/dt = -m · g · ĵ + F_D + L + T
```

The capsule mass is 300 kg and the initial propellant is 120 kg. Thrust is cut when the propellant is exhausted.

### Automatic guidance (GNC)

The pure function `computeAutopilotInput(state, params)` returns `pitchRad`, `deployChute` and `throttle`:

- Horizontal: desired lateral velocity derived from the x error relative to the centre of the landing zone, with a pitch limit that decreases near the ground until tending to vertical.
- Parachute: deployment with `q ≤ 0.75 · qMaxChute`, speed ≤ 90% of the profile maximum and altitude > 12 m.
- Vertical: braking distance `d = (vy² − vt²) / (2 · a_brake)`, with `vt = 3.5 m/s`; the main engine fires upon entering that distance, plus lateral correction pulses during descent and a final trim below 15 m.

## Assumptions and simplifications

- Motion in a vertical plane (2D).
- Point mass: no moment of inertia or rotational dynamics; tilt is imposed at a constant angular rate.
- Exponential, isothermal atmosphere per profile: `ρ(y) = ρ0 · exp(-y/H)`.
- Constant gravity per planet, independent of altitude.
- Horizontal wind only, with linear shear in altitude.
- Constant aerodynamic coefficients, except for the drag increase with tilt and the deployed parachute area.
- Discrete time integration step by step with each frame interval.

## Controls

| Key | Action |
|---|---|
| Space | Deploy parachute |
| W / ↑ | Engine |
| A · D / ← · → | Tilt the capsule |
| 1 / 2 / 3 | Profile: Earth / Mars / Titan |
| P | Toggle autopilot (GNC) |
| R | Restart the attempt |

Pressing W, A, D or any arrow key while the autopilot is active returns control to manual. When the attempt ends, the bottom-left panel allows restarting with a click or opening the enlarged chart.

## Running and tests

```bash
npm install
npm run dev
npx vitest run
```

`npm run dev` starts the Vite development server and prints its address in the terminal. The tests in `src/sim/physics.test.ts` cover free fall without atmosphere, terminal velocity, parachute break due to excessive dynamic pressure, and propellant consumption.
