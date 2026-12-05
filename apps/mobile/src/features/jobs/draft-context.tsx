import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { emptyDraft, type JobDraft } from './draft.js';

export interface JobDraftContextValue {
  readonly draft: JobDraft;
  update(patch: Partial<JobDraft>): void;
  reset(): void;
}

const JobDraftContext = createContext<JobDraftContextValue | null>(null);

/**
 * Draft state for the `jobs/new` stack. Keeping it above the step screens is
 * what makes back/forward navigation lossless; nothing is persisted offline.
 */
export function JobDraftProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [draft, setDraft] = useState<JobDraft>(emptyDraft);
  const update = useCallback((patch: Partial<JobDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  }, []);
  const reset = useCallback(() => setDraft(emptyDraft()), []);
  const value = useMemo<JobDraftContextValue>(() => ({ draft, update, reset }), [draft, update, reset]);
  return <JobDraftContext.Provider value={value}>{children}</JobDraftContext.Provider>;
}

export function useJobDraft(): JobDraftContextValue {
  const value = useContext(JobDraftContext);
  if (!value) throw new Error('useJobDraft must be used inside JobDraftProvider');
  return value;
}
