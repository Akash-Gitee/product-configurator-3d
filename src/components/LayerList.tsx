import { useConfigurator } from '../state/ConfiguratorContext';
import type { SectionConfiguration } from '../types/configuration';
import { sortedObjects } from '../editor/renderDesign';

export function LayerList({ section }: { section: SectionConfiguration }) {
  const { selectedObjectId, selectObject } = useConfigurator();
  const layers = [...sortedObjects(section)].reverse();
  return (
    <div className="layers">
      <p className="eyebrow">Elements ({layers.length})</p>
      <ul data-testid="layer-list">
        {layers.map((o) => (
          <li key={o.id}>
            <button className={`layer ${o.id === selectedObjectId ? 'on' : ''}`} onClick={() => selectObject(o.id)} aria-pressed={o.id === selectedObjectId}>
              <span className="layer-type">{o.type === 'text' ? 'T' : '▣'}</span>
              <span className="layer-name">{o.type === 'text' ? o.content || '(empty text)' : o.content}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
