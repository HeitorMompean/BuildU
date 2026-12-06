import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  availabilitySummary,
  classifyFailure,
  formatMinutes,
  hasErrors,
  newIdempotencyKey,
  parseCoordinate,
  parseTimeOfDay,
  useResource,
  useWorkerApis,
  validateAvailabilityDraft,
  validateProfileDraft,
  validateServiceAreaDraft,
  workerEligibility,
  type Availability,
  type AvailabilityDraft,
  type AvailabilityWindowDraft,
  type FieldErrors,
  type SafeFailure,
  type ServiceAreaDraft,
  type WorkerProfile,
  type WorkerProfileInput,
} from '../../src/features/workers/index.js';
import {
  ActionButton,
  Card,
  Field,
  InlineError,
  KeyValue,
  Loading,
  Notice,
  SectionTitle,
  StatusPill,
  WorkerPage,
} from '../../src/features/workers/ui.js';

interface ProfileBundle {
  readonly profile: WorkerProfile;
  readonly availability: Availability;
}

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const EMPTY_WINDOW = { dayOfWeek: 1, startMinute: '09:00', endMinute: '17:00' } as const;

export default function WorkerProfileScreen(): React.JSX.Element {
  const { profile: profileApi } = useWorkerApis();
  const resource = useResource<ProfileBundle>(
    async () => {
      const [profile, availability] = await Promise.all([
        profileApi.getProfile(),
        profileApi.getAvailability(),
      ]);
      return { profile, availability };
    },
    [profileApi],
  );

  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [skills, setSkills] = useState('');
  const [serviceArea, setServiceArea] = useState<ServiceAreaDraft>({
    latitude: '',
    longitude: '',
    radiusMeters: '25000',
  });
  const [availabilityDraft, setAvailabilityDraft] = useState<AvailabilityDraft>({
    timezone: 'Europe/London',
    windows: [],
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<SafeFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'profile' | 'area' | 'availability' | null>(null);
  const keyRef = useRef<Partial<Record<'profile' | 'area' | 'availability', string>>>({});

  const data = resource.state.status === 'ready' ? resource.state.data : null;

  useEffect(() => {
    if (!data) return;
    setDisplayName(data.profile.displayName);
    setBio(data.profile.bio ?? '');
    setSkills(data.profile.skillIds.join(', '));
    setServiceArea({
      latitude: data.profile.serviceArea ? String(data.profile.serviceArea.latitude) : '',
      longitude: data.profile.serviceArea ? String(data.profile.serviceArea.longitude) : '',
      radiusMeters: data.profile.serviceArea
        ? String(data.profile.serviceArea.radiusMeters)
        : '25000',
    });
    setAvailabilityDraft({
      timezone: data.availability.timezone,
      windows: data.availability.windows.map((window) => ({
        dayOfWeek: window.dayOfWeek,
        startMinute: formatMinutes(window.startMinute),
        endMinute: formatMinutes(window.endMinute),
      })),
    });
  }, [data]);

  const idempotencyKey = (section: 'profile' | 'area' | 'availability'): string => {
    const existing = keyRef.current[section];
    if (existing) return existing;
    const created = newIdempotencyKey(section);
    keyRef.current[section] = created;
    return created;
  };

  const clearKey = (section: 'profile' | 'area' | 'availability', retryable: boolean): void => {
    if (!retryable) delete keyRef.current[section];
  };

  const replaceBundle = (patch: Partial<ProfileBundle>): void => {
    if (!data) return;
    resource.setData({ ...data, ...patch });
  };

  const saveProfile = async (): Promise<void> => {
    if (!data) return;
    const draft = {
      displayName,
      bio,
      skillIds: skills
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value.length > 0),
    };
    const validation = validateProfileDraft(draft);
    if (hasErrors(validation)) {
      setErrors(validation);
      setNotice(null);
      return;
    }
    setErrors({});
    setFailure(null);
    setNotice(null);
    setBusy('profile');
    const key = idempotencyKey('profile');
    try {
      const updated = await profileApi.replaceProfile(profileInput(data.profile, draft, bio), key);
      delete keyRef.current.profile;
      replaceBundle({ profile: updated });
      setNotice('Profile saved.');
    } catch (error) {
      const classified = classifyFailure(error);
      clearKey('profile', classified.retryable);
      setFailure(classified);
      if (classified.kind === 'conflict') resource.reload();
    } finally {
      setBusy(null);
    }
  };

  const saveServiceArea = async (): Promise<void> => {
    if (!data) return;
    const validation = validateServiceAreaDraft(serviceArea);
    if (hasErrors(validation)) {
      setErrors(validation);
      setNotice(null);
      return;
    }
    const latitude = parseCoordinate(serviceArea.latitude, 90);
    const longitude = parseCoordinate(serviceArea.longitude, 180);
    if (latitude === null || longitude === null) {
      setErrors(validation);
      return;
    }
    setErrors({});
    setFailure(null);
    setNotice(null);
    setBusy('area');
    const key = idempotencyKey('area');
    try {
      const updated = await profileApi.replaceServiceArea(
        {
          version: data.profile.version,
          serviceArea: { latitude, longitude, radiusMeters: Number(serviceArea.radiusMeters) },
        },
        key,
      );
      delete keyRef.current.area;
      replaceBundle({ profile: updated });
      setNotice('Service area saved.');
    } catch (error) {
      const classified = classifyFailure(error);
      clearKey('area', classified.retryable);
      setFailure(classified);
      if (classified.kind === 'conflict') resource.reload();
    } finally {
      setBusy(null);
    }
  };

  const saveAvailability = async (): Promise<void> => {
    if (!data) return;
    const validation = validateAvailabilityDraft(availabilityDraft);
    if (hasErrors(validation)) {
      setErrors(validation);
      setNotice(null);
      return;
    }
    const windows = availabilityDraft.windows.map((window) => ({
      dayOfWeek: window.dayOfWeek,
      startMinute: parseTimeOfDay(window.startMinute) ?? 0,
      endMinute: parseTimeOfDay(window.endMinute) ?? 0,
    }));
    setErrors({});
    setFailure(null);
    setNotice(null);
    setBusy('availability');
    const key = idempotencyKey('availability');
    try {
      const updated = await profileApi.replaceAvailability(
        {
          version: data.availability.version,
          timezone: availabilityDraft.timezone.trim(),
          windows,
        },
        key,
      );
      delete keyRef.current.availability;
      replaceBundle({ availability: updated });
      setNotice('Availability saved.');
    } catch (error) {
      const classified = classifyFailure(error);
      clearKey('availability', classified.retryable);
      setFailure(classified);
      if (classified.kind === 'conflict') resource.reload();
    } finally {
      setBusy(null);
    }
  };

  const updateWindow = (index: number, patch: Partial<AvailabilityWindowDraft>): void => {
    setAvailabilityDraft((current) => ({
      ...current,
      windows: current.windows.map((window, position) =>
        position === index ? { ...window, ...patch } : window,
      ),
    }));
  };

  if (resource.state.status === 'loading') {
    return (
      <WorkerPage title="Worker profile">
        <Loading label="Loading your profile…" />
      </WorkerPage>
    );
  }
  if (resource.state.status === 'error') {
    return (
      <WorkerPage title="Worker profile">
        <Notice failure={resource.state.failure} />
        <ActionButton label="Try again" variant="secondary" onPress={resource.reload} />
      </WorkerPage>
    );
  }

  const { profile, availability } = resource.state.data;
  const eligibility = workerEligibility(profile);

  return (
    <WorkerPage title="Worker profile" subtitle="How customers see you and when you work.">
      {failure ? <Notice failure={failure} /> : null}
      {notice ? <Notice tone="info" failure={{ message: notice }} /> : null}
      {!eligibility.canReceiveOpportunities ? (
        <Notice
          failure={{ message: eligibility.reason ?? 'Your profile is not yet eligible for work.' }}
        />
      ) : null}

      <Card>
        <View style={styles.row}>
          <SectionTitle>Verification</SectionTitle>
          <StatusPill
            label={profile.verificationStatus}
            tone={profile.verificationStatus === 'verified' ? 'positive' : 'warning'}
          />
        </View>
        <KeyValue
          label="Rating"
          value={
            profile.ratingAverage
              ? `${profile.ratingAverage} from ${profile.ratingCount} review${profile.ratingCount === 1 ? '' : 's'}`
              : 'No reviews yet'
          }
        />
        <Text style={styles.hint}>
          Verification status is set by the operations team and cannot be changed here.
        </Text>
      </Card>

      <Card>
        <SectionTitle>Public profile</SectionTitle>
        <Field
          label="Display name"
          value={displayName}
          onChangeText={setDisplayName}
          error={errors['displayName']}
          autoCapitalize="words"
        />
        <Field
          label="Introduction"
          value={bio}
          onChangeText={setBio}
          error={errors['bio']}
          multiline
          numberOfLines={4}
          placeholder="Experience, guarantees, and what you bring."
        />
        <Field
          label="Services offered (comma-separated service ids)"
          value={skills}
          onChangeText={setSkills}
          autoCapitalize="none"
          error={errors['skillIds']}
          hint="Service ids come from the catalog; customer-facing names are shown from the catalog."
        />
        <ActionButton
          label="Save profile"
          busy={busy === 'profile'}
          disabled={busy !== null}
          onPress={() => void saveProfile()}
        />
      </Card>

      <Card>
        <SectionTitle>Service area</SectionTitle>
        <Field
          label="Centre latitude"
          value={serviceArea.latitude}
          onChangeText={(value) => setServiceArea((current) => ({ ...current, latitude: value }))}
          keyboardType="numbers-and-punctuation"
          error={errors['latitude']}
          placeholder="51.5074"
        />
        <Field
          label="Centre longitude"
          value={serviceArea.longitude}
          onChangeText={(value) => setServiceArea((current) => ({ ...current, longitude: value }))}
          keyboardType="numbers-and-punctuation"
          error={errors['longitude']}
          placeholder="-0.1278"
        />
        <Field
          label="Radius in metres"
          value={serviceArea.radiusMeters}
          onChangeText={(value) =>
            setServiceArea((current) => ({ ...current, radiusMeters: value }))
          }
          keyboardType="number-pad"
          error={errors['radiusMeters']}
          hint="Between 1,000 m and 50,000 m."
        />
        <ActionButton
          label="Save service area"
          busy={busy === 'area'}
          disabled={busy !== null}
          onPress={() => void saveServiceArea()}
        />
      </Card>

      <Card>
        <SectionTitle>Weekly availability</SectionTitle>
        <Text style={styles.hint}>{availabilitySummary(availability)}</Text>
        <Field
          label="Timezone"
          value={availabilityDraft.timezone}
          onChangeText={(value) =>
            setAvailabilityDraft((current) => ({ ...current, timezone: value }))
          }
          autoCapitalize="none"
          error={errors['timezone']}
          hint="IANA timezone, for example Europe/London."
        />
        {availabilityDraft.windows.map((window, index) => (
          <View key={`${index}-${window.dayOfWeek}`} style={styles.window}>
            <Text style={styles.windowTitle}>{DAY_LABELS[window.dayOfWeek] ?? 'Day'}</Text>
            <View style={styles.inlineFields}>
              <View style={styles.flex}>
                <Field
                  label={`Day for window ${index + 1}`}
                  value={String(window.dayOfWeek)}
                  onChangeText={(value) => updateWindow(index, { dayOfWeek: Number(value) })}
                  keyboardType="number-pad"
                  error={
                    errors[`windows.${index}.dayOfWeek`] ?? errors[`windows.day.${window.dayOfWeek}`]
                  }
                  hint="0 = Sunday"
                />
              </View>
              <View style={styles.flex}>
                <Field
                  label="Start (HH:MM)"
                  value={window.startMinute}
                  onChangeText={(value) => updateWindow(index, { startMinute: value })}
                  keyboardType="numbers-and-punctuation"
                  error={errors[`windows.${index}.startMinute`]}
                />
              </View>
              <View style={styles.flex}>
                <Field
                  label="End (HH:MM)"
                  value={window.endMinute}
                  onChangeText={(value) => updateWindow(index, { endMinute: value })}
                  keyboardType="numbers-and-punctuation"
                  error={errors[`windows.${index}.endMinute`]}
                />
              </View>
            </View>
            <ActionButton
              label={`Remove window ${index + 1}`}
              variant="secondary"
              onPress={() =>
                setAvailabilityDraft((current) => ({
                  ...current,
                  windows: current.windows.filter((_, position) => position !== index),
                }))
              }
            />
          </View>
        ))}
        <InlineError message={errors['windows']} />
        <ActionButton
          label="Add availability window"
          variant="secondary"
          onPress={() =>
            setAvailabilityDraft((current) => ({
              ...current,
              windows: [...current.windows, EMPTY_WINDOW],
            }))
          }
        />
        <ActionButton
          label="Save availability"
          busy={busy === 'availability'}
          disabled={busy !== null}
          onPress={() => void saveAvailability()}
        />
      </Card>
    </WorkerPage>
  );
}

/**
 * The generated `WorkerProfileInputDto.bio` is typed `Record<string, never> |
 * null` (an artifact of the free-form schema), while the API accepts a string
 * or null. Narrow the cast here, in one documented place, and report it as a
 * contract-typing defect.
 */
function profileInput(
  profile: WorkerProfile,
  draft: {
    readonly displayName: string;
    readonly bio: string;
    readonly skillIds: readonly string[];
  },
  bio: string,
): WorkerProfileInput {
  const trimmed = bio.trim();
  const input: WorkerProfileInput = {
    version: profile.version,
    displayName: draft.displayName.trim(),
    skillIds: [...draft.skillIds],
  };
  input.bio = (trimmed.length > 0 ? trimmed : null) as unknown as Record<string, never> | null;
  return input;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  hint: { color: '#475467', fontSize: 13 },
  window: { gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#eef0f4' },
  windowTitle: { fontSize: 15, fontWeight: '600', color: '#101828' },
  inlineFields: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
