import { useRef, useState, type ChangeEvent } from 'react';
import { useConfigurator } from '../state/ConfiguratorContext';
import { activeSections } from '../state/configFactory';
import { DesignCanvas } from '../editor/DesignCanvas';
import { createImageObject, createTextObject } from '../editor/objectFactory';
import { processImageUpload, ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES } from '../services/assets/imageUpload';
import { ObjectProperties } from './ObjectProperties';
import { LayerList } from './LayerList';

const SWATCHES = ['#ffffff', '#111111', '#1d2433', '#c8102e', '#e8501c', '#f2a72d', '#ffd400', '#2e8b57', '#0b6e4f', '#1f5fbf', '#0a2a66', '#6b2fa3', '#8a8f98', '#d9d4c7'];

export function EditorPanel() {
  const { product, config, dispatch, selectedSectionId, selectedObjectId, selectObject, canUndo, canRedo } = useConfigurator();
  const def = product.sections.find((s) => s.id === selectedSectionId)!;
  const section = config.sections[selectedSectionId];
  const fileRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const siblings = activeSections(product, config).filter((s) => s.group === def.group && s.id !== def.id);
  const selectedObject = section.objects.find((o) => o.id === selectedObjectId) ?? null;

  const addText = () => {
    const obj = createTextObject(section, def.printArea);
    dispatch({ type: 'ADD_OBJECT', sectionId: section.sectionId, object: obj });
    selectObject(obj.id);
    requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.select();
    });
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const asset = await processImageUpload(file);
      const obj = createImageObject(section, def.printArea, asset);
      dispatch({ type: 'ADD_OBJECT', sectionId: section.sectionId, object: obj, asset });
      selectObject(obj.id);
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const resetSection = () => {
    if (section.objects.length && !window.confirm(`Reset the design of “${def.label}”? This removes its background colour and all ${section.objects.length} element(s).`)) return;
    dispatch({ type: 'RESET_SECTION', sectionId: section.sectionId });
    selectObject(null);
  };

  return (
    <section className="panel editor-panel" aria-label="2D design editor">
      <header className="editor-head">
        <div>
          <p className="eyebrow">Editing · {def.group}</p>
          <h2 data-testid="editor-section-title">{def.label}</h2>
          <p className="muted small">
            Print area {def.designWidth}×{def.designHeight} design units
            {def.geometrySource === 'procedural' && <span className="badge warn" title="This surface is not part of the supplied 3D model; it is generated for preview.">Procedural preview</span>}
          </p>
        </div>
        <button className="btn ghost small" onClick={resetSection} data-testid="reset-section">Reset section</button>
      </header>

      <div className="tool-row" role="toolbar" aria-label="Design tools">
        <button className="btn" onClick={addText} data-testid="add-text">＋ Text</button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={uploading} data-testid="add-image">
          {uploading ? 'Processing…' : '＋ Image / logo'}
        </button>
        <input ref={fileRef} type="file" hidden accept={ACCEPTED_IMAGE_TYPES.join(',')} onChange={onFile} data-testid="image-input" />
        <div className="spacer" />
        <button className="btn ghost small" disabled={!canUndo} onClick={() => dispatch({ type: 'UNDO' })} title="Undo (Ctrl+Z)">Undo</button>
        <button className="btn ghost small" disabled={!canRedo} onClick={() => dispatch({ type: 'REDO' })} title="Redo (Ctrl+Shift+Z)">Redo</button>
      </div>
      {uploadError && <p className="alert error" role="alert">{uploadError}</p>}
      <p className="muted tiny">PNG, JPG, WEBP or SVG · max {MAX_UPLOAD_BYTES / 1048576} MB · large images are resized to 2048 px.</p>

      <div className="bg-row">
        <label className="color-field">
          <span>Background</span>
          <input type="color" value={section.backgroundColor} onChange={(e) => dispatch({ type: 'SET_BACKGROUND', sectionId: section.sectionId, color: e.target.value })} data-testid="bg-color" aria-label="Background colour" />
          <code>{section.backgroundColor.toUpperCase()}</code>
        </label>
        <div className="swatches" role="group" aria-label="Colour presets">
          {SWATCHES.map((c) => (
            <button
              key={c}
              className={`swatch ${c === section.backgroundColor.toLowerCase() ? 'on' : ''}`}
              style={{ background: c }}
              title={c}
              aria-label={`Background ${c}`}
              onClick={() => dispatch({ type: 'SET_BACKGROUND', sectionId: section.sectionId, color: c })}
            />
          ))}
        </div>
      </div>
      {siblings.length > 0 && (
        <div className="tool-row compact">
          <button className="btn ghost small" onClick={() => dispatch({ type: 'APPLY_BACKGROUND_TO_GROUP', sectionIds: siblings.map((s) => s.id), color: section.backgroundColor })}>
            Apply colour to all {def.group.toLowerCase()}
          </button>
          <button
            className="btn ghost small"
            onClick={() => {
              if (window.confirm(`Replace the designs of the other ${def.group.toLowerCase()} with this one?`))
                dispatch({ type: 'COPY_SECTION_DESIGN', from: section.sectionId, to: siblings.map((s) => s.id) });
            }}
          >
            Copy design to all {def.group.toLowerCase()}
          </button>
        </div>
      )}

      <DesignCanvas
        section={section}
        definition={def}
        assets={config.assets}
        selectedObjectId={selectedObjectId}
        onSelect={selectObject}
        dispatch={dispatch}
        onEditText={() => textRef.current?.focus()}
      />
      {def.printArea === 'roof-triangle' && <p className="muted tiny">Only the triangle is printed on the roof panel; the shaded corners are not visible on the tent.</p>}

      {section.objects.length === 0 ? (
        <div className="empty">No elements yet. Add text or upload a logo – changes appear on the 3D tent instantly.</div>
      ) : (
        <>
          {selectedObject ? (
            <ObjectProperties key={selectedObject.id} section={section} object={selectedObject} textRef={textRef} />
          ) : (
            <p className="muted small">Select an element on the canvas or in the list to edit it.</p>
          )}
          <LayerList section={section} />
        </>
      )}
    </section>
  );
}
