import { App, controller, useStore } from '@cinevyx/ui';
import '@cinevyx/ui/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Handle for automated tests and for debugging from the console.
(globalThis as { __cinevyx?: unknown }).__cinevyx = { controller, useStore };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
