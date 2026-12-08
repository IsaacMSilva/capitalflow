import { useEffect, useId, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import type { SearchResult } from '../types';
import { navigate } from '../router';
import { Icon, Spinner } from './ui';

const TYPES: Record<string, string> = { stock: 'Ação', fund: 'Fundo', bdr: 'BDR', etf: 'ETF', fii: 'FII' };

/** Busca de ativos da B3 com lista de sugestões acessível por teclado. */
export function AssetSearch({ freeTickers, hasKey }: { freeTickers: string[]; hasKey: boolean }) {
  const listId = useId();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      setError(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const r = await api.search(term);
        if (!cancelled) {
          setResults(r.data);
          setError(null);
          setActive(-1);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof ApiError ? e.message : 'Busca indisponível.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setResults(null);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const go = (symbol: string) => {
    setQ('');
    setResults(null);
    navigate(`/ativos/${symbol}`);
  };

  const open = results !== null;
  return (
    <div className="search" ref={box} data-tour="search">
      <label className="search-field">
        <Icon name="search" size={18} />
        <span className="visually-hidden">Buscar ativo da B3</span>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar ação, FII ou ETF"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          maxLength={30}
          onKeyDown={(e) => {
            if (!results?.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === 'Enter' && active >= 0) { e.preventDefault(); go(results[active]!.symbol); }
            if (e.key === 'Escape') setResults(null);
          }}
        />
        {busy && <Spinner label="Buscando" />}
      </label>
      {error && <p className="field-error">{error}</p>}
      {open && (
        <ul className="search-list" id={listId} role="listbox">
          {results.length === 0 && <li className="search-empty">Nenhum ativo encontrado para "{q.trim()}".</li>}
          {results.map((r, i) => {
            const locked = !hasKey && !freeTickers.includes(r.symbol);
            return (
              <li key={r.symbol} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                className={i === active ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); go(r.symbol); }}>
                <span className="ticker">{r.symbol}</span>
                <span className="search-name">{r.name}</span>
                <span className="search-type">{TYPES[r.type] ?? r.type}{locked ? ' (precisa de chave)' : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
