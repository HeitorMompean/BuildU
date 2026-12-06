import { useCallback, useEffect, useRef, useState } from 'react';

import { classifyFailure, type SafeFailure } from './transport.js';

export type ResourceState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: T }
  | { readonly status: 'error'; readonly failure: SafeFailure };

export interface Resource<T> {
  readonly state: ResourceState<T>;
  readonly reload: () => void;
  readonly setData: (data: T) => void;
}

/**
 * Loads one resource. A newer reload always wins, so a slow response from an
 * earlier attempt can never overwrite fresher data.
 */
export function useResource<T>(load: () => Promise<T>, deps: readonly unknown[]): Resource<T> {
  const [state, setState] = useState<ResourceState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    const current = ++generation.current;
    let active = true;
    setState({ status: 'loading' });
    load()
      .then((data) => {
        if (!active || current !== generation.current) return;
        setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (!active || current !== generation.current) return;
        setState({ status: 'error', failure: classifyFailure(error) });
      });
    return () => {
      active = false;
    };
    // The caller supplies the dependency list; `attempt` forces a reload.
  }, [attempt, ...deps]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const setData = useCallback((data: T) => {
    generation.current += 1;
    setState({ status: 'ready', data });
  }, []);

  return { state, reload, setData };
}
