import 'dotenv/config';

import { z } from 'zod';

export const whatsappWorkerEnvSchema = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).optional(),

  SQS_WHATSAPP_MAX_RECEIVE_COUNT: z.coerce.number().default(5),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1),
  WHATSAPP_META_API_VERSION: z.string().min(1),
  WHATSAPP_AUTO_REPLY_COOLDOWN_HOURS: z.coerce
    .number()
    .int()
    .positive()
    .default(24),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number(),
  DB_DATABASE: z.string().min(1),
  DB_USERNAME: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_SCHEMA: z.string().optional(),

  SENTRY_DSN: z.string().optional().default(''),
  SENTRY_LOGS: z.enum(['all', 'error', 'none']).default('none'),
});

export type WhatsappWorkerEnv = z.infer<typeof whatsappWorkerEnvSchema>;

export const env = whatsappWorkerEnvSchema.parse(process.env);
