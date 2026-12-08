-- Scouting compartido (LabBot). Ejecutar completo en Supabase > SQL Editor.
-- Lectura pública con la llave anon; escritura SOLO con el PIN de un recolector (función submit_records).
create table if not exists scouting_records (
  id text primary key,                 -- "match-equipo": un solo registro por match/robot
  data jsonb not null,
  ts bigint not null default 0,        -- Rec.ts; gana el más reciente
  updated_at timestamptz not null default now()
);
create table if not exists collectors (name text primary key, pin_hash text not null);
alter table scouting_records enable row level security;
alter table collectors enable row level security;
-- Sin políticas de escritura: nadie escribe directo. Lectura abierta de registros:
drop policy if exists "leer" on scouting_records;
create policy "leer" on scouting_records for select using (true);
-- collectors no tiene políticas: anon no puede leerla.

create or replace function submit_records(p_pin text, p_recs jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  if not exists (select 1 from collectors where pin_hash = encode(sha256(convert_to(p_pin, 'utf8')), 'hex')) then
    raise exception 'PIN incorrecto' using errcode = '42501';
  end if;
  if jsonb_array_length(p_recs) > 200 then raise exception 'demasiados' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_recs) loop
    insert into scouting_records(id, data, ts) values (r->>'id', r, coalesce((r->>'ts')::bigint, 0))
    on conflict (id) do update set data = excluded.data, ts = excluded.ts, updated_at = now()
      where excluded.ts > scouting_records.ts;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function submit_records(text, jsonb) from public;
grant execute on function submit_records(text, jsonb) to anon;

-- Crea los 4 recolectores (cambia nombres y PINs):
-- insert into collectors values ('ana', encode(sha256(convert_to('1234','utf8')),'hex'));
