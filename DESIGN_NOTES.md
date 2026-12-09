# HiveMind Design Notes

## Open UX & Discoverability Items

### 1. Arcade / Mini-Games Discoverability
- **Current behavior:** All 7 mini-games (`Critter Hop`, `Space Cadet Pinball`, `Neon Brick Breaker`, `Flappy Bee`, `Neon Snake`, `Galaga Swarm`, `Neon Blocks`) only appear inside the dimmed backdrop of an open **Worker & Review Inspector** drawer, behind a small bottom-left `Seasonal Diorama ▾` dropdown. There is no visible "Games" or "Arcade" entry anywhere on the main screen.
- **Improvement:** Add an obvious optional **Arcade / Games** launcher (toggleable in Settings) or clear label so users can find and launch mini-games without guessing to inspect a worker first and click "Seasonal Diorama".

### 2. Independent Layout Toggles (Gen 1 + Gen 2 Parity)
- **Rule:** Toggling any single layout element (such as **Left Projects Sidebar**) must ONLY add or remove that one element — never reset, hide, or swap out the user's active layout (`Gen 1` compact utility strip, stacked 7d/5h charts, draggable cards, shortcut bar, classic 4-mode protocol bar).
- **Rule:** Every new feature added in `Gen 2` (tracked workspaces, Honeycomb Graph, 3D Queen Bee Holo-Card, Board/Members, Local Models, Scrim Arcade, themes) must also remain cleanly accessible in `Gen 1`.
