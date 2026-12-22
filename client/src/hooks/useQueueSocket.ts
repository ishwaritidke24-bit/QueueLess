import { useEffect, useRef, useState } from 'react';
import {
  createQueueSocket,
  joinQueueRoom,
  leaveQueueRoom,
  QUEUE_SOCKET_EVENTS,
} from '../services/socket';
import type { QueueSocketEventPayload } from '../types/api';

export type SocketConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

interface UseQueueSocketOptions {
  token: string | null;
  queueId: string | null;
  onEvent: (payload: QueueSocketEventPayload) => void;
  onReconnectSync?: () => void;
}

export function useQueueSocket({
  token,
  queueId,
  onEvent,
  onReconnectSync,
}: UseQueueSocketOptions) {
  const [connectionState, setConnectionState] =
    useState<SocketConnectionState>('disconnected');
  const [socketError, setSocketError] = useState<string | null>(null);

  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnectSync);
  const hasConnectedOnceRef = useRef(false);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onReconnectRef.current = onReconnectSync;
  }, [onReconnectSync]);

  useEffect(() => {
    if (!token || !queueId) {
      setConnectionState('disconnected');
      setSocketError(null);
      hasConnectedOnceRef.current = false;
      return;
    }

    setConnectionState('connecting');
    setSocketError(null);
    hasConnectedOnceRef.current = false;

    const socket = createQueueSocket(token);

    const subscribeToRoom = async () => {
      const ack = await joinQueueRoom(socket, queueId);
      if (!ack.ok) {
        setConnectionState('error');
        setSocketError(ack.error || 'Unable to subscribe to queue updates');
        return;
      }
      setSocketError(null);
      setConnectionState('connected');

      if (hasConnectedOnceRef.current) {
        onReconnectRef.current?.();
      }
      hasConnectedOnceRef.current = true;
    };

    const handleConnect = () => {
      void subscribeToRoom();
    };

    const handleDisconnect = () => {
      setConnectionState('reconnecting');
    };

    const handleConnectError = (err: Error) => {
      setConnectionState('error');
      setSocketError(err.message || 'Real-time connection failed');
    };

    const handleQueueError = (payload: { message?: string }) => {
      setSocketError(payload?.message || 'Queue subscription error');
    };

    const handleQueueEvent = (payload: QueueSocketEventPayload) => {
      if (payload.queueId === queueId) {
        onEventRef.current(payload);
      }
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('queue:error', handleQueueError);

    for (const eventName of QUEUE_SOCKET_EVENTS) {
      if (eventName === 'queue:updated') {
        socket.on(eventName, handleQueueEvent);
      }
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('queue:error', handleQueueError);
      socket.off('queue:updated', handleQueueEvent);
      if (socket.connected) {
        leaveQueueRoom(socket, queueId);
      }
      socket.disconnect();
    };
  }, [token, queueId]);

  return {
    connectionState,
    socketError,
  };
}
