import { navigate, useRoute } from '@/app/router';
import { Tag } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { MoonsLab } from './MoonsLab';
import { MnistLab } from './MnistLab';
import { TransparencyLab } from './TransparencyLab';
import { AutogradLab } from './AutogradLab';
import { AttentionLab } from './AttentionLab';
import { BpeLab } from './BpeLab';
import { FreezeLab } from './FreezeLab';
import './lab.css';

type Task = 'mnist' | 'moons' | 'transparent' | 'autograd' | 'attention' | 'bpe' | 'freeze';

const VALID_TASKS = new Set<Task>([
  'mnist',
  'moons',
  'transparent',
  'autograd',
  'attention',
  'bpe',
  'freeze',
]);

const TABS: { id: Task; label: string; badge: string }[] = [
  { id: 'mnist', label: '手写数字 · MNIST', badge: '1500+300' },
  { id: 'moons', label: '双月 · 决策边界', badge: '600 点' },
  { id: 'transparent', label: '透明内核 · 手写反传', badge: '可解释' },
  { id: 'autograd', label: '计算图 · Autograd', badge: '单步反传' },
  { id: 'attention', label: '注意力 · 三视图', badge: '实时计算' },
  { id: 'bpe', label: '分词 · BPE', badge: '合并动画' },
  { id: 'freeze', label: '迁移 · 冻结解冻', badge: '三策略' },
];

export function TrainLabPage() {
  const route = useRoute();
  const task: Task =
    route.name === 'lab' && route.tab && VALID_TASKS.has(route.tab as Task)
      ? (route.tab as Task)
      : 'mnist';

  const selectTab = (next: Task) => {
    if (task === next) return;
    navigate(`/lab?tab=${next}`);
  };

  return (
    <div className="lab">
      <TopBar />

      <div className="lab__tabs" role="tablist" aria-label="选择实验任务">
        {TABS.map((item) => {
          const active = task === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? 'is-active' : ''}
              onClick={event => {
                event.currentTarget.scrollIntoView({ block:'nearest',inline:'nearest' });
                selectTab(item.id);
              }}
            >
              <span>{item.label}</span>
              <Tag tone={active ? 'accent' : 'quiet'}>{item.badge}</Tag>
            </button>
          );
        })}
      </div>

      {task === 'mnist' && <MnistLab />}
      {task === 'moons' && <MoonsLab />}
      {task === 'transparent' && <TransparencyLab />}
      {task === 'autograd' && <AutogradLab />}
      {task === 'attention' && <AttentionLab />}
      {task === 'bpe' && <BpeLab />}
      {task === 'freeze' && <FreezeLab />}
    </div>
  );
}
