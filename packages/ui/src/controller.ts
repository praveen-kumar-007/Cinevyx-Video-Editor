import {
  type AnimProp, type Asset, type Clip, type Command, type Cue, EditError, captionCues, clipKeyTimes, defaultText, findSilences, groupWords, isFiller, transcriptWords, parseSubtitles, sub, toAss, toSrt, toVtt, type Id, type Project, ProjectFormatError, type Rational, ZERO, add, applyCommand, canRedo, canUndo,
  clamp, clipEnd, crc32End, crc32Start, crc32Update, createHistory, createProject, createTrack, execute, findClip, frameAt, frameTime, fromSeconds, gt, gte, isFree, lt, makeAdjustClip, makeMediaClip, makeTextClip, max, mul, sourceTime,
  newId, parseProject, projectDuration, rat, readZipDirectory, redo, serializeProject, snapToFrame, toSeconds, undo, withFreshIds, withLinked, writeZip,
  ZipError, type ZipSource,
} from '@cinevyx/core';
import { EngineClient, EngineError, type ExportSettings, type FxDef, type MediaInfo, type RendererBackend, type Snapshot, getFx, instantiateFx, registerBuiltinFx } from '@cinevyx/engine';
import { SpeechToText, type SttModel } from '@cinevyx/ai';
import { type DbClient, type ExportTarget, findProblems, getPlatform, type PickSource } from '@cinevyx/platform';
import { type Lang, type MessageKey, isMessageKey } from './i18n';
import { type AssetUi, type Notice, type ProjectSummary, selectProject, useStore } from './store';

export type ExportFormat = 'mp4-avc' | 'webm-vp9' | 'mp4-av1' | 'webm-av1' | 'm4a-aac' | 'wav-pcm';

/** Container and video codec of each export format. AV1 and VP9 need fewer bits than H.264 for the same picture. */
export const FORMATS: Record<ExportFormat, { container: 'mp4' | 'webm' | 'm4a' | 'wav'; codec: 'avc' | 'vp9' | 'av1'; bits: number }> = {
  'mp4-avc': { container: 'mp4', codec: 'avc', bits: 1 },
  'webm-vp9': { container: 'webm', codec: 'vp9', bits: 0.7 },
  'mp4-av1': { container: 'mp4', codec: 'av1', bits: 0.55 },
  'webm-av1': { container: 'webm', codec: 'av1', bits: 0.55 },
  'm4a-aac': { container: 'm4a', codec: 'avc', bits: 1 },
  'wav-pcm': { container: 'wav', codec: 'avc', bits: 1 },
};

export interface ExportChoice {
  /** Length of the output's short side in pixels ("1080" means 1080p), or null for the canvas size. */
  shortSide: number | null;
  /** The last two are sound only. */
  format: ExportFormat;
  /** Multiplier on the default bitrate: 1 is standard, 1.5 is high. */
  quality: number;
}

registerBuiltinFx();

const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
const IMAGE_SECONDS = 5;

function toNotice(err: unknown): Notice {
  if (err instanceof EngineError) {
    const key = `error.${err.code}`;
    if (isMessageKey(key)) return { kind: 'error', key };
  }
  if (err instanceof EditError) {
    const key = `edit.${err.code}`;
    if (isMessageKey(key)) return { kind: 'error', key };
  }
  if (err instanceof ZipError) return { kind: 'error', key: 'error.project-not-a-project' };
  if (err instanceof ProjectFormatError) {
    const key = `error.project-${err.code}`;
    if (isMessageKey(key)) return { kind: 'error', key };
  }
  return { kind: 'error', key: 'error.generic', vars: { msg: err instanceof Error ? err.message : String(err) } };
}

const emptyAssetUi = (status: AssetUi['status']): AssetUi => ({
  sprite: null, spriteCount: 0, spriteStepSec: 1, spriteTileW: 0, spriteTileH: 0, posterUrl: null, peaks: null, peaksPerSecond: 50, status,
});

async function mediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('media', { create: true });
}

/**
 * Owns the engine, platform and database. Components call these methods and read the store;
 * every change to the project goes through `edit`, which records it for undo.
 */
class Controller {
  readonly canvas = document.createElement('canvas');
  private engine: EngineClient | null = null;
  private db: DbClient | null = null;
  private started = false;
  private readonly platform = getPlatform();
  private readonly set = useStore.setState;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private draftBase: Project | null = null;
  private draftFrame = 0;

  private get state() {
    return useStore.getState();
  }

  get project(): Project | null {
    return this.state.history?.present ?? null;
  }

  // ---------------------------------------------------------------- start-up

  /** Settles when the encoders have been asked what they support (formats and sizes up to 16K). */
  limits: Promise<void> = Promise.resolve();

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.canvas.className = 'cx-preview-canvas';
    try {
      const caps = await this.platform.detectCapabilities();
      const problems = findProblems(caps);
      this.set({ caps, problems });
      void this.platform.mediaSources().then((pickSources) => this.set({ pickSources }), () => undefined);
      // Asked in a worker beside start-up, so the first screen does not wait for the answer.
      this.limits = this.platform.detectEncoders().then(
        (support) => {
          const now = this.state.caps;
          if (!now) return;
          const next = { ...now, ...support };
          this.set({ caps: next, problems: findProblems(next) });
        },
        () => undefined,
      );
      if (!problems.some((p) => p.blocking)) {
        const prefer = new URLSearchParams(location.search).get('gpu') as RendererBackend | null;
        this.engine = new EngineClient(
          this.canvas,
          {
            onTime: (time) => this.set({ time }),
            onPlayingChange: (playing) => this.set({ playing }),
            onError: (message) => this.notify({ kind: 'error', key: 'error.generic', vars: { msg: message } }),
          },
          prefer === 'webgl2' || prefer === 'webgpu' ? prefer : undefined,
          // A phone screen shows the preview about 1000 pixels wide at most; drawing fewer pixels keeps effects smooth there.
          caps.touch && Math.min(screen.width, screen.height) < 600 ? 960 : 1280,
        );
        const { backend } = await this.engine.ready;
        this.set({ backend });
      }
      try {
        this.db = await this.platform.openDb();
        this.set({ dbPersistent: this.db.persistent });
        await this.refreshProjects();
      } catch (err) {
        console.warn('[db] unavailable:', err);
        this.set({ dbPersistent: false });
      }
    } catch (err) {
      this.notify(toNotice(err));
    } finally {
      this.set({ booting: false });
    }
    window.addEventListener('pagehide', () => void this.saveNow());
    // The sound device is started on the first interaction, not on the first Play, where its delay would be felt.
    const warm = () => {
      this.engine?.warmAudio();
      window.removeEventListener('pointerdown', warm, true);
      window.removeEventListener('keydown', warm, true);
    };
    window.addEventListener('pointerdown', warm, true);
    window.addEventListener('keydown', warm, true);
  }

  notify(notice: Notice | null): void {
    this.set({ notice });
  }

  info(key: MessageKey, vars?: Record<string, string | number>): void {
    this.set({ notice: { kind: 'info', key, vars } });
  }

  setLang(lang: Lang): void {
    try {
      localStorage.setItem('cinevyx.lang', lang);
    } catch {
      /* storage blocked: language just is not remembered */
    }
    document.documentElement.lang = lang;
    this.set({ lang });
  }

  // ---------------------------------------------------------------- projects

  async refreshProjects(): Promise<void> {
    if (!this.db) return;
    const rows = await this.db.exec('SELECT id, name, doc, updated_at FROM projects ORDER BY updated_at DESC');
    const projects: ProjectSummary[] = [];
    for (const r of rows) {
      try {
        const p = parseProject(String(r['doc']));
        projects.push({ id: p.id, name: p.name, updatedAt: Number(r['updated_at']), width: p.canvas.width, height: p.canvas.height, durationSec: toSeconds(projectDuration(p)) });
      } catch {
        /* unreadable row: leave it out of the list rather than fail the whole screen */
      }
    }
    this.set({ projects });
  }

  async newProject(name: string, canvas: { width: number; height: number }): Promise<void> {
    const project = createProject(name, canvas);
    if (this.db) {
      const now = Date.now();
      await this.db.exec('INSERT INTO projects (id, name, format_version, doc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
        project.id, project.name, project.formatVersion, serializeProject(project), now, now,
      ]);
    }
    await this.enterProject(project);
  }

  async openProject(id: Id): Promise<void> {
    if (!this.db) return;
    try {
      const rows = await this.db.exec('SELECT doc FROM projects WHERE id = ?', [id]);
      if (!rows[0]) return;
      const doc = String(rows[0]['doc']);
      const project = parseProject(doc);
      // Keep a restore point from each time the project is opened (last 20 kept).
      await this.db.exec("INSERT INTO snapshots (project_id, label, kind, doc, created_at) VALUES (?, NULL, 'open', ?, ?)", [id, doc, Date.now()]);
      await this.db.exec("DELETE FROM snapshots WHERE project_id = ? AND kind = 'open' AND id NOT IN (SELECT id FROM snapshots WHERE project_id = ? AND kind = 'open' ORDER BY id DESC LIMIT 20)", [id, id]);
      await this.enterProject(project);
    } catch (err) {
      this.notify(toNotice(err));
    }
  }

  private async enterProject(project: Project): Promise<void> {
    this.set({
      view: 'editor', history: createHistory(project), draft: null, selection: [], time: ZERO, assetUi: {}, importing: [],
      saveState: 'saved', exportState: { phase: 'idle' }, exportOpen: false, phoneTab: null,
    });
    // Re-open each asset's file from app storage; anything missing is marked offline.
    let dir: FileSystemDirectoryHandle | null = null;
    try {
      dir = await mediaDir();
    } catch {
      dir = null;
    }
    await Promise.all(
      Object.values(project.assets).map(async (asset) => {
        try {
          if (!dir || !this.engine) throw new Error('no storage');
          const file = await (await dir.getFileHandle(asset.id)).getFile();
          await this.engine.addAsset(asset.id, new File([file], asset.name, { type: file.type }));
          this.patchAssetUi(asset.id, emptyAssetUi('ready'));
          void this.buildAssetUi(asset);
        } catch {
          this.patchAssetUi(asset.id, emptyAssetUi('offline'));
        }
      }),
    );
    this.engine?.setProject(project);
    this.engine?.seek(ZERO);
  }

  async closeProject(): Promise<void> {
    this.engine?.pause();
    await this.saveNow();
    const p = this.project;
    if (p && this.engine) await Promise.all(Object.keys(p.assets).map((id) => this.engine!.removeAsset(id).catch(() => null)));
    for (const ui of Object.values(this.state.assetUi)) {
      ui.sprite?.close();
      if (ui.posterUrl) URL.revokeObjectURL(ui.posterUrl);
    }
    this.set({ view: 'home', history: null, draft: null, selection: [], assetUi: {}, time: ZERO });
    await this.refreshProjects();
  }

  async deleteProject(id: Id): Promise<void> {
    if (!this.db) return;
    const rows = await this.db.exec('SELECT doc FROM projects WHERE id = ?', [id]);
    await this.db.exec('DELETE FROM projects WHERE id = ?', [id]);
    // Remove the project's stored media too.
    try {
      const dir = await mediaDir();
      const p = rows[0] ? parseProject(String(rows[0]['doc'])) : null;
      if (p) await Promise.all(Object.keys(p.assets).map((a) => dir.removeEntry(a).catch(() => undefined)));
    } catch {
      /* nothing stored */
    }
    await this.refreshProjects();
  }

  /**
   * Saves the project and its media as one portable `.cinevyx` file that opens on the web,
   * Windows and Android. Streams from app storage to the target; returns the target written.
   */
  async saveProjectFile(forceAppStorage = false): Promise<ExportTarget | null> {
    const p = this.project;
    if (!p) return null;
    const safe = p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'cinevyx';
    const name = `${safe}.cinevyx`;
    let target: ExportTarget | null = null;
    try {
      target = forceAppStorage ? await this.appStorageTarget(name) : await this.platform.createExportTarget(name, 'application/zip', 'Cinevyx project');
      if (!target) return null;
      this.info('file.saving');
      const json = new TextEncoder().encode(serializeProject(p));
      const sources: ZipSource[] = [{
        name: 'project.json',
        size: json.length,
        crc32: crc32End(crc32Update(crc32Start, json)),
        async *chunks() {
          yield json;
        },
      }];
      const dir = await mediaDir();
      for (const asset of Object.values(p.assets)) {
        let file: File;
        try {
          file = await (await dir.getFileHandle(asset.id)).getFile();
        } catch {
          continue; // Missing media is left out; the project still opens, with that clip offline.
        }
        // First pass computes the checksum, the second writes; neither holds the file in memory.
        let crc = crc32Start;
        for await (const chunk of file.stream() as unknown as AsyncIterable<Uint8Array>) crc = crc32Update(crc, chunk);
        sources.push({ name: `media/${asset.id}`, size: file.size, crc32: crc32End(crc), chunks: () => file.stream() as unknown as AsyncIterable<Uint8Array> });
      }
      const writable = await target.handle.createWritable();
      try {
        for await (const chunk of writeZip(sources)) await writable.write(chunk);
        await writable.close();
      } catch (err) {
        await writable.abort().catch(() => undefined);
        throw err;
      }
      this.info('file.saved', { name: target.name });
      if (target.location === 'app-storage' && !forceAppStorage) await this.platform.deliverExport(target);
      return target;
    } catch (err) {
      if (target) await this.removeTarget(target);
      this.notify(toNotice(err));
      return null;
    }
  }

  async pickAndOpenProjectFile(): Promise<void> {
    const file = await this.platform.pickProjectFile();
    if (file) await this.openProjectFile(file);
  }

  /** Opens a `.cinevyx` file as a new project. Media is copied into app storage straight from the file. */
  async openProjectFile(file: File): Promise<boolean> {
    try {
      const entries = await readZipDirectory(async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()), file.size);
      const doc = entries.find((e) => e.name === 'project.json');
      if (!doc) throw new ZipError('No project inside');
      const parsed = parseProject(await file.slice(doc.offset, doc.offset + doc.size).text());
      const { project, assetIds } = withFreshIds(parsed);
      if (this.state.caps?.opfs) {
        const dir = await mediaDir();
        for (const [oldId, newAssetId] of assetIds) {
          const entry = entries.find((e) => e.name === `media/${oldId}`);
          if (!entry) continue;
          const handle = await dir.getFileHandle(newAssetId, { create: true });
          await file.slice(entry.offset, entry.offset + entry.size).stream().pipeTo(await handle.createWritable());
        }
      }
      if (this.db) {
        const now = Date.now();
        await this.db.exec('INSERT INTO projects (id, name, format_version, doc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [
          project.id, project.name, project.formatVersion, serializeProject(project), now, now,
        ]);
        await this.refreshProjects();
      }
      this.info('file.opened', { name: project.name });
      return true;
    } catch (err) {
      this.notify(toNotice(err));
      return false;
    }
  }

  private scheduleSave(): void {
    this.set({ saveState: 'unsaved' });
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), 600);
  }

  /** Autosave: every edit reaches the database within a second, which is also the crash recovery. */
  async saveNow(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const p = this.project;
    if (!p || !this.db || this.state.saveState === 'saved') return;
    this.set({ saveState: 'saving' });
    try {
      await this.db.exec('UPDATE projects SET name = ?, format_version = ?, doc = ?, updated_at = ? WHERE id = ?', [p.name, p.formatVersion, serializeProject(p), Date.now(), p.id]);
      if (this.project === p) this.set({ saveState: 'saved' });
    } catch (err) {
      this.set({ saveState: 'unsaved' });
      this.notify(toNotice(err));
    }
  }

  // ---------------------------------------------------------------- editing

  /** Applies a command to the project and records it for undo. Returns false if it was rejected. */
  edit(cmd: Command, label: MessageKey): boolean {
    const h = this.state.history;
    if (!h) return false;
    try {
      const next = execute(h, cmd, label);
      if (next === h) return true;
      this.set({ history: next, draft: null, draftInvalid: false });
      this.afterChange(next.present);
      return true;
    } catch (err) {
      this.notify(toNotice(err));
      return false;
    }
  }

  private afterChange(project: Project): void {
    // Drop selected clips that no longer exist.
    const selection = this.state.selection.filter((id) => findClip(project, id));
    if (selection.length !== this.state.selection.length) this.set({ selection });
    this.engine?.setProject(project);
    const end = projectDuration(project);
    if (gt(this.state.time, end)) this.seek(end);
    this.scheduleSave();
  }

  /** Live preview while dragging: shows the result of `cmd` without recording it. */
  setDraft(cmd: Command | null): void {
    const base = this.project;
    if (!base) return;
    if (!cmd) {
      if (this.state.draft) {
        this.set({ draft: null, draftInvalid: false });
        this.engine?.setProject(base);
      }
      return;
    }
    this.draftBase = base;
    try {
      const draft = applyCommand(base, cmd);
      this.set({ draft, draftInvalid: false });
      cancelAnimationFrame(this.draftFrame);
      this.draftFrame = requestAnimationFrame(() => this.engine?.setProject(draft));
    } catch {
      this.set({ draftInvalid: true });
    }
  }

  /** Turns the current drag preview into one undo step. */
  commitDraft(cmd: Command, label: MessageKey): void {
    cancelAnimationFrame(this.draftFrame);
    const invalid = this.state.draftInvalid;
    this.set({ draft: null, draftInvalid: false });
    if (invalid) {
      if (this.project) this.engine?.setProject(this.project);
      return;
    }
    this.edit(cmd, label);
  }

  undo(): void {
    const h = this.state.history;
    if (!h || !canUndo(h)) return;
    const next = undo(h);
    this.set({ history: next });
    this.afterChange(next.present);
  }

  redo(): void {
    const h = this.state.history;
    if (!h || !canRedo(h)) return;
    const next = redo(h);
    this.set({ history: next });
    this.afterChange(next.present);
  }

  select(ids: Id[], additive = false): void {
    const p = this.project;
    if (!p) return;
    const linked = withLinked(p, ids);
    if (!additive) {
      this.set({ selection: linked });
      return;
    }
    const cur = new Set(this.state.selection);
    const allIn = linked.every((id) => cur.has(id));
    for (const id of linked) allIn ? cur.delete(id) : cur.add(id);
    this.set({ selection: [...cur] });
  }

  splitAtPlayhead(): void {
    const p = this.project;
    if (!p) return;
    const t = this.state.time;
    // Split the selection if it is under the playhead, otherwise everything under the playhead.
    let ids = this.state.selection.filter((id) => {
      const c = findClip(p, id)?.clip;
      return c && lt(c.start, t) && gt(clipEnd(c), t);
    });
    if (ids.length === 0) {
      ids = p.tracks.filter((tr) => !tr.locked).flatMap((tr) => tr.clips.filter((c) => lt(c.start, t) && gt(clipEnd(c), t)).map((c) => c.id));
    }
    if (ids.length === 0) {
      this.info('edit.nothing-to-split');
      return;
    }
    this.edit({ type: 'splitClips', clipIds: withLinked(p, ids), at: t }, 'history.split');
  }

  deleteSelection(ripple = this.state.ripple): void {
    const ids = this.state.selection;
    if (ids.length === 0) return;
    this.edit({ type: 'deleteClips', clipIds: ids, ripple }, ripple ? 'history.ripple-delete' : 'history.delete');
  }

  addMarker(): void {
    const p = this.project;
    if (!p) return;
    const existing = p.markers.find((m) => m.time.n === this.state.time.n && m.time.d === this.state.time.d);
    if (existing) this.edit({ type: 'removeMarker', markerId: existing.id }, 'history.marker-remove');
    else this.edit({ type: 'addMarker', marker: { id: newId('m'), time: this.state.time, label: '', color: '#f0b354' } }, 'history.marker');
  }

  /** A project keeps at least one video and one audio layer; every other layer can go. */
  canRemoveTrack(trackId: Id): boolean {
    const p = this.project;
    const track = p?.tracks.find((t) => t.id === trackId);
    if (!p || !track) return false;
    return (track.kind !== 'video' && track.kind !== 'audio') || p.tracks.filter((t) => t.kind === track.kind).length > 1;
  }

  /** Removes a layer with everything on it. One undo brings it back. */
  removeTrack(trackId: Id): void {
    const track = this.project?.tracks.find((t) => t.id === trackId);
    if (!track || !this.canRemoveTrack(trackId)) return;
    const gone = new Set(track.clips.map((c) => c.id));
    if (this.edit({ type: 'removeTrack', trackId }, 'history.remove-track')) this.set({ selection: this.state.selection.filter((id) => !gone.has(id)) });
  }

  addTrack(kind: 'video' | 'audio'): void {
    const p = this.project;
    if (!p) return;
    const n = p.tracks.filter((t) => t.kind === kind).length + 1;
    this.edit({ type: 'addTrack', track: createTrack(kind, `${kind === 'video' ? 'V' : 'A'}${n}`) }, 'history.add-track');
  }

  // ---------------------------------------------------------------- media

  async pickAndImport(source?: PickSource): Promise<void> {
    const files = await this.platform.pickMediaFiles(source);
    if (files.length) await this.importFiles(files);
  }

  async importFiles(files: File[]): Promise<Id[]> {
    const added: Id[] = [];
    for (const file of files) {
      const id = await this.importOne(file);
      if (id) added.push(id);
    }
    return added;
  }

  private async importOne(file: File): Promise<Id | null> {
    if (!this.engine || !this.project) return null;
    const id = newId('a');
    this.set({ importing: [...this.state.importing, { id, name: file.name }] });
    try {
      const info = await this.engine.addAsset(id, file);
      const asset = this.toAsset(id, info);
      this.patchAssetUi(id, emptyAssetUi(this.state.caps?.opfs ? 'copying' : 'ready'));
      if (!this.edit({ type: 'addAsset', asset }, 'history.import')) return null;
      void this.buildAssetUi(asset);
      void this.storeMedia(id, file);
      return id;
    } catch (err) {
      this.notify(toNotice(err));
      return null;
    } finally {
      this.set({ importing: this.state.importing.filter((i) => i.id !== id) });
    }
  }

  private toAsset(id: Id, info: MediaInfo): Asset {
    return {
      id,
      name: info.name,
      kind: info.kind,
      duration: info.duration,
      sizeBytes: info.sizeBytes,
      video: info.video ? { width: info.video.width, height: info.video.height, frameRate: info.video.frameRate, rotation: info.video.rotation, codec: info.video.codec } : null,
      audio: info.audio,
    };
  }

  /** Copies the file into app storage so the project still opens after a restart. Streams; never loads it whole. */
  private async storeMedia(id: Id, file: File): Promise<void> {
    if (!this.state.caps?.opfs) return;
    try {
      const handle = await (await mediaDir()).getFileHandle(id, { create: true });
      await file.stream().pipeTo(await handle.createWritable());
      this.patchAssetUi(id, { status: 'ready' });
    } catch (err) {
      console.warn('[media] could not store', file.name, err);
      this.patchAssetUi(id, { status: 'ready' });
      this.notify({ kind: 'error', key: 'error.store-media', vars: { name: file.name } });
    }
  }

  private patchAssetUi(id: Id, patch: Partial<AssetUi>): void {
    const cur = this.state.assetUi[id] ?? emptyAssetUi('ready');
    this.set({ assetUi: { ...this.state.assetUi, [id]: { ...cur, ...patch } } });
  }

  /** Filmstrip, poster and waveform for the library and timeline. Runs in the worker. */
  private async buildAssetUi(asset: Asset): Promise<void> {
    if (!this.engine) return;
    try {
      if (asset.video) {
        const dur = toSeconds(asset.duration);
        const count = asset.kind === 'image' ? 1 : Math.max(1, Math.min(60, Math.ceil(dur)));
        const step = dur / count;
        const tileH = 54;
        const tiles = await this.engine.thumbnails(asset.id, Array.from({ length: count }, (_, i) => Math.min(dur, i * step + Math.min(0.1, step / 2))), tileH);
        const tileW = tiles[0]?.width ?? 96;
        const strip = new OffscreenCanvas(tileW * count, tileH);
        const c = strip.getContext('2d')!;
        tiles.forEach((t, i) => c.drawImage(t, i * tileW, 0));
        const poster = new OffscreenCanvas(tileW, tileH);
        poster.getContext('2d')!.drawImage(tiles[Math.min(tiles.length - 1, Math.floor(tiles.length / 10))]!, 0, 0);
        tiles.forEach((t) => t.close());
        const posterUrl = URL.createObjectURL(await poster.convertToBlob({ type: 'image/webp', quality: 0.8 }));
        this.patchAssetUi(asset.id, { sprite: strip.transferToImageBitmap(), spriteCount: count, spriteStepSec: step, spriteTileW: tileW, spriteTileH: tileH, posterUrl });
      }
      if (asset.audio) {
        const w = await this.engine.waveform(asset.id, 50);
        this.patchAssetUi(asset.id, { peaks: w.peaks, peaksPerSecond: w.bucketsPerSecond });
      }
    } catch (err) {
      console.warn('[media] preview data failed for', asset.name, err);
    }
  }

  /** Puts an asset at the end of the timeline: picture on the first free video track, its sound linked below. */
  addToTimeline(assetId: Id): void {
    const p = this.project;
    const asset = p?.assets[assetId];
    if (!p || !asset) return;
    const cmds: Command[] = [];
    let project = p;
    const empty = p.tracks.every((t) => t.clips.length === 0);
    // The first clip sets the project frame rate, as editors conventionally do.
    if (empty && asset.kind === 'video' && asset.video) {
      const c: Command = { type: 'setProject', frameRate: asset.video.frameRate };
      cmds.push(c);
      project = applyCommand(project, c);
    }
    const rate = project.frameRate;
    const start = snapToFrame(projectDuration(project), rate);
    const seconds = asset.kind === 'image' ? rat(IMAGE_SECONDS) : asset.duration;
    const duration = frameTime(Math.max(1, frameAt(seconds, rate)), rate);
    const link = asset.kind === 'video' && asset.audio ? newId('l') : null;
    const items: { trackId: Id; clip: Clip }[] = [];
    const make = () => makeMediaClip({ id: newId('c'), assetId, start, duration, sourceIn: ZERO, linkId: link });
    if (asset.kind !== 'audio') {
      const track = project.tracks.find((t) => t.kind === 'video' && !t.locked);
      if (!track) return void this.notify({ kind: 'error', key: 'edit.locked' });
      items.push({ trackId: track.id, clip: make() });
    }
    if (asset.audio) {
      const track = project.tracks.find((t) => t.kind === 'audio' && !t.locked);
      if (!track) return void this.notify({ kind: 'error', key: 'edit.locked' });
      items.push({ trackId: track.id, clip: make() });
    }
    cmds.push({ type: 'insertClips', items, mode: 'overwrite' });
    if (this.edit({ type: 'batch', commands: cmds }, 'history.add-clip')) this.set({ selection: items.map((i) => i.clip.id) });
  }

  /** Adds a three-second title at the playhead, on a text track with room for it (a new one if needed). */
  addText(): void {
    const p = this.project;
    if (!p) return;
    const start = snapToFrame(this.state.time, p.frameRate);
    const duration = frameTime(Math.max(1, frameAt(rat(3), p.frameRate)), p.frameRate);
    const clip = makeTextClip({ id: newId('c'), start, duration, content: this.state.lang === 'hi' ? 'आपका टेक्स्ट' : 'Your text' });
    const cmds: Command[] = [];
    let track = p.tracks.find((t) => t.kind === 'text' && !t.locked && isFree(t, start, duration));
    if (!track) {
      track = createTrack('text', `T${p.tracks.filter((t) => t.kind === 'text').length + 1}`);
      cmds.push({ type: 'addTrack', track });
    }
    cmds.push({ type: 'insertClips', items: [{ trackId: track.id, clip }], mode: 'overwrite' });
    if (this.edit({ type: 'batch', commands: cmds }, 'history.add-text')) this.set({ selection: [clip.id], phoneTab: this.state.phoneTab === 'media' ? 'inspector' : this.state.phoneTab });
  }

  // ---------------------------------------------------------------- captions

  private stt: SpeechToText | null = null;
  private captionRun = 0;

  /** Turns cues into caption clips on a new text track, as one undo step. Returns how many were made. */
  private addCaptionTrack(cues: Cue[], label: MessageKey): number {
    const p = this.project;
    if (!p || cues.length === 0) return 0;
    const rate = p.frameRate;
    const frame = frameTime(1, rate);
    const clips: Clip[] = [];
    let prevEnd: Rational = ZERO;
    for (const cue of cues) {
      let start = snapToFrame(fromSeconds(Math.max(0, cue.start)), rate);
      if (lt(start, prevEnd)) start = prevEnd;
      let end = snapToFrame(fromSeconds(cue.end), rate);
      if (!gt(end, start)) end = add(start, frame);
      prevEnd = end;
      const startSec = toSeconds(start);
      clips.push({
        ...makeTextClip({ id: newId('c'), start, duration: sub(end, start), content: cue.text }),
        caption: true,
        words: cue.words ? cue.words.map((w) => ({ text: w.text, t0: fromSeconds(Math.max(0, w.start - startSec)), t1: fromSeconds(Math.max(0, w.end - startSec)) })) : null,
        text: { ...defaultText(cue.text), size: 0.055, strokeWidth: 0.1, highlight: cue.words ? '#ffe14a' : '' },
        transform: { x: { v: 0 }, y: { v: 0.34 }, scale: { v: 1 }, rotation: { v: 0 }, opacity: { v: 1 } },
      });
    }
    const track = createTrack('text', `CC${p.tracks.filter((t) => t.kind === 'text' && t.name.startsWith('CC')).length + 1}`);
    const ok = this.edit({ type: 'batch', commands: [{ type: 'addTrack', track }, { type: 'insertClips', items: clips.map((clip) => ({ trackId: track.id, clip })), mode: 'overwrite' }] }, label);
    return ok ? clips.length : 0;
  }

  /**
   * Listens to the timeline's sound on this device and writes captions with word timing.
   * `language` is a Whisper code such as "hi", or null to detect. Resolves with the number of captions.
   */
  async generateCaptions(opts: { language: string | null; model: SttModel['id'] }): Promise<number> {
    const p = this.project;
    if (!p || !this.engine) return 0;
    const total = toSeconds(projectDuration(p));
    if (total <= 0) {
      this.notify({ kind: 'error', key: 'error.empty-timeline' });
      return 0;
    }
    const run = ++this.captionRun;
    this.engine.pause();
    this.set({ captionJob: { phase: 'model', loaded: 0, total: 0 }, notice: null });
    this.stt?.dispose();
    const stt = (this.stt = new SpeechToText());
    try {
      await stt.load(opts.model, (loaded, totalBytes) => run === this.captionRun && this.set({ captionJob: { phase: 'model', loaded, total: totalBytes } }));
      const words: { text: string; start: number; end: number }[] = [];
      const WINDOW = 28;
      let pos = 0;
      while (pos < total - 0.05 && run === this.captionRun) {
        this.set({ captionJob: { phase: 'listening', doneSec: pos, totalSec: total } });
        const audio = await this.engine.mixAudio(pos, Math.min(total, pos + WINDOW));
        let cut = audio.length;
        if (pos + WINDOW < total) {
          // End the window at the quietest tenth of a second in its last four seconds, so no word is cut in half.
          let best = Infinity;
          for (let i = audio.length - 4 * 16000; i + 1600 <= audio.length; i += 800) {
            let e = 0;
            for (let k = i; k < i + 1600; k++) e += audio[k]! * audio[k]!;
            if (e < best) {
              best = e;
              cut = i + 800;
            }
          }
        }
        const piece = audio.subarray(0, cut);
        let energy = 0;
        for (let i = 0; i < piece.length; i++) energy += piece[i]! * piece[i]!;
        // Skip silence: speech models invent words when given nothing.
        if (piece.length > 1600 && Math.sqrt(energy / piece.length) > 0.003) {
          for (const w of await stt.transcribe(piece.slice(), opts.language)) words.push({ text: w.text, start: pos + w.start, end: pos + w.end });
        }
        pos += cut / 16000;
      }
      if (run !== this.captionRun) return 0;
      // Narrow canvases get shorter lines.
      const aspect = p.canvas.width / p.canvas.height;
      const maxChars = Math.max(12, Math.round(30 * Math.min(1, aspect / (16 / 9))));
      const count = this.addCaptionTrack(groupWords(words, { maxChars, maxWords: 6, maxGap: 0.6, maxDuration: 4 }), 'history.captions');
      this.set({ captionJob: { phase: 'done', count } });
      if (count === 0) this.info('captions.none');
      return count;
    } catch (err) {
      if (run === this.captionRun) {
        this.set({ captionJob: { phase: 'idle' } });
        this.notify({ kind: 'error', key: 'error.captions', vars: { msg: err instanceof Error ? err.message : String(err) } });
      }
      return 0;
    } finally {
      stt.dispose();
      if (this.stt === stt) this.stt = null;
    }
  }

  cancelCaptions(): void {
    this.captionRun++;
    this.stt?.dispose();
    this.stt = null;
    this.set({ captionJob: { phase: 'idle' } });
  }

  // ---------------------------------------------------------------- smart cutting

  /** Cuts spans of time (seconds) out of the whole timeline as one undo step. Returns how many were cut and the time saved. */
  private cutSpans(spans: [number, number][], label: MessageKey): { count: number; seconds: number } {
    const p = this.project;
    if (!p) return { count: 0, seconds: 0 };
    const rate = p.frameRate;
    const frame = toSeconds(frameTime(1, rate));
    const cmds: Command[] = [];
    let seconds = 0;
    // Latest first, so cutting one span does not move the ones still to be cut.
    for (const [a, b] of [...spans].sort((x, y) => y[0] - x[0])) {
      // Whole frames inside the span: round the start up and the end down.
      const start = frameTime(Math.ceil(a / frame - 1e-6), rate);
      const end = frameTime(Math.floor(b / frame + 1e-6), rate);
      if (toSeconds(end) - toSeconds(start) < 2 * frame) continue;
      cmds.push({ type: 'rippleDeleteRange', start, end });
      seconds += toSeconds(end) - toSeconds(start);
    }
    if (cmds.length === 0 || !this.edit({ type: 'batch', commands: cmds }, label)) return { count: 0, seconds: 0 };
    return { count: cmds.length, seconds };
  }

  /** Finds the quiet stretches of the timeline's sound and cuts them out of every track. */
  async removeSilences(opts: { thresholdDb: number; minSilence: number; padding: number }): Promise<{ count: number; seconds: number }> {
    const p = this.project;
    if (!p || !this.engine) return { count: 0, seconds: 0 };
    const total = toSeconds(projectDuration(p));
    if (total <= 0) {
      this.notify({ kind: 'error', key: 'error.empty-timeline' });
      return { count: 0, seconds: 0 };
    }
    this.engine.pause();
    this.set({ busy: 'smart.listening' });
    try {
      // Loudness in 20 ms steps, read in half-minute pieces so a long project never sits in memory.
      const WINDOW = 320;
      const levels: number[] = [];
      for (let pos = 0; pos < total; pos += 30) {
        const audio = await this.engine.mixAudio(pos, Math.min(total, pos + 30));
        for (let i = 0; i + WINDOW <= audio.length; i += WINDOW) {
          let e = 0;
          for (let k = i; k < i + WINDOW; k++) e += audio[k]! * audio[k]!;
          levels.push(Math.sqrt(e / WINDOW));
        }
      }
      const result = this.cutSpans(findSilences(levels, WINDOW / 16000, opts), 'history.silences');
      this.info(result.count ? 'smart.silences-done' : 'smart.silences-none', { n: result.count, s: result.seconds.toFixed(1) });
      return result;
    } catch (err) {
      this.notify(toNotice(err));
      return { count: 0, seconds: 0 };
    } finally {
      this.set({ busy: null });
    }
  }

  /** Cuts out "um", "uh" and similar sounds, using the word timing of the captions. */
  removeFillers(): { count: number; seconds: number } {
    const p = this.project;
    if (!p) return { count: 0, seconds: 0 };
    const words = transcriptWords(p);
    if (words.length === 0) {
      this.info('smart.need-captions');
      return { count: 0, seconds: 0 };
    }
    const result = this.cutSpans(words.filter((w) => isFiller(w.text)).map((w) => [w.start, w.end]), 'history.fillers');
    this.info(result.count ? 'smart.fillers-done' : 'smart.fillers-none', { n: result.count, s: result.seconds.toFixed(1) });
    return result;
  }

  /** Edit by transcript: removes a run of words, and the picture and sound under them, from the video. */
  removeWords(fromIndex: number, toIndex: number): boolean {
    const p = this.project;
    if (!p) return false;
    const words = transcriptWords(p);
    const first = words[Math.min(fromIndex, toIndex)];
    const last = words[Math.max(fromIndex, toIndex)];
    if (!first || !last) return false;
    // Take the pause after the last word too (up to the next word), so no gap of silence is left behind.
    const next = words[Math.max(fromIndex, toIndex) + 1];
    const end = next ? Math.min(next.start, last.end + 0.4) : last.end;
    return this.cutSpans([[first.start, Math.max(end, last.end)]], 'history.transcript').count > 0;
  }

  /**
   * Sets a clip's volume so its loudness matches a target (-14 LUFS is what YouTube, Instagram
   * and most platforms play at). Returns the loudness that was measured, or null if it was silent.
   */
  async normaliseLoudness(clipId: Id, target = -14): Promise<number | null> {
    const p = this.project;
    const clip = p ? findClip(p, clipId)?.clip : null;
    if (!p || !this.engine || !clip || clip.kind !== 'media') return null;
    this.set({ busy: 'audio.measuring' });
    try {
      const measured = await this.engine.clipLoudness(clipId);
      if (!Number.isFinite(measured)) {
        this.info('audio.silent');
        return null;
      }
      // The gain that brings the clip itself to the target, whatever its volume was before.
      const gain = Math.min(4, Math.max(0.05, 10 ** ((target - measured) / 20)));
      const keys = clip.volume.keys;
      const scale = gain / Math.max(0.0001, keys?.length ? Math.max(...keys.map((k) => k.v)) : 1);
      const cmds: Command[] = keys?.length
        ? keys.map((k) => ({ type: 'setProp' as const, clipId, prop: 'volume' as const, value: Math.min(4, k.v * scale), at: add(clip.start, k.t) }))
        : [{ type: 'setProp', clipId, prop: 'volume', value: gain, at: clip.start }];
      this.edit({ type: 'batch', commands: cmds }, 'history.normalise');
      this.info('audio.normalised', { from: measured.toFixed(1), to: target });
      return measured;
    } catch (err) {
      this.notify(toNotice(err));
      return null;
    } finally {
      this.set({ busy: null });
    }
  }

  /** The project's captions as subtitle text. */
  subtitleText(format: 'srt' | 'vtt' | 'ass'): string {
    const cues = this.project ? captionCues(this.project) : [];
    return format === 'srt' ? toSrt(cues) : format === 'vtt' ? toVtt(cues) : toAss(cues);
  }

  async exportSubtitles(format: 'srt' | 'vtt' | 'ass'): Promise<void> {
    const p = this.project;
    if (!p) return;
    const body = this.subtitleText(format);
    if (!body.includes('-->') && !body.includes('Dialogue:')) return void this.info('captions.nothing-to-export');
    const safe = p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'cinevyx';
    try {
      const target = await this.platform.createExportTarget(`${safe}.${format}`, format === 'vtt' ? 'text/vtt' : 'text/plain', 'Subtitles');
      if (!target) return;
      const w = await target.handle.createWritable();
      await w.write(body);
      await w.close();
      await this.platform.deliverExport(target);
      this.info('file.saved', { name: target.name });
    } catch (err) {
      this.notify(toNotice(err));
    }
  }

  /** Adds captions from an SRT, VTT or ASS file. Returns how many were added. */
  async importSubtitles(file: File): Promise<number> {
    const cues = parseSubtitles(await file.text());
    if (cues.length === 0) {
      this.notify({ kind: 'error', key: 'error.subtitles' });
      return 0;
    }
    return this.addCaptionTrack(cues, 'history.captions');
  }

  // ---------------------------------------------------------------- effects

  /** The clips an effect should go on: the selected picture or text clips, else whatever is on top under the playhead. */
  private fxTargets(): Clip[] {
    const p = this.project;
    if (!p) return [];
    const picked = this.state.selection.map((id) => findClip(p, id)).filter((h): h is NonNullable<typeof h> => !!h && h.track.kind !== 'audio');
    if (picked.length) return picked.map((h) => h.clip);
    const t = this.state.time;
    for (const track of [...p.tracks].reverse()) {
      if (track.kind === 'audio' || track.hidden || track.locked) continue;
      const c = track.clips.find((k) => !gt(k.start, t) && gt(clipEnd(k), t));
      if (c) return [c];
    }
    return [];
  }

  /** Applies an effect, filter or transition from the browser. */
  applyFx(id: string): void {
    const def = getFx(id);
    const p = this.project;
    if (!def || !p) return;
    const targets = this.fxTargets();
    if (targets.length === 0) return void this.info('fx.select-clip');
    if (def.kind === 'transition') {
      const cmds: Command[] = [];
      for (const clip of targets) {
        const hit = findClip(p, clip.id)!;
        const prev = hit.track.clips[hit.clipIndex - 1];
        if (!prev || !(clipEnd(prev).n === clip.start.n && clipEnd(prev).d === clip.start.d)) continue;
        // One second, or less if either clip is short.
        const shortest = lt(prev.duration, clip.duration) ? prev.duration : clip.duration;
        const duration = snapToFrame(lt(shortest, rat(2)) ? mul(shortest, rat(1, 2)) : rat(1), p.frameRate);
        cmds.push({ type: 'setTransition', clipId: clip.id, transition: { type: def.id, duration } });
      }
      if (cmds.length === 0) return void this.info('fx.need-two-clips');
      this.edit({ type: 'batch', commands: cmds }, 'history.transition');
      return;
    }
    const cmds: Command[] = [];
    for (const clip of targets) {
      if (def.kind === 'filter') {
        // One look at a time: a new filter takes the place of the old one.
        const old = clip.effects.findIndex((e) => getFx(e.type)?.kind === 'filter');
        if (old >= 0) cmds.push({ type: 'removeEffect', clipId: clip.id, effectId: clip.effects[old]!.id });
        cmds.push({ type: 'addEffect', clipId: clip.id, effect: instantiateFx(def, newId('e')), index: old >= 0 ? old : undefined });
      } else {
        cmds.push({ type: 'addEffect', clipId: clip.id, effect: instantiateFx(def, newId('e')) });
      }
    }
    if (this.edit({ type: 'batch', commands: cmds }, def.kind === 'filter' ? 'history.filter' : 'history.effect')) {
      this.set({ selection: withLinked(p, targets.map((c) => c.id)), phoneTab: this.state.phoneTab ? 'inspector' : null });
    }
  }

  private thumbsBusy = false;
  /** Rebuilds the effect previews from the frame under the playhead. */
  async refreshFxThumbs(): Promise<void> {
    if (!this.engine || this.thumbsBusy || this.state.exportState.phase === 'running' || this.state.playing) return;
    this.thumbsBusy = true;
    try {
      const r = await this.engine.fxThumbnails(this.state.time);
      const old = this.state.fxThumbs;
      this.set({ fxThumbs: { url: URL.createObjectURL(r.sprite), index: Object.fromEntries(r.ids.map((id, i) => [id, i])), tileW: r.tileW, tileH: r.tileH, cols: r.cols } });
      if (old) URL.revokeObjectURL(old.url);
    } catch (err) {
      console.warn('[fx] previews failed:', err);
    } finally {
      this.thumbsBusy = false;
    }
  }

  fxDef(type: string): FxDef | undefined {
    return getFx(type);
  }

  /** Holds the picture under the playhead for two seconds; everything after it moves later. */
  freezeFrame(): void {
    const p = this.project;
    if (!p) return;
    const t = snapToFrame(this.state.time, p.frameRate);
    const under = (tr: Project['tracks'][number]) => tr.clips.find((c) => !gt(c.start, t) && gt(clipEnd(c), t));
    const picked = this.state.selection.map((id) => findClip(p, id)).find((h) => h && h.track.kind === 'video' && h.clip.kind === 'media' && under(h.track)?.id === h.clip.id);
    const track = picked?.track ?? [...p.tracks].reverse().find((tr) => tr.kind === 'video' && !tr.locked && !tr.hidden && under(tr)?.kind === 'media');
    const clip = track ? under(track) : undefined;
    if (!track || !clip || clip.kind !== 'media' || p.assets[clip.assetId]?.kind !== 'video') return void this.info('edit.nothing-to-freeze');
    const hold = frameTime(Math.max(1, frameAt(rat(2), p.frameRate)), p.frameRate);
    const still: Clip = { ...makeMediaClip({ id: newId('c'), assetId: clip.assetId, start: t, duration: hold, sourceIn: sourceTime(clip, t) }), freeze: true, transform: clip.transform, effects: clip.effects.map((e) => ({ ...e, id: newId('e') })) };
    const linked = withLinked(p, [clip.id]);
    const split: Command = { type: 'splitClips', clipIds: linked, at: t, newIds: Object.fromEntries(linked.map((id) => [id, newId('c')])) };
    const after = applyCommand(p, split);
    const cmds: Command[] = [split, { type: 'insertClips', items: [{ trackId: track.id, clip: still }], mode: 'ripple' }];
    // Linked sound on other tracks moves by the same amount, leaving silence under the still.
    const linkTracks = new Set(linked.map((id) => findClip(p, id)!.track.id).filter((id) => id !== track.id));
    const moves = after.tracks.filter((tr) => linkTracks.has(tr.id)).flatMap((tr) => tr.clips.filter((c) => gte(c.start, t)).map((c) => ({ clipId: c.id, trackId: tr.id, start: add(c.start, hold) })));
    if (moves.length) cmds.push({ type: 'moveClips', moves, onOverlap: 'reject' });
    if (this.edit({ type: 'batch', commands: cmds }, 'history.freeze')) this.set({ selection: [still.id] });
  }

  /** Adds a three-second adjustment clip at the playhead: effects put on it apply to every layer beneath. */
  addAdjustment(): void {
    const p = this.project;
    if (!p) return;
    const start = snapToFrame(this.state.time, p.frameRate);
    const duration = frameTime(Math.max(1, frameAt(rat(3), p.frameRate)), p.frameRate);
    const clip = makeAdjustClip({ id: newId('c'), start, duration });
    const cmds: Command[] = [];
    let track = p.tracks.find((t) => t.kind === 'fx' && !t.locked && isFree(t, start, duration));
    if (!track) {
      track = createTrack('fx', `FX${p.tracks.filter((t) => t.kind === 'fx').length + 1}`);
      cmds.push({ type: 'addTrack', track });
    }
    cmds.push({ type: 'insertClips', items: [{ trackId: track.id, clip }], mode: 'overwrite' });
    if (this.edit({ type: 'batch', commands: cmds }, 'history.adjust')) this.set({ selection: [clip.id], leftTab: 'effects' });
  }

  /** Sets speed and direction on a clip and on the sound or picture linked to it. */
  setSpeed(clipId: Id, speed: Rational, reverse?: boolean): void {
    const p = this.project;
    if (!p) return;
    const ids = withLinked(p, [clipId]).filter((id) => {
      const c = findClip(p, id)?.clip;
      return c?.kind === 'media' && !c.freeze;
    });
    this.edit({ type: 'batch', commands: ids.map((id) => ({ type: 'setSpeed', clipId: id, speed, reverse })) }, 'history.speed');
  }

  /** The time a property edit applies to: the playhead, kept inside the clip. */
  propTime(clipId: Id): Rational {
    const p = selectProject(this.state);
    const c = p ? findClip(p, clipId)?.clip : null;
    return c ? clamp(this.state.time, c.start, clipEnd(c)) : this.state.time;
  }

  /** Moves the playhead to the next (1) or previous (-1) keyframe of the selected clips. */
  keyNav(dir: 1 | -1): void {
    const p = this.project;
    if (!p) return;
    const now = this.state.time;
    const times = this.state.selection.flatMap((id) => {
      const c = findClip(p, id)?.clip;
      return c ? clipKeyTimes(c) : [];
    });
    const ahead = times.filter((t) => (dir === 1 ? gt(t, now) : lt(t, now))).sort((a, b) => toSeconds(a) - toSeconds(b));
    const target = dir === 1 ? ahead[0] : ahead[ahead.length - 1];
    if (target) this.seek(target);
  }

  toggleKey(clipId: Id, prop: AnimProp): void {
    this.edit({ type: 'toggleKey', clipId, prop, at: this.propTime(clipId) }, 'history.keyframe');
  }

  async removeAsset(assetId: Id): Promise<void> {
    if (!this.edit({ type: 'removeAsset', assetId }, 'history.remove-media')) return;
    // The stored file is kept so that undo can bring the media back within this session.
  }

  // ---------------------------------------------------------------- transport

  togglePlay(): void {
    if (!this.engine) return;
    if (this.engine.playing) this.engine.pause();
    else void this.engine.play();
  }

  seek(t: Rational): void {
    const p = selectProject(this.state);
    if (!this.engine || !p) return;
    const snapped = snapToFrame(max(ZERO, t), p.frameRate);
    this.engine.seek(snapped);
    this.set({ time: this.engine.currentTime });
  }

  seekSeconds(sec: number): void {
    this.seek(fromSeconds(Math.max(0, sec)));
  }

  stepFrames(delta: number): void {
    const p = this.project;
    if (!p) return;
    this.seek(add(this.state.time, mul(rat(delta), frameTime(1, p.frameRate))));
  }

  fxSelfTest() {
    if (!this.engine) throw new Error('Engine not ready');
    return this.engine.fxSelfTest();
  }

  snapshot(t: Rational, maxWidth: number): Promise<Snapshot> {
    if (!this.engine) throw new Error('Engine not ready');
    return this.engine.snapshot(t, maxWidth);
  }

  // ---------------------------------------------------------------- export

  buildSettings(choice: ExportChoice): ExportSettings | null {
    const p = this.project;
    if (!p) return null;
    const { width: cw, height: ch } = p.canvas;
    const scale = choice.shortSide ? choice.shortSide / Math.min(cw, ch) : 1;
    const width = even(cw * scale);
    const height = even(ch * scale);
    const fps = p.frameRate.n / p.frameRate.d;
    // About 0.13 bits per pixel per frame: 8 Mbit/s at 1080p30.
    const f = FORMATS[choice.format];
    const videoBitrate = Math.round(Math.min(400_000_000, Math.max(800_000, width * height * fps * 0.13 * choice.quality * f.bits)));
    return { container: f.container, videoCodec: f.codec, width, height, videoBitrate, audioBitrate: 192_000 };
  }

  async export(choice: ExportChoice, forceAppStorage = false): Promise<void> {
    const p = this.project;
    const settings = this.buildSettings(choice);
    if (!this.engine || !p || !settings) return;
    const safe = p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'cinevyx';
    const name = `${safe}.${settings.container}`;
    const mime = { mp4: 'video/mp4', webm: 'video/webm', m4a: 'audio/mp4', wav: 'audio/wav' }[settings.container];
    let target: ExportTarget | null;
    try {
      target = forceAppStorage ? await this.appStorageTarget(name) : await this.platform.createExportTarget(name, mime);
    } catch (err) {
      this.notify(toNotice(err));
      return;
    }
    if (!target) return;
    this.set({ exportState: { phase: 'running', frame: 0, total: 0 }, notice: null });
    try {
      const result = await this.engine.export(settings, target.handle, (frame, total) => this.set({ exportState: { phase: 'running', frame, total } }));
      const probe = await this.platform.probeExport(target).catch(() => null);
      this.set({ exportState: { phase: 'done', result, target, probe, delivered: target.location === 'user-file' ? 'saved' : null } });
      await this.db?.exec('INSERT INTO exports (project_id, name, settings, frames, bytes, elapsed_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        p.id, target.name, JSON.stringify(settings), result.frames, result.bytes, result.elapsedMs, Date.now(),
      ]);
    } catch (err) {
      await this.removeTarget(target);
      if (err instanceof EngineError && err.code === 'cancelled') this.set({ exportState: { phase: 'cancelled' } });
      else {
        this.set({ exportState: { phase: 'idle' } });
        this.notify(toNotice(err));
      }
    }
  }

  private async appStorageTarget(name: string): Promise<ExportTarget> {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('exports', { create: true });
    return { handle: await dir.getFileHandle(name, { create: true }), name, location: 'app-storage' };
  }

  private async removeTarget(target: ExportTarget): Promise<void> {
    try {
      await (target.handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.();
    } catch {
      /* best effort */
    }
  }

  cancelExport(): void {
    this.engine?.cancelExport();
  }

  async deliver(): Promise<void> {
    const st = this.state.exportState;
    if (st.phase !== 'done') return;
    try {
      const delivered = await this.platform.deliverExport(st.target);
      this.set({ exportState: { ...st, delivered } });
    } catch (err) {
      this.notify(toNotice(err));
    }
  }
}

export const controller = new Controller();
