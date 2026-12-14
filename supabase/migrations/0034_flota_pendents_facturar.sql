-- Vehicles flota: "Immobilitzats" i "VO pendents de facturar" passen a ser dues llistes separades.
-- La llista que ja hi ha es queda com a 'immobilitzats'; la de pendents de facturar s'haurà de pujar.
alter table public.flota_llistes drop constraint flota_llistes_categoria_check;
alter table public.flota_llistes
  add constraint flota_llistes_categoria_check check (categoria in ('immobilitzats', 'pendents_facturar', 'campers'));
