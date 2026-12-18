// Presentational HUD overlays that are NOT part of the ghost/HUD panels:
//   * The band-box (drag-select) rectangle — a single positioned DIV in #overlay
//     driven by the InputController's current drag rect. Invisible when idle.
//   * The cursor MODE class on the game canvas (default/move/attack/placement),
//     so CSS can swap the pointer per interaction (see style.css cursors).
//
// Purely presentational: reads input state, mutates DOM only.

import type { InputController } from './controls.js';

/** Draws the drag-select rectangle and drives the canvas cursor class. */
export class SelectionOverlay {
  private readonly box: HTMLElement;
  private lastCursor = '';

  constructor(
    container: HTMLElement,
    private readonly input: InputController,
    private readonly canvas: HTMLElement,
  ) {
    this.box = document.createElement('div');
    this.box.className = 'band-box';
    this.box.style.display = 'none';
    container.appendChild(this.box);
  }

  /** Update the band-box rect + cursor mode (call each rAF frame). */
  update(): void {
    const rect = this.input.bandBox;
    if (rect && (rect.w > 2 || rect.h > 2)) {
      this.box.style.display = 'block';
      this.box.style.left = `${rect.x}px`;
      this.box.style.top = `${rect.y}px`;
      this.box.style.width = `${rect.w}px`;
      this.box.style.height = `${rect.h}px`;
    } else {
      this.box.style.display = 'none';
    }

    const mode = this.input.cursorMode();
    if (mode !== this.lastCursor) {
      this.lastCursor = mode;
      this.canvas.dataset['cursor'] = mode;
    }
  }
}
