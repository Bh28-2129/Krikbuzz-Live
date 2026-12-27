import type { LlmClient } from './groq-client.js';

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  source: 'ai' | 'deterministic' | 'ai+deterministic';
}

// Deterministic fallback pattern list for abusive, hateful, threatening, or violent content.
const ABUSIVE_PATTERNS: RegExp[] = [
  /\b(fuck|fucking|fucked|fucker|motherfucker|shit|bullshit|bitch|bastard|asshole|dickhead|cunt|slut|whore)\b/i,
  /\b(idiot|moron|stupid\s+loser|dumbass|scumbag|loser)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|i\s+will\s+kill|hope\s+you\s+die|bomb\s+threat)\b/i,
  /\b(nigger|faggot|retard|retarded|spic|kike)\b/i,
  /\b(scam\s+link|buy\s+followers|free\s+crypto|click\s+here\s+to\s+win)\b/i,
];

function checkDeterministic(text: string): ModerationResult {
  const normalized = text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/(.)\1{4,}/g, '$1$1')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/\$/g, 's')
    .replace(/@/g, 'a');

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(text) || pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message rejected for abusive or inappropriate language.',
        source: 'deterministic',
      };
    }
  }
  return { allowed: true, source: 'deterministic' };
}

export class ChatModerator {
  constructor(private readonly llm: LlmClient) {}

  async moderate(text: string): Promise<ModerationResult> {
    // Always run deterministic safety filter first (fast, never silently allows abuse)
    const deterministic = checkDeterministic(text);
    if (!deterministic.allowed) {
      return deterministic;
    }

    if (!this.llm.isConfigured) {
      return deterministic;
    }

    const raw = await this.llm.complete(
      [
        {
          role: 'system',
          content:
            'You are a strict live cricket fan chat moderator. Reply ONLY with JSON: {"allowed":true} or {"allowed":false,"reason":"short reason"}. Reject profanity, harassment, hate speech, threats, personal attacks, and spam. Friendly cricket banter and excitement are allowed.',
        },
        {
          role: 'user',
          content: `Moderate this chat message: ${JSON.stringify(text)}`,
        },
      ],
      { temperature: 0, maxTokens: 60 },
    );

    if (!raw) {
      // Safe fallback when AI service fails: rely on deterministic check already passed
      return { allowed: true, source: 'deterministic' };
    }

    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return { allowed: true, source: 'deterministic' };
      }
      const parsed = JSON.parse(jsonMatch[0]) as { allowed?: boolean; reason?: string };
      if (parsed.allowed === false) {
        return {
          allowed: false,
          reason: parsed.reason || 'Message flagged by chat moderation.',
          source: 'ai',
        };
      }
      return { allowed: true, source: 'ai+deterministic' };
    } catch {
      return { allowed: true, source: 'deterministic' };
    }
  }
}
