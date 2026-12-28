import React, { useState } from 'react';
import { cn } from '@/lib/utils';

// Text in the schedule preview that is changed by clicking it. It is a button so a locked
// show (disabled fieldset) cannot be edited.
const EditableText = ({ value, onSave, className, title = 'Click to edit', children }) => {
    const [draft, setDraft] = useState(null);

    if (draft === null) {
        return (
            <button
                type="button"
                title={title}
                onClick={() => setDraft(value)}
                className={cn('cursor-text rounded px-0.5 text-inherit hover:bg-amber-100 hover:text-black disabled:cursor-default disabled:hover:bg-transparent', className)}
            >
                {children ?? value}
            </button>
        );
    }

    const save = () => {
        setDraft(null);
        if (draft !== value) onSave(draft);
    };

    return (
        <input
            autoFocus
            aria-label={title}
            value={draft}
            size={Math.max(draft.length + 1, 4)}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={save}
            onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); save(); }
                if (e.key === 'Escape') setDraft(null);
            }}
            className={cn('max-w-full rounded border border-blue-400 bg-white px-1 text-black outline-none', className, 'min-w-0')}
        />
    );
};

export default EditableText;
