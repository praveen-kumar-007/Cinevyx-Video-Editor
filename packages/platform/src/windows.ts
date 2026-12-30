import type { ExportTarget, PlatformKind, ProbeResult } from './types';
import { WebPlatform } from './web';

/** API exposed by the Electron preload script (apps/desktop/preload.cjs). */
export interface CinevyxNativeBridge {
  platform: 'windows';
  pathForFile(file: File): string;
  probe(path: string): Promise<ProbeResult>;
  reveal(path: string): Promise<void>;
  encoders(): Promise<string[]>;
}

export function getNativeBridge(): CinevyxNativeBridge | null {
  return (globalThis as { cinevyxNative?: CinevyxNativeBridge }).cinevyxNative ?? null;
}

export class WindowsPlatform extends WebPlatform {
  override readonly kind: PlatformKind = 'windows';
  protected override nativeExport = true;

  constructor(private readonly bridge: CinevyxNativeBridge) {
    super();
  }

  private async pathOf(target: ExportTarget): Promise<string | null> {
    if (target.location !== 'user-file') return null;
    return this.bridge.pathForFile(await target.handle.getFile()) || null;
  }

  override async deliverExport(target: ExportTarget): Promise<'saved' | 'downloaded' | 'shared'> {
    const path = await this.pathOf(target);
    if (path) {
      await this.bridge.reveal(path);
      return 'saved';
    }
    return super.deliverExport(target);
  }

  override async probeExport(target: ExportTarget): Promise<ProbeResult | null> {
    const path = await this.pathOf(target);
    return path ? this.bridge.probe(path) : null;
  }
}
