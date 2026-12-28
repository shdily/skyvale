import { useState, type ReactNode } from 'react';
import { recordChapterMastered } from '@/app/studyProgress';
import { navigate } from '@/app/router';
import { Button } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { ARCHIVE_QUERIES, PREFERENCE_PAIRS, distributedStep, fitPreferences, retrieveArchive } from '@/train/modernPractices';

function Panel({ title, concept, children }: { title: string; concept: string; children: ReactNode }) {
  return <div className="chapter"><TopBar /><main className="chapter__empty"><section className="chapter__empty-card glass">
    <h1>{title}</h1>{children}<Button variant="ghost" onClick={() => navigate(`/atlas/${concept}`)}>返回知识卡</Button>
  </section></main></div>;
}

export function PreferencePractice() {
  const [choices, setChoices] = useState<(number | undefined)[]>([undefined, undefined, undefined]);
  const [beta, setBeta] = useState(0.8);
  const [result, setResult] = useState<ReturnType<typeof fitPreferences>>();
  const [report, setReport] = useState('');
  const [feedback, setFeedback] = useState('');
  return <Panel title="偏好排序与行为变化" concept="rlhf">
    <p>依照旅行档案是否支持回答，对三个回答对标注偏好。系统拟合成对奖励，再更新固定候选的选择概率。</p>
    {PREFERENCE_PAIRS.map((pair, index) => <fieldset className="knowledge-trial__choices" key={pair[0]}>
      <legend>{['档案摘录：渡门状态栏暂无记录。', '档案摘录：飞瀑花庭入口在镜瀑背后。', '档案摘录：潮汐表最后更新于昨日。'][index]}</legend>
      <div>{pair.map((response, choice) => <Button key={response} type="button" aria-pressed={choice === choices[index]} variant={choice === choices[index] ? 'primary' : 'ghost'}
        onClick={() => { setChoices(existing => existing.map((value, i) => i === index ? choice : value)); setResult(undefined); setFeedback(''); }}>{response}</Button>)}</div>
    </fieldset>)}
    <label>偏离原策略的代价 β {beta.toFixed(1)} <input type="range" min={0.2} max={2} step={0.1} value={beta}
      onChange={event => { setBeta(event.currentTarget.valueAsNumber); setResult(undefined); }} /></label>
    <Button disabled={choices.some(value => value === undefined)} onClick={() => {
      setResult(fitPreferences(choices as number[], beta)); setReport(''); setFeedback('');
    }}>拟合奖励并更新策略</Button>
    {result && <>
      <p>新问题，旅图没有落点坐标。优先有据答复的可观察变化如下。</p>
      <ul>{['说明缺少坐标', '编造坐标', '只复述问题'].map((label, index) => <li key={label}>{label} · 奖励 {result.scores[index].toFixed(2)} · 概率
        {' '}{(result.before[index] * 100).toFixed(1)}% → {(result.after[index] * 100).toFixed(1)}%</li>)}</ul>
      <label>有据答复的概率 <select value={report} onChange={event => setReport(event.currentTarget.value)}>
        <option value="" disabled>根据概率选择</option><option>提高</option><option>下降</option>
      </select></label>{' '}
      <Button type="button" disabled={!report} onClick={() => {
        if (result.after[0] <= result.before[0] || report !== '提高' || choices.some((value, i) => value !== [0, 1, 0][i])) {
          setFeedback('复查标签依据，并比较有据回答的新旧概率。'); return;
        }
        recordChapterMastered('rlhf', 0, 0); setFeedback('有据回答得到更大概率，已验证偏好如何影响策略。');
      }}>提交观察</Button>
    </>}
    <p role="status">{feedback}</p>
  </Panel>;
}

export function RetrievalPractice() {
  const [query, setQuery] = useState(ARCHIVE_QUERIES[1]);
  const [limit, setLimit] = useState(1);
  const [result, setResult] = useState<ReturnType<typeof retrieveArchive>>();
  const [citation, setCitation] = useState('');
  const [feedback, setFeedback] = useState('');
  return <Panel title="从档案找证据" concept="retrieval-augmentation">
    <p>回答「潮汐圣殿的封印怎么解除？」。调整查询与返回条数，用 BM25 检索本地档案。示范从档案抽取答案。</p>
    <label>查询 <select value={query} onChange={event => { setQuery(event.currentTarget.value); setResult(undefined); }}>
      {ARCHIVE_QUERIES.map(term => <option key={term}>{term}</option>)}
    </select></label>{' '}
    <label>返回数量 <select value={limit} onChange={event => { setLimit(Number(event.currentTarget.value)); setResult(undefined); }}>
      <option>1</option><option>2</option><option>3</option>
    </select></label>{' '}
    <Button onClick={() => { setResult(retrieveArchive(query, limit)); setCitation(''); setFeedback(''); }}>检索并回答</Button>
    {result && <>
      <ul>{result.ranked.map(row => <li key={row.id}>{row.id} · {row.title} · {row.score.toFixed(2)}<br />{row.contents}</li>)}</ul>
      <p>{result.answer?.contents ?? '检索条目缺少封印条件，暂时无法作答。'}</p>
      <label>选择支持答案的来源 <select value={citation} onChange={event => setCitation(event.currentTarget.value)}>
        <option value="" disabled>请选择</option>{result.ranked.map(row => <option key={row.id}>{row.id}</option>)}
      </select></label>{' '}
      <Button disabled={!citation} onClick={() => {
        if (citation !== result.answer?.id) { setFeedback('这个来源未明确封印解除条件，再改善查询。'); return; }
        recordChapterMastered('retrieval-augmentation', 0, 0); setFeedback('引用与答案核对通过。');
      }}>核验证据</Button>
    </>}
    <p role="status">{feedback}</p>
  </Panel>;
}

export function DistributedPractice() {
  const [partition, setPartition] = useState(2);
  const [weighted, setWeighted] = useState(false);
  const [result, setResult] = useState<ReturnType<typeof distributedStep>>();
  const [feedback, setFeedback] = useState('');
  return <Panel title="同步两个训练节点" concept="distributed-training">
    <p>两个节点复制同一模型，分别对自己的样本算梯度。让样本不等量，再找出与整个批次相同的全局更新。</p>
    <label>A 的样本数 <select value={partition} onChange={event => { setPartition(Number(event.currentTarget.value)); setResult(undefined); }}>
      {[1, 2, 3, 4, 5].map(value => <option key={value}>{value}</option>)}
    </select></label>{' '}
    <label><input type="checkbox" checked={weighted} onChange={event => { setWeighted(event.currentTarget.checked); setResult(undefined); }} />按样本数加权</label>{' '}
    <Button onClick={() => { setResult(distributedStep(partition, weighted)); setFeedback(''); }}>执行同步更新</Button>
    {result && <>
      <p>A 局部均值 {result.workers[0].mean.toFixed(4)} · B 局部均值 {result.workers[1].mean.toFixed(4)}。</p>
      <p>聚合梯度 {result.combined.toFixed(4)} · 全批参考 {result.reference.toFixed(4)} · 更新后参数 {result.model.toFixed(4)}。</p>
      <Button onClick={() => {
        if (!result.correct || partition === 3) { setFeedback('试试不等量分片，调整聚合后把它和全批参考核对。'); return; }
        recordChapterMastered('distributed-training', 0, 0); setFeedback('聚合等价于对样本全批取平均，两个节点参数同步。');
      }}>核对梯度</Button>
    </>}
    <p role="status">{feedback}</p>
  </Panel>;
}
