import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles/tokens.css';
import './ui/styles/base.css';
import './ui/styles/layout.css';
import './ui/styles/chrome.css';
import './ui/styles/components.css';
import './features/doc/doc.css';
import './features/home/home.css';
import './features/chapter/chapter.css';
import './features/atlas/atlas.css';
import './features/atlas/reader.css';
import './features/atlas/anim/anim.css';
import './features/atlas/start.css';
import './ui/styles/voyage.css';
import './ui/styles/seaglass.css';
import './ui/styles/amber-touch.css';
import { App } from './app/App';
import { loadAppSave } from './app/appSave';
import { refreshGameState } from './app/gameState';

await loadAppSave();
refreshGameState();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
