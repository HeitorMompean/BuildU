FROM node:22-alpine AS build
WORKDIR /app
COPY . .
RUN corepack enable 2>/dev/null || true
RUN npm install -g pnpm@10.17.1 --prefix /usr/local 2>/dev/null || true
RUN pnpm install --frozen-lockfile --filter @hs/api...
# Build the API and the workspace packages it consumes. The API imports
# `@hs/backend` and `@hs/domain` through their package entry points, which point
# at each package's `dist/`; nothing may resolve to TypeScript sources at run
# time, so the dependencies' builds must exist before the API's.
RUN pnpm --filter @hs/api... build
# Self-contained runtime tree: API dist, its dependencies and the workspace
# packages' dist, with the source folders removed.
RUN pnpm --filter @hs/api deploy --prod --legacy /out \
    && rm -rf /out/src /out/test /out/tsconfig.json /out/tsconfig.build.json /out/vitest.config.ts

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=build /out ./
EXPOSE 8080
CMD ["node", "dist/main.js"]
