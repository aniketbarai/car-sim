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
2. **Buildings on the network blocks (done).** `web/game/city/lots.ts` packs each block with
   lots, dense and tall toward the centre, with courtyards and two malls. Checked by
   `network-check`: lots stay inside their block, none overlap, and no lot sits under a mall.
   Not yet used by the game, because the game still reads the grid.
3. **Traffic routing on the network.** Replace the grid route choice in `traffic.ts` with
   routes along the network graph. Keep the signals on junctions.
4. **Roads and surfaces.** Build road and pavement geometry from the network in `roads.ts`, and
   make `surfaceAt` read the network instead of the grid.
5. **Minimap and pedestrians.** Draw the network on the minimap; walk pedestrians along the
   network pavements.
6. **Life.** Shopfronts and signs on the ground floors, the police posts placed on the network
   junctions, and crowds at junctions.

## Status

- Phase 1: done (`network.ts`, checked).
- Phase 2: done as a generator (`lots.ts`, checked). Not yet in the game.
- Phases 3 to 6: not started in the game. Traffic routing (`traffic.ts`), roads and surfaces
  (`roads.ts`, `surfaceAt`), the minimap and pedestrians must all move to the network together,
  or the buildings and roads would not line up. That needs a visual check in a browser, which I
  cannot do here.

## Acceptance

- `npm run build` passes at every phase.
- The check scripts pass: `world-check`, `environment-check`, `collision-check`,
  `physics-check`, `network-check`.
- Each phase is its own commit, so it can be reverted alone.
