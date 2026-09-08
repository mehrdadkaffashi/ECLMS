export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

type Listener = (items: ToastItem[]) => void;

let nextId = 1;
let items: ToastItem[] = [];
const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  for (const l of listeners) l([...items]);
}

function push(kind: ToastKind, message: string, ttlMs = 5000) {
  const id = nextId++;
  items = [...items.slice(-4), { id, kind, message }];
  emit();
  const t = setTimeout(() => {
    timers.delete(id);
    items = items.filter(i => i.id !== id);
    emit();
  }, ttlMs);
  timers.set(id, t);
}

/** Imperative toast API — usable from any component without provider wiring. */
export const toast = {
  success: (message: string) => push('success', message),
  error: (message: string) => push('error', message, 7000),
  info: (message: string) => push('info', message),
};

export function dismissToast(id: number) {
  const t = timers.get(id);
  if (t) {
    clearTimeout(t);
    timers.delete(id);
  }
  items = items.filter(i => i.id !== id);
  emit();
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  listener([...items]);
  return () => {
    listeners.delete(listener);
  };
}
