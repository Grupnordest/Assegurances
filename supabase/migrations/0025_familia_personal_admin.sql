-- Les altes amb Motiu Família o Personal empresa només les valida Administració (decisió de l'usuari, 2026-12-04).
-- Redefineix pot_validar (0013); la resta de comprovacions i grants no canvien.
create or replace function public.pot_validar(p_motiu public.motiu_vehicle) returns boolean
language sql stable security definer set search_path = public as $$
  select public.es_admin()
    or (p_motiu = 'vs' and public.te_rol('cap_postvenda'))
    or (p_motiu not in ('vs', 'familia', 'personal') and public.te_rol('validador'))
$$;
