import type { AppConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';

export interface ChatMessageParam {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmClient {
  readonly isConfigured: boolean;
  complete(
    messages: ChatMessageParam[],
    options?: { temperature?: number; maxTokens?: number },
  ): Promise<string | null>;
}

export class GroqClient implements LlmClient {
  public readonly isConfigured: boolean;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(config: Pick<AppConfig, 'GROQ_API_KEY' | 'GROQ_MODEL' | 'GROQ_BASE_URL' | 'AI_TIMEOUT_MS'>) {
    this.apiKey = (config.GROQ_API_KEY ?? '').trim();
    this.model = config.GROQ_MODEL;
    this.baseUrl = config.GROQ_BASE_URL.replace(/\/+$/, '');
    this.timeoutMs = config.AI_TIMEOUT_MS;
    this.isConfigured = Boolean(this.apiKey);
  }

  async complete(
    messages: ChatMessageParam[],
    options?: { temperature?: number; maxTokens?: number },
  ): Promise<string | null> {
    if (!this.isConfigured) {
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const isReasoningModel = /gpt-oss|o1|o3|r1|qwen3/i.test(this.model);
      const requestedMaxTokens = options?.maxTokens ?? 180;
      const bodyPayload: Record<string, unknown> = {
        model: this.model,
        messages,
        temperature: options?.temperature ?? 0.2,
        max_tokens: isReasoningModel ? Math.max(256, requestedMaxTokens) : requestedMaxTokens,
      };
      if (isReasoningModel) {
        bodyPayload.reasoning_effort = 'low';
      }

      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (!response.ok) {
        logger.warn('Groq API returned non-OK status', {
          status: response.status,
          model: this.model,
        });
        return null;
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      return content || null;
    } catch (err) {
      logger.warn('Groq API call failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
