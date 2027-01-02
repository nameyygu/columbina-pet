begin;
create schema if not exists pet_sync;
revoke all on schema pet_sync from public, anon, authenticated;
create table if not exists pet_sync.accounts (
  owner uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '{}',
  revision bigint not null default 0
);
create table if not exists pet_sync.devices (
  owner uuid references pet_sync.accounts(owner) on delete cascade,
  device uuid not null,
  seq bigint not null,
  primary key(owner,device)
);
revoke all on all tables in schema pet_sync from public, anon, authenticated;

create or replace function public.pet_memory(
  device_id uuid default null, step bigint default 0,
  additions jsonb default '{}', pins jsonb default '{}', removals jsonb default '[]'
) returns jsonb
language plpgsql security definer set search_path = pg_catalog
as $$
declare
  uid uuid := auth.uid();
  current_items jsonb;
  updated jsonb;
  rev bigint;
  acknowledged bigint;
begin
  if uid is null then raise exception 'login required'; end if;
  insert into pet_sync.accounts(owner) values(uid) on conflict do nothing;
  select items,revision into current_items,rev from pet_sync.accounts where owner=uid for update;
  if device_id is not null then
    if step is null or step<1 or jsonb_typeof(additions) is distinct from 'object'
       or jsonb_typeof(pins) is distinct from 'object' or jsonb_typeof(removals) is distinct from 'array'
       or octet_length(additions::text)+octet_length(pins::text)+octet_length(removals::text)>8000000
    then raise exception 'invalid update'; end if;
    select seq into acknowledged from pet_sync.devices where owner=uid and device=device_id;
    if step>coalesce(acknowledged,0)+1 then raise exception 'unexpected sequence'; end if;
    if step=coalesce(acknowledged,0)+1 then
      if exists (select 1 from jsonb_each(additions || pins) where length(trim(key))=0 or length(key)>400 or jsonb_typeof(value)<>'boolean')
        or exists (select 1 from jsonb_array_elements(removals) where jsonb_typeof(value)<>'string') then
        raise exception 'invalid memory';
      end if;
      updated := current_items - array(select jsonb_array_elements_text(removals));
      select updated || coalesce(jsonb_object_agg(key, (value='true' or updated->key='true') is true),'{}')
        into updated from jsonb_each(additions);
      select updated || coalesce(jsonb_object_agg(key,value),'{}') into updated from jsonb_each(pins) where updated ? key;
      if octet_length(updated::text)>4000000 then raise exception 'memory size limit'; end if;
      if updated<>current_items then
        current_items:=updated; rev:=rev+1;
        update pet_sync.accounts set items=current_items,revision=rev where owner=uid;
      end if;
      insert into pet_sync.devices(owner,device,seq) values(uid,device_id,step)
        on conflict(owner,device) do update set seq=excluded.seq;
    end if;
  end if;
  return jsonb_build_object('items',current_items,'revision',rev);
end $$;
revoke all on function public.pet_memory(uuid,bigint,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.pet_memory(uuid,bigint,jsonb,jsonb,jsonb) to authenticated;
commit;
