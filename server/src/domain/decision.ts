/**
 * Approval readiness (SRS 6.6), mirroring the database guard on
 * applications: APPROVED needs a submitted PASS inspection for the current
 * attempt and a PASS report from every laboratory assigned to that attempt.
 * The database still enforces this; here it lets the approver see why.
 */
export type DecisionInputs = {
  status: string;
  attemptNo: number;
  inspection: { status: 'DRAFT' | 'SUBMITTED'; result: 'PASS' | 'FAIL' | null; attemptNo: number } | null;
  labs: Array<{ attemptNo: number; status: 'ASSIGNED' | 'REPORTED'; result: 'PASS' | 'FAIL' | null; labName: string }>;
};

export type Readiness = {
  /** Reasons approval is not possible yet; empty when it is. */
  approveBlockers: string[];
  canReject: boolean;
};

export function decisionReadiness(d: DecisionInputs): Readiness {
  if (d.status !== 'INSPECTED') {
    const why = `The application is ${d.status}; decisions are made once it is INSPECTED`;
    return { approveBlockers: [why], canReject: false };
  }
  const blockers: string[] = [];
  const ins = d.inspection;
  if (!ins || ins.attemptNo !== d.attemptNo || ins.status !== 'SUBMITTED') {
    blockers.push('No submitted inspection for the current attempt');
  } else if (ins.result !== 'PASS') {
    blockers.push('The inspection result is FAIL');
  }
  for (const lab of d.labs.filter((l) => l.attemptNo === d.attemptNo)) {
    if (lab.status !== 'REPORTED') blockers.push(`Waiting for findings from ${lab.labName}`);
    else if (lab.result !== 'PASS') blockers.push(`${lab.labName} reported FAIL`);
  }
  return { approveBlockers: blockers, canReject: true };
}

export const DECISIONS = ['APPROVED', 'REJECTED'] as const;
export type Decision = (typeof DECISIONS)[number];
