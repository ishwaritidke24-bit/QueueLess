import * as queueService from '../services/queue.service.js';
import { emitQueueEvent } from '../sockets/index.js';

function identityFromRequest(req) {
  return {
    id: req.user.id,
    role: req.user.role,
    isGuest: req.user.isGuest,
    displayName: req.user.displayName,
  };
}

function handle(handler) {
  return async (req, res, next) => {
    try {
      const data = await handler(req);
      if (data.emitEvent && data.queueId) {
        emitQueueEvent(
          req.app.get('io'),
          data.queueId,
          data.emitEvent.name,
          data.emitEvent.payload
        );
      }
      res.status(data.statusCode || 200).json({
        success: true,
        data: data.result,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const createQueue = handle((req) =>
  queueService.createQueue(req.params.clinicId, identityFromRequest(req), req.body)
);

export const getQueue = handle((req) =>
  queueService.getQueue(
    req.params.queueId,
    identityFromRequest(req),
    req.validatedQuery
  )
);

export const getQueueStats = handle((req) =>
  queueService.getQueueStats(req.params.queueId, identityFromRequest(req))
);

export const updateQueueStatus = handle((req) =>
  queueService.updateQueueStatus(
    req.params.queueId,
    identityFromRequest(req),
    req.body.status
  )
);

export const joinQueue = handle((req) =>
  queueService.joinQueue(
    req.params.queueId,
    identityFromRequest(req),
    req.body.idempotencyKey
  )
);

export const getEntry = handle((req) =>
  queueService.getEntry(
    req.params.queueId,
    req.params.entryId,
    identityFromRequest(req)
  )
);

export const callNext = handle((req) =>
  queueService.callNext(req.params.queueId, identityFromRequest(req))
);

export const markServing = handle((req) =>
  queueService.markServing(
    req.params.queueId,
    req.params.entryId,
    identityFromRequest(req)
  )
);

export const completeService = handle((req) =>
  queueService.completeService(
    req.params.queueId,
    req.params.entryId,
    identityFromRequest(req)
  )
);

export const markNoShow = handle((req) =>
  queueService.markNoShow(
    req.params.queueId,
    req.params.entryId,
    identityFromRequest(req)
  )
);

export const cancelEntry = handle((req) =>
  queueService.cancelEntry(
    req.params.queueId,
    req.params.entryId,
    identityFromRequest(req)
  )
);
