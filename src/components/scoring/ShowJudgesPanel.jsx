import React from 'react';
import { Loader2 } from 'lucide-react';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import AddJudgeDialog from '@/components/scoring/AddJudgeDialog';
import ClassJudgesDialog from '@/components/scoring/ClassJudgesDialog';
import JudgeBar from '@/components/scoring/JudgeBar';
import JudgeSetsDialog from '@/components/scoring/JudgeSetsDialog';
import { classLabel, classList } from '@/lib/scoringJudgeSets';

/** Judges of a show that has no pattern book: the Scoring Portal's judge tools and who judges what. */
const ShowJudgesPanel = ({ showId }) => {
  const { isLoading, show, setShow, setScoredKeys, book, rows, canPost, viewOnly } = useShowScoringClasses(showId);
  if (isLoading) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!show || !canPost) return null;
  const onSaved = (next, scored) => { setScoredKeys(scored); setShow(next); };
  const classes = classList(rows);

  return (
    <div className="w-full max-w-4xl text-left">
      {!viewOnly && (
        <JudgeBar show={show} book={book} onSaved={onSaved}>
          {rows.length > 0 && <JudgeSetsDialog show={show} book={book} rows={rows} onSaved={onSaved} />}
          {rows.length > 0 && <ClassJudgesDialog show={show} book={book} rows={rows} onSaved={onSaved} />}
          <AddJudgeDialog show={show} rows={rows} onAdded={setShow} />
        </JudgeBar>
      )}
      {classes.length > 0 && (
        <div className="divide-y rounded-lg border">
          {classes.map((c) => (
            <div key={c.classKey} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-sm">
              <span className="font-medium">{classLabel(c)}</span>
              <span className="text-muted-foreground">{c.judges.join(', ') || 'No judge'}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ShowJudgesPanel;
