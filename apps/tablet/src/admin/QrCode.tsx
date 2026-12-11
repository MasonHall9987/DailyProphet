import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { qrRuns } from './qr';

const QUIET = 4; // modules of white around the code, as the QR spec asks

/** A QR code drawn from plain Views (no SVG dependency). `px` is its outer size. */
export function QrCode({ text, px }: { text: string; px: number }) {
  const { size, runs } = useMemo(() => qrRuns(text), [text]);
  const cell = Math.floor(px / (size + QUIET * 2));
  const side = cell * (size + QUIET * 2);
  return (
    <View style={[styles.box, { width: side, height: side }]} accessibilityLabel="QR code for the control page">
      {runs.map((r) => (
        <View key={`${r.row}-${r.col}`} style={[styles.dark, { left: (r.col + QUIET) * cell, top: (r.row + QUIET) * cell, width: r.len * cell, height: cell }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: '#fff' },
  dark: { position: 'absolute', backgroundColor: '#000' },
});
