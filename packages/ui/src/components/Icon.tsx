const PATHS = {
  play: 'M8 5v14l11-7z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  prev: 'M6 6h2v12H6zm3.5 6 8.5 6V6z',
  next: 'M16 6h2v12h-2zM6 18l8.5-6L6 6z',
  undo: 'M12.5 8c-2.65 0-5.05 1-6.9 2.6L2 7v9h9l-3.62-3.62A7.46 7.46 0 0 1 12.5 10.5c3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z',
  redo: 'M18.4 10.6C16.55 9 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16a8 8 0 0 1 7.6-5.5c1.95 0 3.73.72 5.12 1.88L13 16h9V7z',
  split: 'M11 2h2v20h-2zM3 7h6v2H5v6h4v2H3zm12 0h6v10h-6v-2h4V9h-4z',
  trash: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-1 12H7zm4 2v8h1.5v-8zm2.5 0v8H14v-8z',
  rippleDelete: 'M9 3h6l1 2h4v2H4V5h4zM6 9h12l-.5 6H6.5zM4 19l3-3v2h10v-2l3 3-3 3v-2H7v2z',
  magnet: 'M4 3h5v9a3 3 0 0 0 6 0V3h5v9a8 8 0 0 1-16 0zm0 2v2h3V5zm13 0v2h3V5z',
  ripple: 'M3 5h8v6H3zm10 0h8v6h-8zM3 13h4v6H3zm6 0h12v6H9zM1 20h22v2H1z',
  marker: 'M6 3h12v18l-6-4-6 4z',
  plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  minus: 'M5 11h14v2H5z',
  fit: 'M3 5h2v14H3zm16 0h2v14h-2zM7 11h3V8l4 4-4 4v-3H7zm10 2h-3v3l-4-4 4-4v3h3z',
  back: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z',
  mute: 'M4 9v6h4l5 5V4L8 9zm12.6 3 2.7-2.7-1.4-1.4L15.2 10.6 12.5 7.9l-1.4 1.4L13.8 12l-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z',
  volume: 'M4 9v6h4l5 5V4L8 9zm12.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z',
  eye: 'M12 5C7 5 2.7 8.1 1 12c1.7 3.9 6 7 11 7s9.3-3.1 11-7c-1.7-3.9-6-7-11-7zm0 11.5A4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 0 1 0 9zm0-7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  eyeOff: 'M2 4.3 3.3 3 21 20.7 19.7 22l-3.1-3.1A12 12 0 0 1 12 19C7 19 2.7 15.9 1 12a12.6 12.6 0 0 1 3.9-4.8zM12 5c5 0 9.3 3.1 11 7a12.4 12.4 0 0 1-3 4.1L16.4 12.5V12A4.5 4.5 0 0 0 12 7.5h-.5L9.2 5.300A11.800 11.800 0 0 1 12 5z',
  lock: 'M17 9h1a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h1V7a5 5 0 0 1 10 0zm-8 0h6V7a3 3 0 0 0-6 0z',
  unlock: 'M12 2a5 5 0 0 1 5 5h-2a3 3 0 0 0-6 0v2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h1V7a5 5 0 0 1 5-5zm0 11a2 2 0 0 0-1 3.700V19h2v-2.300A2 2 0 0 0 12 13z',
  film: 'M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm6 4v6l5-3z',
  music: 'M9 3v10.6A4 4 0 1 0 11 17V7h6V3z',
  image: 'M4 5h16v14H4zm2 2v8l3.500-4 3 3.500 2-2.500L18 15V7zm2.500 1a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z',
  export: 'M5 20h14v-2H5zm7-17-5.500 5.500 1.400 1.400L11 6.800V16h2V6.800l3.100 3.100 1.400-1.400z',
  sliders: 'M3 6h10v2H3zm14 0h4v2h-4zM13 4h2v6h-2zM3 16h4v2H3zm8 0h10v2H11zm-4-2h2v6H7z',
  file: 'M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.500V9h5.500z',
  folder: 'M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  text: 'M5 4h14v4h-2V6h-4v12h2v2H9v-2h2V6H7v2H5z',
  key: 'M12 2 22 12 12 22 2 12z',
  keyOff: 'M12 2 22 12 12 22 2 12zm0 3.500L5.500 12 12 18.500 18.500 12z',
  up: 'M12 7 5 14l1.400 1.400L12 9.800l5.600 5.600L19 14z',
  down: 'M12 17 5 10l1.400-1.400L12 14.200l5.600-5.600L19 10z',
  wand: 'M7.500 5.600 10 7 8.600 4.500 10 2 7.500 3.400 5 2l1.400 2.500L5 7zm12 9.800L17 14l1.400 2.500L17 19l2.500-1.400L22 19l-1.400-2.500L22 14zM22 2l-2.500 1.400L17 2l1.400 2.500L17 7l2.500-1.400L22 7l-1.400-2.500zm-7.630 5.290a.996.996 0 0 0-1.410 0L1.290 18.960a.996.996 0 0 0 0 1.410l2.340 2.340c.390.390 1.020.390 1.410 0L16.700 11.050a.996.996 0 0 0 0-1.410zm-1.030 5.490-2.120-2.120 2.440-2.440 2.120 2.120z',
  palette: 'M12 3a9 9 0 0 0 0 18c.830 0 1.500-.670 1.500-1.500 0-.390-.150-.740-.390-1.010-.230-.260-.380-.610-.380-.990 0-.830.670-1.500 1.500-1.500H16a5 5 0 0 0 5-5c0-4.420-4.030-8-9-8zm-5.500 9a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zm3-4a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zm5 0a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3zm3 4a1.500 1.500 0 1 1 0-3 1.500 1.500 0 0 1 0 3z',
  swap: 'M4 7h12.200l-3.100-3.100L14.500 2.500 20 8l-5.500 5.500-1.400-1.400L16.200 9H4zm16 10H7.800l3.100 3.100-1.400 1.400L4 16l5.500-5.500 1.400 1.400L7.800 15H20z',
  freeze: 'M11 2h2v4.200l2.600-2.600L17 5l-4 4v2h2l4-4 1.400 1.400L17.800 11H22v2h-4.200l2.600 2.600L19 17l-4-4h-2v2l4 4-1.400 1.400L13 17.800V22h-2v-4.200l-2.600 2.600L7 19l4-4v-2H9l-4 4-1.400-1.400L6.200 13H2v-2h4.200L3.600 8.400 5 7l4 4h2V9L7 5l1.400-1.400L11 6.200z',
  layers: 'M12 2 1 8l11 6 11-6zm-7.200 9.500L1 13.500l11 6 11-6-3.800-2-7.200 4zm0 5L1 18.500l11 5 11-5-3.800-2-7.200 3.800z',
  captions: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm1 9v2h4v-2zm6 0v2h8v-2zm-6-4v2h8V9zm10 0v2h4V9z',
  close: 'M6.400 5 5 6.400 10.600 12 5 17.600 6.400 19 12 13.400 17.600 19 19 17.600 13.400 12 19 6.400 17.600 5 12 10.600z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Square icon button with an accessible name and a tooltip. */
export function IconButton(props: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  testId?: string;
  size?: number;
}) {
  return (
    <button
      type="button"
      data-testid={props.testId}
      className={`cx-btn-icon ${props.active ? 'cx-btn-icon-on' : ''}`}
      aria-label={props.label}
      aria-pressed={props.active}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name={props.icon} size={props.size} />
    </button>
  );
}
