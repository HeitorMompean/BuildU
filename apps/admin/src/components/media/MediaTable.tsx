// R07-C: moderation queue table. No object key or URL is rendered here.
import Link from 'next/link';

import type { MediaAsset } from '../../features/media/api';
import { formatBytes, formatUtc } from '../../features/media/format';
import { mediaPurposeLabel, mediaStatusLabel } from '../../features/media/labels';

export function MediaTable({
  assets,
}: {
  readonly assets: readonly MediaAsset[];
}): React.JSX.Element {
  return (
    <table>
      <caption>Media assets</caption>
      <thead>
        <tr>
          <th scope="col">Asset</th>
          <th scope="col">Purpose</th>
          <th scope="col">Status</th>
          <th scope="col">Type</th>
          <th scope="col">Size</th>
          <th scope="col">Created</th>
        </tr>
      </thead>
      <tbody>
        {assets.length === 0 ? (
          <tr>
            <td colSpan={6}>No media matches these filters.</td>
          </tr>
        ) : (
          assets.map((asset) => (
            <tr key={asset.id}>
              <td>
                <Link href={`/media/${asset.id}`}>{asset.id}</Link>
              </td>
              <td>{mediaPurposeLabel(asset.purpose)}</td>
              <td>{mediaStatusLabel(asset.status)}</td>
              <td>{asset.contentType}</td>
              <td>{formatBytes(asset.byteSize)}</td>
              <td>{formatUtc(asset.createdAt)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
