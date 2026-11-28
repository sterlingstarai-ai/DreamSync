import { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { claimMilestone } from '../../lib/utils/milestones';
import analytics from '../../lib/adapters/analytics';

export default function StreakCelebration({ userId, days, date }) {
  const [message, setMessage] = useState(null);
  useEffect(() => {
    claimMilestone(userId, days, date).then(result => {
      if (!result) return;
      setMessage(result);
      analytics.track('streak_milestone', { days });
    }).catch(() => {});
  }, [userId, days, date]);
  if (!message) return null;
  return <div role="status" className="mb-5 flex items-center gap-3 rounded-xl bg-emerald-50 p-4 text-[var(--status-success-contrast)]">
    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
    <p className="flex-1 text-sm font-medium">{message}</p>
    <button aria-label="축하 메시지 닫기" className="flex min-h-11 min-w-11 items-center justify-center" onClick={() => setMessage(null)}>
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  </div>;
}
