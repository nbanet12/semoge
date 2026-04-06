import {
  CATCHMIND_BUCKET,
  getSupabase,
} from "../lib/supabaseClient";
import type { CatchmindGameRow, CatchmindGuessRow } from "./types";

export async function listCatchmindGames(
  viewerDisplayName?: string,
): Promise<CatchmindGameRow[]> {
  const sb = getSupabase();
  const v = viewerDisplayName?.trim();
  const { data, error } = await sb.rpc("catchmind_list_games", {
    p_viewer: v && v.length > 0 ? v : null,
  });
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
  /** 선택. 비우면 저장하지 않음 */
  hintText?: string;
  /** 선택. 비우면 없음 — 기존 문제와 동일하게 닉네임만으로 삭제 */
  authorDeletePassword?: string;
}): Promise<void> {
  const sb = getSupabase();
  const hint = params.hintText?.trim();
  const delPass = params.authorDeletePassword?.trim();
  const { error } = await sb.from("catchmind_games").insert({
    id: params.id,
    author_display_name: params.authorDisplayName,
    answer_text: params.answerText.trim(),
    drawing_storage_path: params.drawingStoragePath,
    ...(hint ? { hint_text: hint } : {}),
    ...(delPass ? { author_delete_password: delPass } : {}),
    status: "open",
  });
  if (error) throw error;
}

export type DeleteCatchmindGameResult =
  | { ok: true }
  | { ok: false; error: string };

export async function deleteCatchmindGame(params: {
  gameId: string;
  authorDisplayName: string;
  /** requires_delete_password 일 때 필요 */
  password?: string;
}): Promise<DeleteCatchmindGameResult> {
  const sb = getSupabase();
  const { data, error } = await sb.rpc("catchmind_delete_game", {
    p_game_id: params.gameId,
    p_author_display_name: params.authorDisplayName,
    p_password: params.password ?? "",
  });
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  if (!row || row.ok !== true) {
    const err =
      typeof row?.error === "string" ? row.error : "delete_failed";
    return { ok: false, error: err };
  }
  return { ok: true };
}

export async function removeDrawingFromStorage(storagePath: string): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.storage
    .from(CATCHMIND_BUCKET)
    .remove([storagePath]);
  if (error) throw error;
}

export type SubmitGuessResult =
  | {
      ok: true;
      correct: boolean;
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
  if (row.correct === true) {
    return { ok: true, correct: true };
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
