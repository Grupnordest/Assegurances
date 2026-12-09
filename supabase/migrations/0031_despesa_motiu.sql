-- Comptabilitat: despesa_vehicles retorna també el motiu (columna Ús del detall).
-- Canvia el tipus de retorn: cal esborrar la funció abans.
drop function if exists public.despesa_vehicles(date, date);

create function public.despesa_vehicles(p_inici date, p_fi date)
returns table (
  id uuid, matricula text, marca_model text, departament public.departament, responsable_nom text,
  data_alta date, data_fi date, prima_total numeric, centre_id smallint, centre_nom text, motiu public.motiu_vehicle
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
  select x.id, x.matricula, x.marca_model, x.departament_efectiu, x.responsable_nom, x.data_alta, x.data_fi, x.prima_total, x.centre_id, x.centre_nom, x.motiu
  from (
    select l.id, l.matricula, l.marca_model, l.departament_efectiu, l.responsable_nom, l.data_alta,
      coalesce(
        (select b.data_baixa from public.baixes b
          where b.vehicle_id = l.id and b.estat = 'enviada'
          order by b.created_at desc limit 1),
        case when l.estat in ('donat_de_baixa', 'tancat') then l.data_prevista_baixa end
      ) as data_fi,
      l.prima_total, l.estat, l.centre_id, l.centre_nom, l.motiu
    from public.vehicles_llista l
    where l.estat in ('assegurat', 'baixa_enviada', 'donat_de_baixa', 'tancat')
      and (v_admin or l.responsable_efectiu_id = v_usuari)
  ) x
  where not (x.estat in ('donat_de_baixa', 'tancat') and x.data_fi is null)
    and (x.data_alta is null or x.data_alta <= p_fi)
    and (x.data_fi is null or x.data_fi >= p_inici)
  order by x.centre_nom nulls last, x.departament_efectiu nulls last, x.matricula;
end $$;

revoke execute on function public.despesa_vehicles(date, date) from public, anon;
grant execute on function public.despesa_vehicles(date, date) to authenticated;
