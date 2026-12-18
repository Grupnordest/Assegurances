-- Responsable efectiu d'un vehicle tot risc (com a la fitxa d'/admin/vehicles):
-- VS → qualsevol cap de postvenda (rol); DEMO → cap de vendes VN (càrrec); la resta → responsable_id.
-- "Els meus vehicles" i les accions del responsable (sol·licitar baixa, canviar la data prevista) en depenen.

create or replace function public.es_responsable_efectiu(p_motiu text, p_responsable uuid, p_usuari uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_motiu = 'vs' then exists (select 1 from public.usuari_rols r join public.usuaris u on u.id = r.usuari_id
                                     where r.usuari_id = p_usuari and r.rol = 'cap_postvenda' and u.actiu)
    when p_motiu = 'demo' then exists (select 1 from public.usuaris u where u.id = p_usuari and u.actiu and u.carrec = 'cap_vendes_vn')
    else p_responsable is not distinct from p_usuari and p_usuari is not null
  end
$$;
revoke execute on function public.es_responsable_efectiu(text, uuid, uuid) from public, anon;
grant execute on function public.es_responsable_efectiu(text, uuid, uuid) to authenticated;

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
  select id, estat, motiu, responsable_id into v from public.vehicles_assegurats where id = p_vehicle for update;
  if not found or not public.es_responsable_efectiu(v.motiu, v.responsable_id, v_usuari) then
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

-- El responsable canvia directament la data prevista de baixa (sense passar per Administració).
-- No toca els avisos oberts: si n'hi ha un de pendent, s'ha de respondre igualment.
create or replace function public.canvia_data_prevista_baixa(p_vehicle uuid, p_data date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v record;
begin
  if v_usuari is null or not public.te_rol('validador') then
    raise exception 'permis' using errcode = '42501';
  end if;
  select id, estat, motiu, responsable_id into v from public.vehicles_assegurats where id = p_vehicle for update;
  if not found or not public.es_responsable_efectiu(v.motiu, v.responsable_id, v_usuari) then
    raise exception 'permis' using errcode = '42501';
  end if;
  if v.estat <> 'assegurat' then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
  if p_data is null or p_data <= public.avui_madrid() then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.baixes where vehicle_id = p_vehicle
             and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant')) then
    raise exception 'ja_baixa' using errcode = 'P0001';
  end if;
  update public.vehicles_assegurats set data_prevista_baixa = p_data where id = p_vehicle;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (p_vehicle, v.estat, 'Data prevista de baixa canviada al ' || to_char(p_data, 'DD/MM/YYYY') || ' (Els meus vehicles)', v_usuari);
end $$;
revoke execute on function public.canvia_data_prevista_baixa(uuid, date) from public, anon;
grant execute on function public.canvia_data_prevista_baixa(uuid, date) to authenticated;
