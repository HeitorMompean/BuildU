import { ApiRequestError } from '../catalog/http.js';

export interface ActionableError {
  readonly title: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly conflict: boolean;
}

const BY_CODE: Readonly<Record<string, Omit<ActionableError, 'conflict'>>> = {
  JOB_NOT_EDITABLE: {
    title: 'This job can no longer be edited',
    message: 'Quotes or a booking already moved it on. Refresh to see its current state.',
    retryable: false,
  },
  JOB_NOT_CANCELLABLE: {
    title: 'This job can no longer be cancelled',
    message: 'Refresh the job to see its current state.',
    retryable: false,
  },
  IDEMPOTENCY_KEY_REUSED: {
    title: 'That request was already used',
    message: 'Start the submission again so a new request is created.',
    retryable: false,
  },
};

const GENERIC: ActionableError = {
  title: 'Something went wrong',
  message: 'Please try again in a moment.',
  retryable: true,
  conflict: false,
};

/**
 * Maps a transport failure to copy that never repeats server internals,
 * request ids, tokens, or addresses.
 */
export function describeError(error: unknown): ActionableError {
  if (!(error instanceof ApiRequestError)) return GENERIC;
  if (error.status === 0) {
    return {
      title: 'You appear to be offline',
      message: 'Check your connection and try again. Nothing was submitted.',
      retryable: true,
      conflict: false,
    };
  }
  if (error.status === 401) {
    return {
      title: 'Your session expired',
      message: 'Sign in again to continue. Your draft is still here.',
      retryable: false,
      conflict: false,
    };
  }
  if (error.status === 403) {
    return {
      title: 'Not allowed',
      message: 'This account cannot change that job.',
      retryable: false,
      conflict: false,
    };
  }
  if (error.status === 404) {
    return {
      title: 'Not found',
      message: 'The job or service is no longer available.',
      retryable: false,
      conflict: false,
    };
  }
  if (error.status === 409) {
    const known = BY_CODE[error.code];
    if (known) return { ...known, conflict: true };
    return {
      title: 'This changed while you were editing',
      message: 'Reload the job and apply your changes again.',
      retryable: true,
      conflict: true,
    };
  }
  if (error.status === 422 || error.status === 400) {
    return {
      title: 'Check the details',
      message: 'Some fields need attention before this can be saved.',
      retryable: false,
      conflict: false,
    };
  }
  if (error.status === 429) {
    return {
      title: 'Too many attempts',
      message: 'Wait a moment, then try again.',
      retryable: true,
      conflict: false,
    };
  }
  return {
    title: 'The service is unavailable',
    message: 'Nothing was submitted. Try again shortly.',
    retryable: error.retryable,
    conflict: false,
  };
}
