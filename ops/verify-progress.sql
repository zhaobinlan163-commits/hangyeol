-- Run separately after progress.sql. All writes are rolled back.
begin;
set local role service_role;
do $$
declare
  slot_id text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  first_save jsonb;
  updated jsonb;
  sample jsonb := '{"hangyeol_practice_v1":[{"id":"demo"}]}';
begin
  first_save := public.hangyeol_progress(slot_id,'new',sample);
  if first_save->>'revision' is null or
    public.hangyeol_progress(slot_id,null,null)->'data' is distinct from sample then
    raise exception 'Create or read failed';
  end if;
  if public.hangyeol_progress(slot_id,first_save->>'revision','{}')->>'conflict' is distinct from 'true' then
    raise exception 'Missing history protection failed';
  end if;
  updated := public.hangyeol_progress(slot_id,first_save->>'revision',sample);
  if updated->>'revision' is null or updated->>'revision' = first_save->>'revision' or
    public.hangyeol_progress(slot_id,first_save->>'revision',sample)->>'conflict' is distinct from 'true' then
    raise exception 'Revision protection failed';
  end if;
end $$;
rollback;
select 'PASS' as result;
