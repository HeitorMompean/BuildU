import { useCallback, useEffect, useState } from 'react';
import type { CatalogApi } from './api.js';
import { catalogApi } from './api.js';
import type { CategoryDto, ServiceDto } from './types.js';

export type LoadStatus = 'loading' | 'ready' | 'error';

export interface CatalogState {
  readonly categories: readonly CategoryDto[];
  readonly services: readonly ServiceDto[];
  readonly status: LoadStatus;
  readonly error: unknown;
  readonly categoryId: string | null;
  readonly search: string;
  readonly nextCursor: string | null;
  selectCategory(categoryId: string | null): void;
  searchFor(value: string): void;
  loadMore(): void;
  reload(): void;
}

/** Categories load once; services reload when the category or search changes. */
export function useCatalog(api: CatalogApi = catalogApi): CatalogState {
  const [categories, setCategories] = useState<readonly CategoryDto[]>([]);
  const [services, setServices] = useState<readonly ServiceDto[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<unknown>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .listCategories()
      .then((page) => {
        if (active) setCategories(page.items);
      })
      .catch(() => {
        // The service list still works without categories; the filter stays empty.
      });
    return () => {
      active = false;
    };
  }, [api]);

  const load = useCallback(
    async (cursor?: string) => {
      setStatus(cursor ? 'ready' : 'loading');
      try {
        const page = await api.listServices({
          ...(cursor === undefined ? {} : { cursor }),
          ...(categoryId === null ? {} : { categoryId }),
          ...(search.trim().length === 0 ? {} : { query: search.trim() }),
        });
        setServices((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setStatus('ready');
        setError(null);
      } catch (caught) {
        setStatus('error');
        setError(caught);
      }
    },
    [api, categoryId, search],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return {
    categories,
    services,
    status,
    error,
    categoryId,
    search,
    nextCursor,
    selectCategory: setCategoryId,
    searchFor: setSearch,
    loadMore: () => {
      if (nextCursor !== null) void load(nextCursor);
    },
    reload: () => {
      void load();
    },
  };
}
