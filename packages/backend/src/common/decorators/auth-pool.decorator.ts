// R03-C: selects which Cognito pool a route authenticates against.
// Customer/worker routes use the default; admin routes must opt in explicitly.
import { SetMetadata } from '@nestjs/common';
import type { CognitoPoolKind } from '../../providers/cognito/cognito-token.service.js';

export const AUTH_POOL_KEY = 'auth:pool';

export const AuthPool = (pool: CognitoPoolKind) => SetMetadata(AUTH_POOL_KEY, pool);
