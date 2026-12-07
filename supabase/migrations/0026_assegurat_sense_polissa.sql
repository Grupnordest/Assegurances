-- Millora 2: Masnou pot confirmar l'alta sense adjuntar la pòlissa; el PDF es puja després.
-- Còpia de marca_assegurat (0013) amb p_polissa opcional i historial que ho diu.
create or replace function public.marca_assegurat(p_id uuid, p_polissa text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_usuari uuid := public.usuari_actual_id();
begin
  if v_usuari is null or not public.es_admin() then
    raise exception 'permis' using errcode = '42501';
  end if;
  update public.vehicles_assegurats set estat = 'assegurat', polissa_path = p_polissa
    where id = p_id and estat = 'enviat' and enviament_alta is null;
  if not found then
    raise exception 'estat_alta' using errcode = 'P0001';
  end if;
  insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
  values (p_id, 'assegurat', case when p_polissa is null then 'Assegurat sense pòlissa' else 'Pòlissa rebuda' end, v_usuari);
end $$;

revoke execute on function public.marca_assegurat(uuid, text) from public, anon;
grant execute on function public.marca_assegurat(uuid, text) to authenticated;
