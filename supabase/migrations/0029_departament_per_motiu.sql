-- Departament segons el motiu (spec-departament-per-motiu.md), part 2.
-- * departament_de: cap_vendes_vn → vn, cap_vendes_vo → vo;
-- * vehicles_llista: les demos tenen de Responsable efectiu el Cap de vendes VN actiu (com els VS el Cap de
--   postvenda) i surt la columna departament_efectiu (VS → postvenda; demo i prova → vn; família → comuns;
--   client i personal → el del càrrec del Responsable efectiu; sense motiu → nul);
-- * despesa_vehicles (Comptabilitat) fa servir departament_efectiu.

create or replace function public.departament_de(p_carrec public.carrec_usuari) returns public.departament
language sql immutable set search_path = public as $$
  select case p_carrec
    when 'assessor_venda_vn' then 'vn'
    when 'assessor_venda_vo' then 'vo'
    when 'assessor_taller' then 'postvenda'
    when 'cap_taller' then 'postvenda'
    when 'cap_vendes_vn' then 'vn'
    when 'cap_vendes_vo' then 'vo'
    when 'administracio' then 'backoffice'
    when 'direccio' then 'backoffice'
    when 'altres' then 'backoffice'
  end::public.departament
$$;

-- Mateixes columnes i ordre que 0017; departament_efectiu, al final.
create or replace view public.vehicles_llista with (security_invoker = true) as
  select
    v.id, v.matricula, v.polissa, v.estat, v.motiu, v.responsable_id, v.centre_id, v.cobertura, v.franquicia,
    v.data_alta, v.data_venciment, v.prima_neta, v.prima_total, v.marca_model, v.vin, v.color,
    v.data_prevista_baixa, v.nota, v.origen, v.created_at, v.updated_at,
    c.nom as centre_nom,
    case v.motiu when 'vs' then cap.id when 'demo' then cvn.id else r.id end as responsable_efectiu_id,
    case v.motiu when 'vs' then cap.nom when 'demo' then cvn.nom else r.nom end as responsable_nom,
    (v.motiu is null
      or (v.motiu = 'vs' and cap.id is null)
      or (v.motiu = 'demo' and cvn.id is null)
      or (v.motiu not in ('vs', 'demo') and (r.id is null or not r.actiu))) as pendent,
    v.polissa_path, v.sollicitant_id, v.validat_per, v.validat_at,
    case
      when v.motiu = 'vs' then 'postvenda'::public.departament
      when v.motiu in ('demo', 'prova') then 'vn'::public.departament
      when v.motiu = 'familia' then 'comuns'::public.departament
      when v.motiu in ('client', 'personal') then public.departament_de(r.carrec)
    end as departament_efectiu
  from public.vehicles_assegurats v
  left join public.centres c on c.id = v.centre_id
  left join public.usuaris r on r.id = v.responsable_id
  left join lateral (
    select u.id, u.nom
    from public.usuaris u
    join public.usuari_rols ur on ur.usuari_id = u.id and ur.rol = 'cap_postvenda'
    where u.actiu
    order by u.nom
    limit 1
  ) cap on true
  left join lateral (
    select u.id, u.nom
    from public.usuaris u
    where u.actiu and u.carrec = 'cap_vendes_vn'
    order by u.nom
    limit 1
  ) cvn on true;

-- El Cap de vendes VN és el Responsable de les Demo: les ha de poder llegir (com a 0018 el Responsable).
create or replace function public.es_cap_vendes_vn() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.usuaris u
    where u.id = public.usuari_actual_id() and u.actiu and u.carrec = 'cap_vendes_vn'
  )
$$;
revoke execute on function public.es_cap_vendes_vn() from public, anon;
grant execute on function public.es_cap_vendes_vn() to authenticated;

drop policy if exists vehicles_assegurats_lectura on public.vehicles_assegurats;
create policy vehicles_assegurats_lectura on public.vehicles_assegurats for select to authenticated
  using (
    public.es_admin()
    or sollicitant_id = public.usuari_actual_id()
    or responsable_id = public.usuari_actual_id()
    or (motiu = 'demo' and public.es_cap_vendes_vn())
    or (estat = 'sollicitat' and public.pot_validar(motiu))
    or public.te_avis_del_vehicle(id)
  );

create or replace function public.despesa_vehicles(p_inici date, p_fi date)
returns table (
  id uuid, matricula text, marca_model text, departament public.departament, responsable_nom text,
  data_alta date, data_fi date, prima_total numeric
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
  v_admin boolean := public.es_admin();
begin
  if v_usuari is null then
    raise exception 'permis' using errcode = '42501';
  end if;
  if p_inici is null or p_fi is null or p_fi < p_inici then
    raise exception 'periode' using errcode = 'P0001';
  end if;

  return query
  select x.id, x.matricula, x.marca_model, x.departament_efectiu, x.responsable_nom, x.data_alta, x.data_fi, x.prima_total
  from (
    select l.id, l.matricula, l.marca_model, l.departament_efectiu, l.responsable_nom, l.data_alta,
      coalesce(
        (select b.data_baixa from public.baixes b
          where b.vehicle_id = l.id and b.estat = 'enviada'
          order by b.created_at desc limit 1),
        case when l.estat in ('donat_de_baixa', 'tancat') then l.data_prevista_baixa end
      ) as data_fi,
      l.prima_total, l.estat
    from public.vehicles_llista l
    where l.estat in ('assegurat', 'baixa_enviada', 'donat_de_baixa', 'tancat')
      and (v_admin or l.responsable_efectiu_id = v_usuari)
  ) x
  where not (x.estat in ('donat_de_baixa', 'tancat') and x.data_fi is null)
    and (x.data_alta is null or x.data_alta <= p_fi)
    and (x.data_fi is null or x.data_fi >= p_inici)
  order by x.departament_efectiu nulls last, x.matricula;
end $$;

revoke execute on function public.despesa_vehicles(date, date) from public, anon;
grant execute on function public.despesa_vehicles(date, date) to authenticated;
