-- Departament segons el motiu (spec-departament-per-motiu.md), part 1: valors nous dels enums.
-- Va en una migració a part: un valor nou d'un enum no es pot fer servir a la mateixa transacció.
alter type public.carrec_usuari rename value 'cap_vendes' to 'cap_vendes_vn';
alter type public.carrec_usuari add value if not exists 'cap_vendes_vo' after 'cap_vendes_vn';
alter type public.departament add value if not exists 'comuns';
