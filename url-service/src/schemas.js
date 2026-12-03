import { z } from 'zod';

const httpUrlSchema = z.string().trim().min(1).max(2048).url().refine((value) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}, 'La URL debe usar el esquema HTTP o HTTPS.');

export const createLinkSchema = z.object({
  url: httpUrlSchema,
  campaign: z.string().trim().min(1).max(200).optional(),
  ttlSeconds: z.number().int().positive().max(2_147_483_647).optional(),
});

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
});

export const updateLinkSchema = z.object({
  active: z.boolean(),
});

export const jwtClaimsSchema = z.object({
  sub: z.string().uuid(),
  plan: z.enum(['free', 'premium']),
});
