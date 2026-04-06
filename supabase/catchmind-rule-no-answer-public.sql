-- 기존 프로젝트에 적용: 정답 공개 없음, 맞춘 기록만 guesses(정답 행)로 조회.
-- Supabase SQL 편집기에서 실행.
--
-- PostgreSQL: OUT/returns table 컬럼이 바뀌면 CREATE OR REPLACE 불가 → 기존 함수 삭제 후 재생성.

alter table public.catchmind_games
  add column if not exists hint_text text;

alter table public.catchmind_games
  add column if not exists author_delete_password text;

drop function if exists public.catchmind_list_games();
drop function if exists public.catchmind_list_games(text);
drop function if exists public.catchmind_get_game(uuid);
drop function if exists public.catchmind_delete_game(uuid, text, text);

-- 정답 맞춘 행만 클라이언트에서 읽기 (오답 목록은 숨김)
drop policy if exists "catchmind_guesses_select" on public.catchmind_guesses;
drop policy if exists "catchmind_guesses_select_correct_only" on public.catchmind_guesses;
create policy "catchmind_guesses_select_correct_only"
  on public.catchmind_guesses for select
  to anon, authenticated
  using (is_correct = true);

-- 목록: 정답 텍스트 비공개 + p_viewer 가 정답 맞춤 여부(viewer_has_solved)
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

-- 단건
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

-- 추측: 정답이어도 공개 없음, 게임은 막지 않음 (status/solved_by 미갱신)
create or replace function public.catchmind_submit_guess(
  p_game_id uuid,
  p_guesser text,
  p_guess text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  g record;
  norm_guess text;
  norm_answer text;
  correct boolean;
begin
  if p_guesser is null or length(trim(p_guesser)) < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid_guesser');
  end if;

  select
    catchmind_games.id,
    catchmind_games.answer_text
  into g
  from public.catchmind_games
  where catchmind_games.id = p_game_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  norm_guess := lower(trim(p_guess));
  norm_answer := lower(trim(g.answer_text));
  correct := (norm_guess = norm_answer);

  insert into public.catchmind_guesses (
    game_id,
    guesser_display_name,
    guess_text,
    is_correct
  )
  values (
    p_game_id,
    trim(p_guesser),
    case when correct then '' else trim(p_guess) end,
    correct
  );

  if correct then
    return jsonb_build_object('ok', true, 'correct', true);
  end if;

  return jsonb_build_object('ok', true, 'correct', false);
end;
$$;

grant execute on function public.catchmind_submit_guess(uuid, text, text) to anon, authenticated;
