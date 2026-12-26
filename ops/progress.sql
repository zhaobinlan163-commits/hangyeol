-- Run in the Supabase SQL editor. Safe to re-run. No existing rows are reset.
begin;
create schema if not exists hangyeol_private;
revoke all on schema hangyeol_private from public, anon, authenticated;
create table if not exists hangyeol_private.progress (
  slot text primary key check (slot ~ '^[0-9a-f]{64}$'),
  revision uuid not null default gen_random_uuid(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  previous_payload jsonb,
  saved_at timestamptz not null default now()
);
alter table hangyeol_private.progress enable row level security;
revoke all on hangyeol_private.progress from public, anon, authenticated;

-- The predicate is rechecked after concurrent writers release the row lock.
create or replace function public.hangyeol_progress(p_slot text, p_expected text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r hangyeol_private.progress%rowtype;
begin
  if p_data is null then
    select * into r from hangyeol_private.progress where slot = p_slot;
    if not found then
      return jsonb_build_object('exists', false, 'revision', 'new', 'data', null);
    end if;
    return jsonb_build_object('exists', true, 'revision', r.revision, 'data', r.payload);
  end if;
  if p_expected = 'new' then
    insert into hangyeol_private.progress(slot, payload) values (p_slot, p_data)
    on conflict do nothing returning * into r;
  else
    update hangyeol_private.progress
    set previous_payload = payload, payload = p_data, revision = gen_random_uuid(), saved_at = now()
    where slot = p_slot and revision::text = p_expected
      and not exists (
        select item->>'id' from jsonb_array_elements(payload->'hangyeol_practice_v1') item
        except
        select item->>'id' from jsonb_array_elements(p_data->'hangyeol_practice_v1') item
      )
    returning * into r;
  end if;
  if not found then return jsonb_build_object('conflict', true); end if;
  return jsonb_build_object('revision', r.revision, 'savedAt', r.saved_at);
end;
$$;
revoke all on function public.hangyeol_progress(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.hangyeol_progress(text,text,jsonb) to service_role;
commit;
