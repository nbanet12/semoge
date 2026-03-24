# 빌드
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# 실행 (Node가 dist + 랭킹 API 제공)
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4173

COPY --from=builder /app/dist ./dist
COPY server.mjs ./

EXPOSE 4173

# 랭킹 파일 영구 저장 예:
#   -e RELAY_RANKINGS_FILE=/data/relay-rankings.json -v kkodle-data:/data
CMD ["node", "server.mjs"]
