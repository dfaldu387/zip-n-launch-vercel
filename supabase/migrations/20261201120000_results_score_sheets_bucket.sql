-- Private bucket for the score sheets (photo or PDF) that staff upload for each judge
-- on the Results Entry page.
--
-- Not public: a file opens only through a short-lived signed link that a signed-in user
-- asks for. Files are stored as <user id>/<show id>/results-score-sheets/<uuid>.<ext>.
--
-- Run this in the Supabase SQL editor BEFORE deploying. Safe to run twice.

insert into storage.buckets (id, name, public)
values ('results-score-sheets', 'results-score-sheets', false)
on conflict (id) do update set public = false;

drop policy if exists "results-score-sheets signed-in read" on storage.objects;
create policy "results-score-sheets signed-in read"
  on storage.objects for select to authenticated
  using (bucket_id = 'results-score-sheets');

drop policy if exists "results-score-sheets signed-in upload" on storage.objects;
create policy "results-score-sheets signed-in upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'results-score-sheets');

drop policy if exists "results-score-sheets signed-in delete" on storage.objects;
create policy "results-score-sheets signed-in delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'results-score-sheets');
