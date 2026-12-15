-- Motius d'alta permesos per càrrec (decisió de l'usuari, 2026-12-15); mateixa regla que motiusPermesos
-- (lib/altes/regles.ts):
-- * assessor_venda_vn/vo: client, prova; assessor_taller i cap_taller: client;
--   cap_vendes_vn/vo: demo, client, prova; administracio i direccio: tots; altres i sense càrrec: cap;
-- * el rol cap_postvenda hi suma vs, client, prova;
-- * crea_sollicitud_alta (còpia de 0024) rebutja la resta amb 'motiu_no_permes'.

create or replace function public.motiu_alta_permes(p_usuari uuid, p_motiu public.motiu_vehicle) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.usuaris u
    where u.id = p_usuari and (
      case u.carrec
        when 'assessor_venda_vn' then p_motiu in ('client', 'prova')
        when 'assessor_venda_vo' then p_motiu in ('client', 'prova')
        when 'assessor_taller' then p_motiu = 'client'
        when 'cap_taller' then p_motiu = 'client'
        when 'cap_vendes_vn' then p_motiu in ('demo', 'client', 'prova')
        when 'cap_vendes_vo' then p_motiu in ('demo', 'client', 'prova')
        when 'administracio' then true
        when 'direccio' then true
        else false
      end
      or (p_motiu in ('vs', 'client', 'prova')
          and exists (select 1 from public.usuari_rols r where r.usuari_id = u.id and r.rol = 'cap_postvenda'))
    )
  )
$$;

revoke execute on function public.motiu_alta_permes(uuid, public.motiu_vehicle) from public, anon, authenticated;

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
  -- Motius permesos segons el càrrec i el rol Cap de postvenda (mateixa regla que motiusPermesos, lib/altes/regles.ts).
  if not public.motiu_alta_permes(v_usuari, p_motiu) then
    raise exception 'motiu_no_permes' using errcode = 'P0001';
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

revoke execute on function public.crea_sollicitud_alta(text, public.motiu_vehicle, date, smallint, public.cobertura_vehicle, jsonb, text, text, date, text) from public, anon;
grant execute on function public.crea_sollicitud_alta(text, public.motiu_vehicle, date, smallint, public.cobertura_vehicle, jsonb, text, text, date, text) to authenticated;
