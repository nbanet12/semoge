export type GamePhase =
  | "LOBBY"
  | "SPEAKING"
  | "DISCUSSION"
  | "DECISION_VOTE"
  | "LIAR_VOTE"
  | "REVEAL"
  | "LIAR_KEYWORD_GUESS"
  | "ENDED";

export type LiarPlayerRow = {
  playerId: string;
  displayName: string;
  host: boolean;
  joinOrder: number;
};

export type LiarSpeechRow = {
  playerId: string;
  displayName: string;
  text: string;
  sequence: number;
};

export type LiarChatRow = {
  playerId: string;
  displayName: string;
  text: string;
  atEpochMs: number;
};

export type LiarYouSnapshot = {
  playerId: string;
  selectedSubject: string | null;
  keyword: string | null;
  liar: boolean;
  liarMessage: string | null;
  canSpeak: boolean;
  /** true면 이 클라이언트만 주제 투표 화면(다른 사람은 아직 결과/대기 화면일 수 있음) */
  returnedToLobbyAfterGame?: boolean;
};

export type LiarRoomSummary = {
  code: string;
  roomName: string;
  phase: GamePhase;
  playerCount: number;
  spectatorCount: number;
};

export type LiarRoomSnapshot = {
  code: string;
  /** 구버전 서버 응답에는 없을 수 있음 */
  roomName?: string;
  phase: GamePhase;
  version: number;
  spectator: boolean;
  hostPlayerId: string;
  players: LiarPlayerRow[];
  spectators: LiarPlayerRow[];
  readyByPlayerId: Record<string, boolean>;
  /** LOBBY: 주제별 득표 수(구버전 서버에는 없을 수 있음) */
  subjectVoteCounts?: Record<string, number>;
  winningSubject: string | null;
  currentSpeakerPlayerId: string | null;
  /** SPEAKING: 현재 차례 발언 마감 시각(ms). 서버 기준, 차례마다 갱신. */
  speakTurnDeadlineEpochMs?: number | null;
  /** DISCUSSION: 토론 종료 시각(ms). 이후 서버가 진행 투표 단계로 전환 */
  discussionDeadlineEpochMs?: number | null;
  speeches: LiarSpeechRow[];
  chat: LiarChatRow[];
  /** DECISION_VOTE: playerId -> MORE_SPEAK | END_GAME */
  decisionVotes?: Record<string, string>;
  /** LIAR_VOTE·REVEAL·ENDED: 투표자 -> 지목 */
  liarVotes?: Record<string, string>;
  nominatedPlayerId?: string | null;
  trueLiarPlayerId?: string | null;
  revealDeadlineEpochMs?: number | null;
  /** ENDED: 지명 실패 후 라이어 제시어 맞추기 성공 여부. 지명 성공 종료면 null/undefined */
  liarKeywordGuessWon?: boolean | null;
  you: LiarYouSnapshot;
};

export type CreateRoomResponse = {
  roomCode: string;
  playerId: string;
  host: boolean;
};
