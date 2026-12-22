import { z } from 'zod';

const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid identifier');

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const clinicParamsSchema = z.object({
  clinicId: objectIdSchema,
});

export const queueParamsSchema = z.object({
  queueId: objectIdSchema,
});

export const entryParamsSchema = z.object({
  queueId: objectIdSchema,
  entryId: objectIdSchema,
});

export const getEntryParamsSchema = entryParamsSchema;

export const createQueueSchema = z
  .object({
    queueDate: z.iso.datetime({ offset: true }).optional(),
    averageServiceDuration: z.number().finite().min(1).max(1440).optional(),
    config: z
      .object({
        maxCapacity: z.number().int().min(1).max(10000).optional(),
        allowGuestJoin: z.boolean().optional(),
        tokenPrefix: z.string().trim().max(10).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const queueStatusSchema = z
  .object({
    status: z.enum(['active', 'paused', 'closed']),
  })
  .strict();

export const joinQueueSchema = z
  .object({
    idempotencyKey: z.string().trim().min(8).max(200),
  })
  .strict();

export const queueListQuerySchema = paginationSchema;
