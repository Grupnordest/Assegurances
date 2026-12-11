-- Baixa de tot risc via alta a Flota AXA VO (spec-baixa-via-flota-axa):
-- * demanar una baixa = enviar l'alta a Flota AXA VO (Proassa) i deixar la baixa en 'esperant_flota';
-- * quan entra una Relació de Flota VO amb la matrícula, la baixa passa a 'enviant' amb la relació com a justificant
--   i s'envia a la corredoria (Masnou) amb les funcions de sempre (confirma_baixa);
-- * 'esperant_flota' substitueix 'pendent_polissa' (la baixa ja no espera la pòlissa).
--
-- Via service_role: les funcions que fa servir l'enviament automàtic de baixes d'una relació
-- (activa_baixa_pendent, torna_esperant_flota, confirma_baixa) i marca_alta_flota (baixa des d'un Avís)
-- accepten Administració amb sessió O la clau de servei, perquè la futura lectura de la bústia
-- (cron sense usuari, client admin) les pugui cridar. Sense usuari, l'historial queda amb usuari_id nul.

-- Administració amb sessió, o la clau de servei (processos sense usuari).
create or replace function public.es_admin_o_servei() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.role(), '') = 'service_role' or public.es_admin()
$$;

-- Estat nou: es migren les baixes pendents de pòlissa (n'hi ha una: 4169GJP), sense alta enviada.
alter table public.baixes add column if not exists alta_flota_at timestamptz;

drop index if exists public.baixes_una_en_curs;
alter table public.baixes drop constraint baixes_estat_check;
update public.baixes
  set estat = 'esperant_flota', justificant_tipus = 'relacio', justificant_path = null, alta_flota_at = null
  where estat = 'pendent_polissa';
alter table public.baixes add constraint baixes_estat_check
  check (estat in ('esperant_flota', 'enviant', 'enviada', 'anullant', 'anullada', 'fallida'));
create unique index baixes_una_en_curs on public.baixes (vehicle_id)
  where estat in ('esperant_flota', 'enviant', 'enviada', 'anullant');

-- Fase 1 de la baixa des d'Administració: reserva la baixa en 'esperant_flota' abans d'enviar l'alta a Proassa.
create or replace function public.prepara_baixa_flota(p_vehicle uuid, p_data date, p_extorn numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v_estat public.estat_vehicle;
  v_en_curs text;
  v_id uuid;
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_data is null or p_data < public.avui_madrid() then
    raise exception 'data_passada' using errcode = 'P0001';
  end if;

  select estat into v_estat from public.vehicles_assegurats where id = p_vehicle for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;

  select estat into v_en_curs from public.baixes
    where vehicle_id = p_vehicle and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant');
  if v_en_curs in ('enviant', 'anullant') then
    raise exception 'pendent_confirmar' using errcode = 'P0001';
  end if;
  if v_en_curs in ('esperant_flota', 'enviada') or v_estat in ('baixa_enviada', 'donat_de_baixa') then
    raise exception 'ja_baixa' using errcode = 'P0001';
  end if;
  if v_estat <> 'assegurat' then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;

  insert into public.baixes (vehicle_id, data_baixa, justificant_tipus, extorn_esperat, estat, creat_per)
  values (p_vehicle, p_data, 'relacio', p_extorn, 'esperant_flota', v_usuari)
  returning id into v_id;
  return v_id;
end $$;

-- L'alta a Proassa ha sortit. Idempotent (es pot reenviar: es desa la darrera).
create or replace function public.marca_alta_flota(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set alta_flota_at = now() where id = p_baixa and estat = 'esperant_flota';
  if not found then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
end $$;

-- L'alta demanada per Administració no ha sortit segur: la reserva es descarta (anul·lada).
create or replace function public.descarta_baixa_flota(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.usuari_actual_id() is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  -- 'anullada' (no 'fallida'): no s'ha enviat res a la corredoria, no ha de sortir com a baixa fallida.
  update public.baixes set estat = 'anullada', anullada_at = now(), anullada_per = public.usuari_actual_id()
    where id = p_baixa and estat = 'esperant_flota' and alta_flota_at is null;
end $$;

-- Baixa des d'un Avís: sempre 'esperant_flota' (el servidor envia l'alta a Proassa i crida marca_alta_flota).
drop function if exists public.respon_baixa_avis(uuid, uuid, date, numeric, text);
create or replace function public.respon_baixa_avis(
  p_avis uuid, p_usuari uuid, p_data date, p_extorn numeric
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  a record;
  v_estat public.estat_vehicle;
  v_baixa uuid;
begin
  select * into a from public.avisos where id = p_avis for update;
  if not found
     or not (a.estat = 'pendent' or (a.estat = 'excepcio' and public.usuari_es_admin(p_usuari))) then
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
end $$;

-- Hi ha una relació amb la matrícula: la baixa passa a 'enviant' amb la relació com a justificant.
-- Amb data passada, s'envia amb data d'avui (retorna la data final).
drop function if exists public.activa_baixa_pendent(uuid, text);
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
    where id = p_baixa and estat = 'esperant_flota'
    returning data_baixa into v_data;
  if not found then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
  return v_data;
end $$;

-- El correu a la corredoria no ha sortit segur: la baixa torna a esperar (es reintentarà amb la propera relació o a mà).
create or replace function public.torna_esperant_flota(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set estat = 'esperant_flota', justificant_path = null
    where id = p_baixa and estat = 'enviant';
end $$;

-- Com 0007, però també amb la clau de servei (enviament automàtic de baixes d'una relació).
create or replace function public.confirma_baixa(p_baixa uuid, p_justificant text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  b record;
  v_estat public.estat_vehicle;
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  select * into b from public.baixes where id = p_baixa for update;
  if not found then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
  if b.estat = 'enviada' then
    return;
  end if;
  if b.estat <> 'enviant' then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
  select estat into v_estat from public.vehicles_assegurats where id = b.vehicle_id for update;
  if v_estat <> 'assegurat' then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;

  update public.baixes
    set estat = 'enviada', justificant_path = coalesce(p_justificant, justificant_path), enviada_at = now()
    where id = p_baixa;
  update public.vehicles_assegurats set estat = 'baixa_enviada' where id = b.vehicle_id;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (b.vehicle_id, 'baixa_enviada', 'Baixa amb data ' || to_char(b.data_baixa, 'DD/MM/YYYY'), v_usuari);
end $$;

-- Administració anul·la una baixa que encara espera Flota AXA (no s'ha enviat res a la corredoria).
create or replace function public.cancela_baixa_pendent(p_baixa uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.usuari_actual_id() is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.baixes set estat = 'anullada', anullada_at = now(), anullada_per = public.usuari_actual_id()
    where id = p_baixa and estat = 'esperant_flota';
  if not found then
    raise exception 'estat_baixa' using errcode = 'P0001';
  end if;
end $$;

-- Còpia exacta de 0022 (casa_rebut i importa_cartera): només canvia 'pendent_polissa' per 'esperant_flota'
-- a la llista de baixes en curs. Grants sense canvis (create or replace els conserva).
create or replace function public.casa_rebut(p_rebut uuid, p_usuari uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  x record;
  v_vehicle_id uuid;
  v_vehicle_prima numeric;
  v_baixa record;
  v_linia record;
  v_prima numeric;
  v_total numeric;
begin
  select * into x from public.rebuts where id = p_rebut for update;

  -- Bloqueja abans el vehicle i després la baixa (mateix ordre que les altres funcions de baixa).
  select id, prima_total into v_vehicle_id, v_vehicle_prima from public.vehicles_assegurats
    where matricula = x.matricula and estat not in ('rebutjat', 'tancat')
    order by created_at desc
    limit 1
    for update;

  if x.tipus = 'emissio' then
    if v_vehicle_id is null then
      return 'sense_vehicle';
    end if;
    update public.rebuts set vehicle_id = v_vehicle_id where id = p_rebut;
    if v_vehicle_prima is null and x.prima_total > 0 and x.fi > x.inici then
      v_prima := round(x.prima_total * 365 / (x.fi - x.inici), 2);
      update public.vehicles_assegurats
        set prima_total = v_prima, polissa = coalesce(polissa, x.polissa)
        where id = v_vehicle_id;
      update public.baixes
        set extorn_esperat = public.extorn_esperat_de(v_prima, data_baixa)
        where vehicle_id = v_vehicle_id and extorn_esperat is null
          and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant')
          and liquidada_at is null and extorn_liquidat is null;
      return 'prima';
    end if;
    return 'emissio';
  end if;

  -- Extorn del semestre cobrat després de la baixa (si no hi ha una baixa pròpia amb la mateixa data).
  if not exists (
    select 1 from public.baixes b join public.vehicles_assegurats v on v.id = b.vehicle_id
    where v.matricula = x.matricula and b.estat = 'enviada' and b.liquidada_at is null and b.data_baixa = x.inici
  ) then
    select l.* into v_linia
      from public.cartera_linies l join public.cartera_conciliacions c on c.id = l.conciliacio_id
      where l.tipus = 'cobrat_despres_baixa' and l.matricula = x.matricula and c.inici = x.inici
        and l.liquidat_at is null and l.descartat_at is null
      limit 1
      for update of l;
    if found then
      update public.rebuts set vehicle_id = coalesce(v_linia.vehicle_id, v_vehicle_id), cartera_linia_id = v_linia.id
        where id = p_rebut;
      return public.recalcula_linia_cartera(v_linia.id);
    end if;
  end if;

  -- Extorn: baixa enviada no liquidada del vehicle (també si ja té un extorn que no quadrava).
  select b.* into v_baixa
    from public.baixes b join public.vehicles_assegurats v on v.id = b.vehicle_id
    where v.matricula = x.matricula and b.estat = 'enviada' and b.liquidada_at is null
    order by (b.data_baixa = x.inici) desc, b.data_baixa desc, b.created_at desc
    limit 1
    for update of b;
  if not found then
    update public.rebuts set vehicle_id = v_vehicle_id where id = p_rebut;
    return 'no_identificat';
  end if;
  update public.rebuts set vehicle_id = v_baixa.vehicle_id, baixa_id = v_baixa.id where id = p_rebut;
  -- Liquidat = suma dels extorns enllaçats (els extorns porten import negatiu).
  select -sum(prima_total) into v_total from public.rebuts where baixa_id = v_baixa.id;
  -- Un extorn amb import positiu o zero no tanca mai res.
  if x.prima_total < 0 and v_total > 0
     and (v_baixa.extorn_esperat is null or abs(v_baixa.extorn_esperat - v_total) <= 1) then
    perform public.tanca_baixa_liquidada(v_baixa.id, v_total, null, p_usuari);
    return 'liquidat';
  end if;
  update public.baixes set extorn_liquidat = v_total where id = v_baixa.id;
  return 'incorrecte';
end $$;

create or replace function public.importa_cartera(p_linies jsonb, p_mare jsonb, p_fitxer text, p_rebuts jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v_inici date;
  v_fi date;
  v_mare numeric;
  v_suma numeric;
  v_quadra boolean;
  v_actualitza_prima boolean;
  v_conciliacio uuid;
  v_descarts jsonb;
  v_extorns jsonb;
  x record;
  v record;
  v_baixa_id uuid;
  v_data_baixa date;
  v_tipus text;
  v_linia uuid;
  r record;
  v_resum jsonb;
  v_rebuts jsonb;
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_linies is null or jsonb_typeof(p_linies) <> 'array' or jsonb_array_length(p_linies) = 0
     or p_fitxer is null or length(btrim(p_fitxer)) = 0
     or (p_mare is not null and jsonb_typeof(p_mare) not in ('object', 'null'))
     or (p_rebuts is not null and jsonb_typeof(p_rebuts) not in ('array', 'null')) then
    raise exception 'dades' using errcode = 'P0001';
  end if;

  select min((e ->> 'inici')::date), min((e ->> 'fi')::date) into v_inici, v_fi from jsonb_array_elements(p_linies) e;
  -- Un sol període per crida (i cap línia sense dades obligatòries).
  if v_inici is null or v_fi is null or v_fi <= v_inici or exists (
    select 1 from jsonb_to_recordset(p_linies) as l(num_rebut text, inici date, fi date, prima_total numeric, matricula text)
    where l.inici is distinct from v_inici or l.fi is distinct from v_fi or l.prima_total is null
      or l.num_rebut is null or length(btrim(l.num_rebut)) = 0
      or l.matricula is null or l.matricula !~ '^[A-Z0-9]{4,10}$'
  ) then
    raise exception 'dades' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_linies) as l(matricula text) group by l.matricula having count(*) > 1
  ) then
    raise exception 'matricula_repetida' using errcode = 'P0001';
  end if;
  if p_mare is not null and jsonb_typeof(p_mare) = 'object' then
    if (p_mare ->> 'inici')::date is distinct from v_inici or (p_mare ->> 'prima_total') is null then
      raise exception 'dades' using errcode = 'P0001';
    end if;
    v_mare := round((p_mare ->> 'prima_total')::numeric, 2);
  end if;

  perform public.bloqueja_periode_cartera(v_inici);

  -- Un període més antic que el darrer conciliat no sobreescriu les primes dels vehicles.
  v_actualitza_prima := v_inici >= coalesce((select max(inici) from public.cartera_conciliacions), v_inici);

  -- De la conciliació anterior d'aquest període es conserven:
  -- * els descarts, només si la línia nova té el mateix tipus, vehicle i prima;
  -- * els extorns enllaçats, per matrícula (es tornen a enllaçar si la línia nova continua sent 'cobrat').
  select coalesce(jsonb_object_agg(l.matricula, jsonb_build_object(
      'tipus', l.tipus, 'vehicle_id', l.vehicle_id, 'prima_total', l.prima_total,
      'descartat_at', l.descartat_at, 'comentari_descart', l.comentari_descart, 'descartat_per', l.descartat_per)), '{}'::jsonb)
    into v_descarts
    from public.cartera_linies l join public.cartera_conciliacions c on c.id = l.conciliacio_id
    where c.inici = v_inici and l.descartat_at is not null;
  select coalesce(jsonb_agg(jsonb_build_object('rebut', x2.id, 'matricula', l.matricula)), '[]'::jsonb)
    into v_extorns
    from public.rebuts x2
    join public.cartera_linies l on l.id = x2.cartera_linia_id
    join public.cartera_conciliacions c on c.id = l.conciliacio_id
    where c.inici = v_inici;
  -- En esborrar la conciliació, rebuts.cartera_linia_id queda a null (on delete set null).
  delete from public.cartera_conciliacions where inici = v_inici;

  select round(sum((e ->> 'prima_total')::numeric), 2) into v_suma from jsonb_array_elements(p_linies) e;
  v_quadra := v_mare is not null and abs(v_mare - v_suma) <= 0.01;
  insert into public.cartera_conciliacions (inici, fi, fitxer, prima_mare, suma_linies, quadra, importat_per)
  values (v_inici, v_fi, left(p_fitxer, 200), v_mare, v_suma, v_quadra, v_usuari)
  returning id into v_conciliacio;

  for x in
    select * from jsonb_to_recordset(p_linies) as l(
      num_rebut text, polissa text, prima_total numeric, prima_neta numeric,
      prima_anual numeric, prima_neta_anual numeric, matricula text
    )
    order by l.matricula
  loop
    -- Cicle obert del vehicle (mateix criteri que casa_rebut); bloqueja abans el vehicle i després la baixa.
    select id, estat, polissa into v from public.vehicles_assegurats
      where matricula = x.matricula and estat not in ('rebutjat', 'tancat')
      order by created_at desc
      limit 1
      for update;
    v_baixa_id := null;
    v_data_baixa := null;
    if not found then
      v_tipus := 'sense_control';
    elsif v.estat in ('baixa_enviada', 'donat_de_baixa') then
      -- Darrera baixa del vehicle que no s'ha anul·lat ni ha fallat
      -- (estats possibles: esperant_flota, enviant, enviada, anullant).
      select id, data_baixa into v_baixa_id, v_data_baixa from public.baixes
        where vehicle_id = v.id and estat not in ('anullada', 'fallida')
        order by created_at desc
        limit 1
        for update;
      -- data_baixa > inici → 'ok' (l'extorn de la baixa ja cobreix el cas).
      -- data_baixa ≤ inici → 'cobrat_despres_baixa' (no s'hauria d'haver cobrat). Cas especial data_baixa = inici:
      --   l'extorn esperat de la pròpia baixa (fins a fiPeriodeCartera, estrictament posterior) ja és el semestre
      --   sencer, així que la línia queda amb extorn_esperat null per no reclamar-lo dues vegades: l'import es
      --   concilia per la baixa (casa_rebut li dona prioritat) i la línia surt a la safata com a excepció.
      -- Sense baixa (o sense data, p. ex. vehicles de la càrrega inicial) no hi ha res que el cobreixi → 'cobrat'.
      v_tipus := case when v_data_baixa is not null and v_data_baixa > v_inici then 'ok' else 'cobrat_despres_baixa' end;
    else
      v_tipus := 'ok';
    end if;

    insert into public.cartera_linies (
      conciliacio_id, tipus, num_rebut, matricula, polissa, prima_total, prima_neta, prima_anual, prima_neta_anual,
      vehicle_id, baixa_id, extorn_esperat
    ) values (
      v_conciliacio, v_tipus, left(btrim(x.num_rebut), 50), x.matricula, left(x.polissa, 50),
      round(x.prima_total, 2), round(x.prima_neta, 2), round(x.prima_anual, 2), round(x.prima_neta_anual, 2),
      v.id, case when v_tipus = 'cobrat_despres_baixa' then v_baixa_id end,
      case when v_tipus = 'cobrat_despres_baixa' and v_data_baixa is distinct from v_inici then round(x.prima_total, 2) end
    );

    if v_tipus = 'ok' and v_actualitza_prima and x.prima_anual is not null and x.prima_anual > 0 then
      update public.vehicles_assegurats
        set prima_total = round(x.prima_anual, 2),
            prima_neta = coalesce(round(x.prima_neta_anual, 2), prima_neta),
            polissa = coalesce(polissa, left(x.polissa, 50))
        where id = v.id;
      update public.baixes
        set extorn_esperat = public.extorn_esperat_de(round(x.prima_anual, 2), data_baixa)
        where vehicle_id = v.id and extorn_esperat is null
          and estat in ('esperant_flota', 'enviant', 'enviada', 'anullant')
          and liquidada_at is null and extorn_liquidat is null;
    end if;
  end loop;

  -- Vehicles assegurats abans de l'inici que no surten al rebut (es salten matrícules que no passen el format).
  insert into public.cartera_linies (conciliacio_id, tipus, matricula, polissa, vehicle_id)
  select v_conciliacio, 'absent', va.matricula, va.polissa, va.id
    from public.vehicles_assegurats va
    where va.estat = 'assegurat' and va.data_alta < v_inici and va.matricula ~ '^[A-Z0-9]{4,10}$'
      and not exists (select 1 from public.cartera_linies l where l.conciliacio_id = v_conciliacio and l.matricula = va.matricula);

  -- Descarts: només si no ha canviat res de la línia.
  update public.cartera_linies l
    set descartat_at = (k.value ->> 'descartat_at')::timestamptz,
        comentari_descart = k.value ->> 'comentari_descart',
        descartat_per = (k.value ->> 'descartat_per')::uuid
    from jsonb_each(v_descarts) k
    where l.conciliacio_id = v_conciliacio and k.key = l.matricula
      and l.tipus = k.value ->> 'tipus'
      and l.vehicle_id is not distinct from (k.value ->> 'vehicle_id')::uuid
      and l.prima_total is not distinct from (k.value ->> 'prima_total')::numeric;

  -- Extorns enllaçats abans: tornen a la línia de la mateixa matrícula si continua sent 'cobrat'. Si no, queden
  -- sense línia ni baixa (surten com a extorn no identificat) i no es reassignen a cap baixa.
  update public.rebuts x2
    set cartera_linia_id = l.id
    from jsonb_to_recordset(v_extorns) as e(rebut uuid, matricula text)
    join public.cartera_linies l on l.conciliacio_id = v_conciliacio and l.matricula = e.matricula
      and l.tipus = 'cobrat_despres_baixa'
    where x2.id = e.rebut;

  -- Extorns del període encara sense casar (p. ex. arribats abans que el rebut) amb una línia 'cobrat'.
  for r in
    select x2.id from public.rebuts x2
    where x2.tipus = 'extorn' and x2.inici = v_inici and x2.baixa_id is null and x2.cartera_linia_id is null
      and x2.descartat_at is null
      and not (x2.id in (select (e ->> 'rebut')::uuid from jsonb_array_elements(v_extorns) e))
      and exists (
        select 1 from public.cartera_linies l
        where l.conciliacio_id = v_conciliacio and l.tipus = 'cobrat_despres_baixa' and l.matricula = x2.matricula
      )
    order by x2.num_rebut
  loop
    perform public.casa_rebut(r.id, v_usuari);
  end loop;

  -- Revalida la liquidació de totes les línies 'cobrat' amb l'extorn esperat nou (±1 €).
  for r in
    select id from public.cartera_linies where conciliacio_id = v_conciliacio and tipus = 'cobrat_despres_baixa'
  loop
    perform public.recalcula_linia_cartera(r.id);
  end loop;

  select jsonb_build_object(
      'ok', count(*) filter (where tipus = 'ok'),
      'sense_control', count(*) filter (where tipus = 'sense_control'),
      'cobrat_despres_baixa', count(*) filter (where tipus = 'cobrat_despres_baixa'),
      'absent', count(*) filter (where tipus = 'absent'),
      'quadra', v_quadra,
      'prima_mare', v_mare,
      'suma_linies', v_suma
    ) into v_resum
    from public.cartera_linies where conciliacio_id = v_conciliacio;

  -- La resta de línies del fitxer (emissions i extorns), dins la mateixa transacció.
  if p_rebuts is not null and jsonb_typeof(p_rebuts) = 'array' and jsonb_array_length(p_rebuts) > 0 then
    v_rebuts := public.importa_rebuts(p_rebuts, p_fitxer);
  end if;
  return v_resum || jsonb_build_object('rebuts', v_rebuts);
end $$;

revoke execute on function public.es_admin_o_servei() from public, anon;
grant execute on function public.es_admin_o_servei() to authenticated, service_role;

-- Només Administració amb sessió.
do $$
declare f text;
begin
  foreach f in array array[
    'prepara_baixa_flota(uuid, date, numeric)',
    'descarta_baixa_flota(uuid)',
    'cancela_baixa_pendent(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- Administració amb sessió o la clau de servei.
do $$
declare f text;
begin
  foreach f in array array[
    'marca_alta_flota(uuid)',
    'activa_baixa_pendent(uuid, text)',
    'torna_esperant_flota(uuid)',
    'confirma_baixa(uuid, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Només la clau de servei (Avisos).
revoke execute on function public.respon_baixa_avis(uuid, uuid, date, numeric) from public, anon, authenticated;
grant execute on function public.respon_baixa_avis(uuid, uuid, date, numeric) to service_role;
