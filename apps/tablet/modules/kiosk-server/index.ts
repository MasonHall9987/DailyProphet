import { requireNativeModule } from 'expo';

/** What the admin screen may know about "make a moving photo": never the keys themselves. */
export interface MagicStatus {
  /** True when a fal.ai key is saved. */
  fal: boolean;
  /** True when an Anthropic key is saved. */
  anthropic: boolean;
  /** The monthly spending limit, in cents. */
  capCents: number;
  /** Cents spent so far in `month` (YYYY-MM). */
  spentCents: number;
  month: string;
}

interface KioskServerNative {
  /** Starts the HTTP server (idempotent) and resolves with the port it listens on. */
  start(port: number): Promise<number>;
  stop(): Promise<void>;
  /** The tablet's Wi-Fi address as a URL, e.g. http://192.168.1.20:8080, or '' if offline. */
  getLanUrl(port: number): string;
  getMagicStatus(): MagicStatus;
  /** Saves what is given: `null` leaves a part as it is, an empty key removes it. The keys are stored encrypted on the tablet and never leave it. */
  setMagicSettings(fal: string | null, anthropic: string | null, capCents: number | null): Promise<void>;
}

export const KioskServer = requireNativeModule<KioskServerNative>('KioskServer');
