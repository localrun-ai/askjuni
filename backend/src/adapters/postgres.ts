import pg from 'pg';
import { hashText } from '../core/explain.ts';
import type { PolicyArchive, ReportStore } from '../core/ports.ts';
import { ANALYSIS_VERSION } from '../core/prompt.ts';

export function createPool(url = process.env.ASKJUNI_DATABASE_URL): pg.Pool {
  // UTF8 end to end, so policies in any script are stored as written.
  return new pg.Pool({ connectionString: url, max: 5, options: '-c client_encoding=UTF8' });
}

/** Durable reports. A hit is the explanation exactly as it was generated. */
export class PgReportStore implements ReportStore {
  constructor(private readonly pool: pg.Pool) {}
  async get(key: string) {
    const r = await this.pool.query('SELECT explanation FROM reports WHERE key = $1', [key]);
    return r.rows[0] ? JSON.stringify(r.rows[0].explanation) : undefined;
  }
  async put(key: string, value: string) {
    await this.pool.query('INSERT INTO reports (key, analysis_version, explanation) VALUES ($1, $2, $3::jsonb) ON CONFLICT (key) DO NOTHING', [key, ANALYSIS_VERSION, value]);
  }
}

/** Stores each distinct policy text once, and every observation of it on a timeline. */
export class PgPolicyArchive implements PolicyArchive {
  constructor(private readonly pool: pg.Pool) {}
  async record(input: { url: string; finalUrl: string; text: string }) {
    const hash = hashText(input.text);
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const doc = await c.query(
        'INSERT INTO policy_documents (content_hash, text) VALUES ($1, $2) ON CONFLICT (content_hash) DO UPDATE SET content_hash = EXCLUDED.content_hash RETURNING id',
        [hash, input.text],
      );
      await c.query('INSERT INTO policy_observations (url, final_url, document_id) VALUES ($1, $2, $3)', [input.url, input.finalUrl, doc.rows[0].id]);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
    return { hash };
  }
}
