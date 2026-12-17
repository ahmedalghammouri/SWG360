'use client';

import { useEffect, useState, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';

import { useAuthStore } from '@/store/auth-store';
import { useNotificationStore, type IncomingNotification } from '@/store/notification-store';
import { useToast } from '@/components/ui/use-toast';

// Where the live feed lives:
//   - NEXT_PUBLIC_WS_URL when set (a localhost value is ignored when the page itself
//     was opened from another host, e.g. a tablet on the plant LAN);
//   - in development, the API port (3001) on the host that served the page, because
//     the Next dev server cannot proxy WebSocket upgrades;
//   - in production, the page's own origin (nginx proxies /socket.io/ to the API).
function resolveWsBase(): string {
  const env = process.env.NEXT_PUBLIC_WS_URL;
  if (typeof window === 'undefined') return env || 'http://localhost:3001';
  const pageIsLocal = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  if (env && (pageIsLocal || !/localhost|127\.0\.0\.1/i.test(env))) return env;
  if (process.env.NODE_ENV === 'development') return `${window.location.protocol}//${window.location.hostname}:3001`;
  return window.location.origin;
}

let globalSocket: Socket | null = null;
/** Whose socket it is: a socket never outlives the user it was opened for. */
let socketUser: string | null = null;
type Handler = (...args: unknown[]) => void;
/**
 * What the screens listen to. Kept here and not only on the socket, because a
 * screen can ask before the socket exists: on a page load the sign-in state
 * arrives a moment after the first render, and the socket is opened then.
 */
const wanted = new Map<string, Set<Handler>>();

function openSocket(userId: string): Socket {
  const socket = io(resolveWsBase(), {
    // the token of the moment, so a reconnect after a token refresh is accepted
    auth: (cb) => cb({ token: useAuthStore.getState().accessToken }),
    // keep trying: a wall screen must come back by itself after the API restarts
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15_000,
    transports: ['websocket', 'polling'],
  });
  for (const [event, handlers] of wanted) for (const h of handlers) socket.on(event, h);
  globalSocket = socket;
  socketUser = userId;
  return socket;
}

function closeSocket() {
  globalSocket?.disconnect();
  globalSocket = null;
  socketUser = null;
}

export function useWebSocket() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasToken = useAuthStore((s) => !!s.accessToken);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !hasToken || !userId) {
      // signed out: the next user must not get this one's feed
      if (globalSocket && !isAuthenticated) closeSocket();
      setIsConnected(false);
      return;
    }
    if (globalSocket && socketUser !== userId) closeSocket();
    const socket = globalSocket ?? openSocket(userId);
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    setIsConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [isAuthenticated, hasToken, userId]);

  const subscribe = useCallback((event: string, handler: Handler) => {
    let handlers = wanted.get(event);
    if (!handlers) { handlers = new Set(); wanted.set(event, handlers); }
    handlers.add(handler);
    globalSocket?.on(event, handler);
    return () => {
      wanted.get(event)?.delete(handler);
      globalSocket?.off(event, handler);
    };
  }, []);

  const emit = useCallback((event: string, data?: unknown) => {
    if (!globalSocket?.connected) return;
    globalSocket.emit(event, data);
  }, []);

  return { isConnected, subscribe, emit };
}

export function useWebSocketStatus(): boolean {
  const { isConnected } = useWebSocket();
  return isConnected;
}

/**
 * Binds the per-user notification feed to the notification store + a toast.
 * Mount this ONCE globally (the app shell) — not per-feature — so each incoming
 * notification produces exactly one toast and one store entry.
 */
export function useNotificationFeed() {
  const { subscribe } = useWebSocket();
  const addNotification = useNotificationStore((s) => s.add);
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  useEffect(() => {
    const offNotif = subscribe('notification', (raw) => {
      const data = raw as IncomingNotification;
      const isNew = addNotification(data);
      if (isNew) {
        const variant =
          data.severity === 'error' || data.severity === 'critical' ? 'destructive'
          : data.severity === 'warning' ? 'warning'
          : data.severity === 'success' ? 'success'
          : 'default';
        toast({ title: data.title, description: data.message, variant });
        // Refresh any open notification list/bell so the new item appears immediately.
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }
    });

    const offCount = subscribe('notification:unread-count', (raw) => {
      const data = raw as { count?: number };
      if (typeof data?.count === 'number') setUnreadCount(data.count);
    });

    // Any plant event (scan, torque, NCR, test, andon, permit...) refreshes the open
    // screens. Bursts are coalesced so a fitAll of 40 parts triggers one refresh.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const offEvent = subscribe('swg:event', () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        queryClient.invalidateQueries({ refetchType: 'active' });
      }, 1200);
    });

    return () => { offNotif(); offCount(); offEvent(); if (timer) clearTimeout(timer); };
  }, [subscribe, addNotification, setUnreadCount, toast, queryClient]);
}

export function useRealtimeData<T>(event: string, initialData: T) {
  const { subscribe } = useWebSocket();
  const [data, setData] = useState<T>(initialData);

  useEffect(() => {
    const unsubscribe = subscribe(event, (newData) => {
      setData(newData as T);
    });
    return unsubscribe;
  }, [event, subscribe]);

  return data;
}
