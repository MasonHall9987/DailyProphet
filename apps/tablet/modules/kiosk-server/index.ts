import { requireNativeModule } from 'expo';

interface KioskServerNative {
  /** Starts the HTTP server (idempotent) and resolves with the port it listens on. */
  start(port: number): Promise<number>;
  stop(): Promise<void>;
  /** The tablet's Wi-Fi address as a URL, e.g. http://192.168.1.20:8080, or '' if offline. */
  getLanUrl(port: number): string;
}

export const KioskServer = requireNativeModule<KioskServerNative>('KioskServer');
