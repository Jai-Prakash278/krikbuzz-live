import * as crypto from 'crypto';
import * as path from 'path';
import { Controller, Get, INestApplication, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';
import { Server } from 'http';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { seedAdmin } from '../src/database/seeds/seed-admin';
import { CurrentUser } from '../src/modules/auth/decorators/current-user.decorator';
import { Public } from '../src/modules/auth/decorators/public.decorator';
import { Roles } from '../src/modules/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/modules/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/modules/auth/guards/roles.guard';
import { SafeUserDto } from '../src/modules/users/dto/safe-user.dto';
import { User } from '../src/modules/users/entities/user.entity';
import { UserRole } from '../src/modules/users/enums/user-role.enum';

// Test-only controller used exclusively to verify reusable JWT and role guards.
// Never registered in production AppModule.
@Controller('test-auth')
class TestAuthProbeController {
  @Get('public')
  @Public()
  getPublic() {
    return { access: 'public' };
  }

  @Get('authenticated')
  @UseGuards(JwtAuthGuard)
  getAuthenticated(@CurrentUser() user: SafeUserDto) {
    return { access: 'authenticated', role: user.role, id: user.id };
  }

  @Get('fan')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.FAN)
  getFanOnly(@CurrentUser() user: SafeUserDto) {
    return { access: 'fan', role: user.role };
  }

  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  getAdminOnly(@CurrentUser() user: SafeUserDto) {
    return { access: 'admin', role: user.role };
  }
}

interface AuthBody {
  token: string;
  user: SafeUserDto & Record<string, unknown>;
}

const TEST_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const WRONG_JWT_SECRET = crypto.randomBytes(32).toString('hex');

describe('Auth & Authorization (live PostgreSQL E2E)', () => {
  let app: INestApplication<Server>;
  let dataSource: DataSource;
  let jwtService: JwtService;

  beforeAll(async () => {
    dotenv.config({ path: path.resolve(__dirname, '../.env') });

    if (!process.env.DATABASE_URL_TEST) {
      throw new Error('DATABASE_URL_TEST must be configured for live E2E tests');
    }

    // Isolate test auth configuration completely from development environment
    process.env.NODE_ENV = 'test';
    process.env.SIMULATOR_ENABLED = 'false';
    process.env.DEMO_INIT_ENABLED = 'false';
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.JWT_EXPIRES_IN = '1h';
    process.env.BCRYPT_ROUNDS = '4';
    // Prevent per-minute rate limits from interfering with functional tests
    // (Dedicated rate-limit tests live in auth-throttle.e2e-spec.ts)
    process.env.THROTTLE_LIMIT = '1000';
    process.env.SIGNUP_THROTTLE_LIMIT = '1000';
    process.env.LOGIN_THROTTLE_LIMIT = '1000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestAuthProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    dataSource = app.get(DataSource);
    jwtService = app.get(JwtService);

    // Safety assertion: refuse to run destructive cleanup unless connected to test DB
    const dbCheck = await dataSource.query<Array<{ db: string }>>(
      'SELECT current_database() AS db',
    );
    if (dbCheck[0]?.db !== 'krikbuzz_live_test') {
      throw new Error(
        `Safety abort: expected krikbuzz_live_test, connected to ${dbCheck[0]?.db}`,
      );
    }
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM "users"');
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      const dbCheck = await dataSource.query<Array<{ db: string }>>(
        'SELECT current_database() AS db',
      );
      if (dbCheck[0]?.db === 'krikbuzz_live_test') {
        await dataSource.query('DELETE FROM "users"');
      }
    }
    if (app) {
      await app.close();
    }
  });

  describe('Regression', () => {
    it('GET /api/health still returns HTTP 200 and exact { status: "ok" }', async () => {
      const res = await request(app.getHttpServer()).get('/api/health').expect(200);
      expect(res.body).toStrictEqual({ status: 'ok' });
    });
  });

  describe('POST /api/auth/signup', () => {
    it('creates a FAN user with hashed password and returns exact safe response', async () => {
      const password = 'StrongPassword123!';
      const res = await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          name: '  Cricket Fan  ',
          email: '  FAN@Example.COM  ',
          password,
        })
        .expect(201);

      const body = res.body as AuthBody;
      expect(typeof body.token).toBe('string');
      expect(body.token.length).toBeGreaterThan(20);
      expect(Object.keys(body).sort()).toStrictEqual(['token', 'user']);
      expect(Object.keys(body.user).sort()).toStrictEqual(['email', 'id', 'name', 'role']);
      expect(body.user.name).toBe('Cricket Fan');
      expect(body.user.email).toBe('fan@example.com');
      expect(body.user.role).toBe(UserRole.FAN);
      expect(body.user.password).toBeUndefined();
      expect(body.user.passwordHash).toBeUndefined();

      // Confirm password is stored hashed in PostgreSQL
      const row = await dataSource
        .getRepository(User)
        .createQueryBuilder('user')
        .addSelect('user.passwordHash')
        .where('user.id = :id', { id: body.user.id })
        .getOneOrFail();

      expect(row.passwordHash).not.toBe(password);
      expect(await bcrypt.compare(password, row.passwordHash)).toBe(true);
    });

    it('rejects duplicate email and case-insensitive duplicate email with HTTP 409', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan One', email: 'dup@example.com', password: 'StrongPassword123!' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan Two', email: 'dup@example.com', password: 'StrongPassword123!' })
        .expect(409);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan Three', email: 'DUP@EXAMPLE.COM', password: 'StrongPassword123!' })
        .expect(409);
    });

    it('handles concurrent duplicate signups and creates exactly one account', async () => {
      const payload = {
        name: 'Race Fan',
        email: 'race@example.com',
        password: 'StrongPassword123!',
      };

      const responses = await Promise.all([
        request(app.getHttpServer()).post('/api/auth/signup').send(payload),
        request(app.getHttpServer()).post('/api/auth/signup').send(payload),
        request(app.getHttpServer()).post('/api/auth/signup').send(payload),
      ]);

      const statuses = responses.map((r) => r.status).sort();
      expect(statuses).toStrictEqual([201, 409, 409]);

      const count = await dataSource.getRepository(User).count({
        where: { email: 'race@example.com' },
      });
      expect(count).toBe(1);
    });

    it('rejects invalid email, blank name, short password, oversized password, and missing fields', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan', email: 'bad-email', password: 'StrongPassword123!' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: '   ', email: 'a@example.com', password: 'StrongPassword123!' })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan', email: 'a@example.com', password: 'short' })
        .expect(400);

      // 73 ASCII bytes (> 72 bcrypt limit)
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan', email: 'a@example.com', password: 'a'.repeat(73) })
        .expect(400);

      // 20 4-byte emoji characters = 80 UTF-8 bytes (> 72 bcrypt limit)
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan', email: 'a@example.com', password: '🏏'.repeat(20) })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ email: 'a@example.com' })
        .expect(400);
    });

    it('rejects role injection, passwordHash injection, and unexpected fields', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          name: 'Attacker',
          email: 'attacker@example.com',
          password: 'StrongPassword123!',
          role: 'ADMIN',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          name: 'Attacker',
          email: 'attacker2@example.com',
          password: 'StrongPassword123!',
          passwordHash: 'fakehash',
        })
        .expect(400);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          name: 'Attacker',
          email: 'attacker3@example.com',
          password: 'StrongPassword123!',
          extraField: 'nope',
        })
        .expect(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('logs in with normalized email and returns safe user + token with HTTP 200', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Login Fan', email: 'login@example.com', password: 'StrongPassword123!' })
        .expect(201);

      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: '  LOGIN@Example.Com ', password: 'StrongPassword123!' })
        .expect(200);

      const body = res.body as AuthBody;
      expect(typeof body.token).toBe('string');
      expect(Object.keys(body.user).sort()).toStrictEqual(['email', 'id', 'name', 'role']);
      expect(body.user.passwordHash).toBeUndefined();
    });

    it('returns identical generic HTTP 401 message for wrong password and unknown email', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Real Fan', email: 'real@example.com', password: 'StrongPassword123!' })
        .expect(201);

      const wrongPass = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'real@example.com', password: 'WrongPassword999!' })
        .expect(401);

      const unknownEmail = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'ghost@example.com', password: 'WrongPassword999!' })
        .expect(401);

      expect((wrongPass.body as { message: string }).message).toBe(
        (unknownEmail.body as { message: string }).message,
      );
      expect((wrongPass.body as { message: string }).message).toBe('Invalid email or password');
    });
  });

  describe('JWT authentication, /api/auth/me, and role authorization', () => {
    it('validates /api/auth/me and rejects missing, malformed, expired, wrong-secret, and deleted-user tokens', async () => {
      const signup = await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'JWT Fan', email: 'jwt@example.com', password: 'StrongPassword123!' })
        .expect(201);

      const { token, user } = signup.body as AuthBody;

      // Valid token
      const meRes = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(meRes.body).toStrictEqual(user);

      // Missing token
      await request(app.getHttpServer()).get('/api/auth/me').expect(401);

      // Malformed token
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);

      // Expired token
      const expiredToken = await jwtService.signAsync(
        { sub: user.id, role: UserRole.FAN },
        { secret: TEST_JWT_SECRET, algorithm: 'HS256', expiresIn: '-1s' },
      );
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${expiredToken}`)
        .expect(401);

      // Wrongly signed token
      const forgedToken = await jwtService.signAsync(
        { sub: user.id, role: UserRole.ADMIN },
        { secret: WRONG_JWT_SECRET, algorithm: 'HS256', expiresIn: '1h' },
      );
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${forgedToken}`)
        .expect(401);

      // Deleted user cannot authenticate even with valid signature
      await dataSource.getRepository(User).delete({ id: user.id });
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    });

    it('enforces FAN/ADMIN roles using the current database role rather than JWT claim', async () => {
      // Create FAN via signup
      const fanSignup = await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Regular Fan', email: 'regular@example.com', password: 'StrongPassword123!' })
        .expect(201);
      const fanToken = (fanSignup.body as AuthBody).token;
      const fanId = (fanSignup.body as AuthBody).user.id;

      // Public route works without auth
      await request(app.getHttpServer()).get('/api/test-auth/public').expect(200);

      // Missing token on protected route returns 401
      await request(app.getHttpServer()).get('/api/test-auth/admin').expect(401);

      // FAN allowed on FAN and authenticated routes, forbidden (403) on ADMIN route
      await request(app.getHttpServer())
        .get('/api/test-auth/authenticated')
        .set('Authorization', `Bearer ${fanToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/test-auth/fan')
        .set('Authorization', `Bearer ${fanToken}`)
        .expect(200);
      await request(app.getHttpServer())
        .get('/api/test-auth/admin')
        .set('Authorization', `Bearer ${fanToken}`)
        .expect(403);

      // Seed an ADMIN account directly and verify login + ADMIN route access
      await seedAdmin(dataSource, {
        name: 'Match Admin',
        email: 'admin@example.com',
        password: 'AdminPassword123!',
        bcryptRounds: 4,
      });
      const adminLogin = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'admin@example.com', password: 'AdminPassword123!' })
        .expect(200);
      const adminToken = (adminLogin.body as AuthBody).token;
      const adminId = (adminLogin.body as AuthBody).user.id;

      await request(app.getHttpServer())
        .get('/api/test-auth/admin')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      // Downgrade ADMIN in DB -> existing token with role=ADMIN must immediately get 403!
      await dataSource.getRepository(User).update({ id: adminId }, { role: UserRole.FAN });
      await request(app.getHttpServer())
        .get('/api/test-auth/admin')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(403);

      // Upgrade FAN in DB -> existing token with role=FAN now has ADMIN access via DB lookup
      await dataSource.getRepository(User).update({ id: fanId }, { role: UserRole.ADMIN });
      await request(app.getHttpServer())
        .get('/api/test-auth/admin')
        .set('Authorization', `Bearer ${fanToken}`)
        .expect(200);
    });
  });

  describe('Admin seed idempotency and safety', () => {
    it('creates admin, stays idempotent, preserves existing password, and refuses to promote FAN', async () => {
      // First run creates ADMIN
      const first = await seedAdmin(dataSource, {
        name: 'Seed Admin',
        email: 'SEED.ADMIN@Example.com',
        password: 'InitialAdminPassword!',
        bcryptRounds: 4,
      });
      expect(first.action).toBe('created');
      expect(first.email).toBe('seed.admin@example.com');

      const repo = dataSource.getRepository(User);
      const original = await repo
        .createQueryBuilder('user')
        .addSelect('user.passwordHash')
        .where('user.email = :email', { email: 'seed.admin@example.com' })
        .getOneOrFail();

      // Second run with different password skips without overwriting
      const second = await seedAdmin(dataSource, {
        name: 'Seed Admin',
        email: 'seed.admin@example.com',
        password: 'DifferentPassword123!',
        bcryptRounds: 4,
      });
      expect(second.action).toBe('skipped_existing_admin');

      const afterSecond = await repo
        .createQueryBuilder('user')
        .addSelect('user.passwordHash')
        .where('user.email = :email', { email: 'seed.admin@example.com' })
        .getOneOrFail();

      expect(afterSecond.passwordHash).toBe(original.passwordHash);
      expect(await repo.count({ where: { email: 'seed.admin@example.com' } })).toBe(1);

      // Existing FAN account must NOT be silently promoted
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Existing Fan', email: 'fan@example.com', password: 'FanPassword123!' })
        .expect(201);

      const refused = await seedAdmin(dataSource, {
        name: 'Attempted Promote',
        email: 'fan@example.com',
        password: 'NewAdminPassword123!',
        bcryptRounds: 4,
      });
      expect(refused.action).toBe('refused_existing_fan');

      const fanRow = await repo.findOneByOrFail({ email: 'fan@example.com' });
      expect(fanRow.role).toBe(UserRole.FAN);
    });
  });
});
