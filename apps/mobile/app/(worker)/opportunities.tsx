import { Body, Card, EmptyState, Heading, Screen } from '../../src/design-system/index.js';

// Synthetic fixture only: matching and quoting are not implemented in Round 4.
const OPPORTUNITIES: ReadonlyArray<{ id: string; summary: string; area: string }> = [
  { id: 'synthetic-opp-1', summary: 'Synthetic fixture: bathroom re-seal', area: 'Nearby' },
];

export default function WorkerOpportunitiesScreen(): React.JSX.Element {
  return (
    <Screen>
      <Heading>Opportunities</Heading>
      <Body>Only jobs matched to your verified skills appear here.</Body>
      {OPPORTUNITIES.length === 0 ? (
        <EmptyState title="No opportunities" message="New matched jobs will appear here." />
      ) : (
        OPPORTUNITIES.map((item) => (
          <Card key={item.id} accessible accessibilityLabel={`${item.summary}, ${item.area}`}>
            <Body>{item.summary}</Body>
            <Body>{item.area}</Body>
          </Card>
        ))
      )}
    </Screen>
  );
}
