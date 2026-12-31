-- Apply once after 001_init.sql, before starting the updated API.
BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE docspace.documents
  ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES docspace.users(id),
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS restored_from integer;

CREATE TABLE IF NOT EXISTS docspace.document_versions (
  document_id uuid NOT NULL REFERENCES docspace.documents(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL,
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  edited_by uuid REFERENCES docspace.users(id),
  saved_at timestamptz NOT NULL,
  restored_from integer,
  PRIMARY KEY (document_id, version)
);
-- The primary key supports reverse scans for the most recent checkpoints.
CREATE INDEX IF NOT EXISTS documents_active_owner_page_idx
  ON docspace.documents(owner_id, updated_at DESC, id DESC)
  WHERE deleted_at IS NULL;

-- Accelerate selective substring searches where pg_trgm is available.
-- Supabase normally installs extensions in "extensions". Respect an existing
-- installation in any schema. A restricted local role can still run the app.
DO $$
DECLARE trgm_schema text;
BEGIN
  IF EXISTS (SELECT FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
    IF NOT EXISTS (SELECT FROM pg_extension WHERE extname = 'pg_trgm') THEN
      BEGIN
        IF to_regnamespace('extensions') IS NOT NULL THEN
          CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
        ELSE
          CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA docspace;
        END IF;
      EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipping optional trigram index. Enable pg_trgm and rerun to add it.';
      END;
    END IF;
    SELECT n.nspname INTO trgm_schema
      FROM pg_extension e JOIN pg_namespace n ON e.extnamespace = n.oid WHERE extname = 'pg_trgm';
    IF trgm_schema IS NOT NULL THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS documents_active_title_trgm_idx
        ON docspace.documents USING gin (title %I.gin_trgm_ops) WHERE deleted_at IS NULL', trgm_schema);
    END IF;
  END IF;
END $$;

-- Runs inside the same transaction and document lock as the version increment.
-- Preserve authorship boundaries, the first edits and both sides of a restore.
CREATE OR REPLACE FUNCTION docspace.checkpoint_document()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.version <= 2 OR OLD.edited_by IS DISTINCT FROM NEW.edited_by
     OR OLD.restored_from IS NOT NULL OR NEW.restored_from IS NOT NULL
     OR OLD.title IS DISTINCT FROM NEW.title
     OR NOT EXISTS (
       SELECT 1 FROM docspace.document_versions v
       WHERE v.document_id = OLD.id AND v.saved_at > NEW.updated_at - interval '5 minutes'
     ) THEN
    INSERT INTO docspace.document_versions
      (document_id, version, title, content, edited_by, saved_at, restored_from)
    VALUES
      (OLD.id, OLD.version, OLD.title, OLD.content,
       CASE WHEN OLD.version = 1 THEN OLD.owner_id ELSE OLD.edited_by END,
       OLD.updated_at, OLD.restored_from);
    DELETE FROM docspace.document_versions
    WHERE document_id = OLD.id AND version <= (
      SELECT version FROM docspace.document_versions
      WHERE document_id = OLD.id ORDER BY version DESC OFFSET 50 LIMIT 1
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER docspace_checkpoint
BEFORE UPDATE OF version ON docspace.documents
FOR EACH ROW WHEN (NEW.version > OLD.version)
EXECUTE FUNCTION docspace.checkpoint_document();

REVOKE ALL ON docspace.document_versions FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION docspace.checkpoint_document() FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON docspace.document_versions FROM %I', r);
  END LOOP;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'docspace_runtime') THEN
    GRANT SELECT, INSERT, DELETE ON docspace.document_versions TO docspace_runtime;
  END IF;
END $$;
COMMIT;
