// R03-C: declares the local admin permissions a route requires.
import { SetMetadata } from '@nestjs/common';
import type { AdminPermission } from '../../modules/auth/principal.js';

export const REQUIRE_PERMISSIONS_KEY = 'auth:permissions';

export const RequirePermissions = (...permissions: readonly AdminPermission[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, permissions);
