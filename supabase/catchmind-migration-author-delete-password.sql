-- 출제자 삭제용 비밀번호(선택) + catchmind_delete_game RPC
alter table public.catchmind_games
  add column if not exists author_delete_password text;

drop function if exists public.catchmind_get_game(uuid);
drop function if exists public.catchmind_delete_game(uuid, text, text);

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
  answer_length integer,
  requires_delete_password boolean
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
    char_length(trim(g.answer_text))::integer as answer_length,
    (coalesce(trim(g.author_delete_password), '') <> '') as requires_delete_password
  from public.catchmind_games g
  where g.id = p_id;
$$;

grant execute on function public.catchmind_get_game(uuid) to anon, authenticated;

create or replace function public.catchmind_delete_game(
  p_game_id uuid,
  p_author_display_name text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
  expected text;
  provided text;
begin
  if p_author_display_name is null or length(trim(p_author_display_name)) < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid_author');
  end if;

  select
    catchmind_games.id,
    catchmind_games.author_display_name,
    catchmind_games.author_delete_password
  into g
  from public.catchmind_games
  where catchmind_games.id = p_game_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if trim(g.author_display_name) is distinct from trim(p_author_display_name) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  expected := nullif(trim(g.author_delete_password), '');
  if expected is null then
    delete from public.catchmind_games where id = p_game_id;
    return jsonb_build_object('ok', true);
  end if;

  provided := nullif(trim(p_password), '');
  if provided is null or provided is distinct from expected then
    return jsonb_build_object('ok', false, 'error', 'bad_password');
  end if;

  delete from public.catchmind_games where id = p_game_id;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.catchmind_delete_game(uuid, text, text) to anon, authenticated;
