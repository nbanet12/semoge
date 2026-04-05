export type CatchmindGameStatus = "open" | "solved";

export type CatchmindGameRow = {
  id: string;
  created_at: string;
  author_display_name: string;
  drawing_storage_path: string;
  status: CatchmindGameStatus;
  solved_by_display_name: string | null;
  solved_at: string | null;
  /** `catchmind_list_games` / `catchmind_get_game` 전용 — 풀리기 전에는 항상 null */
  answer_text: string | null;
};

export type CatchmindGuessRow = {
  id: string;
  created_at: string;
  game_id: string;
  guesser_display_name: string;
  guess_text: string;
  is_correct: boolean;
};
