import { useConfigurator } from '../state/ConfiguratorContext';
import { MOCK_PRICING_TABLE } from '../services/pricing/pricingTable';
import { convertListPrice, type CurrencyCode } from '../services/pricing/engine';
import { formatMoney } from '../services/pricing/client';

/**
 * Indicative add-on prices shown next to option values, converted with the same rule the pricing
 * service uses. The authoritative total always comes from the pricing API.
 */
function hint(groupId: string, valueId: string, currency: CurrencyCode): string | null {
  const t = MOCK_PRICING_TABLE as unknown as Record<string, Record<string, { price: number }>>;
  const p = t[groupId]?.[valueId]?.price;
  return p ? `+${formatMoney(convertListPrice(p, currency), currency)}` : null;
}

export function OptionsPanel() {
  const { product, config, dispatch, currency } = useConfigurator();
  return (
    <section className="panel options" aria-label="Product options">
      {product.optionGroups.map((g) => (
        <fieldset key={g.id} className="option-group" data-testid={`option-group-${g.id}`}>
          <legend>
            {g.label}
            <span className="legend-value">{g.values.find((v) => v.id === config.selectedOptions[g.id])?.label}</span>
          </legend>
          <div className="option-list">
            {g.values.map((v) => {
              const on = config.selectedOptions[g.id] === v.id;
              const h = hint(g.id, v.id, currency);
              return (
                <label key={v.id} className={`option ${on ? 'on' : ''}`}>
                  <input type="radio" name={g.id} value={v.id} checked={on} onChange={() => dispatch({ type: 'SET_OPTION', groupId: g.id, valueId: v.id })} />
                  <span className="option-label">{v.label}</span>
                  {h && <span className="option-price">{h}</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </section>
  );
}
