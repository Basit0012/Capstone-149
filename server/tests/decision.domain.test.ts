import { describe, expect, it } from 'vitest';
import { decisionReadiness, type DecisionInputs } from '../src/domain/decision.js';

const base = (): DecisionInputs => ({
  status: 'INSPECTED',
  attemptNo: 2,
  inspection: { status: 'SUBMITTED', result: 'PASS', attemptNo: 2 },
  labs: [],
});

describe('decision readiness', () => {
  it('is ready with a PASS inspection and no labs', () => {
    expect(decisionReadiness(base())).toEqual({ approveBlockers: [], canReject: true });
  });

  it('blocks approval on a FAIL inspection but allows rejection', () => {
    const d = base();
    d.inspection!.result = 'FAIL';
    expect(decisionReadiness(d)).toEqual({ approveBlockers: ['The inspection result is FAIL'], canReject: true });
  });

  it('ignores an inspection from an earlier attempt', () => {
    const d = base();
    d.inspection!.attemptNo = 1;
    expect(decisionReadiness(d).approveBlockers).toEqual(['No submitted inspection for the current attempt']);
  });

  it('waits for every current-attempt lab and rejects lab FAIL', () => {
    const d = base();
    d.labs = [
      { attemptNo: 2, status: 'ASSIGNED', result: null, labName: 'Lab A' },
      { attemptNo: 2, status: 'REPORTED', result: 'FAIL', labName: 'Lab B' },
      { attemptNo: 1, status: 'ASSIGNED', result: null, labName: 'Old Lab' },
    ];
    expect(decisionReadiness(d).approveBlockers).toEqual(['Waiting for findings from Lab A', 'Lab B reported FAIL']);
  });

  it('allows nothing outside INSPECTED', () => {
    const r = decisionReadiness({ ...base(), status: 'APPROVED' });
    expect(r.canReject).toBe(false);
    expect(r.approveBlockers).toHaveLength(1);
  });
});
