import { memo, useEffect, useRef } from 'react';
import { useConfigurator } from '../state/ConfiguratorContext';
import { activeSections } from '../state/configFactory';
import type { AssetRecord, SectionConfiguration } from '../types/configuration';
import type { SectionDefinition, SectionGroup } from '../config/productTypes';
import { printAreaPath, renderSectionDesign } from '../editor/renderDesign';
import { useAssetVersion } from '../hooks/useAssetVersion';

const Thumb = memo(function Thumb({ section, def, assets, assetVersion }: { section: SectionConfiguration; def: SectionDefinition; assets: Record<string, AssetRecord>; assetVersion: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const w = 72;
    const k = w / section.designWidth;
    c.width = w * 2;
    c.height = Math.max(8, Math.round(section.designHeight * k)) * 2;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(k * 2, 0, 0, k * 2, 0, 0);
    if (def.printArea === 'roof-triangle') {
      printAreaPath(ctx, 'roof-triangle', section.designWidth, section.designHeight);
      ctx.clip();
    }
    renderSectionDesign(ctx, section, assets);
  }, [section, assets, def.printArea, assetVersion]);
  return <canvas ref={ref} className="thumb" aria-hidden />;
});

export function SectionList() {
  const { product, config, selectedSectionId, selectSection } = useConfigurator();
  const assetVersion = useAssetVersion();
  const active = activeSections(product, config);
  const groups = [...new Set(active.map((s) => s.group))] as SectionGroup[];
  return (
    <section className="panel sections" aria-label="Customisable sections">
      <h3 className="panel-title">Design sections</h3>
      <p className="muted tiny">Each panel has its own independent design. Click a panel here or on the 3D tent.</p>
      {groups.map((g) => (
        <div key={g} className="section-group">
          <p className="eyebrow">{g}</p>
          <div className="section-grid">
            {active
              .filter((s) => s.group === g)
              .map((s) => {
                const sec = config.sections[s.id];
                const n = sec.objects.length;
                return (
                  <button
                    key={s.id}
                    className={`section-item ${s.id === selectedSectionId ? 'on' : ''}`}
                    onClick={() => selectSection(s.id, 'list')}
                    aria-pressed={s.id === selectedSectionId}
                    data-testid={`section-${s.id}`}
                  >
                    <Thumb section={sec} def={s} assets={config.assets} assetVersion={assetVersion} />
                    <span className="section-name">{s.shortLabel}</span>
                    <span className="section-meta">{n ? `${n} element${n > 1 ? 's' : ''}` : 'Colour only'}</span>
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </section>
  );
}
