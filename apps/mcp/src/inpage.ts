/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Runs inside the Cinevyx page (serialised with toString, so it must not use anything from
 * outside its own body). Installs `window.__mcp`: the small API the MCP tools call.
 * Times cross this boundary as plain seconds; they are converted to exact frame-aligned
 * fractions here.
 */
export function installPageApi(): void {
  const { controller, useStore, core, fx } = (globalThis as any).__cinevyx;
  const state = () => useStore.getState();
  const project = () => {
    const p = state().history?.present;
    if (!p) throw new Error('No project is open. Call create_project or open_project first.');
    return p;
  };
  const sec = (r: { n: number; d: number }) => Math.round((r.n / r.d) * 10000) / 10000;
  const toTime = (s: number) => core.snapToFrame(core.fromSeconds(Math.max(0, s)), project().frameRate);
  const TIME_KEYS = new Set(['start', 'duration', 'sourceIn', 'at', 'to', 'time', 'fadeIn', 'fadeOut']);

  /** Turns seconds written as numbers into the fractions the editor uses, wherever a command expects a time. */
  const convert = (v: any, key = ''): any => {
    if (typeof v === 'number') {
      if (TIME_KEYS.has(key)) return toTime(v);
      if (key === 'delta') return core.fromSeconds(v);
      if (key === 'speed') return core.rat(Math.round(v * 1000), 1000);
      return v;
    }
    if (Array.isArray(v)) return v.map((x) => convert(x, key));
    if (v && typeof v === 'object' && !('n' in v && 'd' in v && Object.keys(v).length === 2)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, convert(x, k)]));
    return v;
  };

  const anim = (a: any) => (a.keys?.length ? { value: a.v, keyframes: a.keys.map((k: any) => ({ at: sec(k.t), value: k.v, ease: k.ease })) } : a.v);
  const describeClip = (c: any) => ({
    id: c.id,
    kind: c.kind,
    start: sec(c.start),
    end: sec(core.clipEnd(c)),
    duration: sec(c.duration),
    ...(c.kind === 'media' ? { assetId: c.assetId, sourceIn: sec(c.sourceIn), speed: sec(c.speed), reverse: c.reverse, freeze: c.freeze, volume: anim(c.volume), audio: { ...c.audio, fadeIn: sec(c.audio.fadeIn), fadeOut: sec(c.audio.fadeOut) } } : {}),
    ...(c.kind === 'text' ? { text: c.text } : {}),
    linkId: c.linkId,
    blend: c.blend,
    transform: Object.fromEntries(Object.entries(c.transform).map(([k, a]) => [k, anim(a)])),
    effects: c.effects.map((e: any) => ({ id: e.id, type: e.type, enabled: e.enabled, values: Object.fromEntries(Object.entries(e.values).map(([k, a]) => [k, anim(a)])), colors: e.colors })),
    transitionIn: c.transitionIn ? { type: c.transitionIn.type, duration: sec(c.transitionIn.duration) } : null,
  });

  const timeline = () => {
    const p = project();
    return {
      project: { id: p.id, name: p.name, canvas: p.canvas, frameRate: Math.round((p.frameRate.n / p.frameRate.d) * 1000) / 1000, duration: sec(core.projectDuration(p)) },
      assets: Object.values(p.assets).map((a: any) => ({ id: a.id, name: a.name, kind: a.kind, duration: sec(a.duration), video: a.video && { width: a.video.width, height: a.video.height }, hasAudio: !!a.audio })),
      tracks: p.tracks.map((t: any) => ({ id: t.id, kind: t.kind, name: t.name, muted: t.muted, hidden: t.hidden, locked: t.locked, clips: t.clips.map(describeClip) })),
      markers: p.markers.map((m: any) => ({ id: m.id, time: sec(m.time), label: m.label })),
      note: 'Tracks are listed bottom to top: later video, text and fx tracks are drawn over earlier ones. All times are seconds.',
    };
  };

  /** Applies commands as one undo step. Validates first so the caller gets the real reason for a refusal. */
  const edit = (commands: any[]) => {
    const batch = { type: 'batch', commands: commands.map((c) => convert(c)) };
    core.applyCommand(project(), batch);
    if (!controller.edit(batch, 'history.ai')) throw new Error('The edit was rejected.');
    return timeline();
  };

  const b64 = async (blob: Blob) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };

  const waitFor = async (test: () => boolean, ms: number, what: string) => {
    const t0 = performance.now();
    while (!test()) {
      if (performance.now() - t0 > ms) throw new Error(`Timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  (globalThis as any).__mcp = {
    status() {
      const s = state();
      return {
        renderer: s.backend,
        canExport: s.caps?.encode,
        projectsAreSaved: s.dbPersistent,
        openProject: s.history ? { id: s.history.present.id, name: s.history.present.name } : null,
        library: { effects: fx.listFx('effect').length, filters: fx.listFx('filter').length, transitions: fx.listFx('transition').length },
      };
    },
    async listProjects() {
      await controller.refreshProjects();
      return state().projects;
    },
    async createProject(name: string, width: number, height: number) {
      if (state().view === 'editor') await controller.closeProject();
      await controller.newProject(name, { width, height });
      return timeline();
    },
    async openProject(id: string) {
      if (state().view === 'editor') await controller.closeProject();
      await controller.openProject(id);
      await waitFor(() => state().view === 'editor', 20000, 'the project to open');
      return timeline();
    },
    timeline,
    edit,
    async importUrl(url: string, name: string) {
      project();
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Could not read ${name}: HTTP ${res.status}`);
      const blob = await res.blob();
      const ids: string[] = await controller.importFiles([new File([blob], name, { type: blob.type })]);
      if (ids.length === 0) throw new Error(state().notice ? `Import failed for ${name}` : `Could not import ${name}`);
      // Wait for the copy into app storage, so the project still opens next time.
      await waitFor(() => state().assetUi[ids[0]!]?.status !== 'copying', 600000, 'the media to be stored');
      return timeline().assets.find((a) => a.id === ids[0]);
    },
    addToTimeline(assetId: string) {
      if (!project().assets[assetId]) throw new Error(`No media with id ${assetId}`);
      controller.addToTimeline(assetId);
      return { addedClipIds: state().selection, timeline: timeline() };
    },
    addText(content: string, start: number, duration: number, style: any, position: any) {
      project();
      controller.seek(toTime(start));
      controller.addText();
      const id = state().selection[0];
      const clip = core.findClip(project(), id)?.clip;
      if (!clip || clip.kind !== 'text') throw new Error('Could not add the text clip');
      const cmds: any[] = [
        { type: 'setText', clipId: id, text: { ...style, content } },
        { type: 'trimClip', clipId: id, edge: 'end', to: start + duration, mode: 'normal' },
      ];
      for (const k of ['x', 'y', 'scale', 'rotation', 'opacity']) if (typeof position?.[k] === 'number') cmds.push({ type: 'setProp', clipId: id, prop: k, value: position[k], at: start });
      edit(cmds);
      return { clipId: id, timeline: timeline() };
    },
    applyEffect(clipId: string, effectId: string, values: Record<string, number>, colors: Record<string, string>) {
      const def = fx.getFx(effectId);
      if (!def) throw new Error(`Unknown effect "${effectId}". Use list_effects to see the ids.`);
      if (def.kind === 'transition') throw new Error(`"${effectId}" is a transition. Use set_transition.`);
      for (const k of [...Object.keys(values ?? {}), ...Object.keys(colors ?? {})]) if (!def.params.some((p: any) => p.id === k)) throw new Error(`Effect "${effectId}" has no setting "${k}".`);
      const effect = { id: core.newId('e'), type: effectId, enabled: true, values: Object.fromEntries(Object.entries(values ?? {}).map(([k, v]) => [k, { v }])), colors: colors ?? {} };
      edit([{ type: 'addEffect', clipId, effect }]);
      return { effectInstanceId: effect.id };
    },
    setTransition(clipId: string, transitionId: string | null, duration: number) {
      if (transitionId) {
        const def = fx.getFx(transitionId);
        if (!def || def.kind !== 'transition') throw new Error(`Unknown transition "${transitionId}". Use list_effects with kind "transition".`);
        const hit = core.findClip(project(), clipId);
        const prev = hit?.track.clips[hit.clipIndex - 1];
        if (!hit || !prev || !core.eq(core.clipEnd(prev), hit.clip.start)) throw new Error('A transition needs a clip directly before this one on the same track.');
      }
      return edit([{ type: 'setTransition', clipId, transition: transitionId ? { type: transitionId, duration } : null }]);
    },
    listEffects(kind: string | null, category: string | null, withSettings: boolean) {
      return fx
        .listFx(kind ?? undefined)
        .filter((d: any) => !category || d.category === category)
        .map((d: any) => ({
          id: d.id,
          kind: d.kind,
          category: d.category,
          name: d.name.en,
          nameHindi: d.name.hi,
          ...(withSettings ? { settings: d.params.map((p: any) => ({ id: p.id, type: p.type, label: p.label.en, default: p.default, min: p.min, max: p.max })) } : { settings: d.params.map((p: any) => p.id) }),
        }));
    },
    async frame(time: number, width: number) {
      const p = project();
      const snap = await controller.snapshot(toTime(time), Math.min(width, p.canvas.width));
      const canvas = new OffscreenCanvas(snap.width, snap.height);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(snap.pixels), snap.width, snap.height), 0, 0);
      return { width: snap.width, height: snap.height, png: await b64(await canvas.convertToBlob({ type: 'image/png' })) };
    },
    async exportVideo(format: string, shortSide: number | null, quality: number) {
      project();
      useStore.setState({ exportState: { phase: 'idle' }, notice: null });
      await controller.export({ format, shortSide, quality }, true);
      const st = state().exportState;
      if (st.phase !== 'done') throw new Error(st.phase === 'cancelled' ? 'Export was cancelled' : 'Export failed. Check that the timeline is not empty and the size is supported.');
      const file: File = await st.target.handle.getFile();
      (globalThis as any).__mcpFile = file;
      return { bytes: file.size, frames: st.result.frames, seconds: st.result.elapsedMs / 1000, videoCodec: st.result.videoCodec, audioCodec: st.result.audioCodec };
    },
    async saveProjectFile() {
      const target = await controller.saveProjectFile(true);
      if (!target) throw new Error('Could not write the project file');
      const file: File = await target.handle.getFile();
      (globalThis as any).__mcpFile = file;
      return { bytes: file.size };
    },
    /** Next piece of the file produced by exportVideo or saveProjectFile, as base64. */
    async fileChunk(offset: number, length: number) {
      const file: File = (globalThis as any).__mcpFile;
      return b64(file.slice(offset, offset + length));
    },
    /** Makes captions from the timeline's speech. Can take minutes the first time (model download). */
    async generateCaptions(language: string | null, model: string) {
      project();
      const count: number = await controller.generateCaptions({ language, model });
      if (count === 0) {
        const n = state().notice;
        throw new Error(n?.kind === 'error' ? `Captions could not be made${n.vars?.msg ? `: ${n.vars.msg}` : ''}` : 'No speech was found on the timeline.');
      }
      return { captions: core.captionCues(project()), note: 'Each caption is a text clip on a new track; change wording or style with the edit tool (setText).' };
    },
    async normalise(clipId: string, target: number) {
      const measured = await controller.normaliseLoudness(clipId, target);
      if (measured === null) throw new Error('That clip has no sound to measure (or is not a sound clip).');
      return { measuredLufs: Math.round(measured * 10) / 10, targetLufs: target, clip: describeClip(core.findClip(project(), clipId).clip) };
    },
    async removeSilences(thresholdDb: number, minSilence: number) {
      project();
      const r = await controller.removeSilences({ thresholdDb, minSilence, padding: 0.12 });
      return { silencesRemoved: r.count, secondsRemoved: Math.round(r.seconds * 100) / 100, timeline: timeline() };
    },
    transcript() {
      return core.transcriptWords(project()).map((w: any, i: number) => ({ index: i, text: w.text, start: Math.round(w.start * 100) / 100, end: Math.round(w.end * 100) / 100 }));
    },
    subtitles(format: string) {
      project();
      return controller.subtitleText(format);
    },
    async importSubtitles(text: string) {
      project();
      const added: number = await controller.importSubtitles(new File([text], 'subtitles.txt'));
      if (added === 0) throw new Error('No captions were found in that file. SRT, VTT and ASS work.');
      return { added, timeline: timeline() };
    },
    exportProgress() {
      const st = state().exportState;
      return st.phase === 'running' ? { frame: st.frame, total: st.total } : null;
    },
    undo() {
      controller.undo();
      return timeline();
    },
    redo() {
      controller.redo();
      return timeline();
    },
  };
}
