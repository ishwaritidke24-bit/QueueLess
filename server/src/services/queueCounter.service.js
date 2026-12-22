import QueueCounter from '../models/queueCounter.model.js';

/**
 * Atomically increments and returns the next token number for a queue.
 * Uses MongoDB findOneAndUpdate with $inc + upsert so concurrent callers
 * cannot receive duplicate token numbers.
 */
export async function getNextTokenNumber(queueId) {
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
