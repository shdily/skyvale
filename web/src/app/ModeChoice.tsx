import { BRAND } from './brand';
import { navigate } from './router';
import { useSettings, type GameMode } from './settings';
import './mode-choice.css';

export function enterGameMode(mode: GameMode) {
  useSettings.getState().setGameMode(mode);
  navigate(mode === 'adventure' ? '/world' : '/');
}

export function ModeButton({ mode }: { mode: GameMode }) {
  return <button type="button" className="journey-mode" data-mode={mode}
    onClick={() => enterGameMode(mode)}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {mode === 'adventure'
        ? <><circle cx="12" cy="12" r="10"/><path d="m17 6-3 8-8 3 4-8Z"/></>
        : <path d="M12 7Q7 4 2 5v14q5-1 10 2 5-3 10-2V5q-5-1-10 2v14"/>}
    </svg>
    {mode === 'adventure' ? '纯游玩冒险' : '智识学习'}
  </button>;
}

export function ModeChoice() {
  return <main className="journey-start" aria-label="选择游玩模式">
    <header>
      <span>{BRAND.en}</span>
      <h1>{BRAND.zh}</h1>
      <p>{BRAND.subtitle}</p>
    </header>
    <nav aria-label="旅程入口">
      <ModeButton mode="adventure" />
      <ModeButton mode="study" />
    </nav>
  </main>;
}

/** A broken bookmark is not a request to load the study application. */
export function MissingRoute() {
  return <main className="journey-start" aria-label="找不到页面">
    <header>
      <span>{BRAND.en} · 404</span>
      <h1>找不到页面</h1>
      <p>请检查链接，或从启程页重新出发。</p>
    </header>
    <nav aria-label="旅程入口">
      <a className="journey-mode" href="#/world" data-mode="adventure">进入冒险</a>
      <a className="journey-mode" href="#/start">返回启程页</a>
    </nav>
  </main>;
}
