import { Body, Heading, Notice, PrimaryButton, Screen } from '../../src/design-system/index.js';

/**
 * Payment routes exist so navigation never changes later, but no payment
 * provider is integrated until the Wix spike is approved (WIX_OK).
 */
export default function CheckoutScreen(): React.JSX.Element {
  return (
    <Screen>
      <Heading>Checkout</Heading>
      <Notice>Payments are not enabled in this build. No charge can be made.</Notice>
      <Body>Booking payment will be introduced after provider approval.</Body>
      <PrimaryButton disabled label="Payment unavailable" onPress={() => undefined} />
    </Screen>
  );
}
