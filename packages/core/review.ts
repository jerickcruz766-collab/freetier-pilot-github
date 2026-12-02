import type { Evidence } from "./pilot.ts";

type CheckReference = Pick<Evidence, "id" | "expected">;

export type VerificationDelta = {
  checked_in_both: number;
  fixed: CheckReference[];
  regressions: CheckReference[];
  not_rechecked: CheckReference[];
};

// Compare static observations only. User judgment and an absent check stay pending.
export function compareVerifiedRuns(before: Evidence[], after: Evidence[]): VerificationDelta {
  const latest = new Map(after.filter((check) => check.level === "static").map((check) => [check.id, check]));
  const delta: VerificationDelta = { checked_in_both: 0, fixed: [], regressions: [], not_rechecked: [] };
  for (const check of before) {
    if (check.level !== "static" || check.status === "not_run") continue;
    const next = latest.get(check.id);
    const reference = { id: check.id, expected: check.expected };
    if (!next || next.status === "not_run" || next.expected !== check.expected) {
      delta.not_rechecked.push(reference);
      continue;
    }
    delta.checked_in_both++;
    if (check.status === "fail" && next.status === "pass") delta.fixed.push(reference);
    if (check.status === "pass" && next.status === "fail") delta.regressions.push(reference);
  }
  return delta;
}

export function nextVerification(evidence: Evidence[], delta?: VerificationDelta | null) {
  const firstRegression = delta?.regressions[0];
  return (firstRegression && evidence.find((item) =>
    item.level === "static" && item.id === firstRegression.id && item.status === "fail")) ??
    evidence.find((item) => item.status === "fail") ?? evidence.find((item) => item.status === "not_run");
}
