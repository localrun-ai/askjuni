import pg from 'pg';
import { hashText } from '../core/explain.ts';
import type { PolicyArchive, ReportStore } from '../core/ports.ts';
import { ANALYSIS_VERSION } from '../core/prompt.ts';

export function createPool(url = process.env.ASKJUNI_DATABASE_URL): pg.Pool {
  // UTF8 end to end, so policies in any script are stored as written.
  return new pg.Pool({ connectionString: url, max: 5, options: '-c client_encoding=UTF8' });
}

/** Reports older than this are not served and are deleted by prune(). Policy versions are kept. */
export const DEFAULT_REPORT_TTL_DAYS = 90;

export function reportTtlDays(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.ASKJUNI_REPORT_TTL_DAYS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_REPORT_TTL_DAYS;
}

/** Durable reports. A hit is the explanation exactly as it was generated, if it is still within its lifetime. */
export class PgReportStore implements ReportStore {
  constructor(
    private readonly pool: pg.Pool,
    private readonly ttlDays = reportTtlDays(),
  ) {}
  async get(key: string) {
    const r = await this.pool.query("SELECT explanation FROM reports WHERE key = $1 AND created_at > now() - make_interval(days => $2)", [key, this.ttlDays]);
    return r.rows[0] ? JSON.stringify(r.rows[0].explanation) : undefined;
  }
  async put(key: string, value: string) {
    // An expired row is replaced and its clock restarts.
    await this.pool.query(
      `INSERT INTO reports (key, analysis_version, explanation) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (key) DO UPDATE SET explanation = EXCLUDED.explanation, analysis_version = EXCLUDED.analysis_version, created_at = now()`,
      [key, ANALYSIS_VERSION, value],
    );
  }
}

/** Deletes expired reports. Returns how many were removed. */
export async function pruneReports(pool: pg.Pool, ttlDays = reportTtlDays()): Promise<number> {
  const r = await pool.query('DELETE FROM reports WHERE created_at < now() - make_interval(days => $1)', [ttlDays]);
  return r.rowCount ?? 0;
}

/**
 * Stores each distinct policy text once, with a timeline of what each address said and when.
 * Every version is kept, because comparing versions is the point. An unchanged policy is not logged again
 * within a day, so the timeline grows when the wording changes, not with every request.
 */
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
      const id = doc.rows[0].id;
      const last = await c.query('SELECT document_id, observed_at > now() - interval \'1 day\' AS recent FROM policy_observations WHERE final_url = $1 ORDER BY observed_at DESC LIMIT 1', [input.finalUrl]);
      const unchangedAndRecent = last.rows[0] && String(last.rows[0].document_id) === String(id) && last.rows[0].recent;
      if (!unchangedAndRecent) await c.query('INSERT INTO policy_observations (url, final_url, document_id) VALUES ($1, $2, $3)', [input.url, input.finalUrl, id]);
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
