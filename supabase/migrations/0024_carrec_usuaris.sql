-- Càrrec dels usuaris i Departament del vehicle; límit de 7 dies per als Assessors de venda.
-- * usuaris.carrec (llista fixa; nul = "sense càrrec", no bloqueja res);
-- * vehicles_assegurats.departament: el del sol·licitant en el moment de la sol·licitud;
-- * crea_sollicitud_alta: un Assessor de venda (VN/VO) ha d'indicar la data prevista, com a molt alta + 7 dies;
-- * resol_avis: si qui respon "Es manté fins al" és Assessor de venda sense rol validador, cap_postvenda
--   ni administracio, la data no pot passar d'alta + 7 dies.

create type public.carrec_usuari as enum (
  'assessor_venda_vn', 'assessor_venda_vo', 'assessor_taller', 'cap_taller',
  'cap_vendes', 'administracio', 'direccio', 'altres'
);
create type public.departament as enum ('vn', 'vo', 'postvenda', 'backoffice');

alter table public.usuaris add column if not exists carrec public.carrec_usuari;
alter table public.vehicles_assegurats add column if not exists departament public.departament;

create or replace function public.departament_de(p_carrec public.carrec_usuari) returns public.departament
language sql immutable set search_path = public as $$
  select case p_carrec
    when 'assessor_venda_vn' then 'vn'
    when 'assessor_venda_vo' then 'vo'
    when 'assessor_taller' then 'postvenda'
    when 'cap_taller' then 'postvenda'
    when 'cap_vendes' then 'vn'
    when 'administracio' then 'backoffice'
    when 'direccio' then 'backoffice'
    when 'altres' then 'backoffice'
  end::public.departament
$$;

-- Assessor de venda sense rol de validació ni Administració: té el límit de 7 dies en respondre un Avís.
create or replace function public.usuari_te_limit_assessor(p_usuari uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.usuaris u
    where u.id = p_usuari and u.carrec in ('assessor_venda_vn', 'assessor_venda_vo')
      and not exists (select 1 from public.usuari_rols r
                      where r.usuari_id = u.id and r.rol in ('validador', 'cap_postvenda', 'administracio'))
  )
$$;

-- desa_usuari amb el càrrec (obligatori). Es canvia la signatura: s'esborra l'anterior.
drop function if exists public.desa_usuari(uuid, text, text, smallint, public.rol_usuari[]);

create or replace function public.desa_usuari(
  p_id uuid, p_nom text, p_email text, p_centre_id smallint, p_rols public.rol_usuari[],
  p_carrec public.carrec_usuari
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := p_id;
begin
  if p_rols is null or cardinality(p_rols) = 0 then
    raise exception 'sense_rols' using errcode = 'P0001';
  end if;
  if p_carrec is null then
    raise exception 'sense_carrec' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.usuaris (nom, email, centre_id, carrec) values (p_nom, p_email, p_centre_id, p_carrec)
    returning id into v_id;
  else
    update public.usuaris set nom = p_nom, email = p_email, centre_id = p_centre_id, carrec = p_carrec where id = v_id;
    if not found then
      raise exception 'no_trobat' using errcode = 'P0001';
    end if;
  end if;

  -- Primer s'afegeixen els rols i després es treuen els sobrants: un admin que s'edita
  -- a si mateix no perd el permís (RLS) a mig camí.
  insert into public.usuari_rols (usuari_id, rol)
    select v_id, r from unnest(p_rols) as r
    on conflict do nothing;
  delete from public.usuari_rols where usuari_id = v_id and rol <> all (p_rols);

  return v_id;
end $$;

create or replace function public.crea_sollicitud_alta(
  p_matricula text, p_motiu public.motiu_vehicle, p_data_alta date, p_centre smallint,
  p_cobertura public.cobertura_vehicle, p_fotos jsonb, p_pc text, p_ft text,
  p_data_prevista date, p_comentari text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v_estoc record;
  v_pc text := p_pc;
  v_ft text := p_ft;
  v_carpeta text;
  v_prev record;
  v_id uuid;
  v_carrec public.carrec_usuari;
begin
  if v_usuari is null then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_motiu is null or p_cobertura is null or p_centre is null then
    raise exception 'dades' using errcode = 'P0001';
  end if;
  if p_data_alta is null or p_data_alta < public.avui_madrid() then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;
  if p_data_prevista is not null and p_data_prevista < p_data_alta then
    raise exception 'data_prevista' using errcode = 'P0001';
  end if;
  -- Assessor de venda (VN/VO): data prevista obligatòria i com a molt alta + 7 dies, sigui quin sigui el Motiu.
  select carrec into v_carrec from public.usuaris where id = v_usuari;
  if v_carrec in ('assessor_venda_vn', 'assessor_venda_vo')
     and (p_data_prevista is null or p_data_prevista > p_data_alta + 7) then
    raise exception 'limit_assessor' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_fotos) is distinct from 'array' or jsonb_array_length(p_fotos) <> 4 then
    raise exception 'fotos' using errcode = 'P0001';
  end if;
  v_carpeta := substring(p_fotos ->> 0 from '^(altes/[0-9a-f-]{36})/');
  if v_carpeta is null
     or p_fotos ->> 0 !~ ('^' || v_carpeta || '/davant\.(jpg|png)$')
     or p_fotos ->> 1 !~ ('^' || v_carpeta || '/darrere\.(jpg|png)$')
     or p_fotos ->> 2 !~ ('^' || v_carpeta || '/dret\.(jpg|png)$')
     or p_fotos ->> 3 !~ ('^' || v_carpeta || '/esquerre\.(jpg|png)$')
     or (p_pc is not null and p_pc !~ ('^' || v_carpeta || '/pc\.(jpg|png|pdf)$'))
     or (p_ft is not null and p_ft !~ ('^' || v_carpeta || '/ft\.(jpg|png|pdf)$'))
     or exists (select 1 from public.vehicles_assegurats where fotos ->> 0 like v_carpeta || '/%') then
    raise exception 'fotos' using errcode = 'P0001';
  end if;

  select matricula, vin, marca, model, color into v_estoc from public.estoc_vigent where matricula = p_matricula;
  if not found then
    raise exception 'fora_estoc' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('alta:' || p_matricula));
  if exists (select 1 from public.vehicles_assegurats
             where matricula = p_matricula and estat not in ('rebutjat', 'tancat', 'donat_de_baixa')) then
    raise exception 'ja_assegurat' using errcode = 'P0001';
  end if;

  -- El que no s'hagi pujat es reaprofita d'una alta anterior, si n'hi ha; si no, queda pendent.
  select pc_path, ft_path into v_prev from public.vehicles_assegurats
    where matricula = p_matricula and (pc_path is not null or ft_path is not null)
    order by created_at desc limit 1;
  v_pc := coalesce(v_pc, v_prev.pc_path);
  v_ft := coalesce(v_ft, v_prev.ft_path);

  insert into public.vehicles_assegurats (
    matricula, estat, motiu, responsable_id, centre_id, cobertura, franquicia, data_alta,
    marca_model, vin, color, data_prevista_baixa, origen, sollicitant_id, comentari, fotos, pc_path, ft_path, departament
  ) values (
    p_matricula, 'sollicitat', p_motiu, case when p_motiu = 'vs' then null else v_usuari end, p_centre,
    p_cobertura, case when p_cobertura = 'tot_risc' then 300 else null end, p_data_alta,
    nullif(trim(concat_ws(' ', v_estoc.marca, v_estoc.model)), ''), v_estoc.vin, v_estoc.color,
    p_data_prevista, 'sollicitud', v_usuari, nullif(trim(p_comentari), ''), p_fotos, v_pc, v_ft,
    public.departament_de(v_carrec)
  ) returning id into v_id;

  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (v_id, 'sollicitat', 'Sol·licitud d''alta', v_usuari);
  return v_id;
end $$;

create or replace function public.resol_avis(p_avis uuid, p_usuari uuid, p_resposta text, p_data date)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a record;
  v_estat public.estat_vehicle;
  v_alta date;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found
     or not (a.estat = 'pendent' or (a.estat = 'excepcio' and public.usuari_es_admin(p_usuari))) then
    raise exception 'avis_resolt' using errcode = 'P0001';
  end if;
  if p_resposta not in ('baixa', 'mante', 'mante_fins') then
    raise exception 'resposta' using errcode = 'P0001';
  end if;
  if p_resposta = 'mante_fins' then
    if p_data is null or p_data <= public.avui_madrid() then
      raise exception 'data_passada' using errcode = 'P0001';
    end if;
    select estat, data_alta into v_estat, v_alta from public.vehicles_assegurats where id = a.vehicle_id for update;
    -- L'Assessor de venda (sense rol de validació ni Administració) no pot passar d'alta + 7 dies.
    if public.usuari_te_limit_assessor(p_usuari) and v_alta is not null and p_data > v_alta + 7 then
      raise exception 'limit_assessor' using errcode = 'P0001';
    end if;
    update public.vehicles_assegurats set data_prevista_baixa = p_data where id = a.vehicle_id;
    insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
    values (a.vehicle_id, v_estat, 'Es manté fins al ' || to_char(p_data, 'DD/MM/YYYY') || ' (resposta a un avís)', p_usuari);
  end if;
  update public.avisos
    set estat = 'resolt', resposta = p_resposta, resposta_data = p_data, resolt_per = p_usuari, resolt_at = now(),
        era_excepcio = (a.estat = 'excepcio')
    where id = p_avis;
  update public.avisos set estat = 'cancelat'
    where vehicle_id = a.vehicle_id and estat in ('pendent', 'excepcio') and id <> p_avis;
  return a.vehicle_id;
end $$;

revoke execute on function public.desa_usuari(uuid, text, text, smallint, public.rol_usuari[], public.carrec_usuari) from public, anon;
grant execute on function public.desa_usuari(uuid, text, text, smallint, public.rol_usuari[], public.carrec_usuari) to authenticated;
revoke execute on function public.crea_sollicitud_alta(text, public.motiu_vehicle, date, smallint, public.cobertura_vehicle, jsonb, text, text, date, text) from public, anon;
grant execute on function public.crea_sollicitud_alta(text, public.motiu_vehicle, date, smallint, public.cobertura_vehicle, jsonb, text, text, date, text) to authenticated;
revoke execute on function public.resol_avis(uuid, uuid, text, date) from public, anon, authenticated;
grant execute on function public.resol_avis(uuid, uuid, text, date) to service_role;
revoke execute on function public.usuari_te_limit_assessor(uuid) from public, anon, authenticated;
grant execute on function public.usuari_te_limit_assessor(uuid) to service_role;
