// Safe save for projects.project_data.
//
// A page must never write back the copy it loaded earlier: anything saved since
// then (an online booking, a payment, another admin) would be erased. This reads
// the NEWEST saved copy, lets the page change only its own part, then writes it.

import { createSerialQueue } from '@/lib/showDataWrite';

const enqueue = createSerialQueue();

/**
 * @param {object} client     supabase client
 * @param {string} projectId
 * @param {(latest: object) => object} buildNext  returns the new project_data; may throw to cancel
 * @returns {Promise<object>} the project_data that was written
 */
export const updateProjectData = (client, projectId, buildNext) => enqueue(async () => {
  const { data: row, error: readError } = await client
    .from('projects')
    .select('project_data')
    .eq('id', projectId)
    .single();
  // No fallback to an old copy: if the newest one can't be read, don't save.
  if (readError) throw readError;

  const next = buildNext(row?.project_data || {});
  const { error } = await client
    .from('projects')
    .update({ project_data: next })
    .eq('id', projectId);
  if (error) throw error;
  return next;
});
