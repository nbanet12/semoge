-- 붐업/붐따: 게임당 투표자(voter_id) 1행, vote 1=붐업 -1=붐따
-- Supabase SQL 편집기에서 실행 후, catchmind_get_game / catchmind_list_games 교체본 적용.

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

-- 단건: 카운트 + 내 투표 (p_voter_id null이면 mine=null)
drop function if exists public.catchmind_get_game(uuid);
drop function if exists public.catchmind_get_game(uuid, text);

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
  viewer_reaction text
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
        where cg.game_id = g.id and cg.is_correct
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
    ) as viewer_reaction
  from public.catchmind_games g
  where g.id = p_id;
$$;

grant execute on function public.catchmind_get_game(uuid, text) to anon, authenticated;

-- 목록에 붐업/붐따 수 표시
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
        where cg.game_id = g.id and cg.is_correct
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

-- 투표 설정: p_vote 'up' | 'down' | 'none'(삭제)
drop function if exists public.catchmind_set_reaction(uuid, text, text);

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
