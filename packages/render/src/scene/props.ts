// The PROPS layer: static neutral map decorations (trees, rocks, signs, poles)
// from a map's [Terrain] section, drawn as sprite quads at their cells.
//
// WHY A SEPARATE STATIC LAYER (not the entity layer):
//   Terrain objects never move, never change owner, and carry no sim state — they
//   are pure map dressing. Building them ONCE into a merged, depth-sorted set of
//   quads (like the terrain floor) keeps the per-frame entity path free of them
//   and matches how the retail engine treats TerrainTypes: fixed scenery placed at
//   map load. The layer is added to the scene once and never rebuilt.
//
// DEPTH: each prop's quad gets a Z from its ground cell's depthKey (the same
// painter's-order key terrain and entities use), so a tree lower on the screen
// draws over one behind it, and both draw over the terrain floor of their cell.
// Props sit just ABOVE the terrain floor and BELOW the dynamic entity layer, so
// units and buildings render on top of scenery — the standard iso layering for a
// scene whose movers are sparse. (Occluding a unit that walks BEHIND a tall tree
// would need the props folded into the per-frame entity sort; deferred as it is a
// minor visual nicety and the slice has few units.)
//
// SPRITE ANCHORING mirrors the entity layer: RA2 terrain SHPs are drawn with their
// bounding-box BOTTOM-CENTER hotspot on the cell, so a tall tree rises up from its
// cell. Frame 0 is the object body (frame 1 is the ground shadow, which we skip in
// v1 — a soft shadow decal is a later polish).

import * as THREE from 'three';
import type { SpriteAtlas } from '../assets/types.js';
import { cellToScreen, depthKey } from '../iso/transform.js';
import { makeSpriteQuad } from './entities.js';
import { TextureCache } from './textures.js';

/** One placed terrain object: its type's art atlas and its ground cell. */
export interface PropInstance {
  /** The neutral sprite atlas for this object type (frame 0 = body). */
  readonly atlas: SpriteAtlas;
  /** Ground cell X. */
  readonly cellX: number;
  /** Ground cell Y. */
  readonly cellY: number;
  /** Cell height LEVEL (raises the prop with the terrain it stands on). */
  readonly heightLevel?: number;
}

/** The built props layer: a THREE.Group of quads + a dispose(). */
export interface PropsLayer {
  readonly group: THREE.Group;
  dispose(): void;
}

/**
 * Build the static props layer from a list of placed terrain objects. Each object
 * draws atlas frame 0 (its body) with its bounding-box bottom-center hotspot on
 * the object's cell, Z-ordered by the cell's depthKey. Objects with no drawable
 * frame 0 are skipped. Returns a group the caller adds to the scene once.
 */
export function buildProps(props: readonly PropInstance[], textures: TextureCache): PropsLayer {
  const group = new THREE.Group();
  group.renderOrder = 5; // above terrain (0/1), below entities (10+)
  const meshes: THREE.Mesh[] = [];

  // Draw far-to-near so painter's order within the layer is correct even if the
  // renderer's transparent sort ties; the per-quad Z is the real ordering key.
  const sorted = [...props].sort(
    (a, b) => depthKey(a.cellX, a.cellY) - depthKey(b.cellX, b.cellY),
  );

  for (const p of sorted) {
    const f = p.atlas.frames[0];
    if (!f || f.w === 0 || f.h === 0) continue;

    const z = p.heightLevel ?? 0;
    const anchor = cellToScreen(p.cellX, p.cellY, z);
    const depth = depthKey(p.cellX, p.cellY);

    const aw = p.atlas.color.width;
    const ah = p.atlas.color.height;
    const u0 = f.x / aw;
    const u1 = (f.x + f.w) / aw;
    const v0 = f.y / ah;
    const v1 = (f.y + f.h) / ah;
    const geom = makeSpriteQuad(u0, v0, u1, v1);

    const tex = textures.spriteColor(p.atlas);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.01 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.scale.set(f.w, f.h, 1);

    // Bottom-center hotspot on the cell (same convention as the entity layer).
    const boxCx = p.atlas.spriteWidth / 2;
    const boxCy = p.atlas.spriteHeight / 2;
    const frameCenterX = f.offsetX + f.w / 2;
    const frameCenterY = f.offsetY + f.h / 2;
    const px = anchor.sx + (frameCenterX - boxCx);
    const py = anchor.sy + (frameCenterY - boxCy);
    // three.js +Y up: negate screen Y. Z from the cell depth places the prop in
    // painter's order just above the terrain floor of the same cell.
    mesh.position.set(px, -py, depth * 1e-3 + 4e-4);
    mesh.renderOrder = 5;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    group,
    dispose(): void {
      for (const m of meshes) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      group.clear();
      // Textures are owned by TextureCache; not disposed here.
    },
  };
}
