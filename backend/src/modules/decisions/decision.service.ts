import type { ApplicationRepository, LabRepository } from '../../deps.js';
import { decisionReadiness, type Decision } from '../../domain/decision.js';
import { applicationActions } from '../../domain/workflow.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { ApplicationDetail, DecisionReview, RequestViewer } from '../../types/domain.js';
import type { InspectionService } from '../inspections/inspection.service.js';

/**
 * Final decision on an inspected case (SRS 6.6). Approval authority, the
 * jurisdiction scope of officer approvers and separation of duties are
 * enforced again in mv_decide_application; this service assembles the
 * review and gives clear reasons before calling it.
 */
export class DecisionService {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly labs: LabRepository,
    private readonly inspections: InspectionService
  ) {}

  async review(viewer: RequestViewer, applicationId: string): Promise<DecisionReview> {
    const application = await this.applications.getById(viewer, applicationId);
    if (!application) throw notFound('Application not found');
    const [inspection, labs] = await Promise.all([
      this.inspections.view(viewer, applicationId),
      this.labs.forApplication(viewer, applicationId),
    ]);
    const currentLabs = labs.filter((l) => l.attemptNo === application.attemptNo);
    const readiness = decisionReadiness({
      status: application.status,
      attemptNo: application.attemptNo,
      inspection: inspection.inspection,
      labs: currentLabs.map((l) => ({
        attemptNo: l.attemptNo,
        status: l.status,
        result: l.report?.result ?? null,
        labName: l.lab?.organization || l.lab?.fullName || 'the assigned laboratory',
      })),
    });
    return {
      application,
      inspection,
      labs: currentLabs,
      ...readiness,
      canDecide: applicationActions(application, viewer).includes('decide'),
    };
  }

  async decide(
    viewer: RequestViewer,
    applicationId: string,
    decision: Decision,
    reason: string | null
  ): Promise<ApplicationDetail> {
    const review = await this.review(viewer, applicationId);
    if (!review.canDecide) {
      if (review.application.assignedOfficerId === viewer.userId) {
        throw new AppError('FORBIDDEN', 'The inspecting officer cannot decide their own case');
      }
      throw new AppError('INVALID_STATE', `Cannot decide an application in ${review.application.status} status`);
    }
    if (decision === 'APPROVED' && review.approveBlockers.length > 0) {
      throw new AppError(
        'INVALID_STATE',
        'This application cannot be approved yet',
        review.approveBlockers.map((message) => ({ path: 'decision', message }))
      );
    }
    return this.applications.decide(viewer, applicationId, decision, reason);
  }
}
