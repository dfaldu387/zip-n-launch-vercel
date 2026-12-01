import { v4 as uuidv4 } from 'uuid';
import { supabase } from '@/lib/supabaseClient';
import { validatePostedFile } from '@/lib/postedScoreSheets';

// Score sheets (photo or PDF) uploaded for each judge on the Results Entry page.
// Private bucket: a file opens only through a short-lived signed link. See
// supabase/migrations/20261201120000_results_score_sheets_bucket.sql.
export const RESULTS_SHEETS_BUCKET = 'results-score-sheets';

const extensionOf = (file) => {
  const fromName = (file?.name || '').split('.').pop();
  if (fromName && fromName.length <= 5 && !fromName.includes('/')) return fromName.toLowerCase();
  return file?.type === 'application/pdf' ? 'pdf' : 'jpg';
};

/** Uploads one file and returns the record to keep on the class result. Throws a readable error. */
export const uploadResultsScoreSheet = async (file, { userId, showId, judgeKey, judgeTitle }) => {
  const problem = validatePostedFile(file);
  if (problem) throw new Error(problem);
  if (!userId) throw new Error('You must be signed in to upload a score sheet.');
  const id = uuidv4();
  const path = `${userId}/${showId}/results-score-sheets/${id}.${extensionOf(file)}`;
  const { error } = await supabase.storage.from(RESULTS_SHEETS_BUCKET).upload(path, file, { contentType: file.type || undefined });
  if (error) throw error;
  return { id, judgeKey: judgeKey || null, judgeTitle: judgeTitle || '', fileName: file.name || 'score sheet', path, uploadedAt: new Date().toISOString() };
};

/** A link that opens the file for an hour, or null. */
export const resultsScoreSheetLink = async (path) => {
  const { data, error } = await supabase.storage.from(RESULTS_SHEETS_BUCKET).createSignedUrl(path, 3600);
  return error ? null : data?.signedUrl || null;
};

export const deleteResultsScoreSheet = async (path) => {
  const { error } = await supabase.storage.from(RESULTS_SHEETS_BUCKET).remove([path]);
  if (error) throw error;
};
