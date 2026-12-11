-- Relació de Flota VO recollida automàticament de la bústia assegurances@ (spec-relacio-flota-des-de-bustia).
-- La tasca programada no té usuari: carregat_per passa a nullable i s'hi afegeix l'origen.
-- Idempotència: un mateix PDF (sha256) o un mateix correu (missatge_id) no es registren dues vegades.

alter table public.relacions_flota_vo
  alter column carregat_per drop not null,
  add column origen text not null default 'manual' check (origen in ('manual', 'bustia')),
  add column sha256 text,
  add column missatge_id text,
  add column remitent text,
  add constraint relacions_flota_vo_origen_usuari check ((origen = 'manual') = (carregat_per is not null));

create unique index relacions_flota_vo_sha256 on public.relacions_flota_vo (sha256) where sha256 is not null;
-- Un correu pot portar diversos PDF: la unicitat la dona el hash; aquest índex és per consultar per correu.
create index relacions_flota_vo_missatge on public.relacions_flota_vo (missatge_id) where missatge_id is not null;

-- La vista amb * es congela a la creació: es recrea perquè inclogui les columnes noves.
create or replace view public.relacio_flota_vigent with (security_invoker = true) as
  select * from public.relacions_flota_vo order by data_relacio desc, created_at desc, id desc limit 1;

-- Pujada a mà: ara amb el hash. Si el PDF ja hi era, retorna l'id existent i nova = false.
drop function if exists public.registra_relacio(date, text, text, text[]);
create or replace function public.registra_relacio(
  p_data date, p_fitxer text, p_nom_fitxer text, p_matricules text[], p_sha256 text default null
) returns table (id uuid, nova boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v_id uuid;
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_sha256 is not null then
    select r.id into v_id from public.relacions_flota_vo r where r.sha256 = p_sha256;
    if v_id is not null then
      return query select v_id, false;
      return;
    end if;
  end if;
  insert into public.relacions_flota_vo (data_relacio, fitxer, nom_fitxer, matricules, carregat_per, sha256)
  values (p_data, p_fitxer, left(p_nom_fitxer, 200), p_matricules, v_usuari, p_sha256)
  on conflict (sha256) where sha256 is not null do nothing
  returning relacions_flota_vo.id into v_id;
  if v_id is null then
    select r.id into v_id from public.relacions_flota_vo r where r.sha256 = p_sha256;
    return query select v_id, false;
    return;
  end if;
  return query select v_id, true;
end $$;

-- Recollida de la bústia (només la clau de servei).
create or replace function public.registra_relacio_bustia(
  p_data date, p_fitxer text, p_nom_fitxer text, p_matricules text[],
  p_sha256 text, p_missatge_id text, p_remitent text
) returns table (id uuid, nova boolean)
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_sha256 is null or p_missatge_id is null then
    raise exception 'dades' using errcode = '22023';
  end if;
  select r.id into v_id from public.relacions_flota_vo r where r.sha256 = p_sha256;
  if v_id is not null then
    return query select v_id, false;
    return;
  end if;
  insert into public.relacions_flota_vo
    (data_relacio, fitxer, nom_fitxer, matricules, carregat_per, origen, sha256, missatge_id, remitent)
  values (p_data, p_fitxer, left(p_nom_fitxer, 200), p_matricules, null, 'bustia', p_sha256, p_missatge_id, left(p_remitent, 320))
  on conflict (sha256) where sha256 is not null do nothing
  returning relacions_flota_vo.id into v_id;
  if v_id is null then
    select r.id into v_id from public.relacions_flota_vo r where r.sha256 = p_sha256;
    return query select v_id, false;
    return;
  end if;
  return query select v_id, true;
end $$;

revoke execute on function public.registra_relacio(date, text, text, text[], text) from public, anon;
grant execute on function public.registra_relacio(date, text, text, text[], text) to authenticated;
revoke execute on function public.registra_relacio_bustia(date, text, text, text[], text, text, text) from public, anon, authenticated;
grant execute on function public.registra_relacio_bustia(date, text, text, text[], text, text, text) to service_role;
grant select on public.relacio_flota_vigent to authenticated;
