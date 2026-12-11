import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from './theme';

export function Button({ label, onPress, kind = 'plain', disabled = false }: { label: string; onPress: () => void; kind?: 'plain' | 'primary' | 'danger'; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.base, styles[kind], pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={[styles.text, kind !== 'plain' && styles.textLight]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { minHeight: 64, paddingHorizontal: 28, borderRadius: 10, borderWidth: 3, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  plain: { backgroundColor: colors.white },
  primary: { backgroundColor: colors.ink },
  danger: { backgroundColor: colors.danger, borderColor: colors.danger },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
  text: { fontSize: 24, fontWeight: '700', color: colors.ink },
  textLight: { color: colors.white },
});
