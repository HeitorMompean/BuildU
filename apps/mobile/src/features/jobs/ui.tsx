import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Body, colors, spacing } from '../../design-system/index.js';

export interface LabeledInputProps {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly error?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly multiline?: boolean;
  readonly maxLength?: number;
  readonly keyboardType?: 'default' | 'number-pad' | 'numeric';
  readonly editable?: boolean;
  readonly autoCapitalize?: 'none' | 'sentences';
  readonly hint?: string | undefined;
}

export function LabeledInput({
  label,
  value,
  onChangeText,
  error,
  placeholder,
  multiline = false,
  maxLength,
  keyboardType = 'default',
  editable = true,
  autoCapitalize = 'sentences',
  hint,
}: LabeledInputProps): React.JSX.Element {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        {...(hint === undefined ? {} : { accessibilityHint: hint })}
        {...(error === undefined ? {} : { accessibilityState: { disabled: !editable } })}
        autoCapitalize={autoCapitalize}
        editable={editable}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholder={placeholder}
        style={[styles.input, multiline && styles.inputMultiline]}
        value={value}
      />
      {error === undefined ? null : (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

export function ChoiceRow({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly value: string;
  readonly onChange: (value: string) => void;
}): React.JSX.Element {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.chips}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityLabel={option.label}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              <Text style={[styles.chipLabel, selected && styles.chipLabelSelected]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ReadOnlyRow({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <View accessible accessibilityLabel={`${label}. ${value}`} style={styles.readOnly}>
      <Body>{label}</Body>
      <Text style={styles.readOnlyValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  input: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.background,
  },
  inputMultiline: { minHeight: 96, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.surface },
  chipLabel: { color: colors.muted, fontSize: 14 },
  chipLabelSelected: { color: colors.primary, fontWeight: '600' },
  readOnly: { gap: 2 },
  readOnlyValue: { fontSize: 16, color: colors.muted },
});
