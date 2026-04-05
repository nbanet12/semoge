-- 캐치마인드 — Supabase SQL 편집기에서 한 번 실행하세요.
-- Storage: 대시보드에서 버킷 catchmind-drawings 생성(공개) 또는 아래 주석 해제.

create table if not exists public.catchmind_games (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_display_name text not null,
  answer_text text not null,
  drawing_storage_path text not null,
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

-- 풀린 방의 추측만 열람
drop policy if exists "catchmind_guesses_select" on public.catchmind_guesses;
create policy "catchmind_guesses_select"
  on public.catchmind_guesses for select
  to anon, authenticated
  using (
    exists (
      select 1 from public.catchmind_games cg
      where cg.id = catchmind_guesses.game_id
        and cg.status = 'solved'
    )
  );

-- 클라이언트에서 직접 insert 금지 — RPC만 사용
drop policy if exists "catchmind_guesses_insert_deny" on public.catchmind_guesses;
create policy "catchmind_guesses_insert_deny"
  on public.catchmind_guesses for insert
  to anon, authenticated
  with check (false);

-- 목록 (미해결 시 answer_text는 null)
create or replace function public.catchmind_list_games()
returns table (
  id uuid,
  created_at timestamptz,
  author_display_name text,
  drawing_storage_path text,
  status text,
  solved_by_display_name text,
  solved_at timestamptz,
  answer_text text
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
    case when g.status = 'solved' then g.answer_text else null end
  from public.catchmind_games g
  order by g.created_at desc;
$$;

grant execute on function public.catchmind_list_games() to anon, authenticated;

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
  answer_text text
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
    case when g.status = 'solved' then g.answer_text else null end
  from public.catchmind_games g
  where g.id = p_id;
$$;

grant execute on function public.catchmind_get_game(uuid) to anon, authenticated;

-- 추측 제출 (정답 비교는 서버에서만)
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
    catchmind_games.status,
    catchmind_games.answer_text,
    catchmind_games.solved_by_display_name
  into g
  from public.catchmind_games
  where catchmind_games.id = p_game_id
  for update;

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
    trim(p_guess),
    correct
  );

  if g.status = 'solved' then
    return jsonb_build_object(
      'ok', true,
      'already_solved', true,
      'answer', g.answer_text,
      'solved_by', g.solved_by_display_name
    );
  end if;

  if correct then
    update public.catchmind_games
    set
      status = 'solved',
      solved_by_display_name = trim(p_guesser),
      solved_at = now()
    where public.catchmind_games.id = p_game_id;
    return jsonb_build_object(
      'ok', true,
      'correct', true,
      'answer', g.answer_text,
      'solved_by', trim(p_guesser)
    );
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
