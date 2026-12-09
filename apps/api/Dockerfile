FROM node:22-alpine

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm install --frozen-lockfile --filter @rulmark/api...
RUN pnpm --filter @rulmark/shared build
RUN mkdir -p /app/apps/api/data

ENV NODE_ENV=production
ENV PORT=8787
ENV DATABASE_DRIVER=sqlite
ENV DATABASE_URL=file:/app/apps/api/data/rulmark.db

EXPOSE 8787

CMD ["pnpm", "--filter", "@rulmark/api", "exec", "tsx", "src/index.ts"]
