import { ResolutionQueue } from '../../../components/disputes/ResolutionQueue';

export default function DisputesPage(): React.JSX.Element {
  return (
    <main style={{ padding: 24, display: 'grid', gap: 16 }}>
      <h1 style={{ fontSize: 28, margin: 0 }}>Disputes</h1>
      <p style={{ margin: 0, color: '#52525b' }}>
        Open and under-review cases can be resolved. Resolution never moves money or changes the
        booking state.
      </p>
      <ResolutionQueue />
    </main>
  );
}
