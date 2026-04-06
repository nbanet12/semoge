-- 캐치마인드 — Supabase SQL 편집기에서 한 번 실행하세요.
-- Storage: 대시보드에서 버킷 catchmind-drawings 생성(공개) 또는 아래 주석 해제.

create table if not exists public.catchmind_games (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_display_name text not null,
  answer_text text not null,
  drawing_storage_path text not null,
  hint_text text,
  author_delete_password text,
  status text not null default 'open' check (status in ('open', 'solved')),
  solved_by_display_name text,
  solved_at timestamptz
);

create table if not exists public.catchmind_guesses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  game_id uuid not null references public.catchmind_games(id) on delete cascade,
  guesser_display_name text not null,
  guess_text text not null,
  is_correct boolean not null default false
);

create index if not exists catchmind_games_created on public.catchmind_games(created_at desc);
create index if not exists catchmind_guesses_game on public.catchmind_guesses(game_id);

alter table public.catchmind_games enable row level security;
alter table public.catchmind_guesses enable row level security;

-- 직접 SELECT 없음(정답 유출 방지). 목록/단건은 RPC만 사용.
drop policy if exists "catchmind_games_insert" on public.catchmind_games;
create policy "catchmind_games_insert"
  on public.catchmind_games for insert
  to anon, authenticated
  with check (true);

drop policy if exists "catchmind_games_no_select" on public.catchmind_games;
create policy "catchmind_games_no_select"
  on public.catchmind_games for select
  to anon, authenticated
  using (false);

drop policy if exists "catchmind_games_no_update" on public.catchmind_games;
create policy "catchmind_games_no_update"
  on public.catchmind_games for update
  to anon, authenticated
  using (false);

-- 정답 맞춘 행만 열람 (오답·제출 내용은 숨김, 정답 단어는 RPC에도 없음)
drop policy if exists "catchmind_guesses_select" on public.catchmind_guesses;
drop policy if exists "catchmind_guesses_select_correct_only" on public.catchmind_guesses;
create policy "catchmind_guesses_select_correct_only"
  on public.catchmind_guesses for select
  to anon, authenticated
  using (is_correct = true);

-- 클라이언트에서 직접 insert 금지 — RPC만 사용
drop policy if exists "catchmind_guesses_insert_deny" on public.catchmind_guesses;
create policy "catchmind_guesses_insert_deny"
  on public.catchmind_guesses for insert
  to anon, authenticated
  with check (false);

-- 목록 (answer_text는 클라이언트에 공개하지 않음)
drop function if exists public.catchmind_list_games();
drop function if exists public.catchmind_list_games(text);
drop function if exists public.catchmind_get_game(uuid);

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

-- 출제자(동일 닉네임)만 삭제. 비밀번호가 있으면 일치해야 함(없으면 기존 데이터와 동일하게 닉만으로 삭제).
drop function if exists public.catchmind_delete_game(uuid, text, text);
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

-- 추측: 정답 비교는 서버만. 정답 단어는 응답·공개 없음. 누구나 계속 제출 가능.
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

-- Storage (버킷을 UI로 만들었다면 이 블록은 스킵해도 됩니다)
insert into storage.buckets (id, name, public)
values ('catchmind-drawings', 'catchmind-drawings', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "catchmind objects select" on storage.objects;
create policy "catchmind objects select"
  on storage.objects for select
  using (bucket_id = 'catchmind-drawings');

drop policy if exists "catchmind objects insert" on storage.objects;
create policy "catchmind objects insert"
  on storage.objects for insert
  with check (bucket_id = 'catchmind-drawings');

drop policy if exists "catchmind objects update" on storage.objects;
create policy "catchmind objects update"
  on storage.objects for update
  using (bucket_id = 'catchmind-drawings');

drop policy if exists "catchmind objects delete" on storage.objects;
create policy "catchmind objects delete"
  on storage.objects for delete
  using (bucket_id = 'catchmind-drawings');
