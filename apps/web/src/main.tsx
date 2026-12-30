import * as core from '@cinevyx/core';
import { getFx, listFx } from '@cinevyx/engine';
import { App, controller, useStore } from '@cinevyx/ui';
import '@cinevyx/ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Offline support: only in a real browser. The Windows and Android apps ship their files inside the app.
const inShell = 'cinevyxNative' in globalThis || 'Capacitor' in globalThis;
if (!inShell && import.meta.env.PROD && 'serviceWorker' in navigator) {
  // The generated worker takes over as soon as it is installed and updates itself on the next visit.
  void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => console.warn('[pwa] offline support unavailable:', err));
}

// Handle for automated tests and for debugging from the console.
// Also the entry point the MCP server (apps/mcp) drives the editor through.
(globalThis as { __cinevyx?: unknown }).__cinevyx = { controller, useStore, core, fx: { getFx, listFx } };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
