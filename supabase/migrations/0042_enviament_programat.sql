-- Enviament programat d'altes i baixes amb data d'efecte futura.
-- La corredoria (Masnou) no accepta altes amb data posterior a la d'avui, i una baixa tampoc es pot demanar
-- per avançat: si la data és futura, no s'envia cap correu fins aquell dia. Ho envia la revisió diària (cron).
--
-- * Baixes: columna `programada`. Una baixa programada és 'esperant_flota' amb alta_flota_at nul i programada = cert:
--   l'alta a Flota AXA (Proassa) encara no ha sortit. Com que alta_flota_at és nul, la relació de Flota no la pot
--   enviar a Masnou abans d'hora (relacioVal exigeix l'alta enviada). L'estat no canvia: rebuts, cartera,
--   comptabilitat i cancela_baixa_pendent continuen funcionant igual.
-- * Altes: enviament_alta = 'programat' (vehicle encara 'sollicitat', ja validat).
-- * Avisos: tipus nou 'confirma_baixa' (uns dies abans de la data d'una baixa programada es torna a preguntar
--   al responsable) i resposta nova 'reprograma' (no es dona de baixa aquell dia: nova data).

-- ───────────── Baixes ─────────────
alter table public.baixes add column if not exists programada boolean not null default false;
create index if not exists baixes_programades on public.baixes (data_baixa) where programada;

-- Tota baixa nova 'esperant_flota' amb data futura neix programada (prepara_baixa_flota, respon_baixa_avis…).
-- Així cap camí no pot oblidar-se de programar-la.
create or replace function public.baixa_programa_si_futura() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estat = 'esperant_flota' and new.alta_flota_at is null and new.data_baixa > public.avui_madrid() then
    new.programada := true;
  end if;
  return new;
end $$;
drop trigger if exists baixes_programa_si_futura on public.baixes;
create trigger baixes_programa_si_futura before insert on public.baixes
  for each row execute function public.baixa_programa_si_futura();

-- L'alta a Proassa ha sortit: ja no està programada. Idempotent (es pot reenviar: es desa la darrera).
create or replace function public.marca_alta_flota(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set alta_flota_at = now(), programada = false where id = p_baixa and estat = 'esperant_flota';
  if not found then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
end $$;

-- Fase 1 de l'enviament programat (cron): reserva la baixa que ja toca. Cert si l'ha reservada aquesta crida.
-- Si una altra crida ja l'ha agafat, o ja no toca (anul·lada, reprogramada), torna fals.
create or replace function public.reserva_baixa_programada(p_baixa uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set programada = false
    where id = p_baixa and programada and estat = 'esperant_flota' and alta_flota_at is null
      and data_baixa <= public.avui_madrid();
  return found;
end $$;

-- El correu segur que no ha sortit: torna a quedar programada (la revisió de demà ho tornarà a provar).
create or replace function public.torna_programar_baixa(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set programada = true
    where id = p_baixa and not programada and estat = 'esperant_flota' and alta_flota_at is null;
end $$;

-- Relació de Flota → baixa a Masnou: mai d'una baixa programada (l'alta a Proassa encara no ha sortit).
-- Mateix cos que a la 0032 amb la condició afegida; el servidor ja les filtra, això ho garanteix a la BD.
create or replace function public.activa_baixa_pendent(p_baixa uuid, p_relacio text) returns date
language plpgsql security definer set search_path = public as $$
declare
  v_data date;
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes
    set estat = 'enviant', justificant_tipus = 'relacio', justificant_path = p_relacio,
        data_baixa = greatest(data_baixa, public.avui_madrid())
    where id = p_baixa and estat = 'esperant_flota' and not programada
    returning data_baixa into v_data;
  if not found then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
  return v_data;
end $$;

-- ───────────── Altes ─────────────
alter table public.vehicles_assegurats drop constraint if exists vehicles_assegurats_enviament_alta_check;
alter table public.vehicles_assegurats add constraint vehicles_assegurats_enviament_alta_check
  check (enviament_alta in ('enviant', 'programat'));

-- Validar una alta ja programada no la pot enviar abans d'hora.
create or replace function public.prepara_validacio_alta(p_id uuid, p_cobertura public.cobertura_vehicle) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v record;
begin
  if v_usuari is null then
    raise exception 'permis' using errcode = '42501';
  end if;
  select * into v from public.vehicles_assegurats where id = p_id for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
  if not public.pot_validar(v.motiu) then
    raise exception 'permis' using errcode = '42501';
  end if;
  if v.enviament_alta = 'enviant' then
    raise exception 'pendent_confirmar' using errcode = 'P0001';
  end if;
  if v.enviament_alta = 'programat' then
    raise exception 'ja_programada' using errcode = 'P0001';
  end if;
  if v.estat <> 'sollicitat' then
    raise exception 'ja_resolt' using errcode = 'P0001';
  end if;
  if v.pc_path is null or v.ft_path is null then
    raise exception 'falten_documents' using errcode = 'P0001';
  end if;
  update public.vehicles_assegurats
    set enviament_alta = 'enviant', enviament_at = now(), cobertura = coalesce(p_cobertura, cobertura),
        franquicia = case when coalesce(p_cobertura, cobertura) = 'tot_risc' then coalesce(franquicia, 300) else null end,
        validat_per = v_usuari, validat_at = now()
    where id = p_id;
end $$;

-- Valida una alta amb data futura: queda programada (sense correu) fins al dia de la data d'alta.
create or replace function public.programa_alta(p_id uuid, p_cobertura public.cobertura_vehicle) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v record;
begin
  if v_usuari is null then
    raise exception 'permis' using errcode = '42501';
  end if;
  select * into v from public.vehicles_assegurats where id = p_id for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
  if not public.pot_validar(v.motiu) then
    raise exception 'permis' using errcode = '42501';
  end if;
  if v.enviament_alta = 'enviant' then
    raise exception 'pendent_confirmar' using errcode = 'P0001';
  end if;
  if v.enviament_alta = 'programat' then
    raise exception 'ja_programada' using errcode = 'P0001';
  end if;
  if v.estat <> 'sollicitat' then
    raise exception 'ja_resolt' using errcode = 'P0001';
  end if;
  if v.pc_path is null or v.ft_path is null then
    raise exception 'falten_documents' using errcode = 'P0001';
  end if;
  if v.data_alta is null or v.data_alta <= public.avui_madrid() then
    raise exception 'no_futura' using errcode = 'P0001';
  end if;
  update public.vehicles_assegurats
    set enviament_alta = 'programat', enviament_at = null, cobertura = coalesce(p_cobertura, cobertura),
        franquicia = case when coalesce(p_cobertura, cobertura) = 'tot_risc' then coalesce(franquicia, 300) else null end,
        validat_per = v_usuari, validat_at = now()
    where id = p_id;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (p_id, 'sollicitat', 'Validada; enviament a la corredoria programat per al ' || to_char(v.data_alta, 'DD/MM/YYYY'), v_usuari);
end $$;

-- Rebutjar: una alta programada (encara no enviada) també es pot rebutjar; una d'enviant, no.
create or replace function public.rebutja_alta(p_id uuid, p_motiu text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v record;
begin
  if v_usuari is null then
    raise exception 'permis' using errcode = '42501';
  end if;
  if nullif(trim(p_motiu), '') is null then
    raise exception 'motiu_rebuig' using errcode = 'P0001';
  end if;
  select * into v from public.vehicles_assegurats where id = p_id for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
  if not public.pot_validar(v.motiu) then
    raise exception 'permis' using errcode = '42501';
  end if;
  if v.enviament_alta = 'enviant' then
    raise exception 'pendent_confirmar' using errcode = 'P0001';
  end if;
  if v.estat <> 'sollicitat' then
    raise exception 'ja_resolt' using errcode = 'P0001';
  end if;
  update public.vehicles_assegurats
    set estat = 'rebutjat', enviament_alta = null, motiu_rebuig = trim(p_motiu), validat_per = v_usuari, validat_at = now()
    where id = p_id;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (p_id, 'rebutjat', trim(p_motiu), v_usuari);
end $$;

-- Fase 1 de l'alta programada (cron): 'programat' → 'enviant' si ja toca. Cert si l'ha reservada aquesta crida.
create or replace function public.reserva_alta_programada(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.vehicles_assegurats set enviament_alta = 'enviant', enviament_at = now()
    where id = p_id and estat = 'sollicitat' and enviament_alta = 'programat' and data_alta <= public.avui_madrid();
  return found;
end $$;

-- El correu segur que no ha sortit: torna a 'programat' (es reintentarà a la revisió de demà).
create or replace function public.torna_programar_alta(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.vehicles_assegurats set enviament_alta = 'programat', enviament_at = null
    where id = p_id and estat = 'sollicitat' and enviament_alta = 'enviant';
end $$;

-- Fase 3: el correu ha sortit. Si no se sap, queda 'enviant' i es resol a Pendents de validar (resol_alta).
create or replace function public.confirma_alta_programada(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  select * into v from public.vehicles_assegurats where id = p_id for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
  if v.estat = 'enviat' and v.enviament_alta is null then
    return;
  end if;
  if v.estat <> 'sollicitat' or v.enviament_alta is distinct from 'enviant' then
    raise exception 'ja_resolt' using errcode = 'P0001';
  end if;
  update public.vehicles_assegurats set estat = 'enviat', enviament_alta = null where id = p_id;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (p_id, 'enviat', 'Enviada a la corredoria el dia de la data d''alta (enviament programat)', v.validat_per);
end $$;

-- ───────────── Avisos: reconfirmació de baixes programades ─────────────
alter table public.avisos drop constraint if exists avisos_tipus_check;
alter table public.avisos add constraint avisos_tipus_check
  check (tipus in ('set_dies', 'data_prevista', 'vs_12m', 'demo_4m', 'confirma_baixa'));
alter table public.avisos drop constraint if exists avisos_resposta_check;
alter table public.avisos add constraint avisos_resposta_check
  check (resposta in ('baixa', 'mante', 'mante_fins', 'reprograma'));

-- El responsable confirma la baixa programada: es manté la data i s'enviarà aquell dia.
create or replace function public.confirma_baixa_programada_avis(p_avis uuid, p_usuari uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a public.avisos;
  b record;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found or a.tipus <> 'confirma_baixa' or not public.avis_obert_per(a, p_usuari) then
    raise exception 'avis_resolt' using errcode = 'P0001';
  end if;
  select * into b from public.baixes where id = a.baixa_id for update;
  if not found or not b.programada or b.estat <> 'esperant_flota' then
    raise exception 'no_programada' using errcode = 'P0001';
  end if;
  update public.avisos
    set estat = 'resolt', resposta = 'baixa', resposta_data = b.data_baixa, resolt_per = p_usuari, resolt_at = now(),
        era_excepcio = (a.estat = 'excepcio')
    where id = p_avis;
  return b.id;
end $$;

-- El responsable no vol la baixa aquell dia: nova data (futura); la baixa continua programada.
create or replace function public.reprograma_baixa_avis(p_avis uuid, p_usuari uuid, p_data date, p_extorn numeric)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a public.avisos;
  b record;
  v_estat public.estat_vehicle;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found or a.tipus <> 'confirma_baixa' or not public.avis_obert_per(a, p_usuari) then
    raise exception 'avis_resolt' using errcode = 'P0001';
  end if;
  if p_data is null or p_data <= public.avui_madrid() or p_data > public.avui_madrid() + 366 then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;
  select * into b from public.baixes where id = a.baixa_id for update;
  if not found or not b.programada or b.estat <> 'esperant_flota' then
    raise exception 'no_programada' using errcode = 'P0001';
  end if;
  update public.baixes set data_baixa = p_data, extorn_esperat = p_extorn where id = b.id;
  select estat into v_estat from public.vehicles_assegurats where id = b.vehicle_id;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (b.vehicle_id, v_estat,
          'Baixa reprogramada del ' || to_char(b.data_baixa, 'DD/MM/YYYY') || ' al ' || to_char(p_data, 'DD/MM/YYYY') || ' (resposta a un avís)',
          p_usuari);
  update public.avisos
    set estat = 'resolt', resposta = 'reprograma', resposta_data = p_data, resolt_per = p_usuari, resolt_at = now(),
        era_excepcio = (a.estat = 'excepcio')
    where id = p_avis;
  return b.id;
end $$;

-- ───────────── Permisos ─────────────
-- Administració amb sessió o la clau de servei (cron).
do $$
declare f text;
begin
  foreach f in array array[
    'marca_alta_flota(uuid)',
    'activa_baixa_pendent(uuid, text)',
    'reserva_baixa_programada(uuid)',
    'torna_programar_baixa(uuid)',
    'reserva_alta_programada(uuid)',
    'torna_programar_alta(uuid)',
    'confirma_alta_programada(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Usuaris amb sessió (validadors).
revoke execute on function public.programa_alta(uuid, public.cobertura_vehicle) from public, anon;
grant execute on function public.programa_alta(uuid, public.cobertura_vehicle) to authenticated;
revoke execute on function public.prepara_validacio_alta(uuid, public.cobertura_vehicle) from public, anon;
grant execute on function public.prepara_validacio_alta(uuid, public.cobertura_vehicle) to authenticated;
revoke execute on function public.rebutja_alta(uuid, text) from public, anon;
grant execute on function public.rebutja_alta(uuid, text) to authenticated;

-- Només la clau de servei (Avisos).
revoke execute on function public.confirma_baixa_programada_avis(uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirma_baixa_programada_avis(uuid, uuid) to service_role;
revoke execute on function public.reprograma_baixa_avis(uuid, uuid, date, numeric) from public, anon, authenticated;
grant execute on function public.reprograma_baixa_avis(uuid, uuid, date, numeric) to service_role;
revoke execute on function public.baixa_programa_si_futura() from public, anon, authenticated;
