import type { ExportTarget, PickSource, PlatformKind } from './types';
import { WebPlatform } from './web';

interface CapacitorGlobal {
  getPlatform(): string;
  Plugins: Record<string, unknown>;
}

/** Kotlin plugin in apps/android (CinevyxFilesPlugin). */
interface CinevyxFilesPlugin {
  beginSave(o: { name: string; mime: string }): Promise<{ id: string }>;
  appendChunk(o: { id: string; base64: string }): Promise<void>;
  finishSave(o: { id: string; share: boolean }): Promise<{ uri: string }>;
  mediaSources(): Promise<{ gallery: boolean }>;
  setPickSource(o: { source: PickSource }): Promise<void>;
}

export function getCapacitor(): CapacitorGlobal | null {
  const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
  return cap && cap.getPlatform() === 'android' ? cap : null;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class AndroidPlatform extends WebPlatform {
  override readonly kind: PlatformKind = 'android';

  constructor(private readonly cap: CapacitorGlobal) {
    super();
  }

  private get files(): CinevyxFilesPlugin | undefined {
    return this.cap.Plugins['CinevyxFiles'] as CinevyxFilesPlugin | undefined;
  }

  /** The gallery is offered when the phone has a photo picker; otherwise only the Files app. */
  override async mediaSources(): Promise<PickSource[]> {
    try {
      return (await this.files?.mediaSources())?.gallery ? ['gallery', 'files'] : ['files'];
    } catch {
      return ['files'];
    }
  }

  override async pickMediaFiles(source: PickSource = 'files'): Promise<File[]> {
    try {
      // Tells the app shell where the chooser that opens next should go.
      await this.files?.setPickSource({ source });
    } catch {
      source = 'files';
    }
    return source === 'gallery' ? this.pick('image/*,video/*', true) : super.pickMediaFiles();
  }

  /** The Android WebView has no save picker; exports go to app storage, then to Movies/Cinevyx. */
  protected override useSavePicker(): boolean {
    return false;
  }

  override async deliverExport(target: ExportTarget): Promise<'saved' | 'downloaded' | 'shared'> {
    const files = this.cap.Plugins['CinevyxFiles'] as CinevyxFilesPlugin | undefined;
    if (!files) throw new Error('CinevyxFiles plugin missing');
    const file = await target.handle.getFile();
    const { id } = await files.beginSave({ name: target.name, mime: file.type || 'video/mp4' });
    const CHUNK = 3 * 256 * 1024; // multiple of 3 so base64 chunks join cleanly
    for (let off = 0; off < file.size; off += CHUNK) {
      const buf = new Uint8Array(await file.slice(off, off + CHUNK).arrayBuffer());
      await files.appendChunk({ id, base64: toBase64(buf) });
    }
    await files.finishSave({ id, share: true });
    return 'shared';
  }
}
