import type { RefObject } from 'react';
import { useConfigurator } from '../state/ConfiguratorContext';
import type { DesignObject, SectionConfiguration, TextDesignObject } from '../types/configuration';
import type { DesignObjectPatch } from '../state/configReducer';
import { FONT_FAMILIES, remeasureText } from '../editor/objectFactory';
import { uid } from '../state/configFactory';

interface Props {
  section: SectionConfiguration;
  object: DesignObject;
  textRef: RefObject<HTMLTextAreaElement>;
}

function Num({ label, value, onChange, step = 1, min, max, testId }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; testId?: string }) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0}
        step={step}
        min={min}
        max={max}
        data-testid={testId}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(min !== undefined || max !== undefined ? Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)) : v);
        }}
      />
    </label>
  );
}

export function ObjectProperties({ section, object: o, textRef }: Props) {
  const { dispatch, selectObject, product, selectedSectionId } = useConfigurator();
  const def = product.sections.find((s) => s.id === selectedSectionId)!;
  const update = (patch: DesignObjectPatch) => dispatch({ type: 'UPDATE_OBJECT', sectionId: section.sectionId, objectId: o.id, patch });
  const updateText = (patch: Partial<TextDesignObject>) => update(remeasureText(o as TextDesignObject, patch) as DesignObjectPatch);

  const duplicate = () => {
    const copy = { ...o, id: uid(o.type === 'text' ? 'txt' : 'img'), positionX: Math.min(section.designWidth, o.positionX + 30), positionY: Math.min(section.designHeight, o.positionY + 30) };
    dispatch({ type: 'ADD_OBJECT', sectionId: section.sectionId, object: copy });
    selectObject(copy.id);
  };

  return (
    <div className="props" data-testid="object-properties" aria-label="Selected element properties">
      <div className="props-head">
        <strong>{o.type === 'text' ? 'Text' : 'Image'}</strong>
        <div className="props-actions">
          <button className="btn ghost small" onClick={() => dispatch({ type: 'REORDER_OBJECT', sectionId: section.sectionId, objectId: o.id, direction: 'up' })} title="Bring forward">▲</button>
          <button className="btn ghost small" onClick={() => dispatch({ type: 'REORDER_OBJECT', sectionId: section.sectionId, objectId: o.id, direction: 'down' })} title="Send backward">▼</button>
          <button className="btn ghost small" onClick={duplicate}>Duplicate</button>
          <button
            className="btn danger small"
            data-testid="delete-object"
            onClick={() => {
              dispatch({ type: 'DELETE_OBJECT', sectionId: section.sectionId, objectId: o.id });
              selectObject(null);
            }}
          >
            Delete
          </button>
        </div>
      </div>

      {o.type === 'text' ? (
        <>
          <label className="field">
            <span>Text</span>
            <textarea ref={textRef} rows={2} value={o.content} maxLength={200} data-testid="text-content" onChange={(e) => updateText({ content: e.target.value })} />
          </label>
          <div className="grid-3">
            <label className="field">
              <span>Font</span>
              <select value={o.fontFamily} onChange={(e) => updateText({ fontFamily: e.target.value })}>
                {FONT_FAMILIES.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
              </select>
            </label>
            <Num label="Size" value={o.fontSize} min={8} max={600} onChange={(v) => updateText({ fontSize: v })} testId="font-size" />
            <label className="field">
              <span>Colour</span>
              <input type="color" value={o.color} onChange={(e) => update({ color: e.target.value })} data-testid="text-color" />
            </label>
          </div>
          <div className="seg-row">
            <button className={`seg ${o.fontWeight === 700 ? 'on' : ''}`} aria-pressed={o.fontWeight === 700} onClick={() => updateText({ fontWeight: o.fontWeight === 700 ? 400 : 700 })}><b>B</b></button>
            <button className={`seg ${o.fontStyle === 'italic' ? 'on' : ''}`} aria-pressed={o.fontStyle === 'italic'} onClick={() => updateText({ fontStyle: o.fontStyle === 'italic' ? 'normal' : 'italic' })}><i>I</i></button>
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={`seg ${o.textAlign === a ? 'on' : ''}`} aria-pressed={o.textAlign === a} onClick={() => update({ textAlign: a })}>{a[0].toUpperCase()}</button>
            ))}
            <label className="inline-check">
              <input type="checkbox" checked={!!o.strokeColor} onChange={(e) => update({ strokeColor: e.target.checked ? '#000000' : null, strokeWidth: e.target.checked ? Math.max(2, Math.round(o.fontSize / 20)) : 0 })} />
              Outline
            </label>
            {o.strokeColor && <input type="color" value={o.strokeColor} onChange={(e) => update({ strokeColor: e.target.value })} aria-label="Outline colour" />}
          </div>
        </>
      ) : (
        <p className="muted small file-name" title={o.content}>File: {o.content}</p>
      )}

      <div className="grid-4">
        <Num label="X" value={o.positionX} min={0} max={section.designWidth} onChange={(v) => update({ positionX: v })} testId="pos-x" />
        <Num label="Y" value={o.positionY} min={0} max={section.designHeight} onChange={(v) => update({ positionY: v })} testId="pos-y" />
        <Num label="Rotate°" value={o.rotation} min={-180} max={180} onChange={(v) => update({ rotation: v })} testId="rotation" />
        <Num label="Scale" value={o.scale} step={0.05} min={0.05} max={20} onChange={(v) => update({ scale: v })} testId="scale" />
      </div>
      <div className="props-foot">
        <span className="muted tiny">
          Size {Math.round(o.width * o.scale * (o.scaleX ?? 1))} × {Math.round(o.height * o.scale * (o.scaleY ?? 1))} units
        </span>
        <label className="range">
          <span className="tiny">Opacity</span>
          <input type="range" min={0.1} max={1} step={0.05} value={o.opacity} onChange={(e) => update({ opacity: parseFloat(e.target.value) })} />
        </label>
        <button className="btn ghost small" onClick={() => update({ positionX: section.designWidth / 2, positionY: def.printArea === 'roof-triangle' ? section.designHeight * 0.66 : section.designHeight / 2 })}>Centre</button>
        <button className="btn ghost small" onClick={() => update({ rotation: 0 })}>Straighten</button>
      </div>
    </div>
  );
}
