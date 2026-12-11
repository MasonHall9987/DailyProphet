import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { colors } from './theme';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'] as const;

/**
 * A numeric keypad (no soft keyboard, which the kiosk could not dismiss). Calls `onSubmit`
 * with 4 to 8 digits; the parent decides what is right and shows `message` if it isn't.
 */
export function PinPad({ title, hint, message, busy, onSubmit, onCancel }: { title: string; hint?: string; message?: string; busy?: boolean; onSubmit: (pin: string) => void; onCancel: () => void }) {
  const [pin, setPin] = useState('');

  const press = (key: (typeof KEYS)[number]) => {
    if (key === 'del') setPin((p) => p.slice(0, -1));
    else if (key === 'ok') {
      if (pin.length >= 4 && !busy) {
        onSubmit(pin);
        setPin('');
      }
    } else setPin((p) => (p.length < 8 ? p + key : p));
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <View style={styles.dots}>
        {Array.from({ length: Math.max(pin.length, 4) }, (_, i) => (
          <View key={i} style={[styles.dot, i < pin.length && styles.dotFull]} />
        ))}
      </View>
      <Text style={styles.message}>{message ?? ' '}</Text>
      <View style={styles.grid}>
        {KEYS.map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={key === 'del' ? 'delete' : key === 'ok' ? 'enter' : key}
            onPress={() => press(key)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
          >
            <Text style={styles.keyText}>{key === 'del' ? '⌫' : key === 'ok' ? '✓' : key}</Text>
          </Pressable>
        ))}
      </View>
      <Button label="Cancel" onPress={onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 14 },
  title: { fontSize: 34, fontWeight: '700', color: colors.ink },
  hint: { fontSize: 20, color: colors.inkSoft, textAlign: 'center', maxWidth: 520 },
  dots: { flexDirection: 'row', gap: 16, marginVertical: 8 },
  dot: { width: 26, height: 26, borderRadius: 13, borderWidth: 3, borderColor: colors.ink },
  dotFull: { backgroundColor: colors.ink },
  message: { fontSize: 20, color: colors.danger, minHeight: 28, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 120 + 2 * 14, gap: 14, marginBottom: 10 },
  key: { width: 120, height: 84, borderRadius: 12, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  keyPressed: { backgroundColor: colors.paperDark },
  keyText: { fontSize: 36, fontWeight: '700', color: colors.ink },
});
