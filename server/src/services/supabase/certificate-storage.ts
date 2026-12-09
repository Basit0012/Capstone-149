import type { SupabaseClient } from '@supabase/supabase-js';
import type { CertificateStorage } from '../../deps.js';
import { AppError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';

const BUCKET = 'certificates';

/** Private bucket; documents are handed out only as short-lived signed URLs. */
export class SupabaseCertificateStorage implements CertificateStorage {
  constructor(
    private readonly service: SupabaseClient,
    private readonly logger: Logger
  ) {}

  async put(path: string, pdf: Uint8Array): Promise<void> {
    const { error } = await this.service.storage
      .from(BUCKET)
      .upload(path, pdf, { contentType: 'application/pdf', upsert: false, cacheControl: '3600' });
    // The PDF is deterministic, so an object already at this path is the same document.
    if (error && !/exists|duplicate/i.test(error.message)) {
      this.logger.error({ err: error.message }, 'certificate upload failed');
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Could not store the certificate document. Try again.');
    }
  }

  async signedUrl(path: string, ttlSeconds: number, downloadName: string): Promise<string> {
    const { data, error } = await this.service.storage
      .from(BUCKET)
      .createSignedUrl(path, ttlSeconds, { download: downloadName });
    if (error || !data) {
      this.logger.error({ err: error?.message }, 'certificate signed url failed');
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Could not prepare the download. Try again.');
    }
    return data.signedUrl;
  }
}
