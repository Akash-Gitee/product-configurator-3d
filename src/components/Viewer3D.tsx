import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { SceneManager, type ModelInfo } from '../three/sceneManager';
import { useConfigurator } from '../state/ConfiguratorContext';
import { useAssetVersion } from '../hooks/useAssetVersion';
import { deriveSceneVisibility, previewNotes } from '../config/products/canopy10x10';

export interface ViewerHandle {
  capture: (width?: number, height?: number, view?: { theta: number; phi: number }) => string | null;
}

type LoadState = { status: 'loading'; progress: number } | { status: 'ready'; info: ModelInfo } | { status: 'error'; message: string };

export const Viewer3D = forwardRef<ViewerHandle>(function Viewer3D(_props, ref) {
  const { product, config, dispatch, selectedSectionId, selectSection, selectionOrigin } = useConfigurator();
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneManager | null>(null);
  const [load, setLoad] = useState<LoadState>({ status: 'loading', progress: 0 });
  const [night, setNight] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const assetVersion = useAssetVersion();
  const selectRef = useRef(selectSection);
  selectRef.current = selectSection;

  // Create / destroy the Three.js scene with the component.
  useEffect(() => {
    const scene = new SceneManager(containerRef.current!, product.sections, {
      onSectionPick: (id) => selectRef.current(id, 'viewer'),
    });
    sceneRef.current = scene;
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __canopyScene?: SceneManager }).__canopyScene = scene;
    }
    return () => {
      sceneRef.current = null;
      scene.dispose();
    };
  }, [product]);

  // (Re)load the model asset.
  const modelAssetId = config.metadata.modelAssetId;
  useEffect(() => {
    const scene = sceneRef.current!;
    const asset = product.modelAssets.find((m) => m.id === modelAssetId) ?? product.modelAssets[0];
    setLoad({ status: 'loading', progress: 0 });
    scene
      .loadModel(asset.url, asset.id, product.footprintMeters, (p) => setLoad({ status: 'loading', progress: p }))
      .then((info) => {
        setLoad({ status: 'ready', info });
        (window as unknown as { __canopyModelInfo?: ModelInfo }).__canopyModelInfo = info; // exposed for e2e tests
      })
      .catch((e: Error) => {
        if (e.name === 'AbortError') return;
        setLoad({ status: 'error', message: e.message || 'Failed to load the 3D model.' });
      });
  }, [modelAssetId, product, reloadNonce]);

  // Configuration → textures (only changed sections are repainted).
  useEffect(() => {
    sceneRef.current?.updateSections(config.sections, config.assets, assetVersion);
  }, [config.sections, config.assets, assetVersion, load.status]);

  // Options → visibility of frame / LEDs / walls.
  useEffect(() => {
    sceneRef.current?.setVisibility(deriveSceneVisibility(config.selectedOptions));
  }, [config.selectedOptions, load.status]);

  // Selected section → highlight and (when chosen from the list) orbit to it.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || load.status !== 'ready') return;
    scene.highlightSection(selectedSectionId);
    if (selectionOrigin === 'list') {
      const def = product.sections.find((s) => s.id === selectedSectionId);
      const vis = deriveSceneVisibility(config.selectedOptions).panels[selectedSectionId];
      const side = vis?.side ?? def?.side;
      if (side) scene.focusSide(side);
    }
    // Intentionally only reacts to selection changes / model readiness, not to every option change.
  }, [selectedSectionId, load.status]);

  useEffect(() => {
    sceneRef.current?.setNightMode(night);
  }, [night]);

  useImperativeHandle(ref, () => ({
    capture: (w, h, view) => (load.status === 'ready' ? (sceneRef.current?.capture(w, h, view) ?? null) : null),
  }), [load.status]);

  const notes = previewNotes(config.selectedOptions);

  return (
    <section className="viewer" aria-label="3D preview">
      <div ref={containerRef} className="viewer-stage" data-testid="viewer-stage" data-state={load.status} />
      {load.status === 'loading' && (
        <div className="viewer-overlay" role="status">
          <div className="spinner" />
          <p>Loading 3D model… {Math.round(load.progress * 100)}%</p>
          <div className="progress"><span style={{ width: `${Math.round(load.progress * 100)}%` }} /></div>
        </div>
      )}
      {load.status === 'error' && (
        <div className="viewer-overlay error" role="alert">
          <p><strong>3D preview unavailable.</strong> {load.message}</p>
          <button className="btn" onClick={() => setReloadNonce((n) => n + 1)}>Retry</button>
        </div>
      )}
      <div className="viewer-toolbar">
        <label className="model-select">
          <span>Model</span>
          <select value={modelAssetId} onChange={(e) => dispatch({ type: 'SET_MODEL_ASSET', modelAssetId: e.target.value })} aria-label="3D model asset">
            {product.modelAssets.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
        <button className="btn ghost small" onClick={() => sceneRef.current?.resetView()} title="Reset camera">Reset view</button>
        <button className={`btn ghost small ${night ? 'active' : ''}`} onClick={() => setNight((n) => !n)} aria-pressed={night} title="Dim the scene to preview the LED frame">
          {night ? 'Day' : 'Night'} preview
        </button>
      </div>
      <div className="viewer-hint">Drag to rotate · Scroll/pinch to zoom · Right-drag to pan · Click a panel to edit it</div>
      {notes.length > 0 && (
        <details className="viewer-notes" open={notesOpen} onToggle={(e) => setNotesOpen((e.target as HTMLDetailsElement).open)}>
          <summary>Preview notes ({notes.length})</summary>
          <ul>
            {notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
});
