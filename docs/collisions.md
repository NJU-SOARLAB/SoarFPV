# Scenery collisions

Local flight and the multiplayer arena build the same obstacle grid from the seeded site layout. For each aircraft contact test the grid checks the full segment between simulation steps at the supplied radius in metres. A shot uses the same test with radius zero. Terrain, water, course gates, bridge stays and airspace boundaries retain their own checks.

The grid only selects candidates. A sphere grazing a box must reach its actual face, edge or corner. The solver minimizes squared distance along the segment, including when both endpoints clear a thin panel. It also handles tapered and polygonal columns, bracing and oriented model parts. Model bounds scale along each local axis while the aircraft radius stays in world units.

## Airframe shape

[AircraftHull](../src/world/aircraft-hull.ts) uses an enclosing radius for the first query. A possible intersection triggers sweeps from each contact point's old pose to its new pose, including a small angular margin for rotation. The fuselage, wing panels, landing gear, tail, motors and propeller disks follow separate stations. Wing stations use the same [planform](../src/sim/planform.ts) as the renderer. Gear moves with its servo fraction, nacelle probes follow the tilt angle, and the sailplane drops the disk contact at low RPM as its prop folds.

These are overlapping rounded probes. A thin wing edge, skids, folded blade tips and small fittings can differ from the visible mesh. Rotor disks represent the area swept by the blades. Ground contact uses the separate wheel and landing model. Weapon visibility uses a zero-radius line. [Pose tests](../tests/aircraft-hull.test.ts) cover a banking sailplane under a lintel, a thin post, extended gear and the folded prop.

## What occupies space

- Trees have a tapered stem and a separate crown. The five scanned species share root anchors with the distant trees, so switching detail levels leaves the flight path unchanged. Dense foliage occupies a tapered envelope. Individual leaves and gaps between twigs are too small to resolve.
- Towers, buildings, vehicles, rocks and ships use volumes baked from their meshes. Placement follows the rendered pivot, yaw and scale. Hangar bays and gaps beneath cranes can be flown through. Roofs, awnings, supports and other substantial procedural parts have separate shapes.
- Wind turbines reserve the swept volume of the blades at the hub, including the forward offset from the tapered mast. A gap between moving blades counts as occupied because each renderer advances its own blade animation. Changing view, frame rate or graphics quality cannot change a hit.

## Updating a model

Run `node tools/bake-collisions.mjs` after replacing collision meshes. The CPU baker decodes the Meshopt geometry, clips triangles into a model-specific grid, flood-fills exterior air and merges occupied cells into boxes. Each box uses six outward-rounded 12-bit coordinates. The game builds one shared bounding volume hierarchy per model on demand. Curved or sloping faces can have small steps, and openings narrower than a cell can close. Fine decorative trim may have no separate collision shape.

Keep the transforms in `src/world/object-colliders.ts` in sync with the renderer when changing object placement. Verify the generated data and compare flight paths with the source triangles from the project root.

```sh
node tools/bake-collisions.mjs --check
node --import tsx --test tests/collisions.test.ts tests/collision-models.test.ts tests/island-berths.test.ts tests/site.test.ts
```
