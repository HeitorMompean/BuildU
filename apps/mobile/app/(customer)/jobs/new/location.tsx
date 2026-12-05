import { router } from 'expo-router';
import { useState } from 'react';
import { Body, Heading, Notice, PrimaryButton, Screen } from '../../../../src/design-system/index.js';
import { permissionButtonLabel } from '../../../../src/features/jobs/a11y.js';
import { useJobDraft } from '../../../../src/features/jobs/draft-context.js';
import {
  createNativeLocationProvider,
  permissionNotice,
  validateManualLocation,
  type PermissionState,
} from '../../../../src/features/jobs/location.js';
import { LabeledInput } from '../../../../src/features/jobs/ui.js';

// No native module is wired yet (expo-location needs a ROOT-lease dependency),
// so this seam reports `unavailable` and manual entry stays available.
const foreground = createNativeLocationProvider();

export default function JobLocationStep(): React.JSX.Element {
  const { draft, update } = useJobDraft();
  const [permission, setPermission] = useState<PermissionState>('undetermined');
  const [requesting, setRequesting] = useState(false);
  const [addressLine1, setAddressLine1] = useState(draft.location?.addressLine1 ?? '');
  const [addressLine2, setAddressLine2] = useState(draft.location?.addressLine2 ?? '');
  const [city, setCity] = useState(draft.location?.city ?? '');
  const [postcode, setPostcode] = useState(draft.location?.postcode ?? '');
  const [latitude, setLatitude] = useState(draft.location ? String(draft.location.latitude) : '');
  const [longitude, setLongitude] = useState(draft.location ? String(draft.location.longitude) : '');
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  async function askForLocation(): Promise<void> {
    if (requesting) return;
    setRequesting(true);
    const state = await foreground.requestPermission();
    setPermission(state);
    if (state === 'granted') {
      const coordinates = await foreground.getCurrent();
      if (coordinates) {
        setLatitude(String(coordinates.latitude));
        setLongitude(String(coordinates.longitude));
      }
    }
    setRequesting(false);
  }

  function next(): void {
    const result = validateManualLocation({
      addressLine1,
      addressLine2,
      city,
      postcode,
      latitude,
      longitude,
    });
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    update({ location: result.location });
    router.push('/(customer)/jobs/new/review');
  }

  const notice = permissionNotice(permission);

  return (
    <Screen>
      <Heading>Where is the job?</Heading>
      <Body>
        We only read your location once you tap the button, and never in the background.
      </Body>
      <PrimaryButton
        label={permissionButtonLabel(requesting)}
        onPress={() => {
          void askForLocation();
        }}
        disabled={requesting}
      />
      {notice === null ? null : <Notice>{notice}</Notice>}
      <Body>You can always enter the address and coordinates yourself.</Body>
      <LabeledInput
        label="Address line 1"
        value={addressLine1}
        onChangeText={setAddressLine1}
        error={errors['addressLine1']}
        maxLength={200}
      />
      <LabeledInput
        label="Address line 2 (optional)"
        value={addressLine2}
        onChangeText={setAddressLine2}
        error={errors['addressLine2']}
        maxLength={200}
      />
      <LabeledInput label="Town or city" value={city} onChangeText={setCity} error={errors['city']} maxLength={120} />
      <LabeledInput
        label="Postcode"
        value={postcode}
        onChangeText={setPostcode}
        error={errors['postcode']}
        maxLength={16}
        autoCapitalize="none"
      />
      <LabeledInput
        label="Latitude"
        value={latitude}
        onChangeText={setLatitude}
        error={errors['latitude']}
        keyboardType="numeric"
        autoCapitalize="none"
      />
      <LabeledInput
        label="Longitude"
        value={longitude}
        onChangeText={setLongitude}
        error={errors['longitude']}
        keyboardType="numeric"
        autoCapitalize="none"
      />
      <PrimaryButton label="Continue to review" onPress={next} />
    </Screen>
  );
}
