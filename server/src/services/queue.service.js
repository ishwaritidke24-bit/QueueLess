import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import Clinic from '../models/clinic.model.js';
import Queue from '../models/queue.model.js';
import QueueEntry from '../models/queueEntry.model.js';
import ServiceRecord from '../models/serviceRecord.model.js';
import User from '../models/user.model.js';
import { getNextTokenNumber } from './queueCounter.service.js';

const CURRENT_ENTRY_STATUSES = ['waiting', 'called', 'serving'];
const ACTIVE_ENTRY_STATUSES = ['called', 'serving'];
const IDEMPOTENCY_FIELDS =
  '+idempotencyKeyHash +idempotencyOwner +guestIdentityId';

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function response(result, options = {}) {
  return { result, ...options };
}

function normalizeQueueDate(value) {
  const date = value ? new Date(value) : new Date();
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function requireParticipant(identity) {
  if (identity.isGuest) {
    if (!identity.id || !identity.displayName) {
      throw httpError(401, 'Invalid guest identity');
    }
    return { type: 'guest', id: identity.id };
  }

  if (identity.role !== 'patient' || !mongoose.isValidObjectId(identity.id)) {
    throw httpError(403, 'Only patients and guests can join a queue');
  }

  return { type: 'patient', id: identity.id };
}

function participantOwner(participant) {
  return `${participant.type}:${participant.id}`;
}

function hashIdempotencyKey(key) {
  return createHash('sha256').update(key).digest('hex');
}

async function getQueueOrThrow(queueId) {
  const queue = await Queue.findById(queueId);
  if (!queue) {
    throw httpError(404, 'Queue not found');
  }
  return queue;
}

async function assertClinicAccess(queue, identity) {
  const clinic = await Clinic.findById(queue.clinic);
  if (!clinic) {
    throw httpError(404, 'Clinic not found');
  }
  if (!clinic.canAccess(identity)) {
    throw httpError(403, 'You do not have access to this clinic');
  }
  return clinic;
}

async function getServiceDurationEstimate(queue) {
  const history = await ServiceRecord.aggregate([
    {
      $match: {
        completedAt: { $ne: null },
        durationSeconds: { $gt: 0 },
      },
    },
    {
      $lookup: {
        from: 'queueentries',
        localField: 'queueEntry',
        foreignField: '_id',
        as: 'entry',
      },
    },
    { $unwind: '$entry' },
    {
      $lookup: {
        from: 'queues',
        localField: 'entry.queue',
        foreignField: '_id',
        as: 'queue',
      },
    },
    { $unwind: '$queue' },
    { $match: { 'queue.clinic': queue.clinic } },
    { $sort: { completedAt: -1 } },
    { $limit: 10 },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        averageSeconds: { $avg: '$durationSeconds' },
      },
    },
  ]);

  if (history[0]?.count === 10) {
    return {
      averageSeconds: Math.max(1, Math.round(history[0].averageSeconds)),
      source: 'recent-completed-services',
    };
  }

  return {
    averageSeconds: Math.max(60, Math.round(queue.averageServiceDuration * 60)),
    source: 'configured-average',
  };
}

async function entryPositionAndEta(queue, entry, averageSeconds) {
  if (entry.status !== 'waiting') {
    return { patientsAhead: null, estimatedWaitMinutes: null };
  }

  const [waitingAhead, currentlyActive] = await Promise.all([
    QueueEntry.countDocuments({
      queue: queue._id,
      status: 'waiting',
      tokenNumber: { $lt: entry.tokenNumber },
    }),
    QueueEntry.countDocuments({
      queue: queue._id,
      status: { $in: ACTIVE_ENTRY_STATUSES },
    }),
  ]);

  return {
    patientsAhead: waitingAhead,
    estimatedWaitMinutes: Math.max(
      0,
      Math.ceil(((waitingAhead + currentlyActive) * averageSeconds) / 60)
    ),
  };
}

async function replayJoin(queue, entry) {
  const estimate = await getServiceDurationEstimate(queue);
  const { patientsAhead, estimatedWaitMinutes: eta } =
    await entryPositionAndEta(queue, entry, estimate.averageSeconds);
  return response(
    publicEntry(entry, {
      patientsAhead,
      estimatedWaitMinutes: eta,
      estimateSource: estimate.source,
    }),
    { statusCode: 200 }
  );
}

function entryDisplayName(entry) {
  return entry.patient?.name || entry.guestDisplayName || 'Patient';
}

function entryEventPayload(entry, estimatedWaitMinutes = null) {
  return {
    entryId: entry._id.toString(),
    tokenNumber: entry.tokenNumber,
    displayName: entryDisplayName(entry),
    status: entry.status,
    estimatedWaitMinutes,
  };
}

function publicEntry(entry, options = {}) {
  return {
    id: entry._id.toString(),
    tokenNumber: entry.tokenNumber,
    displayName: entryDisplayName(entry),
    status: entry.status,
    createdAt: entry.createdAt,
    patientsAhead: options.patientsAhead ?? null,
    estimatedWaitMinutes: options.estimatedWaitMinutes ?? null,
    estimateSource: options.estimateSource ?? null,
    isEstimate: true,
    guaranteed: false,
  };
}

async function getPopulatedEntry(queueId, entryId, extraFields = '') {
  return QueueEntry.findOne({ _id: entryId, queue: queueId })
    .select(extraFields)
    .populate('patient', 'name');
}

async function assertStaffQueueAccess(queueId, identity) {
  const queue = await getQueueOrThrow(queueId);
  await assertClinicAccess(queue, identity);
  return queue;
}

async function activeEntryOrThrow(queueId, entryId, expectedStatus) {
  const entry = await QueueEntry.findOneAndUpdate(
    { _id: entryId, queue: queueId, status: expectedStatus },
    { $set: { status: expectedStatus === 'called' ? 'serving' : 'completed' } },
    { returnDocument: 'after' }
  );

  if (!entry) {
    const exists = await QueueEntry.exists({ _id: entryId, queue: queueId });
    throw httpError(exists ? 409 : 404, exists ? 'Invalid queue entry state' : 'Queue entry not found');
  }
  return entry;
}

export async function createQueue(clinicId, identity, input) {
  const clinic = await Clinic.findById(clinicId);
  if (!clinic) {
    throw httpError(404, 'Clinic not found');
  }
  if (!clinic.canAccess(identity)) {
    throw httpError(403, 'You do not have access to this clinic');
  }
  if (!clinic.isActive) {
    throw httpError(409, 'Clinic is inactive');
  }

  const queueDate = normalizeQueueDate(input.queueDate);
  const nextDay = new Date(queueDate.getTime() + 24 * 60 * 60 * 1000);
  const existing = await Queue.findOne({
    clinic: clinic._id,
    queueDate: { $gte: queueDate, $lt: nextDay },
  });
  if (existing) {
    throw httpError(409, 'A queue already exists for this clinic and date');
  }

  const queue = await Queue.create({
    clinic: clinic._id,
    queueDate,
    averageServiceDuration: input.averageServiceDuration,
    config: input.config,
  });

  return response(queue.toJSON(), {
    statusCode: 201,
    queueId: queue._id,
    emitEvent: {
      name: 'queue:created',
      payload: {
        status: queue.status,
      },
    },
  });
}

export async function getQueue(queueId, identity, { page, limit }) {
  const queue = await assertStaffQueueAccess(queueId, identity);
  const filter = { queue: queue._id, status: { $in: CURRENT_ENTRY_STATUSES } };
  const [entries, total, estimate] = await Promise.all([
    QueueEntry.find(filter)
      .sort({ tokenNumber: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('patient', 'name'),
    QueueEntry.countDocuments(filter),
    getServiceDurationEstimate(queue),
  ]);

  const data = await Promise.all(
    entries.map(async (entry) => {
      const pos = await entryPositionAndEta(
        queue,
        entry,
        estimate.averageSeconds
      );
      return publicEntry(entry, {
        patientsAhead: pos.patientsAhead,
        estimatedWaitMinutes: pos.estimatedWaitMinutes,
        estimateSource: estimate.source,
      });
    })
  );

  return response({
    queue: queue.toJSON(),
    entries: data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
    estimate: {
      source: estimate.source,
      guaranteed: false,
    },
  });
}

export async function getEntry(queueId, entryId, identity) {
  const entry = await getPopulatedEntry(
    queueId,
    entryId,
    IDEMPOTENCY_FIELDS
  );
  if (!entry) {
    throw httpError(404, 'Queue entry not found');
  }

  const queue = await getQueueOrThrow(queueId);
  const clinic = await Clinic.findById(queue.clinic);
  const isStaff = clinic?.canAccess(identity);
  const isPatientOwner =
    !identity.isGuest &&
    entry.patient &&
    entry.patient._id.toString() === identity.id;
  const isGuestOwner =
    identity.isGuest &&
    entry.guestIdentityId === identity.id;

  if (!isStaff && !isPatientOwner && !isGuestOwner) {
    throw httpError(403, 'You do not have access to this queue entry');
  }

  const estimate = await getServiceDurationEstimate(queue);
  const pos = await entryPositionAndEta(
    queue,
    entry,
    estimate.averageSeconds
  );

  return response(
    publicEntry(entry, {
      patientsAhead: pos.patientsAhead,
      estimatedWaitMinutes: pos.estimatedWaitMinutes,
      estimateSource: estimate.source,
    })
  );
}

export async function updateQueueStatus(queueId, identity, status) {
  const queue = await assertStaffQueueAccess(queueId, identity);
  const allowedTransitions = {
    active: ['paused', 'closed'],
    paused: ['active', 'closed'],
    closed: [],
  };
  if (!allowedTransitions[queue.status].includes(status)) {
    throw httpError(409, `Cannot transition queue from ${queue.status} to ${status}`);
  }

  const updated = await Queue.findOneAndUpdate(
    { _id: queue._id, status: queue.status },
    { $set: { status } },
    { returnDocument: 'after' }
  );
  if (!updated) {
    throw httpError(409, 'Queue status changed; reload and try again');
  }

  const statusEventMap = {
    paused: 'queue:paused',
    active: 'queue:resumed',
    closed: 'queue:closed',
  };

  return response(updated.toJSON(), {
    queueId: queue._id,
    emitEvent: {
      name: statusEventMap[updated.status] || 'queue:updated',
      payload: {
        status: updated.status,
      },
    },
  });
}

export async function joinQueue(queueId, identity, idempotencyKey) {
  const participant = requireParticipant(identity);
  const queue = await getQueueOrThrow(queueId);
  const keyHash = hashIdempotencyKey(idempotencyKey);
  const owner = participantOwner(participant);
  const previous = await QueueEntry.findOne({
    queue: queue._id,
    idempotencyKeyHash: keyHash,
  }).select(IDEMPOTENCY_FIELDS).populate('patient', 'name');

  if (previous) {
    if (previous.idempotencyOwner !== owner) {
      throw httpError(409, 'Idempotency key has already been used');
    }
    return replayJoin(queue, previous);
  }

  if (queue.status !== 'active') {
    throw httpError(409, 'Queue is not accepting entries');
  }

  const clinic = await Clinic.findById(queue.clinic);
  if (!clinic || !clinic.isActive) {
    throw httpError(404, 'Clinic is unavailable');
  }
  if (participant.type === 'guest' && !queue.config.allowGuestJoin) {
    throw httpError(403, 'Guest joining is not allowed for this queue');
  }

  let patientId = null;
  if (participant.type === 'patient') {
    const patient = await User.findById(participant.id).select('_id role name');
    if (!patient) {
      throw httpError(401, 'Patient account no longer exists');
    }
    if (patient.role !== 'patient') {
      throw httpError(403, 'Only patient accounts can join a queue');
    }
    patientId = patient._id;
  }

  const tokenNumber = await getNextTokenNumber(
    queue._id,
    queue.config.maxCapacity
  );

  try {
    const entry = await QueueEntry.create({
      queue: queue._id,
      tokenNumber,
      patient: patientId,
      guestDisplayName: participant.type === 'guest' ? identity.displayName : null,
      guestIdentityId: participant.type === 'guest' ? participant.id : null,
      idempotencyKeyHash: keyHash,
      idempotencyOwner: owner,
    });
    await entry.populate('patient', 'name');

    const estimate = await getServiceDurationEstimate(queue);
    const { patientsAhead, estimatedWaitMinutes: eta } =
      await entryPositionAndEta(queue, entry, estimate.averageSeconds);
    return response(
      publicEntry(entry, {
        patientsAhead,
        estimatedWaitMinutes: eta,
        estimateSource: estimate.source,
      }),
      {
        statusCode: 201,
        queueId: queue._id,
        emitEvent: {
          name: 'queue:entry_joined',
          payload: entryEventPayload(entry, eta),
        },
      }
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
    const retry = await QueueEntry.findOne({
      queue: queue._id,
      idempotencyKeyHash: keyHash,
    }).select(IDEMPOTENCY_FIELDS).populate('patient', 'name');
    if (!retry) {
      throw error;
    }
    if (retry.idempotencyOwner !== owner) {
      throw httpError(409, 'Idempotency key has already been used');
    }
    return replayJoin(queue, retry);
  }
}

export async function callNext(queueId, identity) {
  const queue = await assertStaffQueueAccess(queueId, identity);
  if (queue.status !== 'active') {
    throw httpError(409, 'Queue is not active');
  }
  const currentlyActive = await QueueEntry.exists({
    queue: queue._id,
    status: { $in: ACTIVE_ENTRY_STATUSES },
  });
  if (currentlyActive) {
    throw httpError(409, 'A patient is already called or being served');
  }

  let entry;
  try {
    entry = await QueueEntry.findOneAndUpdate(
      { queue: queue._id, status: 'waiting' },
      { $set: { status: 'called' } },
      { sort: { tokenNumber: 1 }, returnDocument: 'after' }
    ).populate('patient', 'name');
  } catch (error) {
    if (error.code === 11000) {
      throw httpError(409, 'A patient is already called or being served');
    }
    throw error;
  }
  if (!entry) {
    throw httpError(409, 'No waiting patients are available');
  }

  return response(publicEntry(entry), {
    queueId: queue._id,
    emitEvent: {
      name: 'queue:entry_called',
      payload: entryEventPayload(entry, null),
    },
  });
}

export async function markServing(queueId, entryId, identity) {
  await assertStaffQueueAccess(queueId, identity);
  let entry = await activeEntryOrThrow(queueId, entryId, 'called');
  try {
    await ServiceRecord.findOneAndUpdate(
      { queueEntry: entry._id },
      {
        $setOnInsert: { startedAt: new Date() },
        $set: { completedAt: null, durationSeconds: null },
      },
      { upsert: true, returnDocument: 'after' }
    );
  } catch (error) {
    await QueueEntry.updateOne(
      { _id: entry._id, queue: queueId, status: 'serving' },
      { $set: { status: 'called' } }
    );
    throw error;
  }
  entry = await QueueEntry.findById(entry._id).populate('patient', 'name');
  return response(publicEntry(entry), {
    queueId,
    emitEvent: {
      name: 'queue:entry_serving',
      payload: entryEventPayload(entry, null),
    },
  });
}

export async function completeService(queueId, entryId, identity) {
  await assertStaffQueueAccess(queueId, identity);
  const entryBeforeUpdate = await QueueEntry.findOne({
    _id: entryId,
    queue: queueId,
    status: 'serving',
  });
  if (!entryBeforeUpdate) {
    const exists = await QueueEntry.exists({ _id: entryId, queue: queueId });
    throw httpError(exists ? 409 : 404, exists ? 'Invalid queue entry state' : 'Queue entry not found');
  }

  const now = new Date();
  const record = await ServiceRecord.findOne({
    queueEntry: entryBeforeUpdate._id,
    completedAt: null,
  });
  if (!record) {
    throw httpError(409, 'Service record is missing for this entry');
  }

  const entry = await QueueEntry.findOneAndUpdate(
    { _id: entryBeforeUpdate._id, queue: queueId, status: 'serving' },
    { $set: { status: 'completed' } },
    { returnDocument: 'after' }
  );
  if (!entry) {
    throw httpError(409, 'Queue entry state changed; reload and try again');
  }

  const durationSeconds = Math.max(
    0,
    Math.round((now.getTime() - record.startedAt.getTime()) / 1000)
  );
  try {
    const completedRecord = await ServiceRecord.findOneAndUpdate(
      { _id: record._id, completedAt: null },
      { $set: { completedAt: now, durationSeconds } },
      { returnDocument: 'after' }
    );
    if (!completedRecord) {
      throw httpError(409, 'Service record was already completed');
    }
  } catch (error) {
    await QueueEntry.updateOne(
      { _id: entry._id, queue: queueId, status: 'completed' },
      { $set: { status: 'serving' } }
    );
    throw error;
  }

  const populated = await QueueEntry.findById(entry._id).populate('patient', 'name');
  return response(publicEntry(populated), {
    queueId,
    emitEvent: {
      name: 'queue:entry_completed',
      payload: entryEventPayload(populated, null),
    },
  });
}

export async function markNoShow(queueId, entryId, identity) {
  await assertStaffQueueAccess(queueId, identity);
  const entry = await QueueEntry.findOneAndUpdate(
    { _id: entryId, queue: queueId, status: 'called' },
    { $set: { status: 'no_show' } },
    { returnDocument: 'after' }
  ).populate('patient', 'name');

  if (!entry) {
    const exists = await QueueEntry.exists({ _id: entryId, queue: queueId });
    throw httpError(exists ? 409 : 404, exists ? 'Invalid queue entry state' : 'Queue entry not found');
  }
  return response(publicEntry(entry), {
    queueId,
    emitEvent: {
      name: 'queue:entry_no_show',
      payload: entryEventPayload(entry, null),
    },
  });
}

export async function cancelEntry(queueId, entryId, identity) {
  const participant = requireParticipant(identity);
  const filter = {
    _id: entryId,
    queue: queueId,
    status: 'waiting',
  };
  if (participant.type === 'patient') {
    filter.patient = participant.id;
  } else {
    filter.guestIdentityId = participant.id;
  }

  const entry = await QueueEntry.findOneAndUpdate(
    filter,
    { $set: { status: 'cancelled' } },
    { returnDocument: 'after' }
  ).populate('patient', 'name');
  if (!entry) {
    const ownedEntry = await QueueEntry.findOne({
      _id: entryId,
      queue: queueId,
      ...(participant.type === 'patient'
        ? { patient: participant.id }
        : { guestIdentityId: participant.id }),
    }).select(IDEMPOTENCY_FIELDS);

    if (!ownedEntry) {
      throw httpError(404, 'Queue entry not found');
    }
    throw httpError(409, 'Only waiting entries can be cancelled');
  }

  return response(publicEntry(entry), {
    queueId,
    emitEvent: {
      name: 'queue:entry_cancelled',
      payload: entryEventPayload(entry, null),
    },
  });
}

export async function getQueueStats(queueId, identity) {
  const queue = await assertStaffQueueAccess(queueId, identity);

  const [groupedCounts, servingDoc, calledDoc, nextWaitingDoc] =
    await Promise.all([
      QueueEntry.aggregate([
        { $match: { queue: queue._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      QueueEntry.findOne({ queue: queue._id, status: 'serving' })
        .select('tokenNumber status patient guestDisplayName createdAt')
        .populate('patient', 'name'),
      QueueEntry.findOne({ queue: queue._id, status: 'called' })
        .select('tokenNumber status patient guestDisplayName createdAt')
        .populate('patient', 'name'),
      QueueEntry.findOne({ queue: queue._id, status: 'waiting' })
        .sort({ tokenNumber: 1 })
        .select('tokenNumber status patient guestDisplayName createdAt')
        .populate('patient', 'name'),
    ]);

  const counts = {
    waiting: 0,
    called: 0,
    serving: 0,
    completed: 0,
    cancelled: 0,
    no_show: 0,
    total: 0,
  };

  for (const row of groupedCounts) {
    if (row._id in counts) {
      counts[row._id] = row.count;
      counts.total += row.count;
    }
  }

  return response({
    queueId: queue._id.toString(),
    status: queue.status,
    counts,
    currentlyServing: servingDoc ? publicEntry(servingDoc) : null,
    currentlyCalled: calledDoc ? publicEntry(calledDoc) : null,
    nextWaiting: nextWaitingDoc ? publicEntry(nextWaitingDoc) : null,
  });
}
