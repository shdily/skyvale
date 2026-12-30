import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/tokens.css';
import './ui/styles/base.css';
import './ui/styles/layout.css';
import './ui/styles/components.css';
import './ui/styles/voyage.css';
import './ui/styles/seaglass.css';
import './ui/styles/amber-touch.css';
import { App } from './app/App';
import { loadAppSave } from './app/appSave';
import { ensureEntryCast, refreshGameState } from './app/gameState';

const measureStartup = new URLSearchParams(location.search).get('devicePerf') === '1';
if (measureStartup) performance.mark('skyvale:main');
await loadAppSave();
if (measureStartup) performance.mark('skyvale:save');
ensureEntryCast();
refreshGameState();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
