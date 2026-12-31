-- Run as schema owner after 002_history.sql. No passwords in this script.
-- New roles cannot log in with a password until you set one using psql.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='docspace_runtime') THEN
    CREATE ROLE docspace_runtime LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles r WHERE r.rolname='docspace_runtime'
    AND (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls
         OR r.rolreplication OR NOT r.rolcanlogin
         OR EXISTS (SELECT FROM pg_auth_members m WHERE m.member=r.oid)
         OR has_schema_privilege(r.oid,'docspace','CREATE'))
  ) THEN
    RAISE EXCEPTION 'Use a dedicated unprivileged docspace_runtime login';
  END IF;
END $$;

-- Replace broad table-level grants from the previous runtime setup.
REVOKE ALL ON docspace.users, docspace.documents, docspace.document_versions,
  docspace.document_shares FROM docspace_runtime;
GRANT USAGE ON SCHEMA docspace TO docspace_runtime;
GRANT SELECT (id, email, display_name) ON docspace.users TO docspace_runtime;
GRANT SELECT, INSERT (owner_id, title, content),
  UPDATE (title, content, version, updated_at, edited_by, restored_from, deleted_at)
  ON docspace.documents TO docspace_runtime;
GRANT SELECT, INSERT (document_id, user_id, role), UPDATE (role), DELETE
  ON docspace.document_shares TO docspace_runtime;
-- The checkpoint trigger runs with the writer's privileges.
GRANT SELECT, INSERT, DELETE ON docspace.document_versions TO docspace_runtime;
COMMIT;
