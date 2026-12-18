-- Alta a Flota AXA (Proassa) d'una baixa de tot risc registrada a flota_enviaments.
-- Aplicable sobre 0042 i 0043 (cap de les dues toca aquestes funcions ni flota_enviaments). Idempotent.
-- ───────────── Flota VO: l'alta a Proassa d'una baixa de tot risc queda registrada ─────────────
-- L'Excel de l'alta porta l'última llista enviada a Proassa més el vehicle. Es registra a flota_enviaments
-- (origen 'baixa_tot_risc') perquè sigui la base del proper enviament manual des de la pantalla Flota.
-- El cron no té usuari: enviat_per pot ser nul.
alter table public.flota_enviaments alter column enviat_per drop not null;
alter table public.flota_enviaments add column if not exists baixa_id uuid references public.baixes (id);
alter table public.flota_enviaments drop constraint if exists flota_enviaments_origen_check;
alter table public.flota_enviaments add constraint flota_enviaments_origen_check
  check (origen in ('inicial', 'eina', 'baixa_tot_risc'));

-- Fase 1: reserva l'enviament. p_base ha de ser l'últim enviament vàlid (si ha canviat, 'base_canviada').
create or replace function public.prepara_alta_flota_registre(
  p_base uuid, p_baixa uuid, p_vehicles jsonb, p_matricula text, p_nom_fitxer text, p_proves boolean, p_destinataris text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_base uuid;
  v_id uuid;
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('flota_enviaments'));
  if exists (select 1 from public.flota_enviaments where estat = 'enviant') then
    raise exception 'pendent_confirmar' using errcode = 'P0001';
  end if;
  select id into v_base from public.flota_enviaments
    where estat = 'enviat' and not proves order by created_at desc limit 1;
  if v_base is null then
    raise exception 'sense_base' using errcode = 'P0001';
  end if;
  if v_base is distinct from p_base then
    raise exception 'base_canviada' using errcode = 'P0001';
  end if;
  insert into public.flota_enviaments
    (origen, vehicles, num_vehicles, altes, baixes, nom_fitxer, enviat_per, proves, destinataris, baixa_id)
  values ('baixa_tot_risc', p_vehicles, jsonb_array_length(p_vehicles), array[p_matricula], '{}',
          left(p_nom_fitxer, 200), public.usuari_actual_id(), coalesce(p_proves, false), left(p_destinataris, 500), p_baixa)
  returning id into v_id;
  return v_id;
end $$;

-- Confirmar i descartar: també des del cron (clau de servei). Mateix cos que a la 0011/0012.
create or replace function public.confirma_enviament_flota(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.flota_enviaments set estat = 'enviat', enviat_at = now() where id = p_id and estat = 'enviant';
  if not found and not exists (select 1 from public.flota_enviaments where id = p_id and estat = 'enviat') then
    raise exception 'no_trobat' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.descarta_enviament_flota(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.flota_enviaments set estat = 'fallit' where id = p_id and estat = 'enviant';
  if not found and not exists (select 1 from public.flota_enviaments where id = p_id and estat = 'fallit') then
    raise exception 'ja_resolt' using errcode = 'P0001';
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'prepara_alta_flota_registre(uuid, uuid, jsonb, text, text, boolean, text)',
    'confirma_enviament_flota(uuid)',
    'descarta_enviament_flota(uuid)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end $$;

-- Correcció de revisió: flota_enviaments i baixes no es poden desquadrar. En confirmar un enviament que és
-- l'alta d'una baixa de tot risc (baixa_id), la baixa queda marcada (alta_flota_at) i desprogramada en la
-- mateixa transacció. També quan Administració resol a mà un enviament incert ("Sí, ha sortit").
create or replace function public.confirma_enviament_flota(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_baixa uuid;
begin
  if not public.es_admin_o_servei() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.flota_enviaments set estat = 'enviat', enviat_at = now() where id = p_id and estat = 'enviant'
    returning baixa_id into v_baixa;
  if not found then
    if not exists (select 1 from public.flota_enviaments where id = p_id and estat = 'enviat') then
      raise exception 'no_trobat' using errcode = 'P0001';
    end if;
    select baixa_id into v_baixa from public.flota_enviaments where id = p_id;
  end if;
  if v_baixa is not null then
    update public.baixes set alta_flota_at = coalesce(alta_flota_at, now()), programada = false
      where id = v_baixa and estat = 'esperant_flota';
  end if;
end $$;
revoke execute on function public.confirma_enviament_flota(uuid) from public, anon;
grant execute on function public.confirma_enviament_flota(uuid) to authenticated, service_role;
