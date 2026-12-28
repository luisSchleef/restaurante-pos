FROM oven/bun:1.5.0-alpine AS web-build
WORKDIR /app

COPY package.json bun.lock bunfig.toml tsconfig.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/impresion/package.json apps/impresion/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json

RUN bun install --frozen-lockfile --ignore-scripts

COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN bun run build:web

FROM oven/bun:1.5.0-alpine AS prod-deps
WORKDIR /app

COPY package.json bun.lock bunfig.toml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/impresion/package.json apps/impresion/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/database/package.json packages/database/package.json

RUN bun install --production --frozen-lockfile --ignore-scripts

FROM oven/bun:1.5.0-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV HOST=0.0.0.0
ENV WEB_DIST_DIR=/app/apps/web/dist

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod-deps /app/apps/impresion/node_modules ./apps/impresion/node_modules
COPY --from=prod-deps /app/packages/database/node_modules ./packages/database/node_modules
COPY package.json bunfig.toml tsconfig.json ./
COPY packages/contracts ./packages/contracts
COPY packages/database ./packages/database
COPY apps/api ./apps/api
COPY apps/impresion ./apps/impresion
COPY --from=web-build /app/apps/web/dist ./apps/web/dist

USER bun
EXPOSE 3001

CMD ["sh", "-c", "bun packages/database/src/migrate.ts && bun packages/database/src/seed.ts && exec bun apps/api/src/index.ts"]
