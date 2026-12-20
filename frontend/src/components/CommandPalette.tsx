import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { FileText, Moon, Plus, Search, Settings, Sun } from 'lucide-react';
import type { ComponentType } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../api';
import type { ThemeMode } from '../hooks/useTheme';

export interface CommandNavItem {
  id: string;
  label: string;
  group: string;
  icon: ComponentType<{ size?: number }>;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: CommandNavItem[];
  theme: ThemeMode;
  onToggleTheme: () => void;
}

interface PaletteEntry {
  key: string;
  group: string;
  label: string;
  subtitle?: string;
  icon: ComponentType<{ size?: number }>;
  onSelect: () => void;
}

export default function CommandPalette({ open, onClose, navItems, theme, onToggleTheme }: CommandPaletteProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { contracts, openContract, can, openSettings, headers } = useApp();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [serverMatches, setServerMatches] = useState<Array<{ id: string; title: string; reference_number?: string; counterparty?: string; state?: string }>>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setServerMatches([]);
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2 || !can('intelligence.read') || !headers?.Authorization) {
      setServerMatches(prev => (prev.length ? [] : prev));
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void api<{ results?: Array<{ contract_id?: string; id?: string; title?: string; reference_number?: string; counterparty?: string; state?: string }> }>(
        `/api/v1/intelligence/search?q=${encodeURIComponent(trimmed)}&limit=6`,
        { signal: controller.signal },
        headers,
      )
        .then(res => {
          if (controller.signal.aborted) return;
          const mapped = (res.results || [])
            .map(item => ({
              id: String(item.contract_id || item.id || ''),
              title: String(item.title || ''),
              reference_number: item.reference_number,
              counterparty: item.counterparty,
              state: item.state,
            }))
            .filter(item => item.id && item.title);
          setServerMatches(mapped);
        })
        .catch(() => {
          if (!controller.signal.aborted) setServerMatches(prev => (prev.length ? [] : prev));
        });
    }, 220);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, can, headers]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteEntry[] = [];

    const pagesLabel = t('command.pages');
    for (const item of navItems) {
      if (!q || item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q) || item.id.toLowerCase().includes(q)) {
        list.push({
          key: `nav-${item.id}`,
          group: pagesLabel,
          label: item.label,
          subtitle: item.group,
          icon: item.icon,
          onSelect: () => {
            navigate(`/${item.id}`);
            onClose();
          },
        });
      }
    }

    const actionsLabel = t('command.actions');
    if (can('contract.create')) {
      const createLabel = t('contracts.newContract');
      if (!q || createLabel.toLowerCase().includes(q) || 'new contract create'.includes(q)) {
        list.push({
          key: 'act-new-contract',
          group: actionsLabel,
          label: createLabel,
          icon: Plus,
          onSelect: () => {
            navigate('/contracts/new');
            onClose();
          },
        });
      }
    }
    const themeLabel = theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark');
    if (!q || themeLabel.toLowerCase().includes(q) || 'theme dark light'.includes(q)) {
      list.push({
        key: 'act-theme',
        group: actionsLabel,
        label: themeLabel,
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      });
    }
    if (can('user.manage')) {
      const settingsLabel = t('system.llmSettings');
      if (!q || settingsLabel.toLowerCase().includes(q) || 'settings llm ai'.includes(q)) {
        list.push({
          key: 'act-settings',
          group: actionsLabel,
          label: settingsLabel,
          icon: Settings,
          onSelect: () => {
            openSettings();
            onClose();
          },
        });
      }
    }

    const contractsLabel = t('nav.contracts');
    const matchedContracts = contracts
      .filter(c => {
        if (!q) return false;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.reference_number || '').toLowerCase().includes(q) ||
          (c.counterparty || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
    const seenIds = new Set(matchedContracts.map(c => c.id));
    for (const contract of matchedContracts) {
      list.push({
        key: `contract-${contract.id}`,
        group: contractsLabel,
        label: contract.title,
        subtitle: [contract.reference_number, contract.counterparty, contract.state].filter(Boolean).join(' · '),
        icon: FileText,
        onSelect: () => {
          openContract(contract.id);
          onClose();
        },
      });
    }
    for (const match of serverMatches) {
      if (seenIds.has(match.id)) continue;
      seenIds.add(match.id);
      list.push({
        key: `search-${match.id}`,
        group: contractsLabel,
        label: match.title,
        subtitle: [match.reference_number, match.counterparty, match.state].filter(Boolean).join(' · '),
        icon: FileText,
        onSelect: () => {
          openContract(match.id);
          onClose();
        },
      });
    }

    return list;
  }, [can, contracts, navItems, navigate, onClose, onToggleTheme, openContract, openSettings, query, serverMatches, t, theme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex(idx => (entries.length ? (idx + 1) % entries.length : 0));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex(idx => (entries.length ? (idx - 1 + entries.length) % entries.length : 0));
      } else if (event.key === 'Enter' && entries[activeIndex]) {
        event.preventDefault();
        entries[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, entries, onClose, open]);

  if (!open) return null;

  const grouped = entries.reduce<Array<{ group: string; items: Array<{ entry: PaletteEntry; index: number }> }>>((acc, entry, index) => {
    const existing = acc.find(item => item.group === entry.group);
    if (existing) existing.items.push({ entry, index });
    else acc.push({ group: entry.group, items: [{ entry, index }] });
    return acc;
  }, []);

  return (
    <div
      className="cmd-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <dialog open className="cmd-panel" aria-label={t('command.placeholder')}>
        <div className="cmd-input-row">
          <Search size={16} color="var(--color-text-muted)" />
          <input
            ref={inputRef}
            className="cmd-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('command.placeholder')}
            aria-label={t('command.placeholder')}
          />
          <span className="command-trigger__kbd">ESC</span>
        </div>
        <div className="cmd-list">
          {grouped.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--color-text-muted)' }}>
              {t('common.noResults')}
            </div>
          ) : (
            grouped.map(section => (
              <div key={section.group}>
                <div className="cmd-group-label">{section.group}</div>
                {section.items.map(({ entry, index }) => {
                  const Icon = entry.icon;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      aria-current={index === activeIndex ? 'true' : undefined}
                      className={'cmd-item' + (index === activeIndex ? ' is-selected' : '')}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={entry.onSelect}
                    >
                      <Icon size={15} />
                      <span className="cmd-item__copy">
                        <span>{entry.label}</span>
                        {entry.subtitle && <span className="cmd-item__sub">{entry.subtitle}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </dialog>
    </div>
  );
}
