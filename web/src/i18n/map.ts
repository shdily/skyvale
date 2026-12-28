import { BRAND } from '@/app/brand';
import { useLang, type Lang } from './language';

// Keep these strings independent of reader navigation and lesson dictionaries.
export const MAP_TEXT = {
  zh: {
    'world.fallback.title': `${BRAND.zh} · 轻量地图`,
    'world.fallback.body': '当前浏览器无法绘制三维场景。可在旅图中查看已发现的地标。',
    'world.fallback.software': '当前使用软件绘制，可在旅图上标记遗迹。探索与精灵对战需进入三维世界。',
    'world.fallback.chapter': '标记地标',
    'world.fallback.retry': '尝试三维模式',
    'world.fallback.home': '回到首页',
    'world.fallback.go': '前往此处',
  },
  en: {
    'world.fallback.title': `${BRAND.en} · Map`,
    'world.fallback.body': '3D rendering is unavailable. Explore discovered landmarks on the map.',
    'world.fallback.software': 'Software rendering detected. Mark a ruin on the map or try 3D for exploration and battles.',
    'world.fallback.chapter': 'Mark landmark',
    'world.fallback.retry': 'Try 3D',
    'world.fallback.home': 'Back home',
    'world.fallback.go': 'Travel here',
  },
  ja: {
    'world.fallback.title': `${BRAND.en} · 軽量マップ`,
    'world.fallback.body': '3D 描画を利用できません。地図から見つけた遺跡を確認できます。',
    'world.fallback.software': 'ソフトウェア描画を使用中です。探索と精霊バトルには3Dモードが必要です。',
    'world.fallback.chapter': '遺跡をマーク',
    'world.fallback.retry': '3Dモードを試す',
    'world.fallback.home': 'ホームへ',
    'world.fallback.go': 'ここへ移動',
  },
} as const satisfies Record<Lang, Record<string, string>>;

export function useMapText() {
  return MAP_TEXT[useLang()];
}
