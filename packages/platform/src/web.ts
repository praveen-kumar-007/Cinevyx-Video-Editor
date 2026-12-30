import { detectCapabilities, detectEncoders } from './capabilities';
import { openDbClient } from './db/client';
import type { Capabilities, DbClient, ExportTarget, PickSource, Platform, PlatformKind, ProbeResult } from './types';

const MEDIA_ACCEPT = 'video/*,audio/*,image/*,.mkv,.mov,.mts,.m2ts';

/** Browser implementation. The Windows and Android implementations extend it. */
export class WebPlatform implements Platform {
  readonly kind: PlatformKind = 'web';
  protected nativeExport = false;
  private db: Promise<DbClient> | null = null;

  detectEncoders(): Promise<Pick<Capabilities, 'encode' | 'maxEncode'>> {
    return detectEncoders();
  }

  detectCapabilities(): Promise<Capabilities> {
    return detectCapabilities(this.kind, this.nativeExport);
  }

  async mediaSources(): Promise<PickSource[]> {
    return ['files'];
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  pickMediaFiles(_source?: PickSource): Promise<File[]> {
    return this.pick(MEDIA_ACCEPT, true);
  }

  async pickProjectFile(): Promise<File | null> {
    // Android's picker does not know the .cinevyx extension, so generic types are accepted too.
    return (await this.pick('.cinevyx,application/zip,application/octet-stream', false))[0] ?? null;
  }

  protected pick(accept: string, multiple: boolean): Promise<File[]> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = multiple;
      input.accept = accept;
      input.style.display = 'none';
      document.body.appendChild(input);
      const done = (files: File[]) => {
        input.remove();
        resolve(files);
      };
      input.addEventListener('change', () => done(Array.from(input.files ?? [])));
      input.addEventListener('cancel', () => done([]));
      input.click();
    });
  }

  async createExportTarget(suggestedName: string, mime: string, description = 'Video'): Promise<ExportTarget | null> {
    const picker = (globalThis as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
    if (picker && this.useSavePicker()) {
      try {
        const ext = suggestedName.slice(suggestedName.lastIndexOf('.'));
        const handle = await picker({ suggestedName, types: [{ description, accept: { [mime]: [ext] } }] });
        return { handle, name: handle.name, location: 'user-file' };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        // Picker blocked (for example no user gesture): fall through to app storage.
      }
    }
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('exports', { create: true });
    const handle = await dir.getFileHandle(suggestedName, { create: true });
    return { handle, name: suggestedName, location: 'app-storage' };
  }

  protected useSavePicker(): boolean {
    return true;
  }

  async deliverExport(target: ExportTarget): Promise<'saved' | 'downloaded' | 'shared'> {
    if (target.location === 'user-file') return 'saved';
    // The File is backed by disk storage, so this does not load the video into memory.
    const file = await target.handle.getFile();
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = target.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'downloaded';
  }

  async probeExport(_target: ExportTarget): Promise<ProbeResult | null> {
    return null;
  }

  openDb(): Promise<DbClient> {
    this.db ??= openDbClient();
    return this.db;
  }
}
