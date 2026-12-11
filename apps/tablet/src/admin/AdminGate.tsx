import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { KioskControl, type KioskStatus } from '../../modules/kiosk-control';
import { KioskServer } from '../../modules/kiosk-server';
import { AdminScreen } from './AdminScreen';
import { MagicSettings } from './MagicSettings';
import { PinPad } from './PinPad';
import { registerTap } from './taps';
import { colors } from './theme';

type Step = { kind: 'closed' } | { kind: 'verify' } | { kind: 'create'; first?: string } | { kind: 'admin' } | { kind: 'magic' };

const CORNER_PX = 140;

/**
 * The hidden door: tap the top-left corner five times, then enter the PIN. If no PIN has been
 * chosen yet the first visit asks for one, so whoever sets the tablet up picks it.
 */
export function AdminGate({ port }: { port: number }) {
  const [step, setStep] = useState<Step>({ kind: 'closed' });
  const [taps, setTaps] = useState<number[]>([]);
  const [message, setMessage] = useState<string | undefined>();
  const [status, setStatus] = useState<KioskStatus>({ deviceOwner: false, lockTask: false });
  const [url, setUrl] = useState('');

  const close = useCallback(() => {
    setStep({ kind: 'closed' });
    setMessage(undefined);
  }, []);

  // Close by itself if forgotten, so the paper never stays hidden behind settings.
  useEffect(() => {
    if (step.kind === 'closed') return;
    const t = setTimeout(close, 120_000);
    return () => clearTimeout(t);
  }, [step, close]);

  const onCornerTap = () => {
    if (step.kind !== 'closed') return;
    const next = registerTap(taps, Date.now());
    setTaps(next.times);
    if (next.open) setStep(KioskControl.hasPin() ? { kind: 'verify' } : { kind: 'create' });
  };

  const openAdmin = () => {
    setStatus(KioskControl.getStatus());
    setUrl(KioskServer.getLanUrl(port));
    setMessage(undefined);
    setStep({ kind: 'admin' });
  };

  const verify = async (pin: string) => {
    const r = await KioskControl.verifyPin(pin);
    if (r.ok) return openAdmin();
    setMessage(r.retryInMs > 0 ? `Too many tries. Wait ${Math.ceil(r.retryInMs / 1000)} seconds.` : 'Wrong PIN.');
  };

  const create = async (pin: string) => {
    if (step.kind !== 'create') return;
    if (step.first === undefined) {
      setMessage(undefined);
      return setStep({ kind: 'create', first: pin });
    }
    if (step.first !== pin) {
      setMessage('Those did not match. Start again.');
      return setStep({ kind: 'create' });
    }
    await KioskControl.setPin(pin);
    openAdmin();
  };

  const exitKiosk = async () => {
    await KioskControl.exit();
    setStatus(KioskControl.getStatus());
    close();
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="" onPress={onCornerTap} style={styles.corner} />
      {step.kind !== 'closed' ? (
        <View style={styles.overlay}>
          {step.kind === 'verify' ? <PinPad key="verify" title="Enter the PIN" message={message} onSubmit={verify} onCancel={close} /> : null}
          {step.kind === 'create' ? (
            <PinPad
              key={step.first === undefined ? 'create-1' : 'create-2'}
              title={step.first === undefined ? 'Choose a PIN' : 'Enter it again'}
              hint={step.first === undefined ? '4 to 8 digits. You will need it to reach these settings.' : undefined}
              message={message}
              onSubmit={create}
              onCancel={close}
            />
          ) : null}
          {step.kind === 'admin' ? (
            <AdminScreen url={url} status={status} onChangePin={() => setStep({ kind: 'create' })} onMagic={() => setStep({ kind: 'magic' })} onExitKiosk={exitKiosk} onClose={close} />
          ) : null}
          {step.kind === 'magic' ? <MagicSettings onBack={() => setStep({ kind: 'admin' })} /> : null}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  corner: { position: 'absolute', top: 0, left: 0, width: CORNER_PX, height: CORNER_PX },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' },
});
