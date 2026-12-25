import { useMemo } from 'react';
import { splitIssues } from '../lib/issueLinks';
import { useActionStore } from '../store/actionStore';
import { useRepoStore } from '../store/repoStore';

/** A commit message whose issue numbers open the page of the issue */
export function IssueText({ text }: { text: string }) {
  const webSite = useRepoStore((s) => s.webSite);
  const parts = useMemo(() => (webSite ? splitIssues(text) : [text]), [text, webSite]);
  return (
    <>
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : (
          <button
            key={i}
            type="button"
            className="dl-issue-link"
            title={`Open ${part.text} on ${webSite?.name}`}
            onClick={() => void useActionStore.getState().openWebLink({ kind: 'issue', number: part.issue })}
          >
            {part.text}
          </button>
        ),
      )}
    </>
  );
}
