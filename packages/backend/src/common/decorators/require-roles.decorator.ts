// R03-C: declares which local roles may reach a route. Roles are always read
// from the local account record, never from token claims.
import { SetMetadata } from '@nestjs/common';
import type { LocalRole } from '../../modules/auth/principal.js';

export const REQUIRE_ROLES_KEY = 'auth:roles';

export const RequireRoles = (...roles: readonly LocalRole[]) =>
  SetMetadata(REQUIRE_ROLES_KEY, roles);
