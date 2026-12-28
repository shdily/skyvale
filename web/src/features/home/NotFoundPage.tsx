import { TopBar } from '@/ui/TopBar';
import { Page, PageHead, Shell, Section } from '@/ui/layout';
import { Button, Icon } from '@/ui/components';
import { navigate } from '@/app/router';
import { useT } from '@/i18n';

/** 404 — unknown hash routes land here instead of silently becoming home. */
export function NotFoundPage({ path }: { path: string }) {
  const t = useT();
  return (
    <Shell>
      <TopBar />
      <Page narrow>
        <PageHead
          kicker="404 · NOT FOUND"
          title={<>{t('nf.title1')}<em>{t('nf.title2')}</em></>}
          lede={`「${path}」 — ${t('nf.lede')}`}
          actions={
            <Button variant="primary" size="lg" onClick={() => navigate('/')}>
              {t('nf.cta')}
              <Icon name="arrow-right" size={15} />
            </Button>
          }
        />
        <Section>
          <div className="grid grid--3">
            {[
              { title: '从第一章开始', desc: '三步入门：看动画 → 动手实验 → 自检', path: '/start?guide=1' },
              { title: '知识地图', desc: '20 张知识卡与参数速查', path: '/atlas' },
              { title: '自由实验区', desc: '真实训练 MNIST 与双月', path: '/lab' },
            ].map((item) => (
              <button key={item.path} type="button" className="nf-card" onClick={() => navigate(item.path)}>
                <strong>{item.title}</strong>
                <span>{item.desc}</span>
                <span className="nf-card__cta">
                  前往
                  <Icon name="arrow-right" size={13} />
                </span>
              </button>
            ))}
          </div>
        </Section>
      </Page>
    </Shell>
  );
}
