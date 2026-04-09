export type GamePhase = "LOBBY" | "SPEAKING" | "DISCUSSION" | "ENDED";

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
};

export type LiarRoomSnapshot = {
  code: string;
  phase: GamePhase;
  version: number;
  spectator: boolean;
  hostPlayerId: string;
  players: LiarPlayerRow[];
  spectators: LiarPlayerRow[];
  readyByPlayerId: Record<string, boolean>;
  winningSubject: string | null;
  currentSpeakerPlayerId: string | null;
  speeches: LiarSpeechRow[];
  chat: LiarChatRow[];
  you: LiarYouSnapshot;
};

export type CreateRoomResponse = {
  roomCode: string;
  playerId: string;
  host: boolean;
};
