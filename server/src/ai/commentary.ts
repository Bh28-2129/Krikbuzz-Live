import type { BallEventDTO } from '@krikbuzz/shared';
import { buildFallbackCommentary } from '../simulator/cricket-engine.js';
import type { LlmClient } from './groq-client.js';

export class CommentaryService {
  constructor(private readonly llm: LlmClient) {}

  async generateForBall(ball: BallEventDTO): Promise<{
    text: string;
    source: 'ai' | 'fallback';
  }> {
    const fallback = buildFallbackCommentary(ball);
    if (!this.llm.isConfigured) {
      return { text: fallback, source: 'fallback' };
    }

    const factSheet = {
      over: `${ball.over - 1}.${ball.ball}`,
      battingTeam: ball.battingTeam,
      batter: ball.batter,
      bowler: ball.bowler,
      runsOffBat: ball.runs,
      extras: ball.extras,
      extraType: ball.extraType,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedBatter: ball.dismissedBatter,
    };

    const result = await this.llm.complete(
      [
        {
          role: 'system',
          content:
            'You are a cricket ball-by-ball commentator. Write exactly ONE short energetic sentence (max 22 words) describing ONLY the given ball event JSON. Do not invent player career stats, scores, overs, or events not present in the JSON.',
        },
        {
          role: 'user',
          content: JSON.stringify(factSheet),
        },
      ],
      { temperature: 0.4, maxTokens: 60 },
    );

    if (!result) {
      return { text: fallback, source: 'fallback' };
    }

    const cleaned = result.replace(/\s+/g, ' ').replace(/^"|"$/g, '').trim();
    if (!cleaned || cleaned.length > 220) {
      return { text: fallback, source: 'fallback' };
    }
    return { text: cleaned, source: 'ai' };
  }
}
