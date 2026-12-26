FROM node:24-bookworm-slim AS builder
WORKDIR /app
RUN npm install -g pnpm@11
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && chmod +x dist/cli.js
# Keep only what runs: no development tools, and no other platforms' engine files.
RUN rm -rf node_modules && pnpm install --prod --frozen-lockfile \
  && cd node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v* \
  && find . -mindepth 2 -maxdepth 2 ! -path "./linux/$(node -p process.arch)" -exec rm -rf {} +

FROM node:24-bookworm-slim
LABEL org.opencontainers.image.source=https://github.com/vinnyvinnyvinny/local-speak \
      org.opencontainers.image.licenses=MIT
WORKDIR /app
# ffmpeg makes the MP3 and Opus files, and reads recordings of voices.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
COPY LICENSE THIRD-PARTY-NOTICES.txt ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
RUN ln -s /app/dist/cli.js /usr/local/bin/speak

ENV PORT=9879
ENV HOST=0.0.0.0
ENV SPEAK_CACHE_DIR=/data/models
ENV SPEAK_VOICES_DIR=/data/voices

# Run as the unprivileged "node" user (uid 1000).
RUN mkdir -p /data/models /data/voices && chown -R node:node /data
USER node

VOLUME ["/data/models", "/data/voices"]
EXPOSE 9879

# Speech is made in its own process, so /health answers meanwhile. The timeout allows for a busy CPU.
HEALTHCHECK --interval=30s --timeout=20s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist/index.js"]
