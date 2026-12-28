import { useEffect } from 'react';
import { FT } from '../model/units.ts';
import { copySelected, nudge, pickTool, redo, removeSelected, select, stage, undo, useStore } from '../store.ts';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/** Undo and redo anywhere. In Build: Esc, Delete, copy, and arrow keys that move the selected thing. */
export function useShortcuts() {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null,
        command = e.metaKey || e.ctrlKey,
        key = e.key.toLowerCase();
      if (el?.matches('input:not([type=range], [type=checkbox], [type=color]), textarea, select')) return; // typing
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (command && key === 'z') {
        take();
        return e.shiftKey ? redo() : undo();
      }
      if (command && key === 'y') {
        take();
        return redo();
      }
      const { tab, walking, tool, selection, plan } = useStore.getState();
      if (tab !== 'build' || walking) return;
      if (e.key === 'Escape') {
        if (stage.cancelDrag?.()) return take();
        if (tool) return pickTool(null);
        if (selection) return select(null);
        return;
      }
      if (selection?.kind !== 'item') return;
      if (command && key === 'd') {
        take();
        return copySelected();
      }
      if (command || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        take();
        return removeSelected();
      }
      // The camera uses the arrow keys too, so this only takes them while something is selected and no other control needs them.
      const arrow = ARROWS[e.key];
      if (!arrow || !(el === null || el === document.body || el.tagName === 'CANVAS')) return;
      take();
      const step = (plan.units === 'metric' ? 0.01 : FT / 24) * (e.shiftKey ? 10 : 1);
      nudge(arrow[0] * step, arrow[1] * step);
    };
    addEventListener('keydown', press, true);
    return () => removeEventListener('keydown', press, true);
  }, []);
}
