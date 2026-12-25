import { navigate } from '@/app/router';
import { ResumeBanner } from '@/ui/ResumeBanner';
import { ATLAS_CHAPTERS, ATLAS_STAGES } from './atlasData';
import { Button, Icon, Tag } from '@/ui/components';
import { ConceptAnimView } from './anim/registry';
import { Page, PageHead, Section, SectionHead, Shell } from '@/ui/layout';
import { TopBar } from '@/ui/TopBar';
import './start.css';

/** Small inline illustration for the "check yourself" step. */
function QuizArt() {
  return (
    <svg className="ka ka-live" viewBox="0 0 360 150" role="img" aria-label="自检插画：三个问题逐个确认直觉">
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${22 + i * 112} 18)`}>
          <rect width={100} height={74} rx={7} fill="var(--surface-2)" stroke="var(--line-strong)" />
          <text x={50} y={30} textAnchor="middle" fontSize={11} fill="var(--text)">
            问题 {i + 1}
          </text>
          {[0, 1, 2].map((o) => (
            <rect
              key={o}
              x={12}
              y={38 + o * 12}
              width={o === 1 ? 56 : 46}
              height={9}
              rx={2}
              fill={o === 1 ? 'var(--accent-soft)' : 'var(--surface-1)'}
              stroke={o === 1 ? 'var(--accent)' : 'var(--line)'}
            />
          ))}
          <path
            className={`ka-pulse ${i === 1 ? '' : `ka-d${(i + 1) % 3 || 3}`.replace('ka-d0', '')}`}
            d={`M${i === 1 ? 70 : 60} 46 l4 4 8 -9`}
            stroke="var(--accent)"
            strokeWidth={2.2}
            fill="none"
            strokeLinecap="round"
          />
        </g>
      ))}
      <text x={180} y={126} textAnchor="middle" fontSize={11} fill="var(--text-2)">
        三问，检验刚才的直觉 —— 不计分，错了也只算是学习
      </text>
    </svg>
  );
}

const STEPS = [
  {
    id: 'watch',
    n: '01',
    title: '看懂：训练是什么',
    meta: '2 分钟 · 动画',
    note: '训练不是魔法，就是这个循环转几百圈。先记住这五个动作的名字。',
    cta: '看训练循环动画',
    path: '/atlas/training-loop',
    primary: false,
  },
  {
    id: 'do',
    n: '02',
    title: '动手：把小车开进谷底',
    meta: '10 分钟 · 可交互',
    note: '第 1.3 章里，步子太大小车会飞出地图。试一次，比读十篇文章记得牢。',
    cta: '进入第 1.3 章',
    path: '/chapter/1.3',
    primary: true,
  },
  {
    id: 'check',
    n: '03',
    title: '检验：自检三问',
    meta: '3 分钟 · 小测验',
    note: '答错不算失败——系统会告诉你为什么，然后你再回实验里验证。',
    cta: '去第 1.3 章自检',
    path: '/chapter/1.3',
    primary: false,
  },
];

export function StartPage() {
  const live = ATLAS_CHAPTERS.filter((chapter) => chapter.labStatus === 'interactive');

  return (
    <Shell>
      <TopBar />
      <Page>
        <ResumeBanner />
        <PageHead
          kicker="START HERE"
          title={<>从这里开始，<em>不用挑</em></>}
          lede="三步就能入门：先花 2 分钟看懂「训练是什么」，再亲手玩一次实验，最后自测直觉。后面的章节都是这三步的延伸。"
          actions={
            <>
              <Button variant="primary" size="lg" onClick={() => navigate('/world')}>
                <Icon name="compass" size={15} />
                前往晴岚群岛
              </Button>
              <Button variant="ghost" size="lg" onClick={() => navigate('/chapter/1.3')}>
                直接进入第 1.3 章
                <Icon name="arrow-right" size={15} />
              </Button>
              <Button variant="ghost" size="lg" onClick={() => navigate('/atlas')}>
                查全部知识图鉴
              </Button>
            </>
          }
          meta={
            <>
              <span>
                <Icon name="route" size={13} /> 第 1.3 章最完整，先走它
              </span>
              <span>
                <Icon name="book" size={13} /> 其余 20 章都有知识动画
              </span>
            </>
          }
        />

        <Section>
          <div className="steps">
            {STEPS.map((step) => (
              <article className={`step${step.primary ? ' step--primary' : ''}`} key={step.id}>
                <header className="step__head">
                  <span className="step__num">{step.n}</span>
                  <div className="step__heading">
                    <h2>{step.title}</h2>
                    <span className="step__meta">{step.meta}</span>
                  </div>
                </header>

                <div className="step__art">
                  {step.id === 'watch' && <ConceptAnimView id="training-loop" live />}
                  {step.id === 'do' && <ConceptAnimView id="learning-rate" live />}
                  {step.id === 'check' && <QuizArt />}
                </div>

                <p className="step__note">{step.note}</p>

                <Button
                  variant={step.primary ? 'primary' : 'ghost'}
                  size="sm"
                  onClick={() => navigate(step.path)}
                >
                  {step.cta}
                  <Icon name="arrow-right" size={13} />
                </Button>
              </article>
            ))}
          </div>
        </Section>

        <Section tight>
          <div className="quickband">
            <div className="quickband__row">
              <div className="quickband__label">
                <span className="kicker">90 SECONDS</span>
                <h3>只想先玩一下？画个数字给它猜</h3>
              </div>
              <p>
                画一个 0–9，它当场猜；猜错了你告诉它答案，再看它的把握从多少变到多少。
                不用注册，不用等。
              </p>
              <Button variant="ghost" size="sm" onClick={() => navigate('/first')}>
                试试 90 秒
                <Icon name="arrow-right" size={13} />
              </Button>
            </div>

            <div className="quickband__row">
              <div className="quickband__label">
                <span className="kicker">FREE LAB</span>
                <h3>想看真的训练？去自由实验区</h3>
              </div>
              <p>
                浏览器内真实训练一个两层小网络（TensorFlow.js）：决策边界一格一格长出来，
                改学习率、batch 立刻看到差别，检查点存在本机。
              </p>
              <Button variant="primary" size="sm" onClick={() => navigate('/lab')}>
                打开训练实验
                <Icon name="arrow-right" size={13} />
              </Button>
            </div>
          </div>
        </Section>

        <Section>
          <SectionHead
            kicker="OVERVIEW"
            title={`完整路线：三阶 ${ATLAS_CHAPTERS.length} 章`}
            note="全部 21 章均已在「晴岚群岛」拥有专属立体模型与随堂检验；带「可动手」标记的更有完整专题 3D 实验。"
          />

          <div className="syllabus">
            {ATLAS_STAGES.map((stageFile) => (
              <article className="stage-col" key={stageFile.stage.id}>
                <header className="stage-col__head">
                  <span className="stage-col__index">
                    {String(stageFile.stage.id).padStart(2, '0')}
                  </span>
                  <div>
                    <h3>{stageFile.stage.name}</h3>
                    <span className="stage-col__meta">
                      {stageFile.stage.range} · {stageFile.stage.time}
                    </span>
                  </div>
                </header>
                <p className="stage-col__summary">{stageFile.stage.summary}</p>
                <ul className="stage-col__list">
                  {stageFile.chapters.map((chapter) => {
                    const isLab = chapter.labStatus === 'interactive';
                    return (
                      <li key={chapter.id}>
                        <button
                          type="button"
                          className={`syllabus-item${isLab ? ' is-live' : ''}`}
                          onClick={() =>
                            isLab
                              ? navigate(`/chapter/${chapter.id}`)
                              : navigate(`/atlas/${chapter.id}`)
                          }
                          title={isLab ? '进入三维实验' : '先看知识动画'}
                        >
                          <span className="syllabus-item__id">{chapter.id}</span>
                          <span className="syllabus-item__title">{chapter.title}</span>
                          {isLab ? (
                            <Tag tone="accent">可动手</Tag>
                          ) : (
                            <Icon name="book" size={12} />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
          </div>

          <p className="syllabus__foot">
            当前可动手：第 {live.map((chapter) => chapter.id).join('、')} 章；
            其余章节随版本开放实验，不做空壳。
          </p>
        </Section>
      </Page>
    </Shell>
  );
}
