# ─────────────────────────────────────────────────────────────
#  رایوانا (Rayvana) — تصویر خودمیزبان (Self-hosted image)
#  یک سرویس واحد: Angular SPA + Express API + دیتابیس PGlite
#  قابل اجرا روی سرور شخصی، داخل شبکه‌ی داخلی، بدون اینترنت بیرونی.
# ─────────────────────────────────────────────────────────────

# ---------- مرحله‌ی ساخت ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV CI=true

COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY web/package.json web/package.json
RUN npm ci

COPY . .
RUN npm run build

# ---------- مرحله‌ی اجرا ----------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app/server
ENV NODE_ENV=production \
    PORT=8080 \
    WEB_DIST=/app/web/dist/browser \
    PGLITE_DIR=/data/pg

COPY package.json package-lock.json /app/
COPY server/package.json /app/server/package.json
COPY web/package.json /app/web/package.json
RUN cd /app && npm ci --omit=dev

COPY --from=build /app/server/dist /app/server/dist
COPY --from=build /app/web/dist /app/web/dist
COPY shared /app/shared
COPY server/migrations /app/server/migrations

RUN mkdir -p /data && chown -R node:node /data
USER node

EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server/src/index.js"]
