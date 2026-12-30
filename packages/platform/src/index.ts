import { AndroidPlatform, getCapacitor } from './android';
import type { Platform } from './types';
import { WebPlatform } from './web';
import { WindowsPlatform, getNativeBridge } from './windows';

export * from './types';
export { findProblems } from './capabilities';

let instance: Platform | null = null;

/** The one place that decides which platform implementation is active. */
export function getPlatform(): Platform {
  if (instance) return instance;
  const bridge = getNativeBridge();
  const cap = getCapacitor();
  instance = bridge ? new WindowsPlatform(bridge) : cap ? new AndroidPlatform(cap) : new WebPlatform();
  return instance;
}
