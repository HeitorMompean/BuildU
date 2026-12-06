// R05-C: validation for the user suspension form, before any API call.
//
// The form is not an authority: the server action repeats the permission
// check and the API re-validates the same constraints. This module only turns
// raw FormData into either a typed request or a stable error code.
import type { UpdateAdminUserRequest } from './api';
import { USER_STATUS_ACTIONS, type UserStatusAction } from './filters';

export const MIN_REASON_LENGTH = 3;
export const MAX_REASON_LENGTH = 500;

export type StatusChangeError =
  | 'INVALID_STATUS'
  | 'INVALID_REASON'
  | 'INVALID_VERSION'
  | 'CONFIRMATION_REQUIRED';

export type StatusChangeResult =
  | { readonly ok: true; readonly input: UpdateAdminUserRequest }
  | { readonly ok: false; readonly error: StatusChangeError };

function read(form: FormData | Readonly<Record<string, unknown>>, key: string): string {
  if (form instanceof FormData) {
    const value = form.get(key);
    return typeof value === 'string' ? value : '';
  }
  const value = form[key];
  return typeof value === 'string' ? value : '';
}

export function isUserStatusAction(value: string): value is UserStatusAction {
  return (USER_STATUS_ACTIONS as readonly string[]).includes(value);
}

export function parseStatusChange(
  form: FormData | Readonly<Record<string, unknown>>,
): StatusChangeResult {
  // A duplicate tap sends the same version twice; the API's version guard is
  // what makes the second request a 409 instead of a second suspension.
  if (!read(form, 'confirm').trim()) return { ok: false, error: 'CONFIRMATION_REQUIRED' };

  const status = read(form, 'status').trim();
  if (!isUserStatusAction(status)) return { ok: false, error: 'INVALID_STATUS' };

  const reason = read(form, 'reason').trim();
  if (reason.length < MIN_REASON_LENGTH || reason.length > MAX_REASON_LENGTH) {
    return { ok: false, error: 'INVALID_REASON' };
  }

  const version = Number(read(form, 'version'));
  if (!Number.isInteger(version) || version < 1) return { ok: false, error: 'INVALID_VERSION' };

  return { ok: true, input: { status, reason, version } };
}
