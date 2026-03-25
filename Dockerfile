# 빌드 (package-lock.json 없으면 npm install 로 해결 — 있으면 커밋 권장)
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json ./
RUN npm install

COPY . .
RUN npm run build

# 실행 (Node가 dist + 랭킹 API 제공)
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4173

COPY --from=builder /app/dist ./dist
COPY server.mjs relay-rankings-logic.mjs ./

EXPOSE 4173

CMD ["node", "server.mjs"]
