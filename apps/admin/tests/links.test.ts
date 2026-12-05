import { describe, expect, it } from 'vitest';
import { buildAppleAppSiteAssociation, buildAssetLinks } from '../src/server/links.js';

describe('link-host documents', () => {
  it('returns nothing when mobile identifiers are not configured', () => {
    expect(buildAppleAppSiteAssociation({})).toBeNull();
    expect(buildAssetLinks({ androidPackage: 'com.example.app' })).toBeNull();
  });

  it('builds AASA from configured identifiers without extra data', () => {
    const document = buildAppleAppSiteAssociation({
      appleTeamId: 'TEAM123456',
      iosBundleId: 'com.example.hs',
    });
    expect(document).toEqual({
      applinks: {
        apps: [],
        details: [{ appID: 'TEAM123456.com.example.hs', paths: ['/open/*'] }],
      },
    });
    expect(JSON.stringify(document)).not.toContain('secret');
  });

  it('builds assetlinks from configured identifiers', () => {
    const document = buildAssetLinks({
      androidPackage: 'com.example.hs',
      androidCertSha256: 'AA:BB:CC',
    });
    expect(document).toEqual({
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.example.hs',
        sha256_cert_fingerprints: ['AA:BB:CC'],
      },
    });
  });
});
