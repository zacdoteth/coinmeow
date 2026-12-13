// Run once with the target project's DATABASE_URL. The app never creates
// tables at request time, and anonymous Data API roles have no access.
import { neon } from '@neondatabase/serverless';

if (!process.env.DATABASE_URL) throw new Error('Missing DATABASE_URL');
const sql = neon(process.env.DATABASE_URL);
await sql.transaction([
  sql`CREATE SCHEMA IF NOT EXISTS coinmeow`,
  sql`REVOKE ALL ON SCHEMA coinmeow FROM PUBLIC`,
  sql`CREATE TABLE IF NOT EXISTS coinmeow.game_saves (
    player text PRIMARY KEY CHECK (length(player) = 43),
    revision text NOT NULL CHECK (length(revision) BETWEEN 32 AND 64),
    progress jsonb,
    saved_at timestamptz,
    CHECK ((progress IS NULL) = (saved_at IS NULL)),
    CHECK (progress IS NULL OR (
      jsonb_typeof(progress) = 'object' AND progress->>'format' = 'CoinMeow'
      AND jsonb_typeof(progress->'hearts') = 'number'
    ))
  )`,
  sql`REVOKE ALL ON TABLE coinmeow.game_saves FROM PUBLIC`,
  sql`ALTER TABLE coinmeow.game_saves ENABLE ROW LEVEL SECURITY`
]);
console.log('CoinMeow game saves ready');
