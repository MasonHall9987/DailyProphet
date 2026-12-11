import { requireNativeModule } from 'expo';

export interface KioskStatus {
  /** True once the app has been made the tablet's device owner (see README). */
  deviceOwner: boolean;
  /** True while the app is pinned: Home, Back, Recents and the status bar do nothing. */
  lockTask: boolean;
}

interface KioskControlNative {
  getStatus(): KioskStatus;
  /** Applies the lock and pins the app. Does nothing unless the app is the device owner. */
  enter(): Promise<KioskStatus>;
  /** Unpins and gives up device ownership so the tablet is an ordinary one again. */
  exit(): Promise<boolean>;
  /** Re-reads the saved page state and sets the nightly screen off/on alarms from it. */
  rearmSleep(): Promise<void>;
  hasPin(): boolean;
  /** Throws unless the PIN is 4 to 8 digits. */
  setPin(pin: string): Promise<void>;
  /** `retryInMs` > 0 means guessing is paused for that long. */
  verifyPin(pin: string): Promise<{ ok: boolean; retryInMs: number }>;
}

export const KioskControl = requireNativeModule<KioskControlNative>('KioskControl');
