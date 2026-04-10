# 빌드 (package-lock.json 없으면 npm install 로 해결 — 있으면 커밋 권장)
# VITE_* 는 이 단계에서 번들에 들어갑니다. runner 의 environment 만으로는 주입되지 않습니다.
# 라이어 백엔드(liar-server)는 이 이미지에 포함하지 않습니다.
FROM node:20-alpine AS builder
WORKDIR /app

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_RELAY_RANKINGS_API
ARG VITE_LIAR_API_URL
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
ENV VITE_RELAY_RANKINGS_API=$VITE_RELAY_RANKINGS_API
ENV VITE_LIAR_API_URL=$VITE_LIAR_API_URL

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
