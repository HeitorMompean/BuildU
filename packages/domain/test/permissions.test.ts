import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSIONS,
  adminPrincipal,
  customerPrincipal,
  hasAnyPermission,
  hasPermission,
  isAdminPermission,
  unsafeId,
  type UserId,
} from '../src/index.js';

const ADMIN_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3303');
const CUSTOMER_ID = unsafeId<UserId>('3f2504e0-4f89-41d3-9a0c-0305e82c3301');

describe('admin permissions', () => {
  it('contains exactly the specification permission list', () => {
    expect(ADMIN_PERMISSIONS).toHaveLength(18);
    expect(ADMIN_PERMISSIONS).toContain('jobs:manage');
    expect(ADMIN_PERMISSIONS).toContain('payouts:settle');
    expect(ADMIN_PERMISSIONS).toContain('audit:read');
    expect(isAdminPermission('jobs:manage')).toBe(true);
    expect(isAdminPermission('jobs:delete')).toBe(false);
  });

  it('grants only explicitly assigned permissions and never to customers', () => {
    const manager = adminPrincipal(ADMIN_ID, ['jobs:manage', 'jobs:read']);
    expect(hasPermission(manager, 'jobs:manage')).toBe(true);
    expect(hasPermission(manager, 'payouts:settle')).toBe(false);
    expect(hasAnyPermission(manager, ['payments:refund', 'jobs:manage'])).toBe(true);
    expect(hasAnyPermission(manager, ['payments:refund', 'payouts:approve'])).toBe(false);
    expect(hasPermission(customerPrincipal(CUSTOMER_ID), 'jobs:read')).toBe(false);
  });
});
