import { Router } from 'express';
import { z } from 'zod';
import { UserRepo } from '../store/user.repo.js';
import { hashPassword, verifyPassword, signToken, type AuthConfig } from '../runtime/auth.js';
import type { DB } from '../store/db.js';
import type { AuthResponse, ErrorResponse } from '../../shared/api-types.js';

const RegisterSchema = z.object({
  username: z.string().min(3).max(32).regex(/^[a-zA-Z0-9_-]+$/),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(32),
});

function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === 'SQLITE_CONSTRAINT_UNIQUE';
}

export function authRoutes(db: DB, authConfig: AuthConfig): Router {
  const router = Router();
  const users = new UserRepo(db);

  router.post('/register', async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: ErrorResponse = { error: 'invalid_request' };
      return res.status(400).json(err);
    }
    const { username, password, displayName } = parsed.data;

    // Pre-check duplicate username (cheap)
    if (users.findByUsername(username)) {
      const err: ErrorResponse = { error: 'username_taken' };
      return res.status(409).json(err);
    }

    const passwordHash = await hashPassword(password);

    let user;
    try {
      user = users.create({ username, passwordHash, displayName });
    } catch (e) {
      if (isUniqueConstraintError(e)) {
        const err: ErrorResponse = { error: 'username_taken' };
        return res.status(409).json(err);
      }
      // Real infrastructure error — surface 500 rather than silently misclassify
      console.error('register failed', e);
      const err: ErrorResponse = { error: 'internal_error' };
      return res.status(500).json(err);
    }

    const token = signToken({ userId: user.id }, authConfig);
    const response: AuthResponse = {
      token,
      user: { id: user.id, username: user.username, displayName: user.displayName },
    };
    res.status(201).json(response);
  });

  const LoginSchema = z.object({
    username: z.string().min(1),
    password: z.string().min(1),
  });

  router.post('/login', async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      const err: ErrorResponse = { error: 'invalid_request' };
      return res.status(400).json(err);
    }
    const { username, password } = parsed.data;
    const user = users.findByUsername(username);
    if (!user) {
      const err: ErrorResponse = { error: 'invalid_credentials' };
      return res.status(401).json(err);
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) {
      const err: ErrorResponse = { error: 'invalid_credentials' };
      return res.status(401).json(err);
    }
    const token = signToken({ userId: user.id }, authConfig);
    const response: AuthResponse = {
      token,
      user: { id: user.id, username: user.username, displayName: user.displayName },
    };
    res.json(response);
  });

  return router;
}
