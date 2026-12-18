# Visual QA checklist — vs Chrono Divide (per-element, done in-browser before any report)

Reference: chronodivide.com homepage screenshot (Allied Crossroads) + live demo when reachable.
Ours: http://localhost:5173/?bot=1 (Dustbowl) and ?map=Arena. Compare at default zoom + one zoom-in.

For EVERY row: screenshot ours, judge against CD, record PASS / FAIL(reason) / N-A.

## Terrain
- [ ] No black/void cells anywhere (cliff lines, map edges, interior) on Dustbowl AND Arena
- [ ] Cliff faces render full height with correct overlap of cells behind
- [ ] No speckles/dashes/carets on flat ground; no atlas bleed at tile seams
- [ ] Trees and terrain props present and depth-sorted against units/buildings
- [ ] Ore fields read clearly; LAT transitions (grass/sand borders) look natural
- [ ] Crisp pixels at devicePixelRatio (no blur), zoom in/out stays sharp

## Units
- [ ] Vehicles are real voxel-rendered sprites (Rhino/Harvester/MCV), 32 facings, house-colored, lit
- [ ] Infantry render with walk animation while moving, stand frame idle, correct facing
- [ ] Shadows under units and buildings
- [ ] Selection: ring/brackets readable; band-box rectangle visible while dragging
- [ ] Health bars styled and positioned like an RTS (not floating randomly)

## Buildings
- [ ] Real art for every slice building; buildup animation on placement
- [ ] Placement ghost: green/red per-cell overlay readable
- [ ] Destroyed buildings vanish cleanly (no artifacts)

## HUD / chrome
- [ ] RA2-style right sidebar: cameo icon grid with cost, tabs by queue, radial progress, READY state
- [ ] Greyed-out cameos for unmet prerequisites
- [ ] Minimap: terrain + entities + viewport rect, radar-gated, click-to-navigate
- [ ] Credits/power top bar styled; power bar red on low power
- [ ] AI-generated chrome (title screen, panel skin, emblems) coherent, no pseudo-text artifacts
- [ ] Event feed readable, no spam
- [ ] Cursors change per mode (select/move/attack/place)

## Feel
- [ ] 60fps render at default view (no hitching while sim runs); zoom/pan smooth
- [ ] Sim keeps running when tab hidden (return: game advanced)
- [ ] Full match loop: deploy -> build power/refinery/barracks/factory -> produce -> harvest -> fight bot -> win/lose readable

## Comparison verdict
- [ ] Side-by-side screenshot (ours vs CD reference) at similar scene composition
- [ ] Honest gaps list ranked by visual impact
