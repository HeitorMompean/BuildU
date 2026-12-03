import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CognitoTokenService } from '../../providers/cognito/cognito-token.service.js';
import { loadCognitoConfig } from '../../providers/cognito/cognito.config.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../common/guards/permissions.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { VerifiedWorkerGuard } from '../../common/guards/verified-worker.guard.js';

// R03-C: the real ACCOUNT_LOOKUP is supplied by the identity composition in a
// later round; until then AuthService reports AUTH_NOT_CONFIGURED rather than
// guessing roles. Configuration is read lazily, so booting without secrets is safe.
@Module({
  providers: [
    AuthService,
    {
      provide: CognitoTokenService,
      useFactory: () => new CognitoTokenService(loadCognitoConfig()),
    },
    JwtAuthGuard,
    PermissionsGuard,
    RolesGuard,
    VerifiedWorkerGuard,
  ],
  exports: [
    AuthService,
    CognitoTokenService,
    JwtAuthGuard,
    PermissionsGuard,
    RolesGuard,
    VerifiedWorkerGuard,
  ],
})
export class AuthModule {}
