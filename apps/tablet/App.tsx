import { useKeepAwake } from 'expo-keep-awake';
import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { KioskControl } from './modules/kiosk-control';
import { KioskServer } from './modules/kiosk-server';
import { AdminGate } from './src/admin/AdminGate';

const PORT = 8080;
/**
 * Where the newspaper page comes from. Normally the tablet's own server; for development
 * set EXPO_PUBLIC_DISPLAY_URL, e.g. to the Vite server reached via `adb reverse`.
 */
const DISPLAY_URL = process.env.EXPO_PUBLIC_DISPLAY_URL ?? `http://127.0.0.1:${PORT}/display`;
const RETRY_MS = 3000;

export default function App() {
  useKeepAwake();
  const [serverUp, setServerUp] = useState(false);
  const [nonce, setNonce] = useState(0);
  const retry = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void NavigationBar.setVisibilityAsync('hidden');
    // The display is not a screen anyone navigates; swallow Back so it can't leave the page.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      sub.remove();
      if (retry.current) clearTimeout(retry.current);
    };
  }, []);

  // Lock the tablet into the app (needs device-owner rights; elsewhere this does nothing).
  // Repeated when the app returns to the front, in case the lock was dropped meanwhile.
  useEffect(() => {
    const lock = () => void KioskControl.enter().catch(() => undefined);
    lock();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && lock());
    return () => sub.remove();
  }, []);

  // Start the local server; if that fails (port busy right after a restart) keep trying.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      KioskServer.start(PORT)
        .then(() => live && setServerUp(true))
        .catch(() => {
          if (live) timer = setTimeout(start, RETRY_MS);
        });
    };
    start();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  /** Reload the page from scratch (page crashed, render process died, server not ready). */
  const reload = useCallback(() => {
    if (retry.current) clearTimeout(retry.current);
    retry.current = setTimeout(() => setNonce((n) => n + 1), RETRY_MS);
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {serverUp ? (
        <WebView
          key={nonce}
          source={{ uri: DISPLAY_URL }}
          style={styles.web}
          containerStyle={styles.web}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          mediaPlaybackRequiresUserGesture={false}
          allowsInlineMediaPlayback
          overScrollMode="never"
          scrollEnabled={false}
          setBuiltInZoomControls={false}
          // Ignore the tablet's system font-size setting: the page is drawn at a fixed design size.
          textZoom={100}
          androidLayerType="hardware"
          onError={reload}
          onHttpError={reload}
          onRenderProcessGone={reload}
          onContentProcessDidTerminate={reload}
        />
      ) : null}
      <AdminGate port={PORT} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  web: { flex: 1, backgroundColor: '#000' },
});
