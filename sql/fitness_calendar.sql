-- Después de fitness.sql. Conserva fitness_plans como respaldo de la versión anterior.
begin;

create table if not exists public.fitness_templates (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  plan jsonb not null default '[]'::jsonb check (jsonb_typeof(plan) = 'array'),
  native_from date,
  revision bigint not null default 0 check (revision >= 0)
);

create table if not exists public.fitness_schedule (
  user_id uuid not null references public.fitness_templates(user_id) on delete cascade,
  id text not null,
  original_date date not null,
  scheduled_date date not null,
  position integer not null check (position >= 0),
  status text not null check (status in ('scheduled', 'skipped', 'deferred')),
  block jsonb not null check (jsonb_typeof(block) = 'object'),
  primary key (user_id, id)
);

create index if not exists fitness_schedule_original_idx on public.fitness_schedule(user_id, original_date);
create index if not exists fitness_schedule_dated_idx on public.fitness_schedule(user_id, scheduled_date);

create table if not exists public.fitness_completions (
  user_id uuid not null,
  id text not null,
  completed_on date not null,
  primary key (user_id, id),
  foreign key (user_id, id) references public.fitness_schedule(user_id, id) on delete cascade
);

do $privacy$
declare
  table_name text;
begin
  foreach table_name in array array['fitness_templates', 'fitness_schedule', 'fitness_completions'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists fitness_own_rows on public.%I', table_name);
    execute format('create policy fitness_own_rows on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select on public.%I to authenticated', table_name);
  end loop;
end
$privacy$;

-- Las escrituras pasan por una sola transacción. El titular sale de auth.uid().
create or replace function public.save_fitness_changes(
  expected_user uuid, expected_revision bigint, new_plan jsonb, dated_rows jsonb, completion jsonb
) returns boolean
language plpgsql
security definer
set search_path = ''
as $save$
declare
  owner_id uuid := auth.uid();
  item public.fitness_schedule%rowtype;
begin
  if owner_id is null or owner_id is distinct from expected_user then
    raise exception 'Inicia sesión para guardar Fitness.' using errcode = '42501';
  end if;

  insert into public.fitness_templates(user_id) values (owner_id)
  on conflict (user_id) do nothing;

  update public.fitness_templates
  set revision = revision + 1, plan = coalesce(new_plan, plan)
  where user_id = owner_id and revision = expected_revision;
  if not found then return false; end if;

  for item in select * from jsonb_populate_recordset(null::public.fitness_schedule, dated_rows) loop
    if exists (
      select 1 from public.fitness_completions c
      where c.user_id = owner_id and c.id = item.id
        and (completion is null or completion->>'id' is distinct from item.id
          or c.completed_on is distinct from item.scheduled_date or item.status <> 'scheduled')
    ) then
      raise exception 'Este bloque ya está completado.';
    end if;
    insert into public.fitness_schedule(user_id, id, original_date, scheduled_date, position, status, block)
    values (owner_id, item.id, item.original_date, item.scheduled_date, item.position, item.status, item.block)
    on conflict (user_id, id) do update
      set scheduled_date = excluded.scheduled_date, status = excluded.status;
  end loop;

  if completion is not null then
    if (completion->>'done')::boolean then
      insert into public.fitness_completions(user_id, id, completed_on)
      select owner_id, s.id, s.scheduled_date from public.fitness_schedule s
      where s.user_id = owner_id and s.id = completion->>'id'
        and s.status = 'scheduled' and s.scheduled_date = (completion->>'date')::date
      on conflict (user_id, id) do nothing;
    else
      delete from public.fitness_completions
      where user_id = owner_id and id = completion->>'id' and completed_on = (completion->>'date')::date;
    end if;
  end if;
  return true;
end
$save$;

revoke all on function public.save_fitness_changes(uuid, bigint, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_fitness_changes(uuid, bigint, jsonb, jsonb, jsonb) to authenticated;

-- Materializa el calendario anterior, incluyendo los checks y aplazamientos históricos.
do $migrate$
declare
  legacy record;
  today date := (now() at time zone 'America/Caracas')::date;
  cutoff date;
  day date;
  planned_for date;
  version jsonb;
  marks jsonb;
  blocks jsonb;
  item record;
  block_id text;
  carried text[];
  pending_gym boolean;
  deferred boolean;
  done boolean;
begin
  for legacy in select * from public.fitness_plans loop
    cutoff := case when legacy.history ? today::text then today + 1 else today end;
    insert into public.fitness_templates(user_id, plan, native_from)
    values (legacy.user_id, legacy.plan, cutoff)
    on conflict (user_id) do nothing;
    if not found then continue; end if;

    day := (legacy.plan->0->>'date')::date;
    planned_for := day;
    carried := array[]::text[];
    while day < cutoff loop
      select v into version from jsonb_array_elements(legacy.plan) as v
      where (v->>'date')::date <= day order by (v->>'date')::date desc limit 1;
      blocks := version->'days'->((extract(isodow from planned_for)::int) - 1);
      marks := coalesce(legacy.history->(day::text), '{}'::jsonb);
      select exists (
        select 1 from jsonb_array_elements(blocks) as b
        where b->>'type' = 'gym' and not (b->>'id' = any(carried))
          and not (coalesce(marks->'done', '[]'::jsonb) ? (b->>'id'))
      ) into pending_gym;
      deferred := day < today and pending_gym;

      for item in select value as block, ordinality as seq from jsonb_array_elements(blocks) with ordinality loop
        if item.block->>'id' = any(carried) then continue; end if;
        done := coalesce(marks->'done', '[]'::jsonb) ? (item.block->>'id');
        block_id := day::text || ':legacy:' || item.seq;
        insert into public.fitness_schedule(user_id, id, original_date, scheduled_date, position, status, block)
        values (legacy.user_id, block_id, day, day, item.seq - 1,
          case when deferred and not done then 'deferred' else 'scheduled' end, item.block)
        on conflict (user_id, id) do nothing;
        if done then
          insert into public.fitness_completions(user_id, id, completed_on) values (legacy.user_id, block_id, day)
          on conflict (user_id, id) do nothing;
          if deferred then carried := array_append(carried, item.block->>'id'); end if;
        end if;
      end loop;

      if not deferred then
        carried := array[]::text[];
        planned_for := planned_for + 1;
      end if;
      day := day + 1;
    end loop;
  end loop;
end
$migrate$;

commit;
