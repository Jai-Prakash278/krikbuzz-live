import 'reflect-metadata';
import * as path from 'path';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { resolveDatabaseSsl, resolveDatabaseUrl } from '../config/database.config';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const url = resolveDatabaseUrl(process.env);
const ssl = resolveDatabaseSsl(url, process.env.DATABASE_SSL);

export const AppDataSource = new DataSource({
  type: 'postgres',
  url,
  ssl: ssl ? { rejectUnauthorized: false } : false,
  synchronize: false,
  logging: process.env.NODE_ENV === 'development' ? ['error', 'warn', 'migration'] : ['error'],
  entities: [path.join(__dirname, '../**/*.entity{.ts,.js}')],
  migrations: [path.join(__dirname, 'migrations/*{.ts,.js}')],
  migrationsTableName: 'typeorm_migrations',
});

export default AppDataSource;
