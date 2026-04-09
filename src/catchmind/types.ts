export type CatchmindGameStatus = "open" | "solved";

export type CatchmindAuthorNoteKind = "comment" | "hint";

export type CatchmindAuthorNote = {
  id: string;
  created_at: string;
  kind: CatchmindAuthorNoteKind;
  body: string;
};

export type CatchmindGameRow = {
  id: string;
  created_at: string;
  author_display_name: string;
  drawing_storage_path: string;
  status: CatchmindGameStatus;
  solved_by_display_name: string | null;
  solved_at: string | null;
  /** API에서 항상 비공개(null). DB 스키마 호환용 필드 */
  answer_text: string | null;
  /** 정답을 맞춘 제출 수(행 기준). 누구나 계속 도전 가능 */
  correct_solver_count?: number;
  /** 목록 RPC: 힌트 문구 유무(본문은 비공개) */
  has_hint?: boolean;
  /** 목록 RPC: p_viewer(현재 닉네임)가 정답을 맞춘 적 있으면 true */
  viewer_has_solved?: boolean;
  /** 단건 RPC: 출제자가 남긴 힌트(없으면 null) */
  hint_text?: string | null;
  /** 단건 RPC: 정답 trim 기준 글자 수(본문 비공개) */
  answer_length?: number;
  /** 단건 RPC: 삭제 시 비밀번호 필요 여부(실제 비밀번호 값은 내려오지 않음) */
  requires_delete_password?: boolean;
  /** 붐업(추천) 수 */
  boom_up_count?: number;
  /** 붐따(비추천) 수 */
  boom_dda_count?: number;
  /** 현재 투표자(p_voter_id)의 선택 — 단건 get만 */
  viewer_reaction?: "up" | "down" | null;
  /** 출제자가 올린 댓글·추가 힌트 — 단건 get만 */
  author_notes?: CatchmindAuthorNote[];
};

export type CatchmindGuessRow = {
  id: string;
  created_at: string;
  game_id: string;
  guesser_display_name: string;
  guess_text: string;
  is_correct: boolean;
};
