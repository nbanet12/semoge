-- 출제자 댓글·추가 힌트 (catchmind_author_notes)
-- Supabase SQL 편집기에서 실행. catchmind_get_game / catchmind_list_games / RPC 추가.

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

-- 목록: 처음 힌트 외에 출제자가 올린 hint 글도 있으면 has_hint true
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

drop function if exists public.catchmind_author_post(uuid, text, text, text, text);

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
