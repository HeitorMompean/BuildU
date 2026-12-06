import { ModerationQueue } from '../../../components/reviews/ModerationQueue';

export default function ReviewsPage(): React.JSX.Element {
  return (
    <main style={{ padding: 24, display: 'grid', gap: 16 }}>
      <h1 style={{ fontSize: 28, margin: 0 }}>Review moderation</h1>
      <p style={{ margin: 0, color: '#52525b' }}>
        Hidden reviews are listed first. Every decision requires a reason and is audited.
      </p>
      <ModerationQueue />
    </main>
  );
}
