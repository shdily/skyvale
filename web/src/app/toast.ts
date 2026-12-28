import { create } from 'zustand';

export type ToastTone = 'default' | 'success' | 'warning';

export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
}

interface ToastState {
  outlet: HTMLDivElement | null;
  setOutlet: (outlet: HTMLDivElement | null) => void;
  items: ToastItem[];
  journal: ToastItem[];
  recording: boolean;
  push: (text: string, tone?: ToastTone) => number;
  dismiss: (id: number) => void;
}

let seq = 0;

export const useToasts = create<ToastState>((set) => ({
  outlet: null,
  setOutlet: outlet => set({ outlet }),
  items: [],
  journal: [],
  recording: false,
  push: (text, tone = 'default') => {
    const id = ++seq;
    set((state) => {
      // Repeated input refreshes one warning. Separate rewards still get their own notices.
      const keep = tone === 'warning'
        ? state.items.filter(item => item.tone !== tone || item.text !== text)
        : state.items;
      const item = { id, text, tone };
      if (!state.recording) return { items: [...keep, item].slice(-2) };
      const last = state.journal.at(-1);
      const journal = [...(last?.text === text && last.tone === tone ? state.journal.slice(0, -1) : state.journal), item].slice(-24);
      // Rewards and routine discoveries wait for the reader. Failed actions still explain why.
      return tone === 'warning' ? { journal, items: [item] } : { journal };
    });
    if (useToasts.getState().items.some(item => item.id === id)) window.setTimeout(() => {
      set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
    }, useToasts.getState().recording ? 2800 : 4200);
    return id;
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
}));

export function toast(text: string, tone: ToastTone = 'default'): number {
  return useToasts.getState().push(text, tone);
}
