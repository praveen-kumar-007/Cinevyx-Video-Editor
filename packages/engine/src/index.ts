export { EngineClient, type EngineEvents } from './client';
export { EngineError, type ExportResult, type ExportSettings, type MediaInfo, type Snapshot, type VideoCodecChoice, type Waveform } from './protocol';
export type { RendererBackend } from './render/renderer';
export { FONT_FAMILIES } from './fonts';
export { BUILTIN_COUNTS, registerBuiltinFx } from './fx/builtin';
export type { FxDef, ParamDef } from './fx/lang';
export { getFx, instantiateFx, listFx, registerFx } from './fx/registry';
export type { FxTestResult, FxThumbnails } from './protocol';
