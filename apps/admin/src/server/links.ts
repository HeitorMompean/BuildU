export interface MobileIdentifiers {
  readonly appleTeamId?: string;
  readonly iosBundleId?: string;
  readonly androidPackage?: string;
  readonly androidCertSha256?: string;
}

export interface AppleAppSiteAssociation {
  readonly applinks: {
    readonly apps: never[];
    readonly details: ReadonlyArray<{ appID: string; paths: string[] }>;
  };
}

export function buildAppleAppSiteAssociation(
  identifiers: MobileIdentifiers,
): AppleAppSiteAssociation | null {
  if (!identifiers.appleTeamId || !identifiers.iosBundleId) return null;
  return {
    applinks: {
      apps: [],
      details: [
        {
          appID: `${identifiers.appleTeamId}.${identifiers.iosBundleId}`,
          paths: ['/open/*'],
        },
      ],
    },
  };
}

export interface AssetLinks {
  readonly relation: string[];
  readonly target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

export function buildAssetLinks(identifiers: MobileIdentifiers): AssetLinks | null {
  if (!identifiers.androidPackage || !identifiers.androidCertSha256) return null;
  return {
    relation: ['delegate_permission/common.handle_all_urls'],
    target: {
      namespace: 'android_app',
      package_name: identifiers.androidPackage,
      sha256_cert_fingerprints: [identifiers.androidCertSha256],
    },
  };
}
