import { defineConfig } from 'drizzle-kit';

const driver = process.env.DATABASE_DRIVER === 'postgres' ? 'postgres' : 'sqlite';

export default defineConfig(
  driver === 'postgres'
    ? {
        schema: './src/db/schema.pg.ts',
        out: './drizzle/pg',
        dialect: 'postgresql',
        dbCredentials: {
          url: process.env.DATABASE_URL ?? '',
        },
      }
    : {
        schema: './src/db/schema.sqlite.ts',
        out: './drizzle/sqlite',
        dialect: 'sqlite',
        dbCredentials: {
          url: process.env.DATABASE_URL ?? 'file:./data/rulmark.db',
        },
      },
);
