import { randomUUID } from 'node:crypto';
import type { EvidenceStorage, InspectionDraftInput, InspectionRepository } from '../../deps.js';
import {
  inspectionCompleteness,
  isPhotoPathFor,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  photoPath,
  sniffImageType,
  type PhotoType,
} from '../../domain/inspection.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { InspectionContext, InspectionView, RequestViewer } from '../../types/domain.js';

const DOWNLOAD_URL_TTL_SECONDS = 10 * 60;

/**
 * Officer inspection workflow: draft -> photos -> submit.
 * Photo files go browser -> Storage directly using a one-time signed upload
 * URL; the API then verifies the stored object's real size and file
 * signature before recording it, so the declared type is never trusted.
 */
export class InspectionService {
  constructor(
    private readonly repo: InspectionRepository,
    private readonly storage: EvidenceStorage
  ) {}

  async view(viewer: RequestViewer, applicationId: string): Promise<InspectionView> {
    const ctx = await this.load(viewer, applicationId);
    const urls = await this.storage.signedDownloadUrls(
      ctx.photos.map((p) => p.storagePath),
      DOWNLOAD_URL_TTL_SECONDS
    );
    const canEdit = this.isEditableBy(ctx, viewer);
    return {
      application: ctx.application,
      inspection: ctx.inspection,
      photos: ctx.photos.map(({ storagePath, ...p }) => ({ ...p, url: urls.get(storagePath) ?? null })),
      canEdit,
      missing: canEdit ? this.missing(ctx) : [],
    };
  }

  async saveDraft(viewer: RequestViewer, applicationId: string, draft: InspectionDraftInput): Promise<InspectionView> {
    await this.loadEditable(viewer, applicationId);
    await this.repo.saveDraft(viewer.userId, applicationId, draft);
    return this.view(viewer, applicationId);
  }

  async prepareUpload(
    viewer: RequestViewer,
    applicationId: string,
    file: { contentType: PhotoType; sizeBytes: number }
  ) {
    if (file.sizeBytes > MAX_PHOTO_BYTES) {
      throw new AppError('VALIDATION_FAILED', 'Photos must be 10 MB or smaller');
    }
    let ctx = await this.loadEditable(viewer, applicationId);
    if (ctx.photos.length >= MAX_PHOTOS) {
      throw new AppError('VALIDATION_FAILED', `A maximum of ${MAX_PHOTOS} photos is allowed`);
    }
    if (!ctx.inspection) {
      // Create an empty draft so the photo has an inspection to belong to.
      await this.repo.saveDraft(viewer.userId, applicationId, {
        inspectionDate: null,
        result: null,
        remarks: '',
        checklist: {},
        observations: {},
      });
      ctx = await this.loadEditable(viewer, applicationId);
    }
    const inspectionId = ctx.inspection!.id;
    const path = photoPath(applicationId, inspectionId, randomUUID(), file.contentType);
    // Recorded first, so an upload that is never attached is always found by the cleanup job.
    await this.repo.recordUploadIntent(viewer.userId, inspectionId, path);
    const upload = await this.storage.createUploadUrl(path);
    return { bucket: 'inspection-photos', path: upload.path, token: upload.token, signedUrl: upload.signedUrl };
  }

  async attachPhoto(
    viewer: RequestViewer,
    applicationId: string,
    input: { path: string; caption: string; capturedAt: string | null }
  ): Promise<InspectionView> {
    const ctx = await this.loadEditable(viewer, applicationId);
    if (!ctx.inspection || !isPhotoPathFor(input.path, applicationId, ctx.inspection.id)) {
      throw new AppError('VALIDATION_FAILED', 'This upload does not belong to this inspection');
    }
    if (ctx.photos.some((p) => p.storagePath === input.path)) {
      throw new AppError('CONFLICT', 'This photo is already attached');
    }

    const info = await this.storage.inspect(input.path);
    if (!info) throw new AppError('VALIDATION_FAILED', 'Upload not found. Upload the file first, then attach it.');

    const type = sniffImageType(info.head);
    if (!type || info.sizeBytes > MAX_PHOTO_BYTES || info.sizeBytes === 0) {
      await this.storage.remove([input.path]);
      throw new AppError('VALIDATION_FAILED', 'The file is not a JPEG, PNG or WebP image of 10 MB or less');
    }

    await this.repo.addPhoto(viewer.userId, ctx.inspection.id, {
      storagePath: input.path,
      contentType: type,
      sizeBytes: info.sizeBytes,
      caption: input.caption,
      capturedAt: input.capturedAt,
    });
    return this.view(viewer, applicationId);
  }

  async removePhoto(viewer: RequestViewer, applicationId: string, photoId: string): Promise<InspectionView> {
    const ctx = await this.loadEditable(viewer, applicationId);
    if (!ctx.photos.some((p) => p.id === photoId)) throw notFound('Photo not found');
    const path = await this.repo.removePhoto(viewer.userId, photoId);
    await this.storage.remove([path]);
    return this.view(viewer, applicationId);
  }

  async submit(viewer: RequestViewer, applicationId: string): Promise<InspectionView> {
    const ctx = await this.loadEditable(viewer, applicationId);
    const missing = this.missing(ctx);
    if (missing.length > 0) {
      throw new AppError('VALIDATION_FAILED', 'The inspection is incomplete', missing);
    }
    await this.repo.submit(viewer.userId, applicationId);
    return this.view(viewer, applicationId);
  }

  // -------------------------------------------------------------------------
  private async load(viewer: RequestViewer, applicationId: string): Promise<InspectionContext> {
    const ctx = await this.repo.getCurrent(viewer, applicationId);
    if (!ctx) throw notFound('Application not found');
    return ctx;
  }

  private isEditableBy(ctx: InspectionContext, viewer: RequestViewer): boolean {
    return (
      viewer.role === 'officer' &&
      ctx.application.assignedOfficerId === viewer.userId &&
      ctx.application.status === 'ASSIGNED' &&
      ctx.inspection?.status !== 'SUBMITTED'
    );
  }

  private async loadEditable(viewer: RequestViewer, applicationId: string): Promise<InspectionContext> {
    const ctx = await this.load(viewer, applicationId);
    if (viewer.role !== 'officer' || ctx.application.assignedOfficerId !== viewer.userId) {
      throw notFound('Application not found in your assigned cases');
    }
    if (!this.isEditableBy(ctx, viewer)) {
      throw new AppError('INVALID_STATE', 'This inspection can no longer be changed');
    }
    return ctx;
  }

  private missing(ctx: InspectionContext) {
    const i = ctx.inspection;
    return inspectionCompleteness({
      inspectionDate: i?.inspectionDate ?? null,
      result: i?.result ?? null,
      remarks: i?.remarks ?? '',
      checklist: i?.checklist ?? {},
      observations: i?.observations ?? {},
      photoCount: ctx.photos.length,
    });
  }
}
