import 'reflect-metadata';
import * as path from 'path';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';
import { plainToInstance, Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength, MinLength, validateSync } from 'class-validator';
import { DataSource } from 'typeorm';
import { resolveDatabaseSsl, resolveDatabaseUrl } from '../../config/database.config';
import {
  MAX_EMAIL_LENGTH,
  MAX_NAME_LENGTH,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from '../../modules/auth/constants/auth.constants';
import { MaxUtf8Bytes } from '../../modules/auth/validators/max-utf8-bytes.validator';
import { User } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { normalizeEmail } from '../../modules/users/users.service';

export interface AdminSeedInput {
  name: string;
  email: string;
  password: string;
  bcryptRounds?: number;
}

export type AdminSeedResult =
  | { action: 'created'; email: string; id: string }
  | { action: 'skipped_existing_admin'; email: string; id: string }
  | { action: 'refused_existing_fan'; email: string; id: string };

class AdminSeedDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'ADMIN_NAME must not be empty' })
  @MaxLength(MAX_NAME_LENGTH)
  name!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeEmail(value) : value,
  )
  @IsString()
  @IsEmail({}, { message: 'ADMIN_EMAIL must be a valid email address' })
  @MaxLength(MAX_EMAIL_LENGTH)
  email!: string;

  @IsString()
  @IsNotEmpty({ message: 'ADMIN_PASSWORD is required' })
  @MinLength(MIN_PASSWORD_LENGTH, {
    message: `ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`,
  })
  @MaxUtf8Bytes(MAX_PASSWORD_BYTES, {
    message: `ADMIN_PASSWORD must not exceed ${MAX_PASSWORD_BYTES} bytes`,
  })
  password!: string;
}

export function validateAdminSeedInput(input: AdminSeedInput): AdminSeedDto {
  const dto = plainToInstance(AdminSeedDto, input);
  const errors = validateSync(dto);
  if (errors.length > 0) {
    const details = errors
      .map((err) => Object.values(err.constraints ?? {}).join(', '))
      .join('; ');
    throw new Error(`Admin seed validation failed: ${details}`);
  }
  return dto;
}

export async function seedAdmin(
  dataSource: DataSource,
  input: AdminSeedInput,
): Promise<AdminSeedResult> {
  const validated = validateAdminSeedInput(input);
  const bcryptRounds = input.bcryptRounds ?? 12;

  if (!Number.isInteger(bcryptRounds) || bcryptRounds < 4 || bcryptRounds > 15) {
    throw new Error('Admin seed validation failed: BCRYPT_ROUNDS must be an integer between 4 and 15');
  }

  const repository = dataSource.getRepository(User);
  const existing = await repository.findOne({
    where: { email: validated.email },
  });

  if (existing) {
    if (existing.role === UserRole.ADMIN) {
      return {
        action: 'skipped_existing_admin',
        email: existing.email,
        id: existing.id,
      };
    }

    // Never silently promote an existing FAN account or overwrite credentials
    return {
      action: 'refused_existing_fan',
      email: existing.email,
      id: existing.id,
    };
  }

  const passwordHash = await bcrypt.hash(validated.password, bcryptRounds);
  const adminUser = repository.create({
    name: validated.name,
    email: validated.email,
    passwordHash,
    role: UserRole.ADMIN,
  });

  const saved = await repository.save(adminUser);
  return {
    action: 'created',
    email: saved.email,
    id: saved.id,
  };
}

async function runCli(): Promise<void> {
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

  const name = process.env.ADMIN_NAME ?? '';
  const email = process.env.ADMIN_EMAIL ?? '';
  const password = process.env.ADMIN_PASSWORD ?? '';
  const bcryptRounds = Number(process.env.BCRYPT_ROUNDS ?? 12);

  // Validate before opening database connection
  validateAdminSeedInput({ name, email, password, bcryptRounds });

  const url = resolveDatabaseUrl(process.env);
  const ssl = resolveDatabaseSsl(url, process.env.DATABASE_SSL);

  const dataSource = new DataSource({
    type: 'postgres',
    url,
    ssl: ssl ? { rejectUnauthorized: false } : false,
    synchronize: false,
    entities: [User],
  });

  try {
    await dataSource.initialize();
    const result = await seedAdmin(dataSource, { name, email, password, bcryptRounds });

    if (result.action === 'created') {
      console.log(`Admin account created for ${result.email} (id: ${result.id})`);
    } else if (result.action === 'skipped_existing_admin') {
      console.log(
        `Admin account already exists for ${result.email} (id: ${result.id}); no changes made.`,
      );
    } else {
      console.error(
        `Refused to promote existing FAN account (${result.email}) to ADMIN. No changes made.`,
      );
      process.exitCode = 1;
    }
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  }
}

if (require.main === module) {
  runCli().catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : 'Admin seed failed unexpectedly',
    );
    process.exit(1);
  });
}
