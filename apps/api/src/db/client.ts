import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import type { Client } from '@libsql/client';
import { neon } from '@neondatabase/serverless';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import { type NeonHttpDatabase, drizzle as drizzleNeon } from 'drizzle-orm/neon-http';
import { bootstrapSqliteSchema } from './bootstrap.js';
import { pgSchema } from './schema.pg.js';
import { sqliteSchema } from './schema.sqlite.js';

export type DatabaseDriver = 'sqlite' | 'postgres';

export type SqliteDatabase = {
  driver: 'sqlite';
  db: LibSQLDatabase<typeof sqliteSchema>;
  schema: typeof sqliteSchema;
  client: Client;
  ready: Promise<void>;
  close: () => void;
};

export type PostgresDatabase = {
  driver: 'postgres';
  db: NeonHttpDatabase<typeof pgSchema>;
  schema: typeof pgSchema;
  ready: Promise<void>;
  close: () => void;
};

export type AppDatabase = SqliteDatabase | PostgresDatabase;

export interface CreateDatabaseOptions {
  driver?: DatabaseDriver;
  url?: string;
}

function resolveDriver(
  explicit?: DatabaseDriver,
  explicitUrl?: string,
): DatabaseDriver {
  if (explicit === 'postgres' || explicit === 'sqlite') {
    return explicit;
  }
  if (process.env.DATABASE_DRIVER === 'postgres') {
    return 'postgres';
  }
  if (process.env.DATABASE_DRIVER === 'sqlite') {
    return 'sqlite';
  }
  const candidateUrl = explicitUrl ?? process.env.DATABASE_URL ?? '';
  if (
    candidateUrl.startsWith('postgres://') ||
    candidateUrl.startsWith('postgresql://')
  ) {
    return 'postgres';
  }
  return 'sqlite';
}

function ensureSqliteDirectory(url: string): boolean {
  if (url === ':memory:' || url.startsWith('file::memory:')) {
    return false;
  }
  if (!url.startsWith('file:')) {
    return false;
  }
  const rawPath = url.slice('file:'.length).split('?')[0] ?? '';
  if (!rawPath || rawPath === ':memory:') {
    return false;
  }
  mkdirSync(dirname(rawPath), { recursive: true });
  return true;
}

export function createDatabase(
  options: CreateDatabaseOptions = {},
): AppDatabase {
  const driver = resolveDriver(options.driver, options.url);

  if (driver === 'postgres') {
    const url = options.url ?? process.env.DATABASE_URL;
    if (!url) {
      throw new Error(
        'DATABASE_URL is required when DATABASE_DRIVER is set to postgres',
      );
    }
    const sql = neon(url);
    const db = drizzleNeon(sql, { schema: pgSchema });
    return {
      driver: 'postgres',
      db,
      schema: pgSchema,
      ready: Promise.resolve(),
      close: () => {},
    };
  }

  const url = options.url ?? process.env.DATABASE_URL ?? 'file:./data/rulmark.db';
  if (process.env.VERCEL === '1') {
    throw new Error(
      'SQLite file storage is not available on Vercel. Set DATABASE_DRIVER=postgres and DATABASE_URL in Vercel Environment Variables.',
    );
  }
  const isFileBacked = ensureSqliteDirectory(url);
  const require = createRequire(import.meta.url);
  const libsqlPkg = ['@libsql', 'client'].join('/');
  const drizzleLibsqlPkg = ['drizzle-orm', 'libsql'].join('/');
  const { createClient } = require(libsqlPkg) as typeof import('@libsql/client');
  const { drizzle: drizzleLibsql } = require(drizzleLibsqlPkg) as typeof import('drizzle-orm/libsql');
  const client = createClient({ url });
  const db = drizzleLibsql(client, { schema: sqliteSchema });
  const ready = bootstrapSqliteSchema(client, isFileBacked);

  return {
    driver: 'sqlite',
    db,
    schema: sqliteSchema,
    client,
    ready,
    close: () => {
      client.close();
    },
  };
}
