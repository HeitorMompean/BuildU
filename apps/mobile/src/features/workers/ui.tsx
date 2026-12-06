import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import type { SafeFailure } from './transport.js';

export function WorkerPage({
  title,
  subtitle,
  children,
  scroll = true,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  scroll?: boolean;
}): React.JSX.Element {
  const body = <View style={styles.pageBody}>{children}</View>;
  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {body}
        </ScrollView>
      ) : (
        body
      )}
    </View>
  );
}

export function Card({ children }: { children: ReactNode }): React.JSX.Element {
  return <View style={styles.card}>{children}</View>;
}

export function SectionTitle({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Text accessibilityRole="header" style={styles.sectionTitle}>
      {children}
    </Text>
  );
}

export function StatusPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'positive' | 'warning' | 'danger';
}): React.JSX.Element {
  return (
    <View style={[styles.pill, pillStyles[tone]]}>
      <Text style={styles.pillText}>{label}</Text>
    </View>
  );
}

const pillStyles = StyleSheet.create({
  neutral: { backgroundColor: '#e7e9ee' },
  positive: { backgroundColor: '#d8f0e0' },
  warning: { backgroundColor: '#fdf0d5' },
  danger: { backgroundColor: '#fbe0e0' },
});

export function Notice({
  failure,
  tone = 'error',
}: {
  failure: { readonly message: string } | SafeFailure;
  tone?: 'error' | 'info';
}): React.JSX.Element {
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'summary'}
      style={[styles.notice, tone === 'error' ? styles.noticeError : styles.noticeInfo]}
    >
      <Text style={styles.noticeText}>{failure.message}</Text>
    </View>
  );
}

export function InlineError({ message }: { message: string | undefined }): React.JSX.Element | null {
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={styles.fieldError}>
      {message}
    </Text>
  );
}

export function Field({
  label,
  error,
  hint,
  ...inputProps
}: TextInputProps & {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}): React.JSX.Element {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#7a8190"
        style={[styles.input, error ? styles.inputError : null]}
        {...inputProps}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <InlineError message={error} />
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  busy = false,
  disabled = false,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}): React.JSX.Element {
  const blocked = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: blocked, busy }}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'secondary' ? styles.buttonSecondary : null,
        variant === 'danger' ? styles.buttonDanger : null,
        blocked ? styles.buttonDisabled : null,
        pressed && !blocked ? styles.buttonPressed : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'secondary' ? '#1f2937' : '#ffffff'} />
      ) : (
        <Text
          style={[styles.buttonText, variant === 'secondary' ? styles.buttonTextSecondary : null]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }): React.JSX.Element {
  return (
    <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator />
      <Text style={styles.hint}>{label}</Text>
    </View>
  );
}

export function EmptyState({ message }: { message: string }): React.JSX.Element {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyText}>{message}</Text>
    </View>
  );
}

export function KeyValue({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View style={styles.keyValue}>
      <Text style={styles.keyValueLabel}>{label}</Text>
      <Text style={styles.keyValueValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f7f8fa' },
  pageBody: { gap: 16, padding: 16, paddingBottom: 48 },
  scrollContent: { flexGrow: 1 },
  header: { paddingHorizontal: 16, paddingTop: 16, gap: 4 },
  title: { fontSize: 24, fontWeight: '700', color: '#101828' },
  subtitle: { fontSize: 14, color: '#475467' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: '#e4e7ec',
  },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: '#101828' },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: '600', color: '#344054' },
  notice: { borderRadius: 8, padding: 12 },
  noticeError: { backgroundColor: '#fbe0e0' },
  noticeInfo: { backgroundColor: '#e6effc' },
  noticeText: { color: '#5b1111', fontSize: 14 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 14, fontWeight: '600', color: '#344054' },
  fieldError: { color: '#b42318', fontSize: 13 },
  hint: { color: '#667085', fontSize: 13 },
  input: {
    borderWidth: 1,
    borderColor: '#cfd4dc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#101828',
    backgroundColor: '#ffffff',
  },
  inputError: { borderColor: '#b42318' },
  button: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: '#1d4ed8',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  buttonSecondary: { backgroundColor: '#eef2f6' },
  buttonDanger: { backgroundColor: '#b42318' },
  buttonDisabled: { opacity: 0.5 },
  buttonPressed: { opacity: 0.85 },
  buttonText: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  buttonTextSecondary: { color: '#1f2937' },
  loading: { alignItems: 'center', gap: 8, padding: 24 },
  empty: { padding: 24, alignItems: 'center' },
  emptyText: { color: '#475467', fontSize: 14, textAlign: 'center' },
  keyValue: { gap: 2 },
  keyValueLabel: { fontSize: 12, color: '#667085', textTransform: 'uppercase' },
  keyValueValue: { fontSize: 16, color: '#101828' },
});
