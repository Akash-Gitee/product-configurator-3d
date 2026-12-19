import { useSyncExternalStore } from 'react';
import { getAssetVersion, subscribeAssetLoads } from '../services/assets/imageCache';

/** Re-renders when any uploaded image finishes decoding. */
export function useAssetVersion(): number {
  return useSyncExternalStore(subscribeAssetLoads, getAssetVersion);
}
