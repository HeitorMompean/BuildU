import { useCallback, useEffect, useState } from 'react';
import type { JobsApi } from './api.js';
import { jobsApi } from './api.js';
import type { JobDto, JobSummaryDto } from './types.js';
import type { LoadStatus } from '../catalog/use-catalog.js';

export interface JobListState {
  readonly items: readonly JobSummaryDto[];
  readonly status: LoadStatus;
  readonly error: unknown;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  refresh(): void;
  loadMore(): void;
}

export function useJobList(api: JobsApi = jobsApi): JobListState {
  const [items, setItems] = useState<readonly JobSummaryDto[]>([]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<unknown>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (cursor?: string) => {
      if (cursor) setLoadingMore(true);
      else setStatus('loading');
      try {
        const page = await api.listJobs({ ...(cursor === undefined ? {} : { cursor }) });
        setItems((current) => (cursor ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setStatus('ready');
        setError(null);
      } catch (caught) {
        setStatus('error');
        setError(caught);
      } finally {
        setLoadingMore(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return {
    items,
    status,
    error,
    hasMore: nextCursor !== null,
    loadingMore,
    refresh: () => {
      void load();
    },
    loadMore: () => {
      if (nextCursor !== null) void load(nextCursor);
    },
  };
}

export interface JobDetailState {
  readonly job: JobDto | null;
  readonly status: LoadStatus;
  readonly error: unknown;
  reload(): void;
  replace(job: JobDto): void;
}

export function useJob(id: string | undefined, api: JobsApi = jobsApi): JobDetailState {
  const [job, setJob] = useState<JobDto | null>(null);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [error, setError] = useState<unknown>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!id) {
      setStatus('error');
      setError(new Error('missing id'));
      return;
    }
    let active = true;
    setStatus('loading');
    api
      .getJob(id)
      .then((loaded) => {
        if (!active) return;
        setJob(loaded);
        setStatus('ready');
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setStatus('error');
        setError(caught);
      });
    return () => {
      active = false;
    };
  }, [api, id, reloadToken]);

  return {
    job,
    status,
    error,
    reload: () => setReloadToken((token) => token + 1),
    replace: setJob,
  };
}
