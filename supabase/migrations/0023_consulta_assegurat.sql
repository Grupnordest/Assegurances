-- Consulta "Està assegurat?" per matrícula (spec-consulta-assegurat.md).
-- Qualsevol usuari actiu; retorna només els camps decidits d'una sola matrícula, sense obrir RLS.

create or replace function public.consulta_assegurat(p_matricula text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v record;
  v_enviament timestamptz;
  v_estoc boolean;
begin
  if public.usuari_actual_id() is null then
    raise exception 'permis' using errcode = '42501';
  end if;

  select l.cobertura, l.estat, l.data_alta, l.data_prevista_baixa, l.responsable_nom into v
    from public.vehicles_llista l
    where l.matricula = p_matricula
      and l.estat in ('sollicitat', 'enviat', 'assegurat', 'baixa_enviada')
    order by l.created_at desc
    limit 1;
  if found then
    return jsonb_build_object(
      'tipus', 'masnou', 'cobertura', v.cobertura, 'estat', v.estat,
      'data_alta', v.data_alta, 'data_prevista_baixa', v.data_prevista_baixa, 'responsable', v.responsable_nom
    );
  end if;

  -- Flota VO: només si surt a l'últim enviament confirmat i no de proves (el que té Proassa).
  select coalesce(e.enviat_at, e.created_at) into v_enviament
    from (
      select * from public.flota_enviaments
      where estat = 'enviat' and proves = false
      order by created_at desc
      limit 1
    ) e
    where e.vehicles @> jsonb_build_array(jsonb_build_object('matricula', p_matricula));
  if v_enviament is not null then
    return jsonb_build_object('tipus', 'flota', 'data_enviament', v_enviament);
  end if;

  select exists (select 1 from public.estoc_vigent where matricula = p_matricula) into v_estoc;
  return jsonb_build_object('tipus', 'cap', 'a_estoc', v_estoc);
end $$;

revoke execute on function public.consulta_assegurat(text) from public, anon;
grant execute on function public.consulta_assegurat(text) to authenticated;
