FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build
FROM node:22-alpine
WORKDIR /app
RUN apk add --no-cache curl
ENV NODE_ENV=production PORT=3000
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
RUN mkdir -p /app/uploads && chown node:node /app/uploads
ENV UPLOAD_DIR=/app/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=10s --start-period=90s --retries=6 CMD curl --fail --silent --show-error --max-time 8 "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1
CMD ["node","server/index.js"]
