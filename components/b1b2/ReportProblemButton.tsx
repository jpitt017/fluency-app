'use client';

import { OPEN_ISSUE_REPORT_EVENT } from '@/lib/b1b2/issue-report-event.mjs';

/** Opens the one report dialog (IssueReporter, in the root layout). */
export default function ReportProblemButton({ className, onOpen }: { className: string; onOpen?: () => void }) {
  return (
    <button
      type="button"
      data-hide-during-placement
      onClick={() => {
        onOpen?.();
        window.dispatchEvent(new Event(OPEN_ISSUE_REPORT_EVENT));
      }}
      className={className}
    >
      Problem? Tell us
    </button>
  );
}
