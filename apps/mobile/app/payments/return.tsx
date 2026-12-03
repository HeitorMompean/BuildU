import { Body, Heading, Notice, Screen } from '../../src/design-system/index.js';

/**
 * Informational only. A browser return never proves a payment; the booking
 * state is confirmed by the backend after the provider's signed event.
 */
export default function PaymentReturnScreen(): React.JSX.Element {
  return (
    <Screen>
      <Heading>Back in the app</Heading>
      <Notice>We are confirming the status with the provider. This screen does not mark a payment as paid.</Notice>
      <Body>The booking will update once confirmation arrives.</Body>
    </Screen>
  );
}
