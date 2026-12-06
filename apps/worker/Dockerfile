FROM node:22-alpine AS build
WORKDIR /app
COPY . .
RUN corepack enable 2>/dev/null || true
RUN npm install -g pnpm@10.17.1 --prefix /usr/local 2>/dev/null || true
RUN pnpm install --frozen-lockfile --filter @hs/worker...
# Build the worker and the workspace packages it consumes. The worker imports
# `@hs/backend` and `@hs/domain` through their package entry points, which point
# at each package's `dist/`; nothing may resolve to TypeScript sources at run
# time, so the dependencies' builds must exist before the worker's.
RUN pnpm --filter @hs/worker... build
# Self-contained runtime tree: worker dist, its dependencies and the workspace
# packages' dist, with the source folders removed.
RUN pnpm --filter @hs/worker deploy --prod --legacy /out \
    && rm -rf /out/src /out/test /out/tsconfig.json /out/tsconfig.build.json /out/vitest.config.ts

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /out ./
CMD ["node", "dist/main.js"]
