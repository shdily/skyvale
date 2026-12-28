import { BRAND } from '@/app/brand';
import { enterGameMode } from '@/app/ModeChoice';
import { useEffect, useState } from 'react';
import { Button, Icon } from '@/ui/components';
import { TopBar } from '@/ui/TopBar';
import { Page, Shell } from '@/ui/layout';
import { navigate } from '@/app/router';
import { ResumeBanner } from '@/ui/ResumeBanner';
import { useT } from '@/i18n';
import { useReducedMotion } from '@/app/useReducedMotion';
import { ATLAS_CHAPTERS, ATLAS_META, ATLAS_STAGES } from '@/features/atlas/atlasData';
import { useGameState } from '@/app/studyProgress';
import { islandByChapterId, WORLD_SECTORS } from '@/world/graph/worldContent';
import previewUrl from './skyvale-banner.svg';
import './home.css';

const PORTALS = [
  { path: '/first', icon: 'spark', title: '画数字', description: '让模型识别你画的数字', action: '开始体验' },
  { path: '/lab', icon: 'layers', title: '实战实验', description: '改变参数，观察训练结果', action: '打开实验室' },
  { path: '/pipeline', icon: 'route', title: '训练管线', description: '装配并运行训练过程', action: '打开装配台' },
  { path: '/code', icon: 'book', title: '源码拆解', description: '对照训练步骤与实际代码', action: '查看源码' },
] as const;

function TrainingFlow() {
  const steps = ATLAS_META.loop;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const reducedMotion = useReducedMotion();
  const activeStep = steps[index];

  useEffect(() => {
    if (reducedMotion) setPlaying(false);
  }, [reducedMotion]);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((value) => (value + 1) % steps.length);
    }, 2300);
    return () => window.clearInterval(timer);
  }, [playing, steps.length]);

  return (
    <section className="home-flow" aria-labelledby="home-flow-title">
      <div className="home2__block-head">
        <h2 id="home-flow-title">一次训练怎么发生</h2>
        <Button size="sm" variant="ghost" onClick={() => setPlaying((v) => !v)}>
          <Icon name={playing ? 'pause' : 'play'} size={14} />
          {playing ? '暂停演示' : '播放流程'}
        </Button>
      </div>

      <div className="home-flow__steps" role="group" aria-label="训练步骤">
        {steps.map((step, position) => (
          <button
            type="button"
            key={step.id}
            className="home-flow__step"
            aria-pressed={index === position}
            onClick={() => {
              setIndex(position);
              setPlaying(false);
            }}
          >
            <span aria-hidden="true">{String(position + 1).padStart(2, '0')}</span>
            {step.label}
          </button>
        ))}
      </div>

      <div className="home-flow__detail">
        <span aria-live={playing ? 'off' : 'polite'}>{activeStep.caption}</span>
        <a href={'#/atlas/' + activeStep.conceptId}>
          查看{activeStep.label}演示
          <Icon name="arrow-right" size={14} />
        </a>
      </div>
    </section>
  );
}

export function HomePage() {
  const t = useT();
  const game = useGameState();
  const totalStations = ATLAS_CHAPTERS.length;

  return (
    <Shell>
      <TopBar />
      <Page className="home2" role="main">
        <ResumeBanner />
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero__copy">
            <span className="home-hero__context"><Icon name="compass" size={18} />{BRAND.subtitle}</span>
            <h1 id="home-title">{BRAND.zh}</h1>
            <p className="home-hero__lede">
              带上第一只精灵，沿着石桥和灯火寻找失散的伙伴。在 {totalStations} 座遗迹中解开机关，寻找散落的宝藏。
            </p>
            <div className="home-hero__cta">
              <Button variant="primary" size="lg" onClick={() => enterGameMode('adventure')}>
                <Icon name="compass" size={17} />
                踏上旅程
              </Button>
              <Button variant="ghost" size="lg" onClick={() => navigate('/start?guide=1')}>
                浏览学习路线
                <Icon name="arrow-right" size={15} />
              </Button>
            </div>
          </div>

          <div className="home-hero__scene">
            <img
              className="home-hero__image"
              src={previewUrl}
              width="1920"
              height="1080"
              fetchPriority="high"
              alt="夕照下，旅人与伙伴站在港堡前的栈桥上，左侧停着帆船"
            />
            <div className="home-hero__progress" aria-label="遗迹探索进度">
              <div>
                <span>遗迹进度</span>
                <strong>{game.completedCount}<small> / {game.totalCount}</small></strong>
              </div>
              <progress
                value={game.completedCount}
                max={Math.max(game.totalCount, 1)}
                aria-label="已点亮遗迹"
              />
              <span className="home-hero__rank">LV.{game.level} · {game.rankTitle}</span>
            </div>
          </div>
        </section>

        <TrainingFlow />

        <section className="home2__block" aria-labelledby="home-practice-title">
          <div className="home2__block-head">
            <h2 id="home-practice-title">动手练习</h2>
          </div>
          <div className="home2__doors">
            {PORTALS.map((item) => (
              <a key={item.path} href={'#' + item.path} className="home2__door">
                <span className="home2__door-icon"><Icon name={item.icon} size={19} /></span>
                <strong>{item.title}</strong>
                <span>{item.description}</span>
                <span className="home2__door-action">
                  {item.action} <Icon name="arrow-right" size={13} />
                </span>
              </a>
            ))}
          </div>
        </section>

        <section className="home2__block" aria-labelledby="home-stations-title">
          <div className="home2__block-head">
            <h2 id="home-stations-title">群岛地区与知识遗迹</h2>
            <a href="#/atlas" className="home2__text-link">
              全部章节 <Icon name="arrow-right" size={14} />
            </a>
          </div>
          <div className="home2__stages">
            {ATLAS_STAGES.map(({ stage, chapters }) => {
              const doneCount = chapters.filter((chapter) => game.completed[chapter.id]).length;
              const region = WORLD_SECTORS.find((sector) => sector.stage === stage.id);
              return (
                <article key={stage.id} className="home2__stage">
                  <header>
                    <span>{stage.name}</span>
                    <h3>{region?.name ?? stage.name}</h3>
                    <small>已掌握 {doneCount} / {chapters.length}</small>
                  </header>
                  <ol>
                    {chapters.map((chapter) => {
                      const station = islandByChapterId(chapter.id);
                      const learned = Boolean(game.completed[chapter.id]);
                      const baseRoute = chapter.labStatus === 'interactive' ? '#/chapter/' : '#/atlas/';
                      return (
                        <li key={chapter.id}>
                          <a className="home2__chapter-btn" href={baseRoute + chapter.id}>
                            <span className="home2__step-num">{chapter.id}</span>
                            <span>{chapter.title}</span>
                            {learned && <span className="home2__done-check" aria-label="已掌握"><Icon name="check" size={13} /></span>}
                          </a>
                          {station && (
                            <a className="home2__warp-mini" href={'#/world?node=' + station.id} aria-label={'前往' + station.stationName}>
                              3D
                            </a>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </article>
              );
            })}
          </div>
        </section>

        <footer className="home2__footer">
          <span>{BRAND.en} · {t('home.footer.license')}</span>
          <span>{t('home.note')}</span>
        </footer>
      </Page>
    </Shell>
  );
}

