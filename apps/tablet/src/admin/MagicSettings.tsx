import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KioskServer, type MagicStatus } from '../../modules/kiosk-server';
import { Button } from './Button';
import { colors } from './theme';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const STEP_CENTS = 500;

/**
 * Where "Make a moving photo" is switched on: the fal.ai key (makes the video), the Anthropic key
 * (writes the ideas and words) and the most that may be spent in a month. The keys are typed or
 * pasted here once and stay encrypted on the tablet; nothing on the control page can read them.
 */
export function MagicSettings({ onBack }: { onBack: () => void }) {
  const [status, setStatus] = useState<MagicStatus>(() => KioskServer.getMagicStatus());
  const [falKey, setFalKey] = useState('');
  const [anthropicKey, setAnthropicKey] = useState('');
  const [message, setMessage] = useState<string | undefined>();

  /** Saves what is given (null leaves a part alone). Resolves true when it worked. */
  const save = async (fal: string | null, anthropic: string | null, cap: number | null, done: string): Promise<boolean> => {
    try {
      await KioskServer.setMagicSettings(fal, anthropic, cap);
      setStatus(KioskServer.getMagicStatus());
      setMessage(done);
      Keyboard.dismiss();
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'That did not work.');
      return false;
    }
  };

  const ready = status.fal && status.anthropic;

  return (
    <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Moving photos</Text>
      <Text style={styles.hint}>
        {ready ? 'Switched on: the "Make a moving photo" buttons show on the control page.' : 'Needs both keys. Until then the buttons stay hidden.'}
      </Text>

      <View style={styles.card}>
        <Text style={styles.label}>fal.ai key (makes the video): {status.fal ? 'saved ✓' : 'not set'}</Text>
        <TextInput
          style={styles.input}
          value={falKey}
          onChangeText={setFalKey}
          placeholder={status.fal ? 'Paste a new key to replace it' : 'Paste the fal.ai key'}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          importantForAutofill="no"
        />
        <View style={styles.row}>
          <Button label="Save fal.ai key" disabled={falKey.trim().length === 0} onPress={() => void save(falKey, null, null, 'fal.ai key saved.').then((ok) => ok && setFalKey(''))} />
          <Button label="Remove" kind="danger" disabled={!status.fal} onPress={() => void save('', null, null, 'fal.ai key removed.')} />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Anthropic key (writes ideas and words): {status.anthropic ? 'saved ✓' : 'not set'}</Text>
        <TextInput
          style={styles.input}
          value={anthropicKey}
          onChangeText={setAnthropicKey}
          placeholder={status.anthropic ? 'Paste a new key to replace it' : 'Paste the Anthropic key'}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          importantForAutofill="no"
        />
        <View style={styles.row}>
          <Button label="Save Anthropic key" disabled={anthropicKey.trim().length === 0} onPress={() => void save(null, anthropicKey, null, 'Anthropic key saved.').then((ok) => ok && setAnthropicKey(''))} />
          <Button label="Remove" kind="danger" disabled={!status.anthropic} onPress={() => void save(null, '', null, 'Anthropic key removed.')} />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Most to spend each month</Text>
        <View style={styles.row}>
          <Button label="−" disabled={status.capCents < STEP_CENTS} onPress={() => void save(null, null, Math.max(0, status.capCents - STEP_CENTS), 'Limit changed.')} />
          <Text style={styles.cap}>{money(status.capCents)}</Text>
          <Button label="+" disabled={status.capCents >= 100_000} onPress={() => void save(null, null, status.capCents + STEP_CENTS, 'Limit changed.')} />
        </View>
        <Text style={styles.hint}>
          Spent in {status.month}: {money(status.spentCents)}. When the limit is reached the tablet stops making new ones until next month. A 5-second moving photo costs about 25 cents.
        </Text>
      </View>

      <Text style={styles.hint}>Also set a hard spending limit in your fal.ai dashboard (Billing), so a bug here can never spend more than you chose.</Text>
      <Text style={styles.message}>{message ?? ' '}</Text>
      <View style={styles.row}>
        <Button label="Hide keyboard" onPress={() => Keyboard.dismiss()} />
        <Button label="Back" kind="primary" onPress={onBack} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 14, paddingHorizontal: 24, paddingVertical: 24 },
  title: { fontSize: 38, fontWeight: '700', color: colors.ink },
  card: { alignSelf: 'stretch', maxWidth: 720, alignItems: 'center', gap: 10, padding: 16, borderRadius: 14, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.white },
  label: { fontSize: 22, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  input: { alignSelf: 'stretch', minHeight: 56, borderWidth: 2, borderColor: colors.ink, borderRadius: 8, paddingHorizontal: 12, fontSize: 22, color: colors.ink, backgroundColor: '#fff' },
  hint: { fontSize: 18, color: colors.inkSoft, textAlign: 'center', maxWidth: 620 },
  cap: { fontSize: 34, fontWeight: '700', color: colors.ink, minWidth: 140, textAlign: 'center' },
  message: { fontSize: 20, color: colors.ink, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center', alignItems: 'center' },
});
