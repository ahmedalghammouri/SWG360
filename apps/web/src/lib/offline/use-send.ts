'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

import { api } from '@/services/api.client';
import { sendAction, type ActionInput, type Sent } from './outbox';

/**
 * True inside the operator tablet: shop-floor actions are kept on the tablet
 * when the network is down. Elsewhere (the desktop e-traveler) they are sent
 * straight away, as before.
 */
export const KeepOfflineContext = createContext(false);

/** Send a shop-floor action: through the outbox on the tablet, straight to the API elsewhere. */
export function useSend() {
  const keep = useContext(KeepOfflineContext);
  return useCallback(
    async <T = unknown>(input: ActionInput): Promise<Sent<T>> =>
      keep ? sendAction<T>(input) : { queued: false, data: await api.post<T>(input.path, input.body ?? {}) },
    [keep],
  );
}

/** Whether the browser says it has a network. */
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const set = () => setOnline(navigator.onLine !== false);
    set();
    window.addEventListener('online', set);
    window.addEventListener('offline', set);
    return () => { window.removeEventListener('online', set); window.removeEventListener('offline', set); };
  }, []);
  return online;
}
