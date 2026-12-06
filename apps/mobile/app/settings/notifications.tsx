import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { useAuth } from '../../src/auth/auth-provider.js';
import { env } from '../../src/config/env.js';
import {
  NotificationApiError,
  createNotificationDeviceClient,
  createNotificationPreferencesClient,
  setChannel,
  settingsErrorMessage,
  toSettingsView,
  type NotificationChannel,
  type NotificationPreferencesDto,
} from '../../src/features/notifications/index.js';
import {
  createMemoryPushStorage,
  createPushRegistration,
  getPushRegistrar,
  type PushRegistrationResult,
} from '../../src/notifications/index.js';

/**
 * Notification settings (R09-M).
 *
 * Push is only offered once a registrar is injected by the app shell; denied
 * permission is a normal state with recovery text, never a silent toggle that
 * appears on while nothing is registered. Email and push preferences are
 * persisted server-side and re-read after a version conflict.
 */
export default function NotificationSettingsScreen(): React.JSX.Element {
  const { token } = useAuth();
  const [preferences, setPreferences] = useState<NotificationPreferencesDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<NotificationChannel | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushResult, setPushResult] = useState<PushRegistrationResult | null>(null);

  const preferencesClient = useMemo(
    () =>
      createNotificationPreferencesClient({
        baseUrl: env.apiUrl,
        getToken: () => token,
      }),
    [token],
  );

  const registration = useMemo(() => {
    const registrar = getPushRegistrar();
    if (!registrar) return null;
    return createPushRegistration({
      registrar,
      client: createNotificationDeviceClient({ baseUrl: env.apiUrl, getToken: () => token }),
      // The shell must replace this with keychain/keystore storage; without a
      // storage dependency the id is rebuilt per launch (the server treats a
      // repeated token as a refresh of the same row).
      storage: createMemoryPushStorage(),
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: process.env['EXPO_PUBLIC_APP_VERSION'] ?? 'unknown',
    });
  }, [token]);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setPreferences(await preferencesClient.getPreferences());
      setLoadError(null);
    } catch (error) {
      setLoadError(settingsErrorMessage(codeOf(error)));
    }
  }, [preferencesClient]);

  useEffect(() => {
    if (!token) {
      setPreferences(null);
      return;
    }
    let cancelled = false;
    preferencesClient
      .getPreferences()
      .then((dto) => {
        if (cancelled) return;
        setPreferences(dto);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadError(settingsErrorMessage(codeOf(error)));
      });
    return () => {
      cancelled = true;
    };
  }, [preferencesClient, token]);

  const onToggle = async (channel: NotificationChannel, enabled: boolean): Promise<void> => {
    if (!preferences) return;
    const previous = preferences;
    setSaving(channel);
    setLoadError(null);
    setPreferences({
      ...previous,
      ...(channel === 'push' ? { pushEnabled: enabled } : { emailEnabled: enabled }),
    });
    try {
      setPreferences(await setChannel(preferencesClient, previous, channel, enabled));
    } catch (error) {
      setPreferences(previous);
      const code = codeOf(error);
      setLoadError(settingsErrorMessage(code));
      if (code === 'STALE_VERSION') await reload();
    } finally {
      setSaving(null);
    }
  };

  const onEnablePush = async (): Promise<void> => {
    if (!registration) return;
    setPushBusy(true);
    setPushResult(null);
    try {
      setPushResult(await registration.register());
    } catch {
      setPushResult({ status: 'failed', deviceId: null, code: null });
    } finally {
      setPushBusy(false);
    }
  };

  const pushHint = describePush(registration !== null, pushResult);
  const view = preferences ? toSettingsView(preferences) : null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        Notifications
      </Text>

      {!token ? (
        <Text style={styles.hint}>Sign in to manage notification settings.</Text>
      ) : null}

      {token && !preferences && !loadError ? (
        <ActivityIndicator accessibilityLabel="Loading notification settings" />
      ) : null}

      {loadError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {loadError}
        </Text>
      ) : null}

      {preferences && view ? (
        <>
          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.cardTitle}>Push notifications</Text>
              <Switch
                accessibilityLabel="Push notifications"
                accessibilityRole="switch"
                accessibilityState={{ checked: preferences.pushEnabled, disabled: saving !== null }}
                value={preferences.pushEnabled}
                onValueChange={(enabled) => void onToggle('push', enabled)}
                disabled={saving !== null}
              />
            </View>
            <Text style={styles.hint}>{pushHint}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: !registration || pushBusy }}
              disabled={!registration || pushBusy}
              onPress={() => void onEnablePush()}
              style={({ pressed }) => [
                styles.button,
                (!registration || pushBusy) && styles.buttonDisabled,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.buttonLabel}>
                {pushBusy ? 'Checking permission…' : 'Enable push on this device'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.cardTitle}>Email notifications</Text>
              <Switch
                accessibilityLabel="Email notifications"
                accessibilityRole="switch"
                accessibilityState={{ checked: preferences.emailEnabled, disabled: saving !== null }}
                value={preferences.emailEnabled}
                onValueChange={(enabled) => void onToggle('email', enabled)}
                disabled={saving !== null}
              />
            </View>
            <Text style={styles.hint}>Booking and account updates are sent to your account email.</Text>
          </View>

          <Text style={styles.updated}>Last updated {view.updatedLabel}</Text>
        </>
      ) : null}
    </ScrollView>
  );
}

function codeOf(error: unknown): string | null {
  return error instanceof NotificationApiError ? error.code : null;
}

function describePush(hasRegistrar: boolean, result: PushRegistrationResult | null): string {
  if (!hasRegistrar) return 'Push notifications are unavailable in this build.';
  if (!result) return 'Turn on notifications to get booking updates on this device.';
  switch (result.status) {
    case 'registered':
      return 'Push is enabled on this device.';
    case 'denied':
      return 'Permission was denied. Enable notifications for this app in system settings, then try again.';
    case 'unavailable':
      return 'This device cannot receive push notifications right now.';
    case 'conflict':
      return settingsErrorMessage(result.code ?? 'DEVICE_TOKEN_CONFLICT');
    default:
      return 'Push registration failed. Try again later.';
  }
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '700' },
  card: { borderWidth: 1, borderColor: '#d4d4d8', borderRadius: 12, padding: 16, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '600', flexShrink: 1 },
  hint: { fontSize: 14, color: '#52525b', lineHeight: 20 },
  error: { fontSize: 14, color: '#b91c1c', lineHeight: 20 },
  updated: { fontSize: 12, color: '#71717a' },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: '#1d4ed8',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  buttonDisabled: { backgroundColor: '#a1a1aa' },
  buttonPressed: { opacity: 0.85 },
  buttonLabel: { color: '#ffffff', fontWeight: '600' },
});
