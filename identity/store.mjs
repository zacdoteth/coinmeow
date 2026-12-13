// Only the authenticated game handler supplies player IDs and validated save files.
import { neon } from '@neondatabase/serverless';
import { randomUUID } from 'node:crypto';

export function gameStore(url) {
  // An independent timeout per HTTP call, with no idle TCP pool per function.
  const query = () => neon(url, { fetchOptions: { signal: AbortSignal.timeout(8000) } });
  const row = r => r && ({ slot: r.player, revision: r.revision, file: r.progress,
    at: r.saved_at ? new Date(r.saved_at).getTime() : null });

  async function read(player) {
    const sql = query();
    const [current] = await sql`SELECT player, revision, progress, saved_at
      FROM coinmeow.game_saves WHERE player = ${player}`;
    return row(current);
  }
  async function seed(player, legacy) {
    const sql = query();
    const [added] = await sql`INSERT INTO coinmeow.game_saves (player, revision, progress, saved_at)
      VALUES (${player}, ${legacy.revision}, ${legacy.file ? JSON.stringify(legacy.file) : null}::jsonb,
        ${legacy.at == null ? null : new Date(legacy.at).toISOString()}::timestamptz)
      ON CONFLICT (player) DO NOTHING RETURNING player, revision, progress, saved_at`;
    // A concurrent device may have finished migration (or saved again) first.
    return row(added) || read(player);
  }
  async function write(player, revision, file) {
    const sql = query();
    const [updated] = await sql`UPDATE coinmeow.game_saves
      SET revision = ${randomUUID()}, progress = ${JSON.stringify(file)}::jsonb, saved_at = now()
      WHERE player = ${player} AND revision = ${revision}
      RETURNING player, revision, progress, saved_at`;
    return row(updated);
  }
  return { read, seed, write };
}
