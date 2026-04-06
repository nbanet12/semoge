-- 목록 RPC: 현재 닉네임(p_viewer) 기준 viewer_has_solved 추가
drop function if exists public.catchmind_list_games();
drop function if exists public.catchmind_list_games(text);

create or replace function public.catchmind_list_games(p_viewer text default null)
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
  has_hint boolean,
  viewer_has_solved boolean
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
    (coalesce(trim(g.hint_text), '') <> '') as has_hint,
    (
      coalesce(trim(p_viewer), '') <> ''
      and exists (
        select 1
        from public.catchmind_guesses cg
        where cg.game_id = g.id
          and cg.is_correct
          and trim(cg.guesser_display_name) = trim(p_viewer)
      )
    ) as viewer_has_solved
  from public.catchmind_games g
  order by g.created_at desc;
$$;

grant execute on function public.catchmind_list_games(text) to anon, authenticated;
