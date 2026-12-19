import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import type { ProductDefinition } from '../config/productTypes';
import type { ProductConfiguration } from '../types/configuration';
import { activeSections, createConfiguration } from './configFactory';
import { configReducer, type ConfigAction, type HistoryState } from './configReducer';
import { deserializeConfiguration, serializeConfiguration } from './serialization';
import { BASE_CURRENCY, isSupportedCurrency, type CurrencyCode } from '../services/pricing/engine';

const STORAGE_KEY = 'canopy-configurator:v1';
const CURRENCY_KEY = 'canopy-configurator:currency';

/** ?currency=INR in the URL wins (useful for embedding), then the saved choice, then USD. */
function initialCurrency(): CurrencyCode {
  try {
    const fromUrl = new URLSearchParams(location.search).get('currency')?.toUpperCase();
    if (isSupportedCurrency(fromUrl)) return fromUrl;
    const saved = localStorage.getItem(CURRENCY_KEY);
    if (isSupportedCurrency(saved)) return saved;
  } catch {
    /* storage unavailable (e.g. partitioned iframe) */
  }
  return BASE_CURRENCY;
}

interface ConfiguratorValue {
  product: ProductDefinition;
  config: ProductConfiguration;
  dispatch: (a: ConfigAction) => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Section being edited (UI state – not part of the configuration). */
  selectedSectionId: string;
  selectSection: (id: string, origin?: 'list' | 'viewer') => void;
  selectionOrigin: 'list' | 'viewer';
  selectedObjectId: string | null;
  selectObject: (id: string | null) => void;
  persistenceWarning: string | null;
  /** Display/quote currency – a shopper preference, deliberately NOT part of the design configuration. */
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
}

const Ctx = createContext<ConfiguratorValue | null>(null);

function loadInitial(product: ProductDefinition): ProductConfiguration {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return deserializeConfiguration(raw, product);
  } catch (e) {
    console.warn('Saved configuration could not be restored, starting fresh.', e);
  }
  return createConfiguration(product);
}

export function ConfiguratorProvider({ product, children }: { product: ProductDefinition; children: ReactNode }) {
  const reducer = useMemo(() => configReducer(product), [product]);
  const [state, rawDispatch] = useReducer(reducer, undefined, (): HistoryState => ({ past: [], present: loadInitial(product), future: [] }));
  const config = state.present;
  const [selectedSectionId, setSelectedSectionId] = useState(product.sections[0].id);
  const [selectionOrigin, setSelectionOrigin] = useState<'list' | 'viewer'>('list');
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [persistenceWarning, setPersistenceWarning] = useState<string | null>(null);
  const [currency, setCurrencyState] = useState<CurrencyCode>(initialCurrency);

  const setCurrency = useCallback((c: CurrencyCode) => {
    setCurrencyState(c);
    try {
      localStorage.setItem(CURRENCY_KEY, c);
    } catch {
      /* non-fatal */
    }
  }, []);

  const dispatch = useCallback((a: ConfigAction) => rawDispatch(a), []);

  // If the selected section becomes inactive (e.g. side walls removed), fall back to the first section.
  useEffect(() => {
    const active = activeSections(product, config);
    if (!active.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(active[0].id);
      setSelectedObjectId(null);
    }
  }, [config.selectedOptions, product, selectedSectionId, config]);

  // Drop object selection if the object disappears (undo, delete, reset).
  useEffect(() => {
    if (selectedObjectId && !config.sections[selectedSectionId]?.objects.some((o) => o.id === selectedObjectId)) setSelectedObjectId(null);
  }, [config.sections, selectedSectionId, selectedObjectId]);

  // Debounced autosave to localStorage.
  const saveTimer = useRef<number>(0);
  useEffect(() => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, serializeConfiguration(config));
        setPersistenceWarning(null);
      } catch {
        setPersistenceWarning('Design is too large to autosave in this browser. Use “Save design” to download it.');
      }
    }, 600);
    return () => window.clearTimeout(saveTimer.current);
  }, [config]);

  // Expose live state for debugging / automated tests (dev builds or ?debug only).
  if (import.meta.env.DEV || (typeof location !== 'undefined' && location.search.includes('debug'))) {
    (window as unknown as { __canopyConfig?: ProductConfiguration }).__canopyConfig = config;
  }

  const selectSection = useCallback((id: string, origin: 'list' | 'viewer' = 'list') => {
    setSelectedSectionId(id);
    setSelectionOrigin(origin);
    setSelectedObjectId(null);
  }, []);

  const value: ConfiguratorValue = {
    product,
    config,
    dispatch,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    selectedSectionId,
    selectSection,
    selectionOrigin,
    selectedObjectId,
    selectObject: setSelectedObjectId,
    persistenceWarning,
    currency,
    setCurrency,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useConfigurator(): ConfiguratorValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useConfigurator must be used inside ConfiguratorProvider');
  return v;
}

export function clearSavedConfiguration() {
  localStorage.removeItem(STORAGE_KEY);
}
