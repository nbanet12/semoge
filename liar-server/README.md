# 라이어 게임 API (Spring Boot)

`data/keywords.ts`를 `keywords.json`으로 내보낸 뒤 클래스패스에서 로드합니다.

## 사전 준비

```bash
# 저장소 루트에서
npm run export:liar-keywords
```

## 실행

Gradle(권장, 저장소에 `gradlew` 포함):

```bash
cd liar-server
./gradlew bootRun
```

또는 Maven:

```bash
cd liar-server
mvn spring-boot:run
```

저장소 루트에서 한 번에(키워드 export + 서버):

```bash
./.run.sh
```

기본 포트: **8080**

## 클라이언트 연동

Vite 개발 서버에서는 `.env.local` 등에 다음을 두세요.

```env
VITE_LIAR_API_URL=http://localhost:8080
```

## API 요약

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET | `/api/liar/subjects` | 주제 목록 |
| GET | `/api/liar/rooms` | 열린 방 목록 (`code`, `roomName`, `phase`, `playerCount`, `spectatorCount`) |
| POST | `/api/liar/rooms` | 방 생성 (body: `displayName`, `playerId`, 선택 `roomName`) |
| POST | `/api/liar/rooms/{code}/join` | 입장 (진행 중이면 관전) |
| GET | `/api/liar/rooms/{code}?playerId=` | 상태 스냅샷 |
| GET | `/api/liar/rooms/{code}/stream` | SSE (`tick` 이벤트) |
| POST | `/api/liar/rooms/{code}/ready` | 준비 + 주제 선택 |
| POST | `/api/liar/rooms/{code}/start` | 방장만, 게임 시작 |
| POST | `/api/liar/rooms/{code}/speak` | 순서 발언 |
| POST | `/api/liar/rooms/{code}/chat` | 논의 단계 채팅 |

`playerId`는 최소 8자 문자열(클라이언트는 UUID 권장)입니다.

## 구현 범위 (현재)

- 로비 · 준비(다수결 주제) · 키워드/라이어 배정 · 순차 발언 · 자유 논의 채팅
- 라이어 지목·연장 투표·타이머 등은 추후 확장
