# City layout: Mumbai-style rebuild

Goal: replace the regular 100 m grid with a dense, Mumbai-like street network: narrow lanes,
a few wide arterials, irregular blocks packed with buildings, malls and shops, and traffic that
follows the network.

## Why it is phased

The current grid is used in 19 places across five files (`world.ts`, `traffic.ts`, `input.ts`,
`roads.ts`, `Minimap.tsx`). Traffic routes run along the grid, and collisions, the minimap and
pedestrian pavements all assume it. Replacing it in one step would break the game without a way
to check it visually.

## Phases

1. **Network generator (done in this change)** `web/game/city/network.ts`
   Pure functions, no rendering. Produces arterial roads, narrow lanes subdivided from the
   blocks, and the blocks themselves. Checked by `web/scripts/network-check.mts`: lane widths,
   block sizes, that every lane end lands on the network, and that the network is one connected
   piece.
2. **Buildings on the network blocks.** Fill each block with dense buildings and courtyards,
   using the existing facade styles, and mark mall blocks.
3. **Traffic routing on the network.** Replace the grid route choice in `traffic.ts` with
   routes along the network graph. Keep the signals on junctions.
4. **Roads and surfaces.** Build road and pavement geometry from the network in `roads.ts`, and
   make `surfaceAt` read the network instead of the grid.
5. **Minimap and pedestrians.** Draw the network on the minimap; walk pedestrians along the
   network pavements.
6. **Life.** Shopfronts and signs on the ground floors, the police posts placed on the network
   junctions, and crowds at junctions.

## Acceptance

- `npm run build` passes at every phase.
- The check scripts pass: `world-check`, `environment-check`, `collision-check`,
  `physics-check`, `network-check`.
- Each phase is its own commit, so it can be reverted alone.
