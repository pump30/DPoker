import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp, type AppDeps } from '@server/app.js';
import { makeTestDb } from '../../helpers/test-db.js';

const authConfig = { jwtSecret: 'test-secret-aaaaaaaa', jwtExpiresInSec: 60 };

function makeDeps(): { deps: AppDeps } {
  const db = makeTestDb();
  return { deps: { db, authConfig } };
}

describe('POST /api/auth/register', () => {
  let deps: AppDeps;

  beforeEach(() => {
    const fresh = makeDeps();
    deps = fresh.deps;
  });

  it('registers without an invite code and returns token', async () => {
    const app = createApp(deps);
    const res = await request(app).post('/api/auth/register').send({
      username: 'alice',
      password: 'hunter22',
      displayName: 'Alice',
    });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.username).toBe('alice');
  });

  it('rejects duplicate username', async () => {
    const app = createApp(deps);
    await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'hunter22', displayName: 'A' });
    const res = await request(app)
      .post('/api/auth/register')
      .send({ username: 'alice', password: 'hunter22', displayName: 'A' });
    expect(res.status).toBe(409);
  });

  describe('zod boundary validation', () => {
    it('rejects username shorter than 3 chars', async () => {
      const app = createApp(deps);
      const res = await request(app).post('/api/auth/register').send({
        username: 'al',
        password: 'hunter22',
        displayName: 'A',
      });
      expect(res.status).toBe(400);
    });

    it('rejects username with space', async () => {
      const app = createApp(deps);
      const res = await request(app).post('/api/auth/register').send({
        username: 'alice jones',
        password: 'hunter22',
        displayName: 'A',
      });
      expect(res.status).toBe(400);
    });

    it('rejects password shorter than 8 chars', async () => {
      const app = createApp(deps);
      const res = await request(app).post('/api/auth/register').send({
        username: 'alice',
        password: '1234567',
        displayName: 'A',
      });
      expect(res.status).toBe(400);
    });

    it('accepts exactly 8-char password', async () => {
      const app = createApp(deps);
      const res = await request(app).post('/api/auth/register').send({
        username: 'alice',
        password: '12345678',
        displayName: 'A',
      });
      expect(res.status).toBe(201);
    });

  });
});

describe('POST /api/auth/login', () => {
  let deps: AppDeps;

  beforeEach(async () => {
    const fresh = makeDeps();
    deps = fresh.deps;
    const app = createApp(deps);
    await request(app)
      .post('/api/auth/register')
      .send({
        username: 'alice',
        password: 'hunter22',
        displayName: 'Alice',
      });
  });

  it('returns token for correct credentials', async () => {
    const app = createApp(deps);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'hunter22' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.username).toBe('alice');
  });

  it('rejects wrong password', async () => {
    const app = createApp(deps);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'wrong' });
    expect(res.status).toBe(401);
  });

  it('rejects unknown user', async () => {
    const app = createApp(deps);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'whatever' });
    expect(res.status).toBe(401);
  });

  it('rejects malformed body', async () => {
    const app = createApp(deps);
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
  });
});
