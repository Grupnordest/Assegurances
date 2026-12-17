-- Els destinataris d'un Avís (qui en té un enllaç) el poden respondre encara que ja hagi passat a excepció.
-- Abans només Administració podia resoldre un Avís en excepció i els caps d'àrea s'hi quedaven fora.

create or replace function public.avis_obert_per(a public.avisos, p_usuari uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select a.estat = 'pendent'
      or (a.estat = 'excepcio'
          and (public.usuari_es_admin(p_usuari)
               or exists (select 1 from public.avis_enllacos e where e.avis_id = a.id and e.usuari_id = p_usuari)));
$$;

CREATE OR REPLACE FUNCTION public.resol_avis(p_avis uuid, p_usuari uuid, p_resposta text, p_data date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  v_estat public.estat_vehicle;
  v_alta date;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found or not public.avis_obert_per(a::public.avisos, p_usuari) then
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
end $function$;

CREATE OR REPLACE FUNCTION public.respon_baixa_avis(p_avis uuid, p_usuari uuid, p_data date, p_extorn numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  v_estat public.estat_vehicle;
  v_baixa uuid;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found or not public.avis_obert_per(a::public.avisos, p_usuari) then
    raise exception 'avis_resolt' using errcode = 'P0001';
  end if;
  if p_data is null or p_data < public.avui_madrid() then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;
  select estat into v_estat from public.vehicles_assegurats where id = a.vehicle_id for update;
  if v_estat <> 'assegurat'
     or exists (select 1 from public.baixes where vehicle_id = a.vehicle_id
                and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant')) then
    raise exception 'ja_baixa' using errcode = 'P0001';
  end if;
  insert into public.baixes (vehicle_id, data_baixa, justificant_tipus, extorn_esperat, estat, creat_per)
  values (a.vehicle_id, p_data, 'relacio', p_extorn, 'esperant_flota', p_usuari)
  returning id into v_baixa;
  update public.avisos
    set estat = 'resolt', resposta = 'baixa', resposta_data = p_data, resolt_per = p_usuari, resolt_at = now(), baixa_id = v_baixa,
        era_excepcio = (a.estat = 'excepcio')
    where id = p_avis;
  update public.avisos set estat = 'cancelat'
    where vehicle_id = a.vehicle_id and estat in ('pendent', 'excepcio') and id <> p_avis;
  return v_baixa;
end $function$;

revoke execute on function public.avis_obert_per(public.avisos, uuid) from public, anon, authenticated;
