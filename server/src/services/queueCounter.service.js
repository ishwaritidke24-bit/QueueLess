import QueueCounter from '../models/queueCounter.model.js';

/**
 * Atomically increments and returns the next token number for a queue.
 * Uses MongoDB findOneAndUpdate with $inc + upsert so concurrent callers
 * cannot receive duplicate token numbers.
 */
export async function getNextTokenNumber(queueId, maxTokenNumber = Infinity) {
  if (Number.isFinite(maxTokenNumber)) {
    try {
      await QueueCounter.updateOne(
        { queue: queueId },
        { $setOnInsert: { queue: queueId, currentTokenNumber: 0 } },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
    }

    const counter = await QueueCounter.findOneAndUpdate(
      { queue: queueId, currentTokenNumber: { $lt: maxTokenNumber } },
      { $inc: { currentTokenNumber: 1 } },
      { returnDocument: 'after' }
    );

    if (!counter) {
      const error = new Error('Queue has reached its maximum capacity');
      error.statusCode = 409;
      throw error;
    }

    return counter.currentTokenNumber;
  }

  const counter = await QueueCounter.findOneAndUpdate(
    { queue: queueId },
    { $inc: { currentTokenNumber: 1 } },
    {
      returnDocument: 'after',
      upsert: true,
      setDefaultsOnInsert: true,
    }
  );

  return counter.currentTokenNumber;
}
