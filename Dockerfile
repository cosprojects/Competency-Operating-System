# AXIONA Beta 1 — production image.
# Публичная сборка: docker build --build-arg RELEASE_BUILD=release:build .
# Черновой preview: по умолчанию release:build:draft.

FROM node:24-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json ./
COPY apps/web/package.json apps/web/package.json
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run db:generate
ARG RELEASE_BUILD=release:build:draft
# APP_URL нужен на этапе сборки: robots/sitemap статически генерируются с доменом контура.
ARG APP_URL=https://app.axiona.world
ENV APP_URL=${APP_URL}
RUN npm run ${RELEASE_BUILD}
RUN npm --workspace apps/web run build

FROM node:24-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/apps/web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/package.json /app/package.json
COPY --from=builder /app/apps/web/package.json ./package.json
COPY --from=builder /app/apps/web/.next ./.next
COPY --from=builder /app/apps/web/public ./public
COPY --from=builder /app/release/beta-1.json /app/apps/web/release/beta-1.json
COPY --from=builder /app/release/beta-1-source-review.json /app/apps/web/release/beta-1-source-review.json
COPY --from=builder /app/src/methodology/v1/competency/model/competencies.json /app/apps/web/src/methodology/v1/competency/model/competencies.json
COPY --from=builder /app/src/methodology/v1/competency/model/professions.json /app/apps/web/src/methodology/v1/competency/model/professions.json
COPY --from=builder /app/src/methodology/v1/matrix/content/competencies.json /app/apps/web/src/methodology/v1/matrix/content/competencies.json
COPY --from=builder /app/src/methodology/v1/competency/catalog/it.json /app/apps/web/src/methodology/v1/competency/catalog/it.json
COPY --from=builder /app/src/methodology/v1/learning-sources/registry.json /app/apps/web/src/methodology/v1/learning-sources/registry.json
EXPOSE 3000
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3000"]
