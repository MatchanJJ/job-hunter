-- Admin sees whether a user has set up a profile and how many of their AI keys work (both are
-- required; a rate-limited key still counts, an invalid one doesn't), never what they contain. New columns go last (CREATE OR REPLACE VIEW can only
-- append), and the view still exposes no profile content or keys.
CREATE OR REPLACE VIEW "public"."admin_user_status" AS
SELECT
  u.id, u.name, u.email, u.role, u.status, u.created_at, u.onboarded_at,
  EXISTS (SELECT 1 FROM llm_keys k WHERE k.user_id = u.id AND k.status = 'ok')      AS key_ok,
  tl.status                                                                          AS telegram_status,
  gc.status                                                                          AS google_status,
  (SELECT max(uj.scored_at) FROM user_jobs uj WHERE uj.user_id = u.id)               AS last_scored_at,
  EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.id)                           AS profile_ok,
  (SELECT count(*)::int FROM llm_keys k WHERE k.user_id = u.id AND k.status <> 'invalid') AS keys_working
FROM users u
LEFT JOIN telegram_links tl     ON tl.user_id = u.id
LEFT JOIN google_connections gc ON gc.user_id = u.id;
