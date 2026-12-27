import type { AddressInfo } from 'node:net';
import { createAppInstance, type AppInstance } from '../src/app.js';
import type { LlmClient } from '../src/ai/groq-client.js';
import { loadConfig } from '../src/config/env.js';
import { InMemoryRepository } from '../src/repositories/in-memory-repository.js';
import { PrismaRepository } from '../src/repositories/prisma-repository.js';
import type { AppRepository } from '../src/repositories/interfaces.js';

export const TEST_ADMIN = {
  email: 'admin@krikbuzz.test',
  password: 'AdminPassword123!',
  name: 'Test Admin',
};

export interface TestAppContext {
  instance: AppInstance;
  baseUrl: string;
  wsBaseUrl: string;
  repo: AppRepository;
  cleanup: () => Promise<void>;
}

export async function createTestApp(options?: {
  totalOvers?: number;
  llmClient?: LlmClient;
  repo?: AppRepository;
  simulatorEnabled?: boolean;
}): Promise<TestAppContext> {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '0',
    JWT_SECRET: 'test-secret-that-is-definitely-long-enough-123456',
    ADMIN_EMAIL: TEST_ADMIN.email,
    ADMIN_PASSWORD: TEST_ADMIN.password,
    ADMIN_NAME: TEST_ADMIN.name,
    SIMULATOR_ENABLED: options?.simulatorEnabled ? 'true' : 'false',
    DEMO_MATCH_OVERS: String(options?.totalOvers ?? 20),
    REDIS_URL: '',
  });

  const repo =
    options?.repo ??
    (process.env.TEST_DATABASE_URL
      ? new PrismaRepository(process.env.TEST_DATABASE_URL)
      : new InMemoryRepository());

  const instance = await createAppInstance({
    config,
    repo,
    llmClient: options?.llmClient,
  });

  await new Promise<void>((resolve) => {
    instance.server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = instance.server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;

  return {
    instance,
    baseUrl,
    wsBaseUrl,
    repo,
    cleanup: async () => {
      await instance.close();
    },
  };
}
