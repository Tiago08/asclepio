-- Ejecutar después de las migraciones de Asclepio ya aplicadas.
-- Al repetirlo se conservan las planificaciones y las marcas guardadas.
begin;

create table if not exists public.fitness_plans (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  -- Versiones de la planificación, con su fecha de inicio y sus siete días.
  plan jsonb not null default '[]'::jsonb check (jsonb_typeof(plan) = 'array'),
  -- Marcas y aplazamientos por fecha. Se guardan junto con la planificación.
  history jsonb not null default '{}'::jsonb check (jsonb_typeof(history) = 'object'),
  revision bigint not null default 0 check (revision >= 0)
);

alter table public.fitness_plans enable row level security;

drop policy if exists "fitness plans: own rows only" on public.fitness_plans;
create policy "fitness plans: own rows only" on public.fitness_plans
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.fitness_plans from public, anon, authenticated;
grant select, insert on public.fitness_plans to authenticated;
grant update (plan, history, revision) on public.fitness_plans to authenticated;

commit;
