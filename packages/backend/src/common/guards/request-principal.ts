// R03-C: request shape shared by guards.
import type { AuthenticatedPrincipal } from '../../modules/auth/principal.js';

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedPrincipal;
}
