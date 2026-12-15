-- Els meus vehicles (spec-els-meus-vehicles-baixa): el validador responsable d'un vehicle tot risc
-- en demana la baixa anticipada; Administració la tramita (via de sempre) o la rebutja.

create table public.sollicituds_baixa (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles_assegurats (id) on delete cascade,
  data_baixa date not null,
  motiu text check (char_length(motiu) <= 500),
  sollicitant_id uuid not null references public.usuaris (id),
  estat text not null default 'pendent' check (estat in ('pendent', 'aprovada', 'rebutjada', 'cancelada')),
  comentari text check (char_length(comentari) <= 500),
  resolt_per uuid references public.usuaris (id),
  resolt_at timestamptz,
  baixa_id uuid references public.baixes (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index sollicituds_baixa_una_pendent on public.sollicituds_baixa (vehicle_id) where estat = 'pendent';
create index sollicituds_baixa_sollicitant on public.sollicituds_baixa (sollicitant_id, created_at desc);

alter table public.sollicituds_baixa enable row level security;
grant select on public.sollicituds_baixa to authenticated;
create policy sollicituds_baixa_lectura on public.sollicituds_baixa for select to authenticated
  using (public.es_admin() or sollicitant_id = public.usuari_actual_id());

-- El validador responsable demana la baixa d'un vehicle assegurat.
create or replace function public.sollicita_baixa(p_vehicle uuid, p_data date, p_motiu text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v record;
  v_id uuid;
begin
  if v_usuari is null or not public.te_rol('validador') then
    raise exception 'permis' using errcode = '42501';
  end if;
  select id, estat, responsable_id into v from public.vehicles_assegurats where id = p_vehicle for update;
  if not found or v.responsable_id is distinct from v_usuari then
    raise exception 'permis' using errcode = '42501';
  end if;
  if v.estat <> 'assegurat' then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
  if p_data is null or p_data < public.avui_madrid() then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.baixes where vehicle_id = p_vehicle
             and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant')) then
    raise exception 'ja_baixa' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.sollicituds_baixa where vehicle_id = p_vehicle and estat = 'pendent') then
    raise exception 'ja_sollicitada' using errcode = 'P0001';
  end if;
  insert into public.sollicituds_baixa (vehicle_id, data_baixa, motiu, sollicitant_id)
  values (p_vehicle, p_data, nullif(left(btrim(coalesce(p_motiu, '')), 500), ''), v_usuari)
  returning id into v_id;
  return v_id;
end $$;

-- El sol·licitant la retira mentre és pendent.
create or replace function public.cancela_sollicitud_baixa(p_sollicitud uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
begin
  update public.sollicituds_baixa
     set estat = 'cancelada', resolt_per = v_usuari, resolt_at = now()
   where id = p_sollicitud and sollicitant_id = v_usuari and estat = 'pendent';
  if not found then
    raise exception 'sollicitud_resolta' using errcode = 'P0001';
  end if;
end $$;

-- Administració la rebutja.
create or replace function public.rebutja_sollicitud_baixa(p_sollicitud uuid, p_comentari text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.sollicituds_baixa
     set estat = 'rebutjada', resolt_per = v_usuari, resolt_at = now(),
         comentari = nullif(left(btrim(coalesce(p_comentari, '')), 500), '')
   where id = p_sollicitud and estat = 'pendent';
  if not found then
    raise exception 'sollicitud_resolta' using errcode = 'P0001';
  end if;
end $$;

-- Administració ha tramitat la baixa del vehicle: la sol·licitud pendent (si n'hi ha) queda aprovada.
create or replace function public.aprova_sollicituds_baixa(p_vehicle uuid, p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.sollicituds_baixa
     set estat = 'aprovada', resolt_per = v_usuari, resolt_at = now(), baixa_id = p_baixa
   where vehicle_id = p_vehicle and estat = 'pendent'
     and exists (select 1 from public.baixes b where b.id = p_baixa and b.vehicle_id = p_vehicle);
end $$;

revoke execute on function public.sollicita_baixa(uuid, date, text) from public, anon;
revoke execute on function public.cancela_sollicitud_baixa(uuid) from public, anon;
revoke execute on function public.rebutja_sollicitud_baixa(uuid, text) from public, anon;
revoke execute on function public.aprova_sollicituds_baixa(uuid, uuid) from public, anon;
grant execute on function public.sollicita_baixa(uuid, date, text) to authenticated;
grant execute on function public.cancela_sollicitud_baixa(uuid) to authenticated;
grant execute on function public.rebutja_sollicitud_baixa(uuid, text) to authenticated;
grant execute on function public.aprova_sollicituds_baixa(uuid, uuid) to authenticated;
