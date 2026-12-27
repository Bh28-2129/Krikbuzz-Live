import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { AuthResponse, AuthUser } from '@krikbuzz/shared';
import type { AppConfig } from '../config/env.js';
import type { AppRepository } from '../repositories/interfaces.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

export class AuthService {
  constructor(
    private readonly repo: AppRepository,
    private readonly config: AppConfig,
  ) {}

  private signToken(user: AuthUser): string {
    return jwt.sign(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      } satisfies JwtPayload,
      this.config.JWT_SECRET,
      { expiresIn: this.config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
    );
  }

  verifyToken(token: string): AuthUser {
    try {
      const decoded = jwt.verify(token, this.config.JWT_SECRET) as JwtPayload;
      return {
        id: decoded.sub,
        email: decoded.email,
        name: decoded.name,
        role: decoded.role,
      };
    } catch {
      throw new AppError(401, 'Invalid or expired authentication token.', 'INVALID_TOKEN');
    }
  }

  async signup(input: {
    email: string;
    password: string;
    name: string;
  }): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new AppError(409, 'An account with this email already exists.', 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    // Security rule: public signup ALWAYS creates a 'fan' account regardless of request payload
    const created = await this.repo.createUser({
      email,
      name: input.name.trim(),
      passwordHash,
      role: 'fan',
    });

    const user: AuthUser = {
      id: created.id,
      email: created.email,
      name: created.name,
      role: 'fan',
    };
    return { token: this.signToken(user), user };
  }

  async login(input: { email: string; password: string }): Promise<AuthResponse> {
    const email = input.email.trim().toLowerCase();
    const existing = await this.repo.findUserByEmail(email);
    if (!existing) {
      throw new AppError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const valid = await bcrypt.compare(input.password, existing.passwordHash);
    if (!valid) {
      throw new AppError(401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
    }

    const user: AuthUser = {
      id: existing.id,
      email: existing.email,
      name: existing.name,
      role: existing.role,
    };
    return { token: this.signToken(user), user };
  }

  async bootstrapAdminFromEnv(): Promise<void> {
    const email = this.config.ADMIN_EMAIL?.trim().toLowerCase();
    const password = this.config.ADMIN_PASSWORD;
    if (!email || !password) {
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    await this.repo.upsertAdminUser({
      email,
      name: this.config.ADMIN_NAME.trim() || 'Match Admin',
      passwordHash,
    });
    logger.info('Admin account bootstrapped from environment', { email });
  }
}
