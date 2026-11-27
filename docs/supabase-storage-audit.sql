-- Read-only: run in the Supabase SQL editor for the project being inspected.
-- Storage usage is object bytes; this does not measure database size or egress.
-- Never DELETE rows from storage.objects to clean files: use the Storage API/UI.

-- Per bucket / top-level directory, including files outside ai-phone-backup.
select bucket_id,
       split_part(name, '/', 1) as directory,
       count(*) as objects,
       round(sum(coalesce((metadata ->> 'size')::numeric, 0)) / 1024 / 1024, 2) as mib
from storage.objects
group by bucket_id, split_part(name, '/', 1)
order by sum(coalesce((metadata ->> 'size')::numeric, 0)) desc;

-- Largest files. Do not share names if they include private identifiers.
select bucket_id, name,
       round(coalesce((metadata ->> 'size')::numeric, 0) / 1024 / 1024, 2) as mib,
       created_at, updated_at
from storage.objects
order by coalesce((metadata ->> 'size')::numeric, 0) desc
limit 30;
