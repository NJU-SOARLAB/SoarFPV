# Fixed-wing aerodynamics

SCOUT 1200, PRISM F3A, VECTOR 80, STRIX T85, CIRRUS 26 and the wing-borne phase of ZMO share a [force and moment model](../src/sim/wing-model.ts). The [flight adapter](../src/sim/wing-flight.ts) drives servos and applies those loads to the rigid body. In manual fixed-wing flight, centering the sticks centers the servos. Angular momentum, aerodynamic stability and coupling determine the subsequent motion. ZMO keeps its [rate controller and rotor handover](../src/sim/tiltrotor.ts).

These aircraft are simulation designs. Their derivative values, effective tail arms, stall response and actuator limits are engineering estimates. The public references below describe the underlying methods. No proprietary flight simulator data, airframe identification results or manufacturer wind-tunnel polars were used.

## Reproducing the measurements

Run the numerical flight tests from the project root. They need no renderer.

```sh
node --import tsx --test tests/wing-model.test.ts tests/turbojet.test.ts tests/flight.test.ts tests/rate-transition.test.ts tests/special.test.ts
```

The [wing tests](../tests/wing-model.test.ts) report individual runs. The following measurements use the stock frames at 120 Hz, still air, a flat surface and sea-level site elevation. Every column uses a separate launch with a full battery or fuel tank.

- **Run and liftoff** use quick arm from rest, full throttle, Assist, clean wing and the first step with unloaded wheels.
- **Level speed** uses the stock neutral throttle and Assist for 20 seconds from design speed at 120 m. The electric sailplane uses 59% power-command travel here. Its separate glide run below starts with a stopped motor.
- **Roll rate** is the body rate after 0.5 s of full manual aileron from design speed at 120 m.
- **Bank and slip** use 65% roll stick in Assist for five seconds from the same design speed.

| Frame      | Run (m) | Liftoff (m/s) | Level speed (m/s) | Roll rate (°/s) | Bank (°) | Slip (°) |
| ---------- | ------: | ------------: | ----------------: | --------------: | -------: | -------: |
| SCOUT 1200 |    6.33 |          9.45 |             14.06 |             131 |    36.89 |     0.84 |
| PRISM F3A  |    9.35 |         14.26 |             24.99 |             317 |    36.66 |     0.36 |
| VECTOR 80  |   17.57 |         17.42 |             37.33 |             214 |    36.53 |     0.13 |
| STRIX T85  |   23.76 |         21.33 |             47.69 |             200 |    40.37 |     0.15 |
| CIRRUS 26  |    5.19 |          7.99 |             15.29 |              78 |    31.70 |     1.42 |

At 23 m/s the T85 reaches about 3.02 g after 0.4 s of full manual elevator. By 0.6 s its incidence has reached about 23°, separated flow covers roughly 76% of the model's two-panel average, and the normal load falls to 1.95 g. The [turbine tests](../tests/turbojet.test.ts) check recovery after unloading, engine lag, gear drag and actual touchdown. The [ZMO tests](../tests/rate-transition.test.ts) exercise conversion and return to hover at sea level and 1,950 m under winds up to 10 m/s. With the nacelles fully forward, the stop command on the lift rotor remains active even after a stall.

### Power-off glide

For a clean parabolic polar, maximum lift-to-drag ratio occurs at `CL = sqrt(CD0 / k)` and equals `1 / (2 sqrt(CD0 k))`. On CIRRUS 26 these give roughly 7.51 m/s and 21.6 at sea level. Minimum sink is a different point on the glide polar, as discussed in the [FAA Glider Flying Handbook, chapter 5](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/glider_handbook/gfh_chapter_5.pdf). The analytical optimum omits the small trim drag and density change.

The run below starts at 160 m and 7.91 m/s on the trimmed descent path. The motor is disarmed and the propeller folded for all 60 s. Sink and glide ratio use the final velocity relative to the air mass. The rising-air runs also include a 5 m/s crosswind. Over one minute the uncorrected flight drifts 300 m sideways.

| Control | Air mass climb (m/s) | Airspeed (m/s) | Air-relative sink (m/s) | Glide ratio | Ground climb (m/s) |
| ------- | -------------------: | -------------: | ----------------------: | ----------: | -----------------: |
| Assist  |                    0 |           7.56 |                   0.350 |       21.61 |             −0.350 |
| Manual  |                    0 |           7.92 |                   0.368 |       21.53 |             −0.368 |
| Assist  |                  1.6 |           7.60 |                   0.352 |       21.58 |              1.248 |
| Manual  |                  1.6 |           7.97 |                   0.370 |       21.50 |              1.230 |

Releasing the elevator in a faster 9.5 m/s manual glide produces a damped phugoid. In this run successive speed minima were 6.66, 7.04 and 7.31 m/s. The pilot can still stall the wing. Assist adjusts the elevator toward a safe air-relative glide angle and speed, so rising air can carry the aircraft upward.

## Coordinates and calls

Use SI units, radians and radians per second. Aileron, elevator and rudder inputs are signed fractions of available travel. Flap and gear fractions range from zero to one. `rho` is air density in kg/m³ and `clearance` is height above the supporting surface in metres.

| Conventional positive motion | Simulation component | Reference length        |
| ---------------------------- | -------------------- | ----------------------- |
| Right roll, p                | −omega.z             | span b                  |
| Nose-up pitch, q             | +omega.x             | reference chord c = S/b |
| Nose-right yaw, r            | −omega.y             | span b                  |

- `wingPolar(frame, alpha, flap, clearance)` evaluates the steady neutral wing with its landing gear drag excluded. It reports `cl`, `cd` and `separation`.
- `wingDerivatives(frame)` returns the local clean, zero-incidence derivatives, induced-drag factor, effective arm and chord. Positive control commands mean right roll, nose up and nose right.
- `wingForces(frame, condition)` evaluates a specified operating point. Only `speed` and `alpha` are required. Supply `beta`, `p`, `q`, `r`, `alphaDot`, `betaDot` or actual servo positions to study perturbations. Pass the previous result as `previous` with a positive `dt` to carry the separated-flow and wake histories forward. A specified `separation` prescribes both panels for a steady diagnostic. No function mutates the supplied airframe, condition or history.
- `wingTrim(frame, speed, options)` solves the attached branch for `lift + thrust sin(alpha) = mass g load` and zero pitch moment. It returns the required `alpha` and `elevator`, aerodynamic loads and `glide` as L/D. Check `valid` before using a result. The solve prescribes speed and normal load. Holding speed also requires a longitudinal thrust or descent-angle balance.

`forceX`, `forceY` and `forceZ` are aerodynamic forces along body right, up and aft. The engine contributes −thrust along body Z separately. The solver's `thrust` input supplies local slipstream pressure. Lift is perpendicular to the air-relative velocity in the longitudinal plane. Drag is the negative force projection onto the total air-relative velocity. Side force is along body X. The corresponding coefficient names are `cl`, `cd` and `cy`. For nonzero slip, use the three body-force outputs directly to avoid counting side force twice.

The conventional moments in N·m are `rollMoment`, `pitchMoment` and `yawMoment`. The coefficients are `clRoll`, `cm` and `cn`. Divide moments by dynamic pressure times area and the table's reference length. The zero-rate initial roll, pitch and yaw accelerations divide by `inertia[2]`, `inertia[0]` and `inertia[1]` respectively. In flight the integrator also includes the principal-axis gyroscopic terms.

## Derivatives and coupling

The model follows the local force and moment expansion in [MIT 16.333, lecture 4](https://ocw.mit.edu/courses/16-333-aircraft-stability-and-control-fall-2004/c6eee980ed173de9dde7f4ee453354ee_lecture_4.pdf) and the [non-dimensional rates convention](https://www.aircraftflightmechanics.com/StaticStability/Nondimensionalrates.html). The [published Aerosonde example, table 1](https://www.mdpi.com/2226-4310/12/3/261) provides a comparison for derivative signs and scales. Its actuator and axis conventions differ from the normalized commands here.

Angles use derivatives per radian. Rate derivatives multiply `pb/(2V)`, `qc/(2V)`, `rb/(2V)`, `alphaDot c/(2V)` and `betaDot b/(2V)`. Only these denominators and convective time scales use a 1.5 m/s speed floor. The aerodynamic pressure always uses real speed. Control derivatives refer to a unit signed command at the servo, before any speed-dependent linkage limit.

| Frame    |   Cmα |  CLq |   Cmq |   Cmα̇ |    Clp |   Clr |    Cnp |    Cnr |  Clda |  Cmde |  Cndr |
| -------- | ----: | ---: | ----: | ----: | -----: | ----: | -----: | -----: | ----: | ----: | ----: |
| SCOUT    | −0.92 | 6.10 | −10.6 | −6.16 | −0.610 | 0.117 | −0.031 | −0.205 | 0.079 | 0.405 | 0.082 |
| PRISM    | −0.42 | 2.86 |  −7.2 | −3.82 | −0.613 | 0.071 | −0.015 | −0.233 | 0.135 | 0.545 | 0.115 |
| VECTOR   | −0.68 | 4.01 |  −9.6 | −5.66 | −0.527 | 0.089 | −0.029 | −0.194 | 0.036 | 0.385 | 0.066 |
| STRIX    | −0.72 | 4.55 | −12.0 | −6.00 | −0.538 | 0.068 | −0.021 | −0.230 | 0.035 | 0.360 | 0.050 |
| CIRRUS   | −0.93 | 4.49 | −14.2 | −3.41 | −0.674 | 0.142 | −0.041 | −0.153 | 0.133 | 0.341 | 0.061 |
| ZMO wing | −0.27 | 2.50 |  −5.6 | −2.11 | −0.610 | 0.170 | −0.018 | −0.116 | 0.133 | 0.340 | 0.076 |

The left and right semi-spans act at ±b/4. Their local velocities include body rotation and the gradient between two wind samples at ±0.35b. `windDelta` is right wind minus left wind, in body coordinates. The centre wind is already removed from the vehicle velocity. A vertical gradient changes local incidence, a fore-aft gradient changes local dynamic pressure, and a lateral gradient projects onto the dihedral panels.

Each panel has its own lift, drag and angle to the flow. Aileron deflection changes local lift and separation. The resulting unequal drag produces adverse yaw. The strip contributions to the clean roll and yaw derivatives are subtracted from the remaining body and fin terms so each derivative enters once. The tests perturb 27 input and output pairs at two speeds for every frame. At finite incidence, dynamic pressure, control authority and separation can change these local slopes.

## Wake, stall and drag

- The tail sees the wing wake after a lag of approximately one tail-arm transit. The downwash gradient follows the [far-wake estimate](https://aircraftflightmechanics.com/Linearisation/StaticStability/LSS.html) using the configured finite-wing lift slope. The wake defect supplies the angle-rate correction in time integration. An explicit angle-rate input uses its small-perturbation derivative instead.
- Both panels carry their own separation state. A bounded rate shift delays the onset in a rapid pull. Approach to separation uses 2.7 chord transits, reattachment uses 6.4, and deep stall enforces a separated-flow floor. This follows the first-order state and rate-shift idea in [Ayancik and Mulleners, JFM 942](https://doi.org/10.1017/jfm.2022.381). The time constants and flat-plate blend are simulator estimates.
- The clean induced term uses `k = 1/(π e AR)` from [NASA Glenn](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/induced-drag-coefficient/), with an explicit flight-fit value for ZMO. Near the ground the [Virginia Tech takeoff and landing approximation](https://archive.aoe.vt.edu/lutze/AOE3104/takeoff%26landing.pdf#page=7) multiplies k by `(16 h/b)² / (1 + (16 h/b)²)`. Extended retracts, flap travel, deflected controls and separated flow add drag.
- Tail pressure increases behind powered tractors. For a power-off comparison, pass `idleDrag(frame, false, 0)` as `extraDrag`. The folded glider propeller avoids the ordinary tractor's stopped-prop drag. Propeller reaction torque, gear reaction and engine thrust are applied outside the aerodynamic balance. Disarming the motor leaves the servos available.

The model covers subsonic RC flight with a rigid airframe, two lifting panels and estimated tail and fin derivatives. It does not resolve individual vortices, Reynolds-dependent airfoil transitions, structural flex, flutter or detailed propeller blade loads. High-rate spins, reverse flow and deep stall are qualitative. These measurements characterize this simulation and cannot establish real aircraft operating limits.
