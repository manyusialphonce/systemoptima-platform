import path from 'path';
import { isPostgresConfigured } from '../../src/db/index.ts';
import { APP_CONFIG } from '../config.js';
import { LocalFileRepository } from './localFileRepository.js';
import { PostgresRepository } from './postgresRepository.js';
import type { SystemOptimaRepository } from './repository.js';

function selectRepository(): SystemOptimaRepository {
  const explicit = process.env.STORAGE_BACKEND?.toLowerCase().trim();
  const isTestEnv = process.env.NODE_ENV === 'test';

  if (explicit === 'local' || (isTestEnv && explicit !== 'postgres')) {
    const dataFile = process.env.DATA_FILE_PATH
      ? path.resolve(process.cwd(), process.env.DATA_FILE_PATH)
      : APP_CONFIG.dataFilePath;
    return new LocalFileRepository(dataFile);
  }

  if (explicit === 'postgres' || isPostgresConfigured()) {
    return new PostgresRepository();
  }

  return new LocalFileRepository(APP_CONFIG.dataFilePath);
}

/**
 * Singleton repository factory.
 * Automatically uses Cloud SQL PostgreSQL when SQL_* runtime variables are present
 * (outside isolated test runs), and falls back to LocalFileRepository otherwise.
 */
export const repository: SystemOptimaRepository = selectRepository();

export type { SystemOptimaRepository };
