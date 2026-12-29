'use client';

import { useEffect } from 'react';
import { initGlobalAutoTrack } from '@/hooks/useSMSSync';

/**
 * Mounted once in RootLayout so shared UPI receipts, bank push notifications,
 * and SMS auto-tracking work seamlessly regardless of which route is open.
 */
export function GlobalAutoTrackBridge() {
  useEffect(() => {
    const cleanup = initGlobalAutoTrack();
    return cleanup;
  }, []);

  return null;
}
