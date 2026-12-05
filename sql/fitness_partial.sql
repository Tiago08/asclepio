-- Ejecutar después de fitness_calendar.sql. Los checks completos existentes se conservan.
begin;

create table if not exists public.fitness_partials (
  user_id uuid not null,
  id text not null,
  recorded_on date not null,
  primary key (user_id, id),
  foreign key (user_id, id) references public.fitness_schedule(user_id, id) on delete cascade
);

create index if not exists fitness_partials_day_idx on public.fitness_partials(user_id, recorded_on);
alter table public.fitness_partials enable row level security;
drop policy if exists fitness_own_partials on public.fitness_partials;
create policy fitness_own_partials on public.fitness_partials for select to authenticated using (auth.uid() = user_id);
revoke all on public.fitness_partials from public, anon, authenticated;
grant select on public.fitness_partials to authenticated;

create or replace function public.save_fitness_partial(
  expected_user uuid, expected_revision bigint, dated_row jsonb, is_partial boolean
) returns boolean
language plpgsql
security definer
set search_path = ''
as $save$
declare
  source public.fitness_schedule%rowtype;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_user then
    raise exception 'Inicia sesión para guardar Fitness.' using errcode = '42501';
  end if;

  source := jsonb_populate_record(null::public.fitness_schedule, dated_row);
  if source.status is distinct from 'scheduled' or source.scheduled_date is null then
    raise exception 'El bloque debe estar programado.';
  end if;

  if not public.save_fitness_changes(expected_user, expected_revision, null, jsonb_build_array(dated_row), null) then
    return false;
  end if;

  if is_partial then
    insert into public.fitness_partials(user_id, id, recorded_on)
    values (expected_user, source.id, source.scheduled_date)
    on conflict (user_id, id) do nothing;
  else
    delete from public.fitness_partials where user_id = expected_user and id = source.id;
  end if;
  return true;
end
$save$;

revoke all on function public.save_fitness_partial(uuid, bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_fitness_partial(uuid, bigint, jsonb, boolean) to authenticated;
commit;
