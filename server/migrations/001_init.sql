CREATE SCHEMA IF NOT EXISTS docspace;
CREATE TABLE IF NOT EXISTS docspace.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS docspace.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES docspace.users(id),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  content jsonb NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(content) = 'object' AND content->>'type' IS NOT DISTINCT FROM 'doc')
);
CREATE TABLE IF NOT EXISTS docspace.document_shares (
  document_id uuid NOT NULL REFERENCES docspace.documents(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES docspace.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('viewer','editor')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id,user_id)
);
CREATE INDEX IF NOT EXISTS documents_owner_updated_idx ON docspace.documents(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS document_shares_user_idx ON docspace.document_shares(user_id, document_id);
REVOKE ALL ON SCHEMA docspace FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA docspace FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
 EXECUTE format('REVOKE ALL ON SCHEMA docspace FROM %I', r);
 EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA docspace FROM %I',r);
 END LOOP;
END $$;
