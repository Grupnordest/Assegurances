-- FR-10: el cron de la bústia confirma l'alta tot risc quan Masnou envia el PDF de la pòlissa.
-- Equivalent a marca_assegurat (0026) però per matrícula, sense usuari (historial amb usuari_id null)
-- i només executable per service_role. Idempotent: només actua sobre 'enviat' o 'assegurat' sense pòlissa.
create or replace function public.marca_assegurat_bustia(p_matricula text, p_polissa text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  if p_polissa is null or p_polissa = '' then
    raise exception 'polissa' using errcode = 'P0001';
  end if;
  -- Hi ha com a molt una fila oberta per matrícula (vehicles_assegurats_matricula_oberta).
  select id, estat, polissa_path, enviament_alta, sollicitant_id into v
    from public.vehicles_assegurats
    where matricula = p_matricula and estat not in ('rebutjat', 'tancat')
    for update;
  if not found then
    return jsonb_build_object('resultat', 'sense_vehicle');
  end if;

  if v.estat = 'enviat' and v.enviament_alta is null then
    update public.vehicles_assegurats set estat = 'assegurat', polissa_path = p_polissa where id = v.id;
    insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
    values (v.id, 'assegurat', 'Pòlissa rebuda (bústia)', null);
    return jsonb_build_object('resultat', 'assegurat', 'id', v.id, 'sollicitant_id', v.sollicitant_id);
  end if;

  if v.estat = 'assegurat' and v.polissa_path is null then
    update public.vehicles_assegurats set polissa_path = p_polissa where id = v.id;
    insert into public.vehicle_historial (vehicle_id, estat, comentari, usuari_id)
    values (v.id, 'assegurat', 'Pòlissa afegida (bústia)', null);
    return jsonb_build_object('resultat', 'polissa_afegida', 'id', v.id, 'sollicitant_id', v.sollicitant_id);
  end if;

  return jsonb_build_object('resultat', 'sense_vehicle');
end $$;

revoke execute on function public.marca_assegurat_bustia(text, text) from public, anon, authenticated;
grant execute on function public.marca_assegurat_bustia(text, text) to service_role;
