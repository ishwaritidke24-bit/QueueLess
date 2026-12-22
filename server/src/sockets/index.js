import mongoose from 'mongoose';
import Clinic from '../models/clinic.model.js';
import Queue from '../models/queue.model.js';
import QueueEntry from '../models/queueEntry.model.js';
import { verifyJwtToken } from '../middleware/auth.middleware.js';

export function queueRoomName(queueId) {
  return `queue:${String(queueId)}`;
}

function extractSocketToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.startsWith('Bearer ')
      ? authToken.slice(7).trim()
      : authToken.trim();
  }

  const header = socket.handshake.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  return null;
}

async function authorizeQueueSubscription(queueId, user) {
  if (!user) {
    return { ok: false, error: 'Authentication required' };
  }

  if (!queueId || !mongoose.isValidObjectId(queueId)) {
    return { ok: false, error: 'Invalid queue ID' };
  }

  const queue = await Queue.findById(queueId).select('_id clinic status config');
  if (!queue) {
    return { ok: false, error: 'Queue not found' };
  }

  const clinic = await Clinic.findById(queue.clinic).select(
    '_id owner staff isActive'
  );
  if (!clinic) {
    return { ok: false, error: 'Clinic not found' };
  }

  if (user.role === 'staff' || user.role === 'admin') {
    if (!clinic.canAccess(user)) {
      return { ok: false, error: 'Access denied' };
    }
    return { ok: true, queue };
  }

  if (!clinic.isActive) {
    return { ok: false, error: 'Clinic is unavailable' };
  }

  if (user.isGuest) {
    const hasGuestEntry = await QueueEntry.exists({
      queue: queue._id,
      guestIdentityId: user.id,
    });
    if (!hasGuestEntry) {
      return { ok: false, error: 'Access denied' };
    }
    return { ok: true, queue };
  }

  if (user.role === 'patient') {
    const hasPatientEntry = await QueueEntry.exists({
      queue: queue._id,
      patient: user.id,
    });
    if (!hasPatientEntry) {
      return { ok: false, error: 'Access denied' };
    }
    return { ok: true, queue };
  }

  return { ok: false, error: 'Access denied' };
}

function sendAck(ack, payload) {
  if (typeof ack === 'function') {
    ack(payload);
  }
}

/**
 * Registers Socket.IO handshake authentication and authorized queue-room handlers.
 */
export function registerSocketHandlers(io) {
  io.use((socket, next) => {
    try {
      const token = extractSocketToken(socket);
      const user = verifyJwtToken(token);
      socket.data.user = user;
      return next();
    } catch (error) {
      return next(new Error(error.message || 'Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    console.log(`Socket connected: ${socket.id} (${user.role})`);

    socket.on('queue:join', async (payload, ack) => {
      try {
        const queueId =
          typeof payload === 'object' && payload !== null
            ? payload.queueId
            : null;

        const authResult = await authorizeQueueSubscription(queueId, user);
        if (!authResult.ok) {
          socket.emit('queue:error', { message: authResult.error });
          return sendAck(ack, { ok: false, error: authResult.error });
        }

        const room = queueRoomName(authResult.queue._id);
        await socket.join(room);
        return sendAck(ack, {
          ok: true,
          queueId: authResult.queue._id.toString(),
          room,
        });
      } catch {
        const errorMessage = 'Unable to join queue room';
        socket.emit('queue:error', { message: errorMessage });
        return sendAck(ack, { ok: false, error: errorMessage });
      }
    });

    socket.on('queue:leave', async (payload, ack) => {
      const queueId =
        typeof payload === 'object' && payload !== null
          ? payload.queueId
          : null;

      if (!queueId || !mongoose.isValidObjectId(queueId)) {
        return sendAck(ack, { ok: false, error: 'Invalid queue ID' });
      }

      const room = queueRoomName(queueId);
      await socket.leave(room);
      return sendAck(ack, { ok: true, queueId: String(queueId) });
    });

    socket.on('disconnect', (reason) => {
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
    });
  });
}

/**
 * Emits a sanitized real-time queue event to all authorized members of queue:<queueId>.
 */
export function emitQueueEvent(io, queueId, eventName, payload) {
  if (!io || !queueId || !eventName) {
    return;
  }

  const room = queueRoomName(queueId);
  const sanitizedPayload = {
    queueId: String(queueId),
    entryId: payload.entryId ?? null,
    tokenNumber: payload.tokenNumber ?? null,
    status: payload.status,
    estimatedWaitMinutes: payload.estimatedWaitMinutes ?? null,
    isEstimate: true,
    guaranteed: false,
    event: eventName,
    timestamp: new Date().toISOString(),
  };

  io.to(room).emit(eventName, sanitizedPayload);
  io.to(room).emit('queue:updated', sanitizedPayload);
}
