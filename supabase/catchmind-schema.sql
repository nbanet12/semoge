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

-- 붐업(1) / 붐따(-1). 클라이언트 직접 접근 없음(RPC만).
create table if not exists public.catchmind_reactions (
  game_id uuid not null references public.catchmind_games(id) on delete cascade,
  voter_id text not null,
  vote smallint not null check (vote in (1, -1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (game_id, voter_id),
  constraint catchmind_reactions_voter_id_len check (char_length(trim(voter_id)) between 10 and 64)
);

create index if not exists catchmind_reactions_game on public.catchmind_reactions(game_id);

alter table public.catchmind_reactions enable row level security;

drop policy if exists "catchmind_reactions_deny_all_select" on public.catchmind_reactions;
create policy "catchmind_reactions_deny_all_select"
  on public.catchmind_reactions for select to anon, authenticated using (false);

drop policy if exists "catchmind_reactions_deny_all_mutate" on public.catchmind_reactions;
create policy "catchmind_reactions_deny_all_mutate"
  on public.catchmind_reactions for all to anon, authenticated using (false) with check (false);

create table if not exists public.catchmind_author_notes (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.catchmind_games(id) on delete cascade,
  kind text not null check (kind in ('comment', 'hint')),
  body text not null,
  created_at timestamptz not null default now(),
  constraint catchmind_author_notes_body_len check (
    char_length(trim(body)) between 1 and 1000
  )
);

create index if not exists catchmind_author_notes_game_created
  on public.catchmind_author_notes(game_id, created_at);

alter table public.catchmind_author_notes enable row level security;

drop policy if exists "catchmind_author_notes_deny_all" on public.catchmind_author_notes;
create policy "catchmind_author_notes_deny_all"
  on public.catchmind_author_notes for all
  to anon, authenticated
  using (false)
  with check (false);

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
drop function if exists public.catchmind_get_game(uuid, text);
drop function if exists public.catchmind_set_reaction(uuid, text, text);
drop function if exists public.catchmind_author_post(uuid, text, text, text, text);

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
  viewer_has_solved boolean,
  boom_up_count integer,
  boom_dda_count integer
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
    (
      (coalesce(trim(g.hint_text), '') <> '')
      or exists (
        select 1
        from public.catchmind_author_notes n
        where n.game_id = g.id
          and n.kind = 'hint'
      )
    ) as has_hint,
    (
      coalesce(trim(p_viewer), '') <> ''
      and exists (
        select 1
        from public.catchmind_guesses cg
        where cg.game_id = g.id
          and cg.is_correct
          and trim(cg.guesser_display_name) = trim(p_viewer)
      )
    ) as viewer_has_solved,
    coalesce(
      (
        select count(*)::integer
        from public.catchmind_reactions r
        where r.game_id = g.id and r.vote = 1
      ),
      0
    ) as boom_up_count,
    coalesce(
      (
        select count(*)::integer
        from public.catchmind_reactions r
        where r.game_id = g.id and r.vote = -1
      ),
      0
    ) as boom_dda_count
  from public.catchmind_games g
  order by g.created_at desc;
$$;

grant execute on function public.catchmind_list_games(text) to anon, authenticated;

-- 단건: 붐업/붐따 + 출제자 댓글·추가 힌트 목록(author_notes JSON)
create or replace function public.catchmind_get_game(p_id uuid, p_voter_id text default null)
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
  requires_delete_password boolean,
  boom_up_count integer,
  boom_dda_count integer,
  viewer_reaction text,
  author_notes jsonb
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
    (coalesce(trim(g.author_delete_password), '') <> '') as requires_delete_password,
    coalesce(
      (
        select count(*)::integer
        from public.catchmind_reactions r
        where r.game_id = g.id and r.vote = 1
      ),
      0
    ) as boom_up_count,
    coalesce(
      (
        select count(*)::integer
        from public.catchmind_reactions r
        where r.game_id = g.id and r.vote = -1
      ),
      0
    ) as boom_dda_count,
    (
      select case mr.vote
        when 1 then 'up'
        when -1 then 'down'
        else null
      end
      from public.catchmind_reactions mr
      where mr.game_id = g.id
        and coalesce(trim(p_voter_id), '') <> ''
        and trim(mr.voter_id) = trim(p_voter_id)
      limit 1
    ) as viewer_reaction,
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', n.id,
            'created_at', n.created_at,
            'kind', n.kind,
            'body', n.body
          )
          order by n.created_at asc
        )
        from public.catchmind_author_notes n
        where n.game_id = g.id
      ),
      '[]'::jsonb
    ) as author_notes
  from public.catchmind_games g
  where g.id = p_id;
$$;

grant execute on function public.catchmind_get_game(uuid, text) to anon, authenticated;

-- 붐업/붐따: p_vote 'up' | 'down' | 'none'(취소)
create or replace function public.catchmind_set_reaction(
  p_game_id uuid,
  p_voter_id text,
  p_vote text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v text;
  vid text;
  n smallint;
begin
  vid := nullif(trim(p_voter_id), '');
  if vid is null or char_length(vid) < 10 then
    return jsonb_build_object('ok', false, 'error', 'invalid_voter');
  end if;

  if not exists (select 1 from public.catchmind_games where id = p_game_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  v := lower(trim(coalesce(p_vote, '')));

  if v = 'none' or v = 'clear' or v = '' then
    delete from public.catchmind_reactions
    where game_id = p_game_id and trim(voter_id) = vid;
    return jsonb_build_object('ok', true);
  end if;

  if v = 'up' or v = 'boom_up' then
    n := 1;
  elsif v = 'down' or v = 'boom_dda' or v = 'dda' then
    n := -1;
  else
    return jsonb_build_object('ok', false, 'error', 'invalid_vote');
  end if;

  insert into public.catchmind_reactions (game_id, voter_id, vote, updated_at)
  values (p_game_id, vid, n, now())
  on conflict (game_id, voter_id) do update
    set vote = excluded.vote, updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.catchmind_set_reaction(uuid, text, text) to anon, authenticated;

-- 출제자 댓글 / 추가 힌트 (삭제와 동일한 출제자·비밀번호 검사)
create or replace function public.catchmind_author_post(
  p_game_id uuid,
  p_author_display_name text,
  p_password text,
  p_kind text,
  p_body text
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
  k text;
  b text;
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
  provided := nullif(trim(p_password), '');

  if expected is not null then
    if provided is null or provided is distinct from expected then
      return jsonb_build_object('ok', false, 'error', 'bad_password');
    end if;
  end if;

  k := lower(trim(coalesce(p_kind, '')));
  if k not in ('comment', 'hint') then
    return jsonb_build_object('ok', false, 'error', 'invalid_kind');
  end if;

  b := trim(coalesce(p_body, ''));
  if length(b) < 1 or length(b) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'invalid_body');
  end if;

  insert into public.catchmind_author_notes (game_id, kind, body)
  values (p_game_id, k, b);

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.catchmind_author_post(uuid, text, text, text, text)
  to anon, authenticated;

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
