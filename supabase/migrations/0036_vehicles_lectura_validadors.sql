-- Vehicles tot risc: els validadors poden consultar la pantalla (només lectura).
-- Afegeix el rol 'validador' a les polítiques de lectura que fa servir /admin/vehicles.
-- Les escriptures continuen passant per funcions/accions que exigeixen Administració.

drop policy if exists vehicles_assegurats_lectura on public.vehicles_assegurats;
create policy vehicles_assegurats_lectura on public.vehicles_assegurats for select to authenticated
  using (
    public.es_admin()
    or public.te_rol('validador')
    or sollicitant_id = public.usuari_actual_id()
    or responsable_id = public.usuari_actual_id()
    or (motiu = 'demo' and public.es_cap_vendes_vn())
    or (estat = 'sollicitat' and public.pot_validar(motiu))
    or public.te_avis_del_vehicle(id)
  );

drop policy if exists carregues_flota_lectura on public.carregues_flota;
create policy carregues_flota_lectura on public.carregues_flota for select to authenticated
  using (public.es_admin() or public.te_rol('validador'));

drop policy if exists baixes_lectura on public.baixes;
create policy baixes_lectura on public.baixes for select to authenticated
  using (public.es_admin() or public.te_rol('validador'));

drop policy if exists relacions_flota_vo_lectura on public.relacions_flota_vo;
create policy relacions_flota_vo_lectura on public.relacions_flota_vo for select to authenticated
  using (public.es_admin() or public.te_rol('validador'));
