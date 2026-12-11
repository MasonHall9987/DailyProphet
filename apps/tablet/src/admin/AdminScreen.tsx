import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { KioskStatus } from '../../modules/kiosk-control';
import { Button } from './Button';
import { QrCode } from './QrCode';
import { colors } from './theme';

/** The page behind the five-tap door: how Mom reaches the control page, and the way out of kiosk mode. */
export function AdminScreen({ url, status, onChangePin, onMagic, onExitKiosk, onClose }: { url: string; status: KioskStatus; onChangePin: () => void; onMagic: () => void; onExitKiosk: () => void; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Daily Prophet settings</Text>
      <View style={styles.card}>
        {url ? (
          <>
            <QrCode text={url} px={340} />
            <Text style={styles.url} selectable>{url}</Text>
            <Text style={styles.hint}>On a phone or computer at home, scan this or type the address to change the newspaper.</Text>
          </>
        ) : (
          <Text style={styles.hint}>The tablet is not on Wi-Fi, so there is no address yet. Connect it to your home network.</Text>
        )}
      </View>
      <Text style={styles.status}>
        Kiosk lock: {status.lockTask ? 'on' : status.deviceOwner ? 'ready (starts when the app restarts)' : 'off (this tablet is not set up as a kiosk)'}
      </Text>

      {confirming ? (
        <View style={styles.confirm}>
          <Text style={styles.hint}>This unlocks the tablet for good: Home, Back and the notifications come back, and the newspaper no longer starts by itself. Continue?</Text>
          <View style={styles.row}>
            <Button label="Yes, unlock it" kind="danger" onPress={onExitKiosk} />
            <Button label="No, keep it locked" onPress={() => setConfirming(false)} />
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          <Button label="Moving photos" onPress={onMagic} />
          <Button label="Change PIN" onPress={onChangePin} />
          <Button label="Exit kiosk" kind="danger" disabled={!status.deviceOwner} onPress={() => setConfirming(true)} />
          <Button label="Back to the paper" kind="primary" onPress={onClose} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 18, paddingHorizontal: 24 },
  title: { fontSize: 38, fontWeight: '700', color: colors.ink },
  card: { alignItems: 'center', gap: 12, padding: 18, borderRadius: 14, borderWidth: 3, borderColor: colors.ink, backgroundColor: colors.white },
  url: { fontSize: 30, fontWeight: '700', color: colors.ink },
  hint: { fontSize: 20, color: colors.inkSoft, textAlign: 'center', maxWidth: 520 },
  status: { fontSize: 20, color: colors.ink, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
  confirm: { alignItems: 'center', gap: 14 },
});
