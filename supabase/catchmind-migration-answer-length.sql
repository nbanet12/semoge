-- 정답 글자 수만 플레이 화면에 노출 (단어 본문은 비공개 유지).
-- 이미 catchmind_get_game 이 있는 DB에 적용. Supabase SQL 편집기에서 한 번 실행.

drop function if exists public.catchmind_get_game(uuid);

create or replace function public.catchmind_get_game(p_id uuid)
returns table (
  id uuid,
  created_at timestamptz,
  author_display_name text,
  drawing_storage_path text,
  status text,
  solved_by_display_name text,
  solved_at timestamptz,
  answer_text text,
  correct_solver_count integer,
  hint_text text,
  answer_length integer
)
language sql
security definer
set search_path = public
stable
as $$
  select
    g.id,
    g.created_at,
    g.author_display_name,
    g.drawing_storage_path,
    g.status,
    g.solved_by_display_name,
    g.solved_at,
    null::text as answer_text,
    coalesce(
      (
        select count(*)::integer
        from public.catchmind_guesses cg
        where cg.game_id = g.id
          and cg.is_correct
      ),
      0
    ) as correct_solver_count,
    nullif(trim(g.hint_text), '') as hint_text,
    char_length(trim(g.answer_text))::integer as answer_length
  from public.catchmind_games g
  where g.id = p_id;
$$;

grant execute on function public.catchmind_get_game(uuid) to anon, authenticated;
