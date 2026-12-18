// Visual sanity probe for the Vanguard sandbox — the machine-checkable version of
// "does it actually look right?". Fetches the key atlases the renderer draws and
// asserts PIXEL-LEVEL properties that a human would otherwise eyeball:
//
//   HTNK  (Rhino tank, voxel-prerendered) — 32 distinct facings, each opaque, and
//          rotating the facing actually changes the pixels (not 32 copies).
//   E2    (Conscript infantry) — walk + ready [Sequence] present, and its ready
//          frame has plausible infantry-sized opaque coverage.
//   NACNST(Construction Yard) — a real multi-frame building with a POPULATED shadow
//          half (shadowFrameBase*2 == frameCount, shadow frames carry pixels).
//   NAPOWR buildup — either a real one-shot buildup atlas OR a clean 404 (the probed
//          retail install ships no *MK buildup SHPs; we assert clean-degrade, never 500).
//   TREE  (a map's own terrain decoration) — resolves on BOTH Dustbowl (temperate)
//          and Arena (urban) with real opaque tree pixels, proving the map isn't barren.
//   CAMEO (sidebar build icon) — exactly 60x48, single frame, mostly opaque.
//   EFFECTS (Stage 2 combat VFX) — the muzzle-flash + impact/explosion atlases
//          (gunfire/piff/explomed/explolrg) decode to real, opaque, ANIMATING linear
//          sequences; an unknown effect name 404s cleanly.
//
// This intentionally decodes the BINARY sprite transport itself (JSON header line,
// '\n', then RGBA colour plane [+ optional remap-mask plane]) so it checks the exact
// bytes the browser renderer uploads to the GPU — see assetPlugin.ts sendBinary().
//
// Usage (dev server up with RA2_DIR set):
//   RA2_DIR=/path/to/ra2 npx vite apps/client --port 5199   # one shell
//   node apps/client/dev/visualProbe.mjs [baseUrl]          # another
//
// Exit code 0 = all probes pass; non-zero on the first hard failure. Each probe
// prints a PASS/FAIL line so the output is a readable QA ledger.

const baseUrl = (process.argv[2] ?? 'http://localhost:5199').replace(/\/$/, '');

let failures = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
  return ok;
}

/**
 * Fetch a binary sprite atlas and fully decode it: parse the JSON header, then
 * split the trailing bytes into the colour RGBA plane (and remap-mask plane if
 * present). Returns { header, color, mask } where color/mask are Uint8Array
 * RGBA buffers over the whole atlas (atlasWidth*atlasHeight*4 bytes).
 */
async function fetchAtlas(path) {
  const res = await fetch(baseUrl + path);
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    const err = new Error(`${path} -> ${res.status}: ${body}`);
    err.status = res.status;
    throw err;
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const nl = buf.indexOf(0x0a);
  if (nl < 0) throw new Error(`${path}: no header terminator`);
  const header = JSON.parse(new TextDecoder().decode(buf.subarray(0, nl)));
  let off = nl + 1;
  const colorBytes = header.colorBytes ?? header.atlasWidth * header.atlasHeight * 4;
  const color = buf.subarray(off, off + colorBytes);
  off += colorBytes;
  const maskBytes = header.maskBytes ?? 0;
  const mask = maskBytes > 0 ? buf.subarray(off, off + maskBytes) : undefined;
  off += maskBytes;
  // Optional TURRET part (voxel vehicles): its planes trail the body planes.
  let turret;
  if (header.turret) {
    const th = header.turret;
    const tColor = buf.subarray(off, off + th.colorBytes);
    off += th.colorBytes;
    const tMask = th.maskBytes > 0 ? buf.subarray(off, off + th.maskBytes) : undefined;
    off += th.maskBytes;
    turret = { ...th, color: tColor, mask: tMask };
  }
  return { header, color, mask, turret };
}

/** Opaque-pixel count (alpha>8) inside a frame rect of an atlas RGBA plane. */
function opaqueInRect(rgba, atlasWidth, rect) {
  let n = 0;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    let row = (y * atlasWidth + rect.x) * 4;
    for (let x = 0; x < rect.w; x++, row += 4) {
      if (rgba[row + 3] > 8) n++;
    }
  }
  return n;
}

/** A cheap 32-bit signature of a frame's opaque silhouette + colour, for "differ" checks. */
function frameSignature(rgba, atlasWidth, rect) {
  let h = 0x811c9dc5 >>> 0;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    let row = (y * atlasWidth + rect.x) * 4;
    for (let x = 0; x < rect.w; x++, row += 4) {
      const a = rgba[row + 3] > 8 ? 1 : 0;
      // Mix silhouette bit + coarse colour so both shape and shading count.
      const v = a === 0 ? 0 : (1 + (rgba[row] >> 5) * 9 + (rgba[row + 1] >> 5) * 3 + (rgba[row + 2] >> 5));
      h = (h ^ v) >>> 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h >>> 0;
}

// ---------------------------------------------------------------------------

async function probeVehicle32Facing() {
  const { header, color, turret } = await fetchAtlas('/assets/sprite/techno/HTNK?theater=temperate');
  const frames = header.frames ?? [];
  // A voxel-prerendered vehicle atlas is 32 facings (shadow-doubled -> 64 frames,
  // colour frames are the first half). Accept 32 or 64 total; the drawable facings
  // are the non-shadow half.
  const facingCount = header.shadowFrameBase ?? (header.frameCount === 64 ? 32 : header.frameCount);
  check('HTNK is 32-facing', facingCount === 32,
    `frameCount=${header.frameCount} shadowBase=${header.shadowFrameBase} -> facings=${facingCount}`);
  check('HTNK not a placeholder', !header.placeholder,
    header.placeholder ? 'served the VXL placeholder (no voxel art in install)' : 'real voxel art');

  // Every facing must carry opaque pixels (a facing that rendered empty is a bug).
  let emptyFacings = 0;
  const sigs = [];
  for (let f = 0; f < facingCount; f++) {
    const rect = frames[f];
    if (!rect) { emptyFacings++; continue; }
    const op = opaqueInRect(color, header.atlasWidth, rect);
    if (op < 8) emptyFacings++;
    sigs.push(frameSignature(color, header.atlasWidth, rect));
  }
  check('HTNK every facing has pixels', emptyFacings === 0, `${facingCount - emptyFacings}/${facingCount} facings opaque`);

  // Distinct facings must actually DIFFER — guard against "32 copies of frame 0".
  const distinct = new Set(sigs).size;
  check('HTNK facings are distinct', distinct >= Math.max(8, Math.floor(facingCount * 0.6)),
    `${distinct}/${facingCount} distinct silhouettes`);

  // Opposite facings (0 vs 16 = N vs S) should not be identical.
  if (frames[0] && frames[16]) {
    const s0 = frameSignature(color, header.atlasWidth, frames[0]);
    const s16 = frameSignature(color, header.atlasWidth, frames[16]);
    check('HTNK N and S facings differ', s0 !== s16, `sig0=${s0.toString(16)} sig16=${s16.toString(16)}`);
  }

  // --- TURRET part (Rhino has a separate turret + barrel) -------------------
  check('HTNK carries a separate turret atlas', !!turret,
    turret ? `turret ${turret.frameCount} facings, atlas ${turret.atlasWidth}x${turret.atlasHeight}` : 'no turret part served');
  if (turret) {
    const tFrames = turret.frames ?? [];
    check('HTNK turret is 32-facing', turret.frameCount === 32, `turret frameCount=${turret.frameCount}`);
    check('HTNK turret pivot is a 3-vector', Array.isArray(turret.pivot) && turret.pivot.length === 3,
      `pivot=${JSON.stringify(turret.pivot)}`);

    // Every turret facing must carry opaque pixels (an empty facing is a bug).
    let emptyTurret = 0;
    const tSigs = [];
    for (let f = 0; f < turret.frameCount; f++) {
      const rect = tFrames[f];
      if (!rect) { emptyTurret++; continue; }
      const op = opaqueInRect(turret.color, turret.atlasWidth, rect);
      if (op < 4) emptyTurret++;
      tSigs.push(frameSignature(turret.color, turret.atlasWidth, rect));
    }
    check('HTNK turret every facing has pixels', emptyTurret === 0,
      `${turret.frameCount - emptyTurret}/${turret.frameCount} turret facings opaque`);

    // Turret facings must actually differ (guard against 32 identical copies).
    const tDistinct = new Set(tSigs).size;
    check('HTNK turret facings are distinct', tDistinct >= Math.max(8, Math.floor(turret.frameCount * 0.5)),
      `${tDistinct}/${turret.frameCount} distinct turret silhouettes`);

    // Body vs turret pixels must DIFFER at the same facing (the turret is not a
    // copy of the body slice) — compare frame 0 signatures across the two atlases.
    if (frames[0] && tFrames[0]) {
      const bodySig = frameSignature(color, header.atlasWidth, frames[0]);
      const turretSig = frameSignature(turret.color, turret.atlasWidth, tFrames[0]);
      check('HTNK body and turret pixels differ', bodySig !== turretSig,
        `bodySig=${bodySig.toString(16)} turretSig=${turretSig.toString(16)}`);
    }
  }
}

async function probeInfantrySequence() {
  const { header, color } = await fetchAtlas('/assets/sprite/techno/E2?theater=temperate');
  const seq = header.sequence;
  check('E2 has walk sequence', !!(seq && seq.states && seq.states.walk),
    seq ? `walk=${JSON.stringify(seq.states.walk)}` : 'no sequence');
  check('E2 has ready sequence', !!(seq && seq.states && seq.states.ready),
    seq ? `ready=${JSON.stringify(seq.states.ready)}` : 'no sequence');
  // The ready frame must carry plausible infantry-sized opaque coverage (not empty,
  // not the whole cell — a person, not a block).
  const ready = seq?.states?.ready;
  if (ready && header.frames[ready.start]) {
    const rect = header.frames[ready.start];
    const op = opaqueInRect(color, header.atlasWidth, rect);
    const frac = op / (rect.w * rect.h);
    check('E2 ready frame is a plausible sprite', op > 20 && frac < 0.9,
      `opaque=${op} (${(frac * 100).toFixed(1)}% of ${rect.w}x${rect.h})`);
  }
  // Walk cycle: consecutive walk frames should differ (animation, not a freeze-frame).
  const walk = seq?.states?.walk;
  if (walk && walk.count >= 2) {
    const a = header.frames[walk.start];
    const b = header.frames[walk.start + 1];
    if (a && b) {
      const sa = frameSignature(color, header.atlasWidth, a);
      const sb = frameSignature(color, header.atlasWidth, b);
      check('E2 walk frames animate', sa !== sb, `f0=${sa.toString(16)} f1=${sb.toString(16)}`);
    }
  }
}

async function probeBuildingShadow() {
  const { header, color } = await fetchAtlas('/assets/sprite/techno/NACNST?theater=temperate');
  const base = header.shadowFrameBase;
  check('NACNST has shadow half', typeof base === 'number' && base * 2 === header.frameCount,
    `shadowBase=${base} frameCount=${header.frameCount}`);
  // The colour half must have pixels...
  const colorRect = header.frames[0];
  const colorOp = colorRect ? opaqueInRect(color, header.atlasWidth, colorRect) : 0;
  check('NACNST body frame has pixels', colorOp > 50, `opaque=${colorOp}`);
  // ...and at least one shadow frame must be POPULATED (shadows are drawn).
  if (typeof base === 'number') {
    let shadowOp = 0;
    for (let f = base; f < header.frameCount; f++) {
      const r = header.frames[f];
      if (r) shadowOp += opaqueInRect(color, header.atlasWidth, r);
    }
    check('NACNST shadow frames populated', shadowOp > 20, `shadow opaque=${shadowOp}`);
  }
}

async function probeBuildup() {
  // Buildup one-shot atlas: served for every slice building via the cross-theater `*MK`
  // fallback (temperate lacks them; the install ships the urban nu*mk.shp variants). Each
  // MUST be a real multi-frame atlas AND carry a POPULATED shadow half (shadowFrameBase*2
  // === frameCount) — the retail *MK SHPs pack shadow silhouettes in their second half.
  // That shadow-half assertion is what catches the FIX-1 ghost-body bug: if the render
  // layer played the one-shot over the FULL frameCount it would render frames [base..count)
  // (the shadow silhouettes) as flat full-opacity bodies. The render layer instead clamps
  // the one-shot to buildingBodyFrames(=shadowFrameBase); see entities.ts drawEntity.
  for (const t of ['NACNST', 'NAPOWR', 'NAREFN', 'NAWEAP', 'NARADR', 'NAHAND', 'NALASR']) {
    const { header } = await fetchAtlas(`/assets/sprite/buildup/${t}?theater=temperate`);
    check(`${t} buildup present & multi-frame`, header.frameCount >= 2, `frameCount=${header.frameCount}`);
    check(
      `${t} buildup has a populated shadow half (body frames = frameCount/2)`,
      typeof header.shadowFrameBase === 'number' && header.shadowFrameBase * 2 === header.frameCount,
      `shadowFrameBase=${header.shadowFrameBase} frameCount=${header.frameCount}`,
    );
  }
}

async function probeIdleAnim() {
  // IDLE STRUCTURE ANIMATION: the running-structure active-anim overlay served by
  // /assets/sprite/anim, resolved from the artmd `ActiveAnim=` key (cycle-16: no longer a
  // hardcoded `<image>_A` suffix). Buildings WHOSE artmd declares an ActiveAnim (power/radar/
  // conyard/weap by `<image>_A` naming; REFINERY via NAREFNL1) must serve a real MULTI-frame
  // looping atlas; buildings whose artmd declares none (barracks NAHAND, sentry NALASR) must
  // 404 cleanly (the render layer then draws no overlay). NAHAND's nghand_a.shp exists in the
  // mix but artmd never references it — serving it was the old suffix-guess bug.
  for (const t of ['NAPOWR', 'NARADR', 'NAREFN', 'NACNST', 'NAWEAP']) {
    try {
      const { header } = await fetchAtlas(`/assets/sprite/anim/${t}?which=a&theater=temperate`);
      // Colour frames = shadowFrameBase (when the shadow half is populated) else frameCount.
      const colorFrames = header.shadowFrameBase ?? header.frameCount;
      check(`${t} idle-anim overlay is multi-frame (animates)`, colorFrames >= 2, `colorFrames=${colorFrames} (total ${header.frameCount})`);
    } catch (e) {
      check(`${t} idle-anim overlay present`, false, `unexpected status=${e.status ?? '?'} (expected a real ActiveAnim atlas)`);
    }
  }
  for (const t of ['NAHAND', 'NALASR']) {
    try {
      await fetchAtlas(`/assets/sprite/anim/${t}?which=a&theater=temperate`);
      check(`${t} idle-anim absent -> no overlay`, false, 'expected 404 (artmd declares no ActiveAnim), got a sprite');
    } catch (e) {
      check(`${t} idle-anim absent degrades cleanly`, e.status === 404, `status=${e.status ?? '?'} (404 expected)`);
    }
  }
}

async function probeTrees() {
  // Both maps must have real tree/prop art (the "not barren" bar). Dustbowl is
  // temperate (its decoration SHPs are absent in this install and served via the
  // theater fallback); Arena is urban (native art). Both must yield opaque pixels.
  for (const [type, theater, map] of [['TREE01', 'temperate', 'Dustbowl'], ['TREE01', 'urban', 'Arena']]) {
    const { header, color } = await fetchAtlas(`/assets/terrainobj/${type}?theater=${theater}`);
    const rect = header.frames[0];
    const op = rect ? opaqueInRect(color, header.atlasWidth, rect) : 0;
    const frac = rect ? op / (rect.w * rect.h) : 0;
    check(`${map} tree (${type}/${theater}) has canopy pixels`, op > 100 && frac > 0.05,
      `opaque=${op} (${(frac * 100).toFixed(1)}% of ${rect?.w}x${rect?.h})`);
  }
}

async function probeCameo() {
  // Regression guard (blank-sidebar-cameo): EVERY sidebar build cameo must decode to
  // an opaque 60x48 single frame. Covers all 7 Soviet-slice buildings + one infantry
  // (E2) + one voxel vehicle (HTNK) so a route/decode break on any tab is caught here
  // rather than by eyeballing a screenshot.
  const CAMEO_TYPES = ['NACNST', 'NAPOWR', 'NAREFN', 'NAWEAP', 'NARADR', 'NAHAND', 'NALASR', 'E2', 'HTNK'];
  for (const t of CAMEO_TYPES) {
    const { header, color } = await fetchAtlas(`/assets/cameo/${t}?theater=temperate`);
    const dimsOk = header.spriteWidth === 60 && header.spriteHeight === 48 && header.frameCount === 1;
    const rect = header.frames[0];
    const op = rect ? opaqueInRect(color, header.atlasWidth, rect) : 0;
    const frac = op / (60 * 48);
    // A generated cameo paints an opaque bevel background, so a healthy icon is
    // essentially fully opaque; a blank/torn route would drop well below this.
    check(`cameo ${t} is 60x48 & opaque`, dimsOk && frac > 0.9,
      `${header.spriteWidth}x${header.spriteHeight} frames=${header.frameCount} opaque=${(frac * 100).toFixed(0)}%`);
  }

  // ASSET-MODE COHERENCE (classic-pure): the FREE-mode cameo composes from the committed
  // building PNG, the CLASSIC cameo from the install's own SHP — the two must differ (a
  // match would mean committed art leaked into classic), and both stay opaque 60x48.
  const hdCameo = await fetchAtlas('/assets/cameo/NAPOWR?theater=temperate&assets=free');
  const retailCameo = await fetchAtlas('/assets/cameo/NAPOWR?theater=temperate');
  const hdSig = frameSignature(hdCameo.color, hdCameo.header.atlasWidth, hdCameo.header.frames[0]);
  const retailSig = frameSignature(retailCameo.color, retailCameo.header.atlasWidth, retailCameo.header.frames[0]);
  check('cameo NAPOWR free variant differs from classic', hdSig !== retailSig,
    `freeSig=${hdSig.toString(16)} classicSig=${retailSig.toString(16)}`);
  const hdOp = opaqueInRect(hdCameo.color, hdCameo.header.atlasWidth, hdCameo.header.frames[0]);
  check('cameo NAPOWR free variant is opaque 60x48',
    hdCameo.header.spriteWidth === 60 && hdCameo.header.spriteHeight === 48 && hdOp / (60 * 48) > 0.9,
    `${hdCameo.header.spriteWidth}x${hdCameo.header.spriteHeight} opaque=${((hdOp / (60 * 48)) * 100).toFixed(0)}%`);
}

async function probeTerrainGround() {
  // The ground tile atlas must actually pack tiles with opaque coverage — a blank
  // terrain atlas means a void map. Assert both maps.
  for (const [theater, map] of [['temperate', 'Dustbowl'], ['urban', 'Arena']]) {
    const res = await fetch(`${baseUrl}/assets/terrain/${theater}?map=${map}`);
    if (!res.ok) { check(`${map} terrain atlas served`, false, `status=${res.status}`); continue; }
    const buf = new Uint8Array(await res.arrayBuffer());
    const nl = buf.indexOf(0x0a);
    const header = JSON.parse(new TextDecoder().decode(buf.subarray(0, nl)));
    const stats = header.stats ?? {};
    const cov = stats.totalCells ? stats.resolvedCells / stats.totalCells : 0;
    check(`${map} terrain coverage`, cov > 0.9 && stats.packedTiles > 0,
      `resolved ${stats.resolvedCells}/${stats.totalCells} (${(cov * 100).toFixed(1)}%), packedTiles=${stats.packedTiles}`);
  }
}

async function probeCombatEffects() {
  // Stage 2 combat VFX: the muzzle-flash + impact/explosion atlases must decode to
  // real, opaque, ANIMATING linear sequences (frame 0 sparse -> mid-frames fuller),
  // proving the effects the render layer draws are real art, not empty/placeholder.
  const specs = [
    { name: 'flash', minColorFrames: 2, label: 'muzzle flash (gunfire)' },
    { name: 'impactSmall', minColorFrames: 4, label: 'small impact (piff)' },
    { name: 'impactLarge', minColorFrames: 8, label: 'medium explosion (explomed)' },
    { name: 'explosionBig', minColorFrames: 12, label: 'big explosion (explolrg)' },
  ];
  for (const spec of specs) {
    let atlas;
    try {
      atlas = await fetchAtlas(`/assets/sprite/effect/${spec.name}`);
    } catch (e) {
      check(`effect ${spec.name} decodes`, false, `status=${e.status ?? '?'}: ${e.message}`);
      continue;
    }
    const { header, color } = atlas;
    // Colour frames are the first half when a shadow half is present, else all frames.
    const colorFrames = header.shadowFrameBase ?? header.frameCount;
    check(`effect ${spec.name} has >= ${spec.minColorFrames} colour frames`,
      colorFrames >= spec.minColorFrames, `${spec.label}: colorFrames=${colorFrames} (total ${header.frameCount})`);

    // Every colour frame must carry opaque pixels (a blank frame is a decode bug),
    // and the sequence must ANIMATE (a mid frame differs from frame 0).
    let emptyFrames = 0;
    const ops = [];
    for (let f = 0; f < colorFrames; f++) {
      const r = header.frames[f];
      const op = r ? opaqueInRect(color, header.atlasWidth, r) : 0;
      ops.push(op);
      if (op < 2) emptyFrames++;
    }
    check(`effect ${spec.name} frames are populated`, emptyFrames === 0,
      `${colorFrames - emptyFrames}/${colorFrames} opaque; per-frame=[${ops.slice(0, 6).join(',')}${ops.length > 6 ? ',…' : ''}]`);

    if (colorFrames >= 2) {
      const mid = Math.floor(colorFrames / 2);
      const s0 = frameSignature(color, header.atlasWidth, header.frames[0]);
      const sm = frameSignature(color, header.atlasWidth, header.frames[mid]);
      check(`effect ${spec.name} animates`, s0 !== sm,
        `frame0 vs frame${mid}: ${s0.toString(16)} vs ${sm.toString(16)}`);
    }
  }
  // A bogus effect name must degrade cleanly (404), never 500.
  try {
    await fetchAtlas('/assets/sprite/effect/definitelynotaneffect');
    check('unknown effect degrades cleanly', false, 'expected a 404');
  } catch (e) {
    check('unknown effect degrades cleanly', e.status === 404, `status=${e.status ?? '?'}`);
  }
}

/**
 * COMMITTED BUILDING ART (FREE MODE ONLY). The /assets/sprite/hd/<type> route serves
 * a single-frame atlas carrying a `renderScale` so the client draws the hi-dpi art at
 * the SHP's iso footprint. NAPOWR always has committed art in the repo. The route is
 * FREE-scoped (`?assets=free`): a classic (retail) request must 404 unconditionally —
 * classic serves pure retail SHP art (the classic-pure contract).
 */
// The RA2 iso diamond half-width (mirrors render/iso/transform HALF_TILE_W). A W x H
// foundation building's on-screen DRAWN width MUST be (W + H) * HALF_TILE_W CSS px.
const HALF_TILE_W = 30;

/**
 * The on-screen DRAWN width the render layer produces for a single-frame HD atlas:
 * mesh.scale.x = frame.w * renderScale (entities.ts drawSprite). For an HD sprite the
 * whole trimmed image is one frame, so frame.w === the atlas frame width. This is the
 * exact number a canvas probe would measure — the load-bearing 3x-too-big invariant.
 */
function hdDrawnWidth(header) {
  const rect = (header.frames ?? [])[0];
  const fw = rect ? rect.w : header.spriteWidth;
  return fw * (header.renderScale ?? 1);
}

async function probeHdBuildings() {
  const { header, color } = await fetchAtlas('/assets/sprite/hd/NAPOWR?assets=free');
  check('HD NAPOWR is a single frame', header.frameCount === 1, `frameCount=${header.frameCount}`);
  check('HD NAPOWR carries a renderScale', typeof header.renderScale === 'number' && header.renderScale > 0,
    `renderScale=${header.renderScale}`);
  const rect = (header.frames ?? [])[0];
  const op = rect ? opaqueInRect(color, header.atlasWidth, rect) : 0;
  // HD art fills a good chunk of its (trimmed) frame — assert substantial opaque area.
  check('HD NAPOWR has substantial opaque art', op > 5000, `opaque px=${op}`);
  // Neutral art: HD buildings ship no remap-mask plane (house-neutral pixels).
  check('HD NAPOWR is house-neutral (no mask)', (header.maskBytes ?? 0) === 0, `maskBytes=${header.maskBytes}`);

  // NUMERIC SCALE INVARIANT (the 3x-too-big regression). NAPOWR is a 3x2 foundation, so its
  // drawn width must be EXACTLY (3+2)*30 = 150 CSS px regardless of the source PNG resolution.
  const napowrDrawn = hdDrawnWidth(header);
  check('HD NAPOWR draws EXACTLY 150px wide (3x2 foundation)', Math.abs(napowrDrawn - 150) < 0.5,
    `drawnWidth=${napowrDrawn.toFixed(2)} (target (3+2)*${HALF_TILE_W}=150), trimmedW=${rect?.w}, renderScale=${header.renderScale}`);

  // The ConYard (NACNST) is a 4x4 foundation -> must draw EXACTLY (4+4)*30 = 240px wide. This
  // is the building the regression screenshot showed filling ~700px.
  const { header: conHeader } = await fetchAtlas('/assets/sprite/hd/NACNST?assets=free');
  const conDrawn = hdDrawnWidth(conHeader);
  const conRect = (conHeader.frames ?? [])[0];
  check('HD NACNST (ConYard) draws EXACTLY 240px wide (4x4 foundation)', Math.abs(conDrawn - 240) < 0.5,
    `drawnWidth=${conDrawn.toFixed(2)} (target (4+4)*${HALF_TILE_W}=240), trimmedW=${conRect?.w}, renderScale=${conHeader.renderScale}`);
  // Guard against the specific bug: a 2x FOOTPRINT_GAIN would draw ~480px (or the old ~700px
  // seen on screen). Assert we are NOWHERE near 2x the footprint.
  check('HD NACNST is not ~2x too big (no leaked FOOTPRINT_GAIN)', conDrawn < 300,
    `drawnWidth=${conDrawn.toFixed(2)} must be ~240, not ~480/700`);

  // CLASSIC-PURE: a retail (non-free) request must 404 unconditionally — committed art
  // never mixes into a classic match; the client renders the install's SHP.
  try {
    await fetchAtlas('/assets/sprite/hd/NAPOWR');
    check('HD route is free-scoped (classic 404s)', false, 'expected 404');
  } catch (e) {
    check('HD route is free-scoped (classic 404s)', e.status === 404, `status=${e.status ?? '?'}`);
  }

  // A type with no committed art (a unit) 404s cleanly on the HD route, even in free mode.
  try {
    await fetchAtlas('/assets/sprite/hd/E2?assets=free');
    check('HD route 404s for a non-HD type', false, 'expected 404');
  } catch (e) {
    check('HD route 404s for a non-HD type', e.status === 404, `status=${e.status ?? '?'}`);
  }
}

async function probeDamagedFrame() {
  // DAMAGED BUILDING STATES (retail path): a multi-frame building SHP packs its
  // damaged art in the SECOND HALF of its BODY frames (the body half is the frames
  // before the shadow half). The render layer swaps to frame floor(bodyFrames/2)
  // below the yellow hp threshold. Assert that a retail building actually HAS a
  // distinct damaged body frame to swap to — i.e. the healthy frame 0 and the damaged
  // frame differ in pixels. NAPOWR (Power Plant) is the canonical probe.
  const { header, color } = await fetchAtlas('/assets/sprite/techno/NAPOWR?theater=temperate');
  const bodyFrames = header.shadowFrameBase ?? header.frameCount;
  check('NAPOWR has >= 2 body frames (room for a damaged frame)', bodyFrames >= 2,
    `bodyFrames=${bodyFrames} (frameCount=${header.frameCount}, shadowBase=${header.shadowFrameBase})`);

  const damagedIdx = Math.floor(bodyFrames / 2);
  const healthy = header.frames[0];
  const damaged = header.frames[damagedIdx];
  check('NAPOWR damaged frame index is in the body half', damagedIdx > 0 && damagedIdx < bodyFrames,
    `damagedIdx=${damagedIdx} of ${bodyFrames} body frames`);

  if (healthy && damaged) {
    const healthyOp = opaqueInRect(color, header.atlasWidth, healthy);
    const damagedOp = opaqueInRect(color, header.atlasWidth, damaged);
    check('NAPOWR damaged frame carries pixels', damagedOp > 50, `damaged opaque=${damagedOp}`);
    // The healthy vs damaged frames must DIFFER (the swap is meaningful, not a copy).
    const healthySig = frameSignature(color, header.atlasWidth, healthy);
    const damagedSig = frameSignature(color, header.atlasWidth, damaged);
    check('NAPOWR healthy and damaged frames differ', healthySig !== damagedSig,
      `healthy(f0)=${healthySig.toString(16)} damaged(f${damagedIdx})=${damagedSig.toString(16)}, healthyOp=${healthyOp}`);
  }

  // The damage-decal sheet (HD path overlay) must be served + carry real alpha marks.
  const decalRes = await fetch(`${baseUrl}/chrome/damage.png`);
  check('damage decal sheet is served', decalRes.ok, `status=${decalRes.status}`);
  if (decalRes.ok) {
    const bytes = new Uint8Array(await decalRes.arrayBuffer());
    // PNG signature check — it must be a real PNG, not an HTML 404 fallback.
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    check('damage decal sheet is a PNG', isPng, `first bytes=${[...bytes.slice(0, 4)].map((b) => b.toString(16)).join(' ')}`);
  }
}

async function probeMenu() {
  // START SCREEN smoke: the page served WITHOUT params must carry the menu mount point
  // (#menu) + the client entry script that mounts the MainMenu over the title art, and
  // the title art the menu reuses must be served. The menu itself is JS-mounted (into
  // #menu), so the static HTML evidence is the mount div + the boot script; the runtime
  // #main-menu subtree is exercised by the browser preview, not this raw fetch.
  const res = await fetch(`${baseUrl}/`);
  check('page (no params) is served', res.ok, `status=${res.status}`);
  const html = res.ok ? await res.text() : '';
  check('page has the #menu mount point', /id=["']menu["']/.test(html), 'expected <div id="menu">');
  // Allow vite's post-invalidation cache-bust suffix (src="/src/main.ts?t=...").
  check('page loads the client entry script', /src=["'][^"']*\/src\/main\.ts(\?[^"']*)?["']/.test(html),
    'expected the /src/main.ts module script');
  // The menu reuses the title art at full bleed — it must resolve.
  const art = await fetch(`${baseUrl}/chrome/title.png`);
  check('menu title art is served', art.ok, `status=${art.status}`);
  if (art.body) await art.body.cancel();
}

async function main() {
  console.log(`visualProbe @ ${baseUrl}`);
  await probeMenu();
  await probeVehicle32Facing();
  await probeInfantrySequence();
  await probeBuildingShadow();
  await probeDamagedFrame();
  await probeBuildup();
  await probeIdleAnim();
  await probeTerrainGround();
  await probeTrees();
  await probeCameo();
  await probeCombatEffects();
  await probeHdBuildings();
  console.log(failures === 0 ? 'VISUAL PROBE PASS' : `VISUAL PROBE FAIL (${failures} check(s))`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('VISUAL PROBE ERROR:', e.message);
  process.exit(2);
});
