import { z } from 'zod';

const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, 'Invalid identifier');

const clinicCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2, 'Clinic code must be at least 2 characters')
  .max(20, 'Clinic code cannot exceed 20 characters')
  .regex(
    /^[A-Z0-9_-]+$/,
    'Clinic code may only contain letters, numbers, hyphens, and underscores'
  );

export const clinicCodeParamsSchema = z.object({
  clinicCode: clinicCodeSchema,
});

export const clinicIdParamsSchema = z.object({
  clinicId: objectIdSchema,
});

export const clinicStaffParamsSchema = z.object({
  clinicId: objectIdSchema,
  staffId: objectIdSchema,
});

export const createClinicSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    address: z.string().trim().min(3).max(300),
    clinicCode: clinicCodeSchema,
  })
  .strict();

export const updateClinicSchema = z
  .object({
    name: z.string().trim().min(2).max(150).optional(),
    address: z.string().trim().min(3).max(300).optional(),
    clinicCode: clinicCodeSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const clinicStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const assignStaffSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Valid staff email is required'),
  })
  .strict();
