import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { SectionDefinition } from '../config/productTypes';
import type { AssetRecord, DesignObject, SectionConfiguration } from '../types/configuration';
import type { ConfigAction } from '../state/configReducer';
import { printAreaPath, renderSectionDesign, sortedObjects } from './renderDesign';
import { clamp, handlePositions, hitHandle, hitObject, normaliseRotation, screenToLogical, toLocal, type Handle, type Point } from './editorGeometry';
import { useAssetVersion } from '../hooks/useAssetVersion';

interface Props {
  section: SectionConfiguration;
  definition: SectionDefinition;
  assets: Record<string, AssetRecord>;
  selectedObjectId: string | null;
  onSelect: (id: string | null) => void;
  dispatch: (a: ConfigAction) => void;
  onEditText: () => void;
}

type Gesture =
  | { kind: 'move'; id: string; start: Point; origin: Point }
  | { kind: 'scale'; id: string; startDist: number; startScale: number; center: Point }
  | { kind: 'scale-axis'; id: string; axis: 'x' | 'y'; startDist: number; startScale: number; center: Point }
  | { kind: 'rotate'; id: string; center: Point };

const HANDLE_PX = 7;
const ROTATE_OFFSET_PX = 28;

/**
 * Interactive 2D editor surface. Works in logical design coordinates; the backing canvas is sized
 * to the displayed size × devicePixelRatio, so objects keep their logical positions at any screen size.
 */
export function DesignCanvas({ section, definition, assets, selectedObjectId, onSelect, dispatch, onEditText }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [display, setDisplay] = useState({ w: 0, h: 0 });
  const gesture = useRef<Gesture | null>(null);
  const pending = useRef<{ patch: Partial<DesignObject>; id: string } | null>(null);
  const raf = useRef(0);
  const assetVersion = useAssetVersion();
  const { designWidth: W, designHeight: H } = section;
  const k = display.w > 0 ? display.w / W : 1; // display px per logical unit

  // Fit the canvas into its container while preserving the logical aspect ratio.
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const fit = () => {
      const maxW = el.clientWidth;
      const maxH = Math.max(160, el.clientHeight || maxW);
      let w = maxW;
      let h = (w * H) / W;
      if (h > maxH) {
        h = maxH;
        w = (h * W) / H;
      }
      setDisplay((d) => (Math.abs(d.w - w) < 0.5 && Math.abs(d.h - h) < 0.5 ? d : { w: Math.floor(w), h: Math.floor(h) }));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);

  const selected = section.objects.find((o) => o.id === selectedObjectId) ?? null;

  // Paint: design (shared renderer) + editor-only overlays.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !display.w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(display.w * dpr), ph = Math.round(display.h * dpr);
    if (c.width !== pw || c.height !== ph) {
      c.width = pw;
      c.height = ph;
    }
    const ctx = c.getContext('2d')!;
    const s = k * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.setTransform(s, 0, 0, s, 0, 0);
    renderSectionDesign(ctx, section, assets);

    // Print-area guide: shade what will not be visible on the product.
    if (definition.printArea === 'roof-triangle') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      printAreaPath(ctx, 'roof-triangle', W, H, false);
      ctx.fillStyle = 'rgba(20,24,33,0.45)';
      ctx.fill('evenodd');
      ctx.restore();
    }
    ctx.save();
    printAreaPath(ctx, definition.printArea, W, H);
    ctx.setLineDash([6 / k, 5 / k]);
    ctx.lineWidth = 1.5 / k;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.restore();

    if (selected) {
      const hs = handlePositions(selected, ROTATE_OFFSET_PX / k);
      ctx.save();
      ctx.lineWidth = 1.5 / k;
      ctx.strokeStyle = '#2f7cf6';
      ctx.beginPath();
      ctx.moveTo(hs.nw.x, hs.nw.y);
      ctx.lineTo(hs.ne.x, hs.ne.y);
      ctx.lineTo(hs.se.x, hs.se.y);
      ctx.lineTo(hs.sw.x, hs.sw.y);
      ctx.closePath();
      ctx.stroke();
      const topMid = { x: (hs.nw.x + hs.ne.x) / 2, y: (hs.nw.y + hs.ne.y) / 2 };
      ctx.beginPath();
      ctx.moveTo(topMid.x, topMid.y);
      ctx.lineTo(hs.rotate.x, hs.rotate.y);
      ctx.stroke();
      const r = HANDLE_PX / k;
      for (const key of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'rotate'] as Handle[]) {
        ctx.beginPath();
        if (key === 'rotate') ctx.arc(hs[key].x, hs[key].y, r, 0, Math.PI * 2);
        else ctx.rect(hs[key].x - r, hs[key].y - r, r * 2, r * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [section, assets, selected, display, k, W, H, definition.printArea, assetVersion]);

  const logical = (e: PointerEvent) => screenToLogical(e.clientX, e.clientY, canvasRef.current!.getBoundingClientRect(), W, H);

  const flush = useCallback(() => {
    raf.current = 0;
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    dispatch({ type: 'UPDATE_OBJECT', sectionId: section.sectionId, objectId: p.id, patch: p.patch as never, transient: true });
  }, [dispatch, section.sectionId]);

  const queue = (id: string, patch: Partial<DesignObject>) => {
    pending.current = { id, patch: { ...(pending.current?.id === id ? pending.current.patch : {}), ...patch } };
    if (!raf.current) raf.current = requestAnimationFrame(flush);
  };

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const p = logical(e);
    canvasRef.current!.focus({ preventScroll: true }); // scrolling mid-gesture would shift the pointer mapping
    if (selected) {
      const h = hitHandle(selected, p, HANDLE_PX / k, ROTATE_OFFSET_PX / k);
      if (h) {
        dispatch({ type: 'CHECKPOINT' });
        const center = { x: selected.positionX, y: selected.positionY };
        const local = toLocal(selected, p);
        gesture.current =
          h === 'rotate'
            ? { kind: 'rotate', id: selected.id, center }
            : h === 'e' || h === 'w'
              ? { kind: 'scale-axis', id: selected.id, axis: 'x', center, startScale: selected.scaleX ?? 1, startDist: Math.max(1, Math.abs(local.x)) }
              : h === 'n' || h === 's'
                ? { kind: 'scale-axis', id: selected.id, axis: 'y', center, startScale: selected.scaleY ?? 1, startDist: Math.max(1, Math.abs(local.y)) }
                : { kind: 'scale', id: selected.id, center, startScale: selected.scale, startDist: Math.max(1, Math.hypot(p.x - center.x, p.y - center.y)) };
        canvasRef.current!.setPointerCapture(e.pointerId);
        return;
      }
    }
    const hit = [...sortedObjects(section)].reverse().find((o) => hitObject(o, p, 4 / k));
    if (!hit) {
      onSelect(null);
      return;
    }
    onSelect(hit.id);
    dispatch({ type: 'CHECKPOINT' });
    gesture.current = { kind: 'move', id: hit.id, start: p, origin: { x: hit.positionX, y: hit.positionY } };
    canvasRef.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const g = gesture.current;
    const p = logical(e);
    if (!g) {
      // Hover cursor feedback.
      const c = canvasRef.current!;
      const h = selected ? hitHandle(selected, p, HANDLE_PX / k, ROTATE_OFFSET_PX / k) : null;
      c.style.cursor = h === 'rotate' ? 'grab' : h === 'e' || h === 'w' ? 'ew-resize' : h === 'n' || h === 's' ? 'ns-resize' : h ? 'nwse-resize' : section.objects.some((o) => hitObject(o, p, 4 / k)) ? 'move' : 'default';
      return;
    }
    if (g.kind === 'move') {
      queue(g.id, { positionX: clamp(g.origin.x + p.x - g.start.x, 0, W), positionY: clamp(g.origin.y + p.y - g.start.y, 0, H) });
    } else if (g.kind === 'scale') {
      const d = Math.hypot(p.x - g.center.x, p.y - g.center.y);
      queue(g.id, { scale: clamp(Math.round(((g.startScale * d) / g.startDist) * 1000) / 1000, 0.05, 20) });
    } else if (g.kind === 'scale-axis') {
      const local = selected ? toLocal(selected, p) : { x: 0, y: 0 };
      const d = Math.abs(g.axis === 'x' ? local.x : local.y);
      const value = clamp(Math.round(((g.startScale * d) / g.startDist) * 1000) / 1000, 0.05, 20);
      queue(g.id, g.axis === 'x' ? { scaleX: value } : { scaleY: value });
    } else {
      const deg = (Math.atan2(p.y - g.center.y, p.x - g.center.x) * 180) / Math.PI + 90;
      queue(g.id, { rotation: normaliseRotation(deg, e.shiftKey) });
    }
  };

  const endGesture = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!gesture.current) return;
    gesture.current = null;
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      flush();
    }
    if (canvasRef.current?.hasPointerCapture(e.pointerId)) canvasRef.current.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (!selected) return;
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      dispatch({ type: 'DELETE_OBJECT', sectionId: section.sectionId, objectId: selected.id });
      onSelect(null);
    } else if (nudge[e.key]) {
      e.preventDefault();
      const [dx, dy] = nudge[e.key];
      dispatch({ type: 'UPDATE_OBJECT', sectionId: section.sectionId, objectId: selected.id, patch: { positionX: clamp(selected.positionX + dx, 0, W), positionY: clamp(selected.positionY + dy, 0, H) } });
    } else if (e.key === 'Escape') onSelect(null);
  };

  const onDoubleClick = () => {
    if (selected?.type === 'text') onEditText();
  };

  return (
    <div ref={wrapRef} className="design-canvas-wrap">
      <canvas
        ref={canvasRef}
        className="design-canvas"
        data-testid="design-canvas"
        data-design-width={W}
        data-design-height={H}
        style={{ width: display.w, height: display.h }}
        tabIndex={0}
        role="application"
        aria-label={`2D design editor for ${definition.label}. Click an element to select it, drag to move, use corner handles to resize proportionally, edge handles to resize width or height independently, and the round handle to rotate. Arrow keys nudge, Delete removes.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}
