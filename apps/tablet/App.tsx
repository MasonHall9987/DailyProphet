import { useKeepAwake } from 'expo-keep-awake';
import * as NavigationBar from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

/**
 * Where the newspaper page comes from. In the final build the Kotlin server on the tablet
 * serves it at 127.0.0.1:8080; during development set EXPO_PUBLIC_DISPLAY_URL, e.g. to the
 * Vite server reached through `adb reverse tcp:5173 tcp:5173`.
 */
const DISPLAY_URL = process.env.EXPO_PUBLIC_DISPLAY_URL ?? 'http://127.0.0.1:8080/display.html';
const RETRY_MS = 3000;

export default function App() {
  useKeepAwake();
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

  /** Reload the page from scratch (server not up yet, page crashed, render process died). */
  const reload = useCallback(() => {
    if (retry.current) clearTimeout(retry.current);
    retry.current = setTimeout(() => setNonce((n) => n + 1), RETRY_MS);
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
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
        androidLayerType="hardware"
        onError={reload}
        onHttpError={reload}
        onRenderProcessGone={reload}
        onContentProcessDidTerminate={reload}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  web: { flex: 1, backgroundColor: '#000' },
});
