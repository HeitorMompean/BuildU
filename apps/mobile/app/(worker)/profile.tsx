import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  availabilitySummary,
  createWorkerProfileApi,
  DAY_LABELS,
  formatMinutes,
  parseCoordinate,
  toProfileForm,
  validateProfileForm,
  validateWindows,
  verificationNotice,
  type Availability,
  type AvailabilityWindow,
  type WorkerProfile,
} from '../../src/features/workers/index.js';
import { useWorkerHttp } from '../../src/features/workers/hooks.js';

interface WindowDraft {
  readonly dayOfWeek: number;
  readonly start: string;
  readonly end: string;
}

function toDraft(window: AvailabilityWindow): WindowDraft {
  return { dayOfWeek: window.dayOfWeek, start: formatMinutes(window.startMinute), end: formatMinutes(window.endMinute) };
}

function toWindow(draft: WindowDraft): AvailabilityWindow | null {
  const parse = (value: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!match) return null;
    const minutes = Number(match[1]) * 60 + Number(match[2]);
    return Number.isInteger(minutes) ? minutes : null;
  };
  const startMinute = parse(draft.start);
  const endMinute = parse(draft.end);
  if (startMinute === null || endMinute === null) return null;
  return { dayOfWeek: draft.dayOfWeek, startMinute, endMinute };
}

export default function WorkerProfileScreen(): React.JSX.Element {
  const { http, signedIn } = useWorkerHttp();
  const api = createWorkerProfileApi(http);
  const [profile, setProfile] = useState<WorkerProfile | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [form, setForm] = useState(toProfileForm({
    displayName: '',
    bio: null,
    serviceArea: null,
  } as WorkerProfile));
  const [windows, setWindows] = useState<readonly WindowDraft[]>([]);
  const [timezone, setTimezone] = useState('Europe/London');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [loadedProfile, loadedAvailability] = await Promise.all([api.getProfile(), api.getAvailability()]);
      setProfile(loadedProfile);
      setForm(toProfileForm(loadedProfile));
      setAvailability(loadedAvailability);
      setTimezone(loadedAvailability.timezone);
      setWindows(loadedAvailability.windows.map(toDraft));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load your worker profile.');
    }
  }, [http]);

  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load]);

  const saveProfile = async () => {
    if (!profile) return;
    const invalid = validateProfileForm(form);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const updated = await api.updateProfile({
        version: profile.version,
        displayName: form.displayName.trim(),
        bio: form.bio.trim() ? form.bio.trim() : null,
        skillIds: profile.skillIds,
      });
      setProfile(updated);
      setForm(toProfileForm(updated));
      setSaved('Profile saved.');
    } catch (failure) {
      setError(
        failure instanceof Error && 'status' in failure && (failure as { status?: number }).status === 409
          ? 'Your profile changed elsewhere. Reload before saving again.'
          : 'Could not save your profile.',
      );
    } finally {
      setBusy(false);
    }
  };

  const saveServiceArea = async () => {
    if (!profile) return;
    const latitude = parseCoordinate(form.latitude);
    const longitude = parseCoordinate(form.longitude);
    if (latitude === null || longitude === null) {
      setError('Enter both a latitude and a longitude for your service area.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateServiceArea({
        version: profile.version,
        serviceArea: { latitude, longitude, radiusMeters: form.radiusMeters },
      });
      setProfile(updated);
      setForm(toProfileForm(updated));
      setSaved('Service area saved.');
    } catch {
      setError('Could not save your service area.');
    } finally {
      setBusy(false);
    }
  };

  const saveAvailability = async () => {
    if (!availability) return;
    const parsed: AvailabilityWindow[] = [];
    for (const draft of windows) {
      const window = toWindow(draft);
      if (!window) {
        setError('Availability times must use HH:MM, for example 09:00.');
        return;
      }
      parsed.push(window);
    }
    const invalid = validateWindows(parsed);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateAvailability({
        version: availability.version,
        timezone: timezone.trim(),
        windows: parsed,
      });
      setAvailability(updated);
      setWindows(updated.windows.map(toDraft));
      setSaved('Availability saved.');
    } catch {
      setError('Could not save your availability.');
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) return <View style={styles.centered}><Text>Sign in to edit your worker profile.</Text></View>;
  if (!profile || !availability) {
    return (
      <View style={styles.centered}>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : <ActivityIndicator />}
      </View>
    );
  }

  const notice = verificationNotice(profile);

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      <Text style={styles.section}>Profile</Text>
      <Text style={styles.label}>Display name</Text>
      <TextInput
        accessibilityLabel="Display name"
        value={form.displayName}
        onChangeText={(displayName) => setForm({ ...form, displayName })}
        style={styles.input}
      />
      <Text style={styles.label}>Bio</Text>
      <TextInput
        accessibilityLabel="Bio"
        multiline
        value={form.bio}
        onChangeText={(bio) => setForm({ ...form, bio })}
        style={[styles.input, styles.multiline]}
      />
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void saveProfile()} style={styles.primary}>
        <Text style={styles.primaryText}>Save profile</Text>
      </Pressable>

      <Text style={styles.section}>Service area</Text>
      <Text style={styles.muted}>A coarse centre and radius. Your home address is never shown to customers.</Text>
      <View style={styles.row}>
        <TextInput
          accessibilityLabel="Service area latitude"
          keyboardType="numbers-and-punctuation"
          placeholder="Latitude"
          value={form.latitude}
          onChangeText={(latitude) => setForm({ ...form, latitude })}
          style={[styles.input, styles.half]}
        />
        <TextInput
          accessibilityLabel="Service area longitude"
          keyboardType="numbers-and-punctuation"
          placeholder="Longitude"
          value={form.longitude}
          onChangeText={(longitude) => setForm({ ...form, longitude })}
          style={[styles.input, styles.half]}
        />
      </View>
      <TextInput
        accessibilityLabel="Service radius in metres"
        keyboardType="number-pad"
        placeholder="Radius in metres"
        value={String(form.radiusMeters)}
        onChangeText={(value) =>
          setForm({ ...form, radiusMeters: Number(value.replace(/[^0-9]/g, '') || '0') })
        }
        style={styles.input}
      />
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void saveServiceArea()} style={styles.secondary}>
        <Text>Save service area</Text>
      </Pressable>

      <Text style={styles.section}>Availability</Text>
      <Text style={styles.muted}>{availabilitySummary(availability)}</Text>
      <TextInput
        accessibilityLabel="Availability timezone"
        value={timezone}
        onChangeText={setTimezone}
        style={styles.input}
      />
      {windows.map((window, index) => (
        <View key={index} style={styles.window}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change day for window ${index + 1}`}
            onPress={() =>
              setWindows((current) =>
                current.map((item, i) =>
                  i === index ? { ...item, dayOfWeek: (item.dayOfWeek + 1) % 7 } : item,
                ),
              )
            }
          >
            <Text style={styles.day}>{DAY_LABELS[window.dayOfWeek]}</Text>
          </Pressable>
          <TextInput
            accessibilityLabel={`Window ${index + 1} start time`}
            value={window.start}
            onChangeText={(start) =>
              setWindows((current) => current.map((item, i) => (i === index ? { ...item, start } : item)))
            }
            style={[styles.input, styles.half]}
          />
          <TextInput
            accessibilityLabel={`Window ${index + 1} end time`}
            value={window.end}
            onChangeText={(end) =>
              setWindows((current) => current.map((item, i) => (i === index ? { ...item, end } : item)))
            }
            style={[styles.input, styles.half]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove window ${index + 1}`}
            onPress={() => setWindows((current) => current.filter((_, i) => i !== index))}
          >
            <Text style={styles.remove}>Remove</Text>
          </Pressable>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        style={styles.secondary}
        onPress={() => setWindows((current) => [...current, { dayOfWeek: 1, start: '09:00', end: '17:00' }])}
      >
        <Text>Add availability window</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => void saveAvailability()} style={styles.primary}>
        <Text style={styles.primaryText}>Save availability</Text>
      </Pressable>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {saved ? <Text accessibilityRole="alert" style={styles.saved}>{saved}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 8 },
  section: { fontSize: 18, fontWeight: '700', marginTop: 16 },
  label: { fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#d0d5dd', borderRadius: 10, padding: 12 },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  window: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  day: { fontWeight: '600', width: 40 },
  remove: { color: '#b42318' },
  muted: { color: '#475467' },
  notice: { backgroundColor: '#fffaeb', padding: 12, borderRadius: 10, color: '#93370d' },
  error: { color: '#b42318' },
  saved: { color: '#067647' },
  primary: { backgroundColor: '#175cd3', padding: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  primaryText: { color: '#fff', fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: '#d0d5dd', padding: 12, borderRadius: 12, alignItems: 'center', marginTop: 8 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
