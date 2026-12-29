import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../core/theme';
import type { SyncStatus } from '../services/sync/SyncCoordinator';

export function Screen({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={[s.screen, { backgroundColor: t.bg }]}>
      {children}
    </SafeAreaView>
  );
}

export function Txt({
  muted,
  danger,
  style,
  ...props
}: TextProps & { muted?: boolean; danger?: boolean }) {
  const t = useTheme();
  const color = danger ? t.danger : muted ? t.muted : t.text;
  return <Text {...props} style={[{ color, fontSize: 16 }, style]} />;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  busy?: boolean;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : t.surface;
  const fg = variant === 'primary' ? t.onPrimary : variant === 'danger' ? t.danger : t.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || busy}
      onPress={onPress}
      style={[s.button, { backgroundColor: bg, opacity: disabled || busy ? 0.5 : 1 }]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={{ color: fg, fontWeight: '600' }}>{label}</Text>
      )}
    </Pressable>
  );
}

/**
 * Text-only button for navigation headers. The native header already wraps its items in a
 * rounded container, so drawing our own background here would nest two shapes with
 * different radii.
 *
 * iOS draws that container in a light capsule in both themes, so the label is always black.
 * Android has no capsule: the label sits on the themed header background.
 */
export function HeaderButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={s.headerButton}
    >
      <Text style={[s.headerButtonLabel, Platform.OS !== 'ios' && { color: t.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.muted}
      {...props}
      style={[
        s.field,
        { color: t.text, backgroundColor: t.surface, borderColor: t.border },
        props.style,
      ]}
    />
  );
}

/** Single-line input + button, used for quick-add. Clears itself after a non-empty submit. */
export function AddBar({
  placeholder,
  onSubmit,
}: {
  placeholder: string;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState('');
  const submit = () => {
    const v = value.trim();
    if (!v) return;
    setValue('');
    onSubmit(v);
  };
  return (
    <View style={s.addBar}>
      <Field
        style={{ flex: 1 }}
        placeholder={placeholder}
        value={value}
        onChangeText={setValue}
        onSubmitEditing={submit}
        returnKeyType="done"
        maxLength={200}
        blurOnSubmit={false}
      />
      <Button label="Ajouter" onPress={submit} />
    </View>
  );
}

const SYNC_LABELS: Record<SyncStatus, string> = {
  idle: 'À jour',
  syncing: 'Synchronisation…',
  offline: 'Hors ligne',
  error: 'Erreur de synchronisation',
};

export function SyncBadge({ status }: { status: SyncStatus }) {
  return (
    <Txt muted style={{ fontSize: 12 }}>
      {SYNC_LABELS[status]}
    </Txt>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, padding: 16, gap: 12 },
  headerButton: { paddingHorizontal: 4, paddingVertical: 2 },
  // Black on iOS, like the native back title: the header capsule stays light in both themes.
  headerButtonLabel: { color: '#000000', fontWeight: '600', fontSize: 16 },
  button: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  field: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  addBar: { flexDirection: 'row', gap: 8, alignItems: 'center' },
});
