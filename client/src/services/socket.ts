import { io, type Socket } from 'socket.io-client';
import type { QueueSocketEventPayload } from '../types/api';

const socketUrl = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

export interface QueueJoinAck {
  ok: boolean;
  queueId?: string;
  room?: string;
  error?: string;
}

export function createQueueSocket(token: string): Socket {
  return io(socketUrl, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
}

export function joinQueueRoom(
  socket: Socket,
  queueId: string
): Promise<QueueJoinAck> {
  return new Promise((resolve) => {
    socket.emit('queue:join', { queueId }, (ack: QueueJoinAck) => {
      resolve(ack ?? { ok: false, error: 'No acknowledgement received' });
    });
  });
}

export function leaveQueueRoom(socket: Socket, queueId: string): void {
  socket.emit('queue:leave', { queueId });
}

export const QUEUE_SOCKET_EVENTS = [
  'queue:updated',
  'queue:created',
  'queue:paused',
  'queue:resumed',
  'queue:closed',
  'queue:entry_joined',
  'queue:entry_called',
  'queue:entry_serving',
  'queue:entry_completed',
  'queue:entry_no_show',
  'queue:entry_cancelled',
] as const;

export type QueueSocketEventName = (typeof QUEUE_SOCKET_EVENTS)[number];
export type QueueEventHandler = (payload: QueueSocketEventPayload) => void;
