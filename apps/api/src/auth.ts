import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type { LibSQLDatabase } from 'drizzle-orm/libsql';
import type { NeonHttpDatabase } from 'drizzle-orm/neon-http';
import type { DatabaseDriver } from './db/client.js';
import { pgSchema } from './db/schema.pg.js';
import { sqliteSchema } from './db/schema.sqlite.js';

export interface CreateAuthOptions {
  secret?: string;
  baseURL?: string;
  trustedOrigins?: string[];
  githubClientId?: string;
  githubClientSecret?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  emailVerified: boolean;
}

function resolveTrustedOrigins(
  baseURL: string,
  explicit?: string[],
): string[] {
  const envOrigins = (process.env.WEB_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const origins = new Set<string>([
    ...(explicit ?? envOrigins),
    baseURL,
  ]);

  if (baseURL.startsWith('http://localhost')) {
    origins.add('http://localhost');
  }

  return Array.from(origins);
}

export function createAuth(
  db: LibSQLDatabase<typeof sqliteSchema> | NeonHttpDatabase<typeof pgSchema>,
  driver: DatabaseDriver,
  options: CreateAuthOptions = {},
) {
  const schema = driver === 'postgres' ? pgSchema : sqliteSchema;
  const baseURL =
    options.baseURL ??
    process.env.BETTER_AUTH_URL ??
    'http://localhost:8787';
  const secret =
    options.secret ??
    process.env.BETTER_AUTH_SECRET ??
    'rulmark-dev-secret-change-me-at-least-32-chars';

  const githubClientId = (
    options.githubClientId ??
    process.env.GITHUB_CLIENT_ID ??
    ''
  ).trim();
  const githubClientSecret = (
    options.githubClientSecret ??
    process.env.GITHUB_CLIENT_SECRET ??
    ''
  ).trim();

  const socialProviders =
    githubClientId.length > 0 && githubClientSecret.length > 0
      ? {
          github: {
            clientId: githubClientId,
            clientSecret: githubClientSecret,
          },
        }
      : undefined;

  return betterAuth({
    basePath: '/api/auth',
    baseURL,
    secret,
    trustedOrigins: resolveTrustedOrigins(baseURL, options.trustedOrigins),
    database: drizzleAdapter(db, {
      provider: driver === 'postgres' ? 'pg' : 'sqlite',
      schema,
    }),
    emailAndPassword: {
      enabled: true,
    },
    ...(socialProviders ? { socialProviders } : {}),
  });
}

export type AppAuth = ReturnType<typeof createAuth>;

export async function getSessionUser(
  auth: AppAuth,
  req: Request,
): Promise<SessionUser | null> {
  const sessionResult = await auth.api.getSession({
    headers: req.headers,
  });

  if (!sessionResult?.user) {
    return null;
  }

  return {
    id: sessionResult.user.id,
    email: sessionResult.user.email,
    name: sessionResult.user.name,
    image: sessionResult.user.image ?? null,
    emailVerified: Boolean(sessionResult.user.emailVerified),
  };
}
