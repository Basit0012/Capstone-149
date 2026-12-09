import type { SupabaseClient } from '@supabase/supabase-js';
import type { EvidenceStorage, StoredObjectInfo } from '../../deps.js';
import { AppError } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';

const BUCKET = 'inspection-photos';

/**
 * Private evidence bucket. The browser never gets bucket credentials: it gets
 * a one-time signed upload URL for one exact path, and short-lived signed
 * download URLs only after the API has checked the caller may see the record.
 */
export class SupabaseEvidenceStorage implements EvidenceStorage {
  constructor(
    private readonly service: SupabaseClient,
    private readonly logger: Logger
  ) {}

  async createUploadUrl(path: string) {
    const { data, error } = await this.service.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      this.logger.error({ err: error?.message }, 'signed upload url failed');
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Could not prepare the upload. Try again.');
    }
    return { signedUrl: data.signedUrl, token: data.token, path: data.path };
  }

  async inspect(path: string): Promise<StoredObjectInfo | null> {
    const { data, error } = await this.service.storage.from(BUCKET).download(path);
    if (error || !data) return null;
    const head = new Uint8Array(await data.slice(0, 16).arrayBuffer());
    return { sizeBytes: data.size, head };
  }

  async remove(paths: string[]): Promise<boolean> {
    if (paths.length === 0) return true;
    const { error } = await this.service.storage.from(BUCKET).remove(paths);
    // Removal failure leaves an orphan object, never a dangling DB row; log and continue.
    if (error) this.logger.warn({ count: paths.length, err: error.message }, 'evidence removal failed');
    return !error;
  }

  async signedDownloadUrls(paths: string[], ttlSeconds: number): Promise<Map<string, string>> {
    const urls = new Map<string, string>();
    if (paths.length === 0) return urls;
    const { data, error } = await this.service.storage.from(BUCKET).createSignedUrls(paths, ttlSeconds);
    if (error) {
      this.logger.warn({ err: error.message }, 'signed download urls failed');
      return urls;
    }
    for (const item of data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
    return urls;
  }
}
