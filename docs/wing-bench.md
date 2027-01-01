# Fixed-wing bench

In **Dynamics Lab**, choose a fixed-wing aircraft and open **Aerodynamics**. The three views share the selected airframe tune, true airspeed, elevation and flap setting. Test conditions remain local to the session. ZMO uses the wing in forward flight.

![CIRRUS 26 pitch-rate sweep in the flight simulator](images/wing-damping.png)

## Measure pitch damping

1. Select Cirrus, **Derivatives** and **Pitch damping**. Set 12 m/s at sea level and leave the controls neutral.
2. Put the cursor at +36°/s. A negative pitch moment opposes the nose-up rotation. Move the cursor through zero to see the moment reverse. Select the acceleration reading to plot the initial angular acceleration change in cyan.
3. Set pitch damping to −12. Compare the new moment and lift against the dashed stock traces. The tail model also changes the lift and downwash terms. The single-field reset arrow restores the factory value.
4. Choose **Save & fly** to take the tune into a solo flight. For a simulated time response, use **Controls → Pulse response**. The derivative sweep holds the rest of the state fixed at every point.

The picker lists 27 model derivatives. Six can be edited within ±25% of their signed nominal value. They are pitch, roll and yaw damping (Cm,q, Cl,p, Cn,r), dihedral effect (Cl,β), directional stability (Cn,β) and aileron yaw coupling (Cn,δa).

## Read the axes

Positive p, q and r roll right, pitch up and yaw right. The corresponding positive control commands are aileron, elevator and rudder. L and Y identify lift and body side force. Lowercase ℓ, m and n identify rolling, pitching and yawing moment coefficients.

| Swept input                     | Quantity used for the derivative        |
| ------------------------------- | --------------------------------------- |
| Angle of attack α, sideslip β   | Radians                                 |
| Pitch rate q, incidence rate α̇  | Rate in rad/s × mean chord / (2V)       |
| Roll p, yaw r, sideslip rate β̇  | Rate in rad/s × span / (2V)             |
| Elevator, aileron, rudder, flap | Normalized travel, with 100% equal to 1 |

V is true airspeed, floored at 1.5 m/s only in the rate normalization. The mean chord is area divided by span. The displayed dynamic pressure uses the actual speed.

The model values describe the clean reference condition. The local slope differentiates [the simulated loads](../src/sim/wing-model.ts) at the cursor. The calculation uses centered differences and one-sided differences at servo limits. Flaps, gear, stopped-engine drag and flow separation can shift the local values. Each Δ compares the sample with zero on the same input axis. Divide force changes by current mass and moment changes by principal-axis inertia for the corresponding instantaneous acceleration changes.

## Compare endurance and range

![Minimum sink and maximum glide ratio on the power-off glide polar](images/wing-glide.png)

**Lift & drag** scans angle of attack with neutral controls. **Trim & glide** solves the elevator and angle of attack for a straight, steady, power-off descent in still air, outside ground effect. The solver includes stopped-engine drag and, on the turbine, the selected fuel mass. With descent angle γ positive down, pitching moment must vanish and the forces satisfy L = W cos γ and D = W sin γ.

The chart samples true airspeed every 0.1 m/s. Minimum sink minimizes V sin γ. Best glide maximizes L/D. Select either marker to magnify the low-speed range. The focus button restores the full range. Amber gaps exclude points where lift, drag or elevator limits prevent a balanced solution. **Use trim for derivatives** carries the current trimmed angle and elevator into the pitch-rate test at the same speed.

All values are simulator estimates. These sweeps exclude gusts, ground effect, servo lag and wake history. See [Dynamics Lab](dynamics.md) for the other tests and how airframe settings are saved.
