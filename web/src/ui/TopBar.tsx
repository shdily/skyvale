import { BRAND } from '@/app/brand';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useSettings, type MotionPref, type ThemePref, type UiEffectsPref } from '@/app/settings';
import { useRoute } from '@/app/router';
import { NAV_ITEMS, isNavActive } from '@/app/nav';
import { useT } from '@/i18n';
import { Icon, IconButton, Segmented } from '@/ui/components';
import type { Mode } from '@/shared/types';
import { cx } from '@/shared/utils';

export function BrandMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false">
      <g stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" fill="none">
        <circle cx="12" cy="12" r="9.3" opacity=".7" />
        <path d="M12 1 14 9.5 23 12 14 14.5 12 23 10 14.5 1 12 10 9.5Z" />
        <path d="M12 1 12 12 14 9.5Z M23 12H12L14 14.5Z M12 23V12L10 14.5Z M1 12H12L10 9.5Z" fill="currentColor" />
      </g>
    </svg>
  );
}

interface TopBarProps {
  breadcrumb?: ReactNode;
  keepNav?: boolean;
  actions?: ReactNode;
}

type HeaderPanel = 'navigation' | 'appearance';

export function TopBar({ breadcrumb, keepNav = false, actions }: TopBarProps) {
  const route = useRoute();
  const mode = useSettings((state) => state.mode);
  const setMode = useSettings((state) => state.setMode);
  const t = useT();
  const [panel, setPanel] = useState<HeaderPanel | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();
  const modeOptions = [
    { value: 'simple' as const, label: t('mode.simple') },
    { value: 'expert' as const, label: t('mode.expert') },
  ];

  useEffect(() => setPanel(null), [route]);

  useEffect(() => {
    if (!panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setPanel(null);
      triggerRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setPanel(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [panel]);

  const togglePanel = (next: HeaderPanel, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setPanel((current) => current === next ? null : next);
  };

  const showMainNav = keepNav || !breadcrumb;

  return (
    <>
      <header className="topbar">
        <div className="topbar__inner">
          <div className="topbar__left">
            <a href="#/" className="brand" aria-label="回到首页">
              <span className="brand__mark"><BrandMark size={21} /></span>
              <span className="brand__name">{BRAND.zh} <span className="brand__badge">{BRAND.en}</span></span>
            </a>

            {showMainNav ? (
              <nav className="topbar__nav" aria-label="主导航">
                {NAV_ITEMS.map((item) => (
                  <a
                    key={item.id}
                    href={'#' + item.path}
                    className={cx('topbar__nav-item', isNavActive(item, route) && 'is-active')}
                    aria-current={isNavActive(item, route) ? 'page' : undefined}
                  >
                    {item.label}
                  </a>
                ))}
              </nav>
            ) : breadcrumb}
          </div>

          <div className="topbar__right">
            {actions}
            <div className="topbar__mode">
              <Segmented<Mode> ariaLabel="学习模式" value={mode} onChange={setMode} options={modeOptions} />
            </div>
            <IconButton
              label="显示设置"
              className="topbar__trigger"
              active={panel === 'appearance'}
              aria-controls={panel === 'appearance' ? panelId : undefined}
              aria-expanded={panel === 'appearance'}
              onClick={(event) => togglePanel('appearance', event.currentTarget)}
            >
              <Icon name="sun" size={18} />
            </IconButton>
            <span className="topbar__menu-btn">
              <IconButton
                label={panel === 'navigation' ? '关闭导航菜单' : '打开导航菜单'}
                className="topbar__trigger"
                active={panel === 'navigation'}
                aria-controls={panel === 'navigation' ? panelId : undefined}
                aria-expanded={panel === 'navigation'}
                onClick={(event) => togglePanel('navigation', event.currentTarget)}
              >
                <Icon name={panel === 'navigation' ? 'close' : 'menu'} size={18} />
              </IconButton>
            </span>
          </div>
        </div>
      </header>

      {panel === 'navigation' && (
        <nav ref={panelRef} id={panelId} className="topbar__drawer" aria-label="移动导航菜单">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              href={'#' + item.path}
              className={cx('topbar__drawer-item', isNavActive(item, route) && 'is-active')}
              aria-current={isNavActive(item, route) ? 'page' : undefined}
              onClick={() => setPanel(null)}
            >
              <span>{item.label}</span>
              <Icon name="arrow-right" size={14} />
            </a>
          ))}
        </nav>
      )}

      {panel === 'appearance' && (
        <aside ref={panelRef} id={panelId} className="topbar__drawer topbar__appearance" aria-label="显示设置">
          <AppearanceSettings />
          <div className="topbar__mode-mobile topbar__setting">
            <span>学习模式</span>
            <Segmented<Mode> ariaLabel="学习模式" value={mode} onChange={setMode} options={modeOptions} />
          </div>
        </aside>
      )}
    </>
  );
}

function AppearanceSettings() {
  const theme = useSettings((state) => state.theme) ?? 'light';
  const setTheme = useSettings((state) => state.setTheme);
  const uiEffects = useSettings((state) => state.uiEffects);
  const setUiEffects = useSettings((state) => state.setUiEffects);
  const motion = useSettings((state) => state.motion);
  const setMotion = useSettings((state) => state.setMotion);
  return (
    <>
      <div className="topbar__setting">
        <span>界面主题</span>
        <Segmented<ThemePref>
          ariaLabel="界面主题"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'dark', label: '深色' },
            { value: 'light', label: '浅色' },
            { value: 'system', label: '跟随系统' },
          ]}
        />
      </div>
      <div className="topbar__setting">
        <span>悬浮效果</span>
        <Segmented<UiEffectsPref>
          ariaLabel="悬浮效果"
          value={uiEffects}
          onChange={setUiEffects}
          options={[{ value: 'auto', label: '自动' }, { value: 'solid', label: '纯色' }]}
        />
      </div>
      <div className="topbar__setting">
        <span>动态效果</span>
        <Segmented<MotionPref>
          ariaLabel="动态效果"
          value={motion}
          onChange={setMotion}
          options={[{ value: 'system', label: '跟随系统' }, { value: 'reduced', label: '减少动态' }]}
        />
      </div>
    </>
  );
}

