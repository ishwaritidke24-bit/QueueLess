import QueueEntry from '../models/queueEntry.model.js';

export async function getPatientQueueHistory(patientId, { page, limit }) {
  const filter = { patient: patientId };

  const [entries, total] = await Promise.all([
    QueueEntry.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate({
        path: 'queue',
        select: 'queueDate status clinic',
        populate: {
          path: 'clinic',
          select: 'name clinicCode',
        },
      }),
    QueueEntry.countDocuments(filter),
  ]);

  const items = entries.map((entry) => ({
    id: entry._id.toString(),
    tokenNumber: entry.tokenNumber,
    status: entry.status,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    queueId: entry.queue?._id?.toString() ?? null,
    queueDate: entry.queue?.queueDate ?? null,
    queueStatus: entry.queue?.status ?? null,
    clinicName: entry.queue?.clinic?.name ?? 'Unknown Clinic',
    clinicCode: entry.queue?.clinic?.clinicCode ?? null,
  }));

  return {
    entries: items,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  };
}
