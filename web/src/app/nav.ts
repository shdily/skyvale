import { BRAND } from '@/app/brand';
import type { Route } from '@/app/router';

/**
 * Single unified navigation model across every page and mobile drawer.
 */
export interface NavItem {
  id: string;
  label: string;
  hint: string;
  path: string;
  owns: Route['name'][];
  primary?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'world',
    label: BRAND.zh,
    hint: '与精灵结契，乘风探索群岛与双城',
    path: '/world',
    owns: ['world'],
    primary: true,
  },
  {
    id: 'learn',
    label: '学习主线',
    hint: '三阶 21 章路径，从零到精调',
    path: '/start',
    owns: ['start', 'chapter'],
  },
  {
    id: 'atlas',
    label: '知识图鉴',
    hint: '21 章深度图鉴、交互动画与掌握打卡',
    path: '/atlas',
    owns: ['atlas'],
  },
  {
    id: 'lab',
    label: '实战实验',
    hint: '7 大真实训练与白盒内核沙盒',
    path: '/lab',
    owns: ['lab'],
  },
  {
    id: 'pipeline',
    label: '管线拼装',
    hint: '拖拽/点击装配并真跑一次训练管线',
    path: '/pipeline',
    owns: ['pipeline'],
  },
  {
    id: 'code',
    label: '源码拆解',
    hint: '高亮源码与逐段原理联动对照',
    path: '/code',
    owns: ['code'],
  },
];

export function isNavActive(item: NavItem, route: Route): boolean {
  return item.owns.includes(route.name);
}
