import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { useSettings } from '@/app/settings';
import {
  BUTTON_SCALES, DEFAULT_KEYS, WORLD_INPUT_KEYS, formatWorldKey, pulseWorldHaptic, rebindWorldKey,
  updateWorldPreferences, useWorldPreferences, type Preferences, type WorldKey,
} from './worldPreferenceStore';
import './mobile-settings.css';

const CONTROL_LABELS: Record<WorldKey, string> = {
  forward: '前进', back: '后退', left: '左移', right: '右移', sprint: '疾跑', strike: '出战',
  dodge: '闪避', jump: '跳跃', interact: '互动', companion: '伙伴能力', ride: '骑行', photo: '摄影',
  stations: '遗迹', workshop: '工坊',
};
const actions = Object.keys(CONTROL_LABELS) as WorldKey[];
const tabs = { touch: '触控', sound: '音画', keys: '按键重映射' };
const glyphs = {
  settings: 'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4h4v4H8zM14 10h4v4h-4zM6 16h4v4H6z',
  touch: 'M8 13V5a2 2 0 1 1 4 0v6-3a2 2 0 0 1 4 0v4-2a2 2 0 0 1 4 0v5l-3 6H9l-6-8q-1-3 2-2l3 2',
  sound: 'M3 9h4l5-5v16l-5-5H3zM15 8q4 4 0 8m3-11q7 7 0 14',
  keys: 'M2 5h20v14H2zM6 9h.2M10 9h.2M14 9h.2M18 9h.2M6 12h.2M10 12h.2M14 12h.2M18 12h.2M8 15h8',
  return: 'M11 5 4 12l7 7M4 12h10q6 0 6 6',
};

function Mark({ name }: { name: keyof typeof glyphs }) {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor"
    strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={glyphs[name]} />
  </svg>;
}

function Slider({ label, value, min = 0, max = 1, step = 0.05, change }: {
  label: string; value: number; min?: number; max?: number; step?: number; change: (value: number) => void;
}) {
  const text = max === 2 ? `${value.toFixed(1)} 倍` : `${Math.round(value * 100)}%`;
  return <label className="wp-slider">
    <span>{label}</span>
    <input type="range" min={min} max={max} step={step} aria-label={label} aria-valuetext={text}
      value={value} onChange={event => change(event.target.valueAsNumber)} />
    <output>{text}</output>
  </label>;
}

function Toggle({ label, checked, change, help }: {
  label: string; checked: boolean; change: (value: boolean) => void; help?: string;
}) {
  return <label className="wp-toggle">
    <span>{label}{help && <small>{help}</small>}</span>
    <input type="checkbox" role="switch" aria-label={label} checked={checked}
      onChange={event => change(event.target.checked)} />
  </label>;
}

function BattleLayout({ settings }: { settings: Preferences }) {
  const { battleHand, buttonScale, battleContrast } = settings;
  return <div className="wp-layout">
    <svg className="wp-sketch" viewBox="0 0 134 76" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="130" height="72" rx="12" fill="#0d3041" stroke="#bc8857" strokeWidth="2" />
      <rect x="7" y="7" width="120" height="62" rx="8" fill="#17525a" stroke="#73b6a4" strokeWidth=".7" />
      <path d="m9 42 22-19 14 11 12-9 17 15 22-24 30 24v22H9z" fill="#276d6a" />
      <path d="M8 49q29-15 61-2t57-1v17q0 5-6 5H14q-6 0-6-5Z" fill="#0f3d4b" />
      <g fill="none" stroke={battleContrast ? '#fff' : '#e5ad69'} strokeWidth={battleContrast ? 3 : 1.5}>
        <path d="m66 17 7 7-7 7-7-7z" /><path d="M55 33q11 5 22 0" />
      </g>
      <g transform={battleHand === 'left' ? 'translate(134 0) scale(-1 1)' : undefined}>
        <circle cx="29" cy="48" r="13" stroke="#a4d9d5" fill="#153f4c" />
        <circle cx="29" cy="48" r="6" fill="#a4d9d5" />
        <g transform={`translate(105 48) scale(${buttonScale})`} fill="#ffdd9a" stroke="#d99950">
          <circle r="10" /><circle cx="-18" cy="2" r="5" /><circle cx="-8" cy="-16" r="5" />
          <path d="M0-7 2-2 6 0 2 2 0 7-2 2-6 0-2-2z" fill="#8a4c1c" stroke="none" />
        </g>
      </g>
    </svg>
    <div>
      <strong>战斗按键位置</strong>
      <div className="wp-choices" role="group" aria-label="战斗按键位置">
        {(['left', 'right'] as const).map(hand => <button key={hand} type="button" aria-pressed={battleHand === hand}
          onClick={() => { updateWorldPreferences({ battleHand: hand }); pulseWorldHaptic(); }}>
          {hand === 'left' ? '左手' : '右手'}
        </button>)}
      </div>
    </div>
  </div>;
}

export function WorldPreferences() {
  const settings = useWorldPreferences();
  const motion = useSettings(s => s.motion);
  const setMotion = useSettings(s => s.setMotion);
  const [page, setPage] = useState<keyof typeof tabs>('touch');
  const [binding, setBinding] = useState<WorldKey | null>(null);
  const [choice, setChoice] = useState('');
  const [status, setStatus] = useState('');
  const chooser = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const owner = (key: string) => actions.find(action => action !== binding && settings.keys[action] === key);
  const occupied = owner(choice);

  useLayoutEffect(() => {
    if (binding) chooser.current?.scrollIntoView({ block: 'nearest' });
  }, [binding]);

  function closeBinding(message = '') {
    setStatus(message);
    setBinding(null);
    previous.current?.focus({ preventScroll: true });
  }

  function assign(key: string) {
    if (!binding) return;
    const swap = owner(key.toLowerCase());
    const old = settings.keys[binding];
    if (!rebindWorldKey(binding, key)) {
      setStatus('请选择字母、数字、空格或 Shift。');
      return;
    }
    const extra = swap ? `，${CONTROL_LABELS[swap]}改用 ${formatWorldKey(old)}` : '';
    closeBinding(`${CONTROL_LABELS[binding]}已设为 ${formatWorldKey(key.toLowerCase())}${extra}。`);
    pulseWorldHaptic();
  }

  function captureKey(event: React.KeyboardEvent) {
    if (!binding || event.key === 'Tab' || event.key === 'Escape' || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) assign(event.key);
  }

  return <details className="world__preferences" data-page={page}
    onToggle={event => { if (!event.currentTarget.open) { setBinding(null); setStatus(''); } }}
    onKeyDown={event => {
      if (binding && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeBinding();
      }
    }}>
    <summary><Mark name="settings" />音频与操作设置</summary>
    <div className="wp-tabs" role="group" aria-label="设置分类">
      {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key =>
        <button key={key} type="button" aria-pressed={page === key}
          onClick={() => { setPage(key); setBinding(null); setStatus(''); }}>
          <Mark name={key} />{tabs[key]}
        </button>)}
    </div>
    {page === 'touch' && <div className="wp-body">
      <BattleLayout settings={settings} />
      <div className="wp-size">
        <span>按键大小</span>
        <div className="wp-choices" role="group" aria-label="按键大小">
          {BUTTON_SCALES.map(buttonScale => <button key={buttonScale} type="button" aria-pressed={settings.buttonScale === buttonScale}
            onClick={() => { updateWorldPreferences({ buttonScale }); pulseWorldHaptic(); }}>
            {Math.round(buttonScale * 100)}%
          </button>)}
        </div>
      </div>
      <Slider label="触控灵敏度" min={0.5} max={2} step={0.1} value={settings.touchSensitivity}
        change={touchSensitivity => updateWorldPreferences({ touchSensitivity })} />
      <Toggle label="反转触控 Y 轴" checked={settings.invertY}
        change={invertY => updateWorldPreferences({ invertY })} />
      <Toggle label="触感反馈" checked={settings.haptics} help="支持振动的设备生效"
        change={haptics => { updateWorldPreferences({ haptics }); if (haptics) pulseWorldHaptic(); }} />
      <Toggle label="高对比战斗预警" checked={settings.battleContrast}
        change={battleContrast => updateWorldPreferences({ battleContrast })} />
    </div>}
    {page === 'sound' && <div className="wp-body">
      {(['master', 'music', 'effects'] as const).map((id, index) =>
        <Slider key={id} label={['总音量', '音乐', '音效'][index]} value={settings.volumes[id]}
          change={value => updateWorldPreferences({ volumes: { ...settings.volumes, [id]: value } })} />)}
      <Slider label="鼠标灵敏度" min={0.5} max={2} step={0.1} value={settings.sensitivity}
        change={sensitivity => updateWorldPreferences({ sensitivity })} />
      <Slider label="世界鲜艳度" min={0} max={1.5} step={0.05} value={settings.vibrance}
        change={vibrance => updateWorldPreferences({ vibrance })} />
      <Slider label="字幕大小" min={1} max={1.5} step={0.1} value={settings.captions}
        change={captions => updateWorldPreferences({ captions })} />
      <label className="wp-colors">状态配色
        <select value={settings.colors} onChange={event => updateWorldPreferences({
          colors: event.target.value === 'blue-amber' ? 'blue-amber' : 'standard',
        })}>
          <option value="standard">标准</option><option value="blue-amber">蓝橙高对比</option>
        </select>
      </label>
      <Toggle label="减少动态效果" checked={motion === 'reduced'} change={value => setMotion(value ? 'reduced' : 'system')} />
      <Toggle label="显示实时帧率" checked={settings.showFps} change={showFps => updateWorldPreferences({ showFps })} />
    </div>}
    {page === 'keys' && <div className="wp-body">
      <p className="wp-hint">点选动作后选择按键，或直接按下实体键。占用中的按键会互换。</p>
      <div className="world__key-bindings">
        {actions.map(action => <Fragment key={action}>
          <button type="button" className="wp-bind" data-action={action} aria-expanded={binding === action}
            onClick={event => {
              previous.current = event.currentTarget;
              setBinding(binding === action ? null : action);
              setChoice(settings.keys[action]);
              setStatus('');
            }} onKeyDown={binding === action ? captureKey : undefined}>
            {CONTROL_LABELS[action]}<kbd>{formatWorldKey(settings.keys[action])}</kbd>
          </button>
          {binding === action && <div className="wp-chooser" ref={chooser}>
            <label>{CONTROL_LABELS[action]}
              <select aria-label={'为' + CONTROL_LABELS[action] + '选择按键'} value={choice}
                onChange={event => { setChoice(event.target.value); setStatus(''); }}>
                {WORLD_INPUT_KEYS.map(key => {
                  const used = owner(key);
                  return <option value={key} key={key}>
                    {formatWorldKey(key)}{used ? ' · ' + CONTROL_LABELS[used] : ''}
                  </option>;
                })}
              </select>
            </label>
            <p role="status">{occupied ? `互换后，${CONTROL_LABELS[occupied]}改用 ${formatWorldKey(settings.keys[binding])}。`
              : '可直接按下实体键，按 Esc 取消。'}</p>
            <div className="wp-choices">
              <button type="button" onClick={() => closeBinding()}>取消</button>
              <button type="button" className="wp-apply" onClick={() => assign(choice)}>{occupied ? '确认互换' : '应用按键'}</button>
            </div>
          </div>}
        </Fragment>)}
      </div>
      <p className="wp-status" role="status">{status}</p>
      <button type="button" className="wp-reset" onClick={() => {
        updateWorldPreferences({ keys: { ...DEFAULT_KEYS } });
        setBinding(null);
        setStatus('已恢复默认按键。');
      }}>恢复默认按键</button>
    </div>}
    <a href="#/start" className="world__return-mode"><Mark name="return" />返回启程页</a>
  </details>;
}
