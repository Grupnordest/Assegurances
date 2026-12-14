-- Vehicles flota: la llista d'immobilitzats ja no cal (els vehicles ja surten a l'Estoc de Spiga).
delete from public.flota_llistes where categoria = 'immobilitzats';
alter table public.flota_llistes drop constraint flota_llistes_categoria_check;
alter table public.flota_llistes
  add constraint flota_llistes_categoria_check check (categoria in ('pendents_facturar', 'campers'));
