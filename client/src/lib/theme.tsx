import { Monitor, Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { cn } from './cn';

/**
 * Light / dark theme. The choice ("light", "dark" or "system") is kept in
 * localStorage; index.html applies it before first paint so there is no flash.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'mv-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function readChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function apply(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && media().matches);
  document.documentElement.classList.toggle('dark', dark);
}

const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* storage blocked: still apply for this page */
  }
  apply(choice);
  listeners.forEach((l) => l());
}

export function useTheme() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => 'system' as ThemeChoice);
  useEffect(() => {
    if (choice !== 'system') return;
    const m = media();
    const onChange = () => apply('system');
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [choice]);
  return { choice, setTheme: useCallback(setTheme, []) };
}

const OPTIONS: Array<{ value: ThemeChoice; label: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

/** Three-way segmented switch: light, dark, follow the system. */
export function ThemeToggle({ className }: { className?: string }) {
  const { choice, setTheme: set } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className={cn('inline-flex items-center rounded-lg border border-line bg-subtle p-0.5', className)}>
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={choice === value}
          aria-label={`${label} theme`}
          title={`${label} theme`}
          onClick={() => set(value)}
          className={cn(
            'grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:text-ink',
            choice === value && 'bg-surface text-ink shadow-card ring-1 ring-line'
          )}
        >
          <Icon className="size-3.5" aria-hidden />
        </button>
      ))}
    </div>
  );
}
