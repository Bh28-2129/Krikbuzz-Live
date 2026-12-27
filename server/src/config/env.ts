import dotenv from 'dotenv';
import { z } from 'zod';
import { CHAT_RATE_LIMIT, DEMO_MATCH_ID } from '@krikbuzz/shared';

dotenv.config();
dotenv.config({ path: '../.env' });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional().default(''),
  DIRECT_URL: z.string().optional().default(''),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('dev-only-insecure-secret-change-me-in-production'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  ADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  ADMIN_PASSWORD: z.string().optional().or(z.literal('')),
  ADMIN_NAME: z.string().default('Match Admin'),
  REDIS_URL: z.string().optional().default(''),
  GROQ_API_KEY: z.string().optional().default(''),
  GROQ_MODEL: z.string().default('openai/gpt-oss-120b'),
  GROQ_BASE_URL: z.string().default('https://api.groq.com/openai/v1'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  DEMO_MATCH_ID: z.string().min(1).default(DEMO_MATCH_ID),
  SIMULATOR_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(200).default(3000),
  DEMO_MATCH_OVERS: z.coerce.number().int().min(1).max(50).default(20),
  SIMULATOR_RESTART_DELAY_MS: z.coerce.number().int().min(1000).default(15000),
  CHAT_RATE_LIMIT_MAX: z.coerce
    .number()
    .int()
    .positive()
    .default(CHAT_RATE_LIMIT.MAX_MESSAGES),
  CHAT_RATE_LIMIT_WINDOW_SEC: z.coerce
    .number()
    .int()
    .positive()
    .default(CHAT_RATE_LIMIT.WINDOW_SECONDS),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(overrides: Partial<Record<string, string>> = {}): AppConfig {
  const raw = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === 'production') {
    if (!cfg.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in production.');
    }
    if (
      cfg.JWT_SECRET.includes('dev-only-insecure-secret') ||
      cfg.JWT_SECRET.length < 32
    ) {
      throw new Error('A strong JWT_SECRET (>= 32 chars) is required in production.');
    }
    if (cfg.ADMIN_EMAIL && cfg.ADMIN_PASSWORD && cfg.ADMIN_PASSWORD.length < 8) {
      throw new Error('ADMIN_PASSWORD must be at least 8 characters in production.');
    }
  }
  return cfg;
}

export function parseCorsOrigins(corsOrigin: string): string[] {
  return corsOrigin
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}
