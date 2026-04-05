import {
  CATCHMIND_BUCKET,
  getSupabase,
} from "../lib/supabaseClient";
import type { CatchmindGameRow, CatchmindGuessRow } from "./types";

export async function listCatchmindGames(): Promise<CatchmindGameRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("catchmind_list_games");
  if (error) throw error;
  return (data ?? []) as CatchmindGameRow[];
}

export async function getCatchmindGame(
  id: string,
): Promise<CatchmindGameRow | null> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("catchmind_get_game", {
    p_id: id,
  });
  if (error) throw error;
  const rows = (data ?? []) as CatchmindGameRow[];
  return rows[0] ?? null;
}

export function getDrawingPublicUrl(storagePath: string): string {
  const sb = getSupabase();
  const { data } = sb.storage
    .from(CATCHMIND_BUCKET)
    .getPublicUrl(storagePath);
  return data.publicUrl;
}

export async function uploadDrawing(
  gameId: string,
  blob: Blob,
): Promise<string> {
  const sb = getSupabase();
  const ext = blob.type.includes("webp") ? "webp" : "png";
  const path = `${gameId}.${ext}`;
  const { error } = await sb.storage.from(CATCHMIND_BUCKET).upload(path, blob, {
    contentType: blob.type || `image/${ext}`,
    upsert: true,
  });
  if (error) throw error;
  return path;
}

export async function createCatchmindGame(params: {
  id: string;
  authorDisplayName: string;
  answerText: string;
  drawingStoragePath: string;
}): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from("catchmind_games").insert({
    id: params.id,
    author_display_name: params.authorDisplayName,
    answer_text: params.answerText.trim(),
    drawing_storage_path: params.drawingStoragePath,
    status: "open",
  });
  if (error) throw error;
}

export type SubmitGuessResult =
  | {
      ok: true;
      correct: boolean;
      alreadySolved?: boolean;
      answer?: string;
      solvedBy?: string | null;
    }
  | { ok: false; error: string };

export async function submitCatchmindGuess(params: {
  gameId: string;
  guesserDisplayName: string;
  guessText: string;
}): Promise<SubmitGuessResult> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("catchmind_submit_guess", {
    p_game_id: params.gameId,
    p_guesser: params.guesserDisplayName,
    p_guess: params.guessText,
  });
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  if (!row || row.ok !== true) {
    const err =
      typeof row?.error === "string" ? row.error : "submit_failed";
    return { ok: false, error: err };
  }
  const answer = typeof row.answer === "string" ? row.answer : undefined;
  const solvedBy =
    typeof row.solved_by === "string" ? row.solved_by : undefined;
  if (row.already_solved === true) {
    return {
      ok: true,
      correct: true,
      alreadySolved: true,
      answer,
      solvedBy: solvedBy ?? null,
    };
  }
  if (row.correct === true) {
    return {
      ok: true,
      correct: true,
      answer,
      solvedBy: solvedBy ?? params.guesserDisplayName,
    };
  }
  return { ok: true, correct: false };
}

export async function listGuessesForGame(
  gameId: string,
): Promise<CatchmindGuessRow[]> {
  const sb = getSupabase();
  const { data, error } = await sb
    .from("catchmind_guesses")
    .select("*")
    .eq("game_id", gameId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CatchmindGuessRow[];
}
