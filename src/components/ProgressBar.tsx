import { curveProgressPercent } from "../lib/format";

export function ProgressBar({
  progressBps,
  label,
}: {
  progressBps: number;
  label?: string;
}) {
  const pct = curveProgressPercent(progressBps);
  return (
    <div className="progress">
      <div className="progress-meta">
        <span>{label ?? "Graduation progress"}</span>
        <strong>{pct.toFixed(2)}%</strong>
      </div>
      <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="progress-fill" style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }} />
      </div>
    </div>
  );
}
