#!/usr/bin/env bash
# 라이어 게임 API(liar-server) 실행. 저장소 루트에서: ./.run.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GRADLEW="$ROOT/liar-server/gradlew"

cd "$ROOT"

if [[ ! -x "$GRADLEW" ]]; then
  echo "liar-server/gradlew 가 없습니다. 저장소를 올바르게 받았는지 확인하세요." >&2
  exit 1
fi

echo "→ 키워드 export (export:liar-keywords)"
npm run export:liar-keywords

echo "→ liar-server 기동 (./gradlew bootRun, 포트 8080)"
cd "$ROOT/liar-server"
exec ./gradlew bootRun
