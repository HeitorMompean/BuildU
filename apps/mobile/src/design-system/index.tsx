import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type TextProps,
  type ViewProps,
} from 'react-native';

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const colors = {
  background: '#ffffff',
  surface: '#f5f6f8',
  border: '#d9dde3',
  text: '#111827',
  muted: '#4b5563',
  primary: '#1d4ed8',
  onPrimary: '#ffffff',
  danger: '#b91c1c',
} as const;

export function Screen({ style, ...rest }: ViewProps): React.JSX.Element {
  return <View style={[styles.screen, style]} {...rest} />;
}

export function Heading({ style, ...rest }: TextProps): React.JSX.Element {
  return <Text accessibilityRole="header" style={[styles.heading, style]} {...rest} />;
}

export function Body({ style, ...rest }: TextProps): React.JSX.Element {
  return <Text style={[styles.body, style]} {...rest} />;
}

export function Card({ style, ...rest }: ViewProps): React.JSX.Element {
  return <View style={[styles.card, style]} {...rest} />;
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.buttonDisabled]}
    >
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
  );
}

export function LoadingState({ label = 'Loading' }: { label?: string }): React.JSX.Element {
  return (
    <View accessible accessibilityLabel={label} style={styles.state}>
      <ActivityIndicator />
      <Body>{label}</Body>
    </View>
  );
}

export function EmptyState({ title, message }: { title: string; message: string }): React.JSX.Element {
  return (
    <View accessible accessibilityLabel={`${title}. ${message}`} style={styles.state}>
      <Heading>{title}</Heading>
      <Body>{message}</Body>
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}): React.JSX.Element {
  return (
    <View accessible accessibilityLabel={`${title}. ${message}`} style={styles.state}>
      <Heading>{title}</Heading>
      <Body>{message}</Body>
      {onRetry ? <PrimaryButton label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

export function Notice({ children }: { children: string }): React.JSX.Element {
  return (
    <View style={styles.notice}>
      <Body>{children}</Body>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, gap: spacing.md },
  heading: { fontSize: 22, fontWeight: '600', color: colors.text },
  body: { fontSize: 16, color: colors.text },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.md,
    gap: spacing.sm,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonLabel: { color: colors.onPrimary, fontSize: 16, fontWeight: '600' },
  state: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
  notice: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: spacing.md,
  },
});
