import { useEffect, useRef, useState, useMemo } from 'react';
import { EVENT_REGISTRY } from '../../events/registry.js';
import { GENERAL_TOOL_REGISTRY } from '../generalToolRegistry.js';
import { moduleHref, compilerHref, generalToolHref } from '../../../routing/siteRoutes.js';
import { buildJourney } from '../journeyUtils.js';

const COMPILER_SUFFIX = '-reference-compiler';

function toolHref(eventId, moduleId) {
  return moduleId.endsWith(COMPILER_SUFFIX) ? compilerHref(eventId) : moduleHref(eventId, moduleId);
}

function matches(haystack, needle) {
  return String(haystack ?? '').toLowerCase().includes(needle);
}

export default function GlobalSearch({ isOpen, onClose, onNavigate }) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);
  const isOpenRef = useRef(isOpen);

  // Keep ref in sync via effect (not during render)
  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  // Compute results from query (derived state, no effect needed)
  const results = useMemo(() => {
    if (!query.trim()) return [];
    const needle = query.trim().toLowerCase();
    const allResults = [];

    // Event tools
    for (const [eventId, event] of Object.entries(EVENT_REGISTRY)) {
      const journey = buildJourney(event);
      for (const step of journey) {
        if (!matches(step.module.label, needle) &&
            !matches(step.gain ?? '', needle) &&
            !matches(step.module.desc ?? '', needle) &&
            !matches(event.name, needle) &&
            !matches(event.code, needle)) {
          continue;
        }
        const href = toolHref(eventId, step.module.id);
        allResults.push({
          kind: 'event-tool',
          label: step.module.label,
          subtitle: `${event.name} · ${step.stageLabel}`,
          href,
          icon: step.module.ti
        });
      }
    }

    // General tools
    for (const tool of Object.values(GENERAL_TOOL_REGISTRY)) {
      if (!matches(tool.label, needle) &&
          !matches(tool.gain ?? '', needle) &&
          !matches(tool.desc ?? '', needle) &&
          !matches(tool.id, needle)) {
        continue;
      }
      allResults.push({
        kind: 'general',
        label: tool.label,
        subtitle: 'General tool',
        href: generalToolHref(tool.id),
        icon: tool.ti
      });
    }

    // Compilers
    for (const [eventId, event] of Object.entries(EVENT_REGISTRY)) {
      const compilerModule = event.modules?.find((m) => m.id === `${eventId}-reference-compiler`);
      if (compilerModule && (matches(compilerModule.label, needle) || matches(event.name, needle))) {
        allResults.push({
          kind: 'compiler',
          label: compilerModule.label,
          subtitle: `${event.name} · Reference & Study Compiler`,
          href: compilerHref(eventId),
          icon: compilerModule.ti
        });
      }
    }

    return allResults.slice(0, 10);
  }, [query]);

  // Handle open/close side effects
  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
      // Reset selection via effect cleanup pattern - set in next tick
      const timer = window.setTimeout(() => setSelectedIndex(0), 0);
      document.body.classList.add('global-search-open');
      return () => {
        window.clearTimeout(timer);
        document.body.classList.remove('global-search-open');
      };
    } else {
      document.body.classList.remove('global-search-open');
    }
  }, [isOpen]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const result = results[selectedIndex];
        if (result) {
          onNavigate(result.href);
          onClose();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onNavigate, results, selectedIndex]);

  if (!isOpen) return null;

  const handleQueryChange = (e) => {
    setQuery(e.target.value);
    setSelectedIndex(0);
  };

  return (
    <div
      className="global-search-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-search-title"
    >
      <div className="global-search-backdrop" onClick={onClose} />
      <div className="global-search-panel" ref={inputRef}>
        <header className="global-search-header">
          <i className="ti ti-search" aria-hidden="true" />
          <input
            type="search"
            id="global-search-input"
            value={query}
            onChange={handleQueryChange}
            placeholder="Search tools, events, compilers…"
            aria-label="Global search"
            autoFocus
          />
          <kbd className="global-search-hint">⌘K to close</kbd>
        </header>

        {query.trim() ? (
          results.length > 0 ? (
            <ul className="global-search-results" role="listbox" aria-label="Search results">
              {results.map((result, index) => (
                <li
                  key={`${result.kind}-${result.href}-${index}`}
                  role="option"
                  aria-selected={index === selectedIndex}
                  className={`global-search-result ${index === selectedIndex ? 'is-selected' : ''}`}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => { onNavigate(result.href); onClose(); }}
                >
                  <i className={`ti ${result.icon}`} aria-hidden="true" />
                  <div className="global-search-result-content">
                    <span className="global-search-result-label">{result.label}</span>
                    <span className="global-search-result-subtitle">{result.subtitle}</span>
                  </div>
                  <span className="global-search-result-kind">{result.kind === 'general' ? 'General' : result.kind === 'compiler' ? 'Compiler' : 'Event tool'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="global-search-empty" role="status">
              <i className="ti ti-search-off" aria-hidden="true" />
              <span>No results for "{query}"</span>
            </div>
          )
        ) : (
          <div className="global-search-empty" role="status">
            <i className="ti ti-search" aria-hidden="true" />
            <span>Type to search across all tools, events, and compilers</span>
          </div>
        )}
      </div>
    </div>
  );
}