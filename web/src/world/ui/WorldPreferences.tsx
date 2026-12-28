import { useState } from 'react';
import { enterGameMode } from '@/app/ModeChoice';
import { useSettings } from '@/app/settings';
import { DEFAULT_KEYS, formatWorldKey, rebindWorldKey, updateWorldPreferences, useWorldPreferences, type WorldKey } from './worldPreferenceStore';

const CONTROL_LABELS: Record<WorldKey, string> = {
  forward: '前进', back: '后退', left: '左移', right: '右移', sprint: '疾跑', strike: '出战',
  dodge: '闪避', jump: '跳跃', interact: '互动', companion: '伙伴能力', ride: '骑行', photo: '摄影',
  stations: '遗迹', workshop: '工坊',
};

export function WorldPreferences() {
  const settings = useWorldPreferences();
  const motion = useSettings(s => s.motion);
  const setMotion = useSettings(s => s.setMotion);
  const [binding, setBinding] = useState<WorldKey | null>(null);
  const [status, setStatus] = useState('');
  const captureKey = (event: React.KeyboardEvent) => {
    if (!binding || event.key === 'Tab') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') setBinding(null);
    else if (rebindWorldKey(binding, event.key)) {
      setStatus(CONTROL_LABELS[binding] + '键已更新。');
      setBinding(null);
    } else setStatus('请选择字母、数字、空格或 Shift。');
  };
  return (
    <details className="world__preferences">
      <summary>音频与操作设置</summary>
      <div>
        {(['master', 'music', 'effects'] as const).map((id, index) => (
          <label key={id}>{['总音量', '音乐', '音效'][index]}
            <input type="range" min="0" max="1" step="0.05" value={settings.volumes[id]}
              onChange={event => updateWorldPreferences({ volumes: { ...settings.volumes, [id]: event.target.valueAsNumber } })} />
            <output>{Math.round(settings.volumes[id] * 100)}%</output>
          </label>
        ))}
        <label>游玩模式
          <select aria-label="游玩模式" value="adventure"
            onChange={event => { if (event.target.value === 'study') enterGameMode('study'); }}>
            <option value="adventure">纯游玩冒险</option>
            <option value="study">智识学习</option>
          </select>
        </label>
        <label>镜头灵敏度
          <input type="range" min="0.5" max="2" step="0.1" value={settings.sensitivity}
            onChange={event => updateWorldPreferences({ sensitivity: event.target.valueAsNumber })} />
          <output>{settings.sensitivity.toFixed(1)} 倍</output>
        </label>
        <label>字幕大小
          <input type="range" min="1" max="1.5" step="0.1" value={settings.captions}
            onChange={event => updateWorldPreferences({ captions: event.target.valueAsNumber })} />
          <output>{Math.round(settings.captions * 100)}%</output>
        </label>
        <label>状态配色
          <select value={settings.colors} onChange={event => updateWorldPreferences({
            colors: event.target.value === 'blue-amber' ? 'blue-amber' : 'standard',
          })}>
            <option value="standard">标准</option><option value="blue-amber">蓝橙高对比</option>
          </select>
        </label>
        <label><input type="checkbox" checked={motion === 'reduced'} onChange={event => setMotion(event.target.checked ? 'reduced' : 'system')} />减少动态效果</label>
      </div>
      <details>
        <summary>按键重映射</summary>
        <div className="world__key-bindings">
          {(Object.keys(CONTROL_LABELS) as WorldKey[]).map(action => (
            <button key={action} type="button" onClick={() => setBinding(action)} onBlur={() => setBinding(null)} onKeyDown={captureKey}>
              {CONTROL_LABELS[action]} · {binding === action ? '请按键' : formatWorldKey(settings.keys[action])}
            </button>
          ))}
          <button type="button" onClick={() => {
            updateWorldPreferences({ keys: { ...DEFAULT_KEYS } });
            setStatus('已恢复默认按键。');
          }}>恢复默认</button>
        </div>
        <p role="status">{status}</p>
      </details>
    </details>
  );
}
