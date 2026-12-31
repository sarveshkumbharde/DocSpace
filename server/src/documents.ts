import type { Pool, PoolClient } from "pg";
import type { JSONContent } from "@tiptap/core";
import type { Metadata, Role, User } from "../../shared/model.js";
import { missing, forbidden, Problem, invalid } from "./validate.js";

const fields = `d.id,d.title,d.version,d.updated_at AS "updatedAt",d.created_at AS "createdAt",
 json_build_object('id',u.id,'displayName',u.display_name) AS owner`;
const role = `CASE WHEN d.owner_id=$1 THEN 'owner' ELSE s.role END`;
const permissionSource = (
  withOwner = false,
) => `FROM docspace.documents d ${withOwner ? "JOIN docspace.users u ON u.id=d.owner_id" : ""}
 LEFT JOIN docspace.document_shares s ON s.document_id=d.id AND s.user_id=$1
 WHERE d.deleted_at IS NULL AND (d.owner_id=$1 OR s.role IS NOT NULL)`;
const conflict = () =>
  new Problem(409, "VERSION_CONFLICT", "Someone saved a newer version.");
export async function userByEmail(pool: Pool | PoolClient, email: string) {
  return (
    await pool.query<User>(
      'SELECT id,email,display_name AS "displayName" FROM docspace.users WHERE email=$1',
      [email],
    )
  ).rows[0];
}
export function documents(pool: Pool) {
  async function mutate<T>(
    id: string,
    actor: string,
    ownerOnly: boolean,
    action: (tx: PoolClient, version: number) => Promise<T>,
  ) {
    const tx = await pool.connect();
    try {
      await tx.query("BEGIN");
      const locked = await tx.query<{ version: number }>(
        "SELECT version FROM docspace.documents WHERE id=$1 AND deleted_at IS NULL FOR UPDATE",
        [id],
      );
      if (!locked.rowCount) throw missing();
      // New READ COMMITTED snapshot after any competing grant or revoke.
      const access = await tx.query<{ permission: Metadata["effectiveRole"] }>(
        `SELECT ${role} permission ${permissionSource()} AND d.id=$2`,
        [actor, id],
      );
      const permission = access.rows[0]?.permission;
      if (!permission) throw missing();
      if (permission === "viewer" || (ownerOnly && permission !== "owner"))
        throw forbidden();
      const result = await action(tx, locked.rows[0].version);
      await tx.query("COMMIT");
      return result;
    } catch (e) {
      await tx.query("ROLLBACK");
      throw e;
    } finally {
      tx.release();
    }
  }
  return {
    async history(actor: string, id: string, revision?: number) {
      const preview = revision !== undefined;
      const { rows } = await pool.query(
        `
      SELECT ${role} AS permission,h.version,h.title,h.saved_at AS "savedAt",h.restored_from AS "restoredFrom",
       author.display_name AS author ${preview ? ",h.content" : ""}
      FROM docspace.documents d
      LEFT JOIN docspace.document_shares s ON s.document_id=d.id AND s.user_id=$1
      LEFT JOIN LATERAL (
        SELECT d.version,d.title,d.updated_at AS saved_at,d.restored_from,
         CASE WHEN d.version=1 THEN d.owner_id ELSE d.edited_by END AS edited_by ${preview ? ",d.content" : ""}
        WHERE d.owner_id=$1 ${preview ? "AND d.version=$3" : ""}
        UNION ALL
        SELECT v.version,v.title,v.saved_at,v.restored_from,v.edited_by ${preview ? ",v.content" : ""}
        FROM docspace.document_versions v
        WHERE d.owner_id=$1 AND v.document_id=d.id ${preview ? "AND v.version=$3" : ""}
      ) h ON true
      LEFT JOIN docspace.users author ON author.id=h.edited_by
      WHERE d.id=$2 AND d.deleted_at IS NULL AND (d.owner_id=$1 OR s.role IS NOT NULL)
      ORDER BY h.version DESC`,
        preview ? [actor, id, revision] : [actor, id],
      );
      if (!rows.length) throw missing();
      if (rows[0].permission !== "owner") throw forbidden();
      if (!rows[0].version)
        throw new Problem(
          404,
          "VERSION_MISSING",
          "This checkpoint is no longer available.",
        );
      const revisions = rows.map(({ permission, ...revision }) => revision);
      return preview ? revisions[0] : revisions;
    },
    restore(actor: string, id: string, source: number, expected: number) {
      return mutate(id, actor, true, async (tx, version) => {
        if (expected !== version) throw conflict();
        const result = await tx.query(
          `UPDATE docspace.documents d
          SET title=v.title,content=v.content,version=d.version+1,edited_by=$2,
              updated_at=statement_timestamp(),restored_from=v.version
          FROM docspace.document_versions v
          WHERE d.id=$1 AND d.version=$3 AND v.document_id=d.id AND v.version=$4
          RETURNING d.id,d.title,d.version,d.updated_at AS "updatedAt"`,
          [id, actor, expected, source],
        );
        if (!result.rowCount)
          throw new Problem(
            404,
            "VERSION_MISSING",
            "This checkpoint is no longer available.",
          );
        return result.rows[0];
      });
    },
    remove(actor: string, id: string, expected: number) {
      return mutate(id, actor, true, async (tx, version) => {
        if (expected !== version) throw conflict();
        await tx.query(
          "UPDATE docspace.documents SET deleted_at=statement_timestamp() WHERE id=$1",
          [id],
        );
      });
    },
    async get(actor: string, id: string) {
      const row = (
        await pool.query(
          `SELECT ${fields},${role} AS "effectiveRole",d.content ${permissionSource(true)} AND d.id=$2`,
          [actor, id],
        )
      ).rows[0];
      if (!row) throw missing();
      return row;
    },
    async create(
      actor: string,
      title: string,
      content: JSONContent = { type: "doc", content: [{ type: "paragraph" }] },
    ) {
      return (
        await pool.query(
          `WITH added AS (INSERT INTO docspace.documents(owner_id,title,content) VALUES($1,$2,$3) RETURNING *)
 SELECT ${fields},'owner' AS "effectiveRole",d.content FROM added d JOIN docspace.users u ON u.id=d.owner_id`,
          [actor, title, JSON.stringify(content)],
        )
      ).rows[0];
    },
    patch(
      actor: string,
      id: string,
      draft: { version: number; title?: string; content?: JSONContent },
    ) {
      return mutate(id, actor, false, async (tx, version) => {
        if (draft.version !== version) throw conflict();
        const result = await tx.query(
          `UPDATE docspace.documents SET title=coalesce($2,title),content=coalesce($3::jsonb,content),version=version+1,updated_at=statement_timestamp(),edited_by=$5,restored_from=NULL
 WHERE id=$1 AND version=$4 RETURNING id,title,version,updated_at AS "updatedAt"`,
          [
            id,
            draft.title ?? null,
            draft.content ? JSON.stringify(draft.content) : null,
            version,
            actor,
          ],
        );
        if (!result.rowCount) throw conflict();
        return result.rows[0];
      });
    },
    async shares(actor: string, id: string) {
      const row = (
        await pool.query(
          `SELECT ${role} permission,CASE WHEN d.owner_id=$1 THEN
 (SELECT coalesce(json_agg(json_build_object('recipient',json_build_object('id',r.id,'email',r.email,'displayName',r.display_name),'role',a.role) ORDER BY r.email),'[]')
 FROM docspace.document_shares a JOIN docspace.users r ON r.id=a.user_id WHERE a.document_id=d.id) END recipients
 ${permissionSource()} AND d.id=$2`,
          [actor, id],
        )
      ).rows[0];
      if (!row) throw missing();
      if (row.permission !== "owner") throw forbidden();
      return row.recipients;
    },
    grant(actor: string, id: string, email: string, role: Role) {
      return mutate(id, actor, true, async (tx) => {
        const recipient = await userByEmail(tx, email);
        if (!recipient || recipient.id === actor)
          throw new Problem(400, "RECIPIENT", "Choose another demo account.");
        await tx.query(
          `INSERT INTO docspace.document_shares(document_id,user_id,role) VALUES($1,$2,$3)
 ON CONFLICT(document_id,user_id) DO UPDATE SET role=excluded.role`,
          [id, recipient.id, role],
        );
        return { recipient, role };
      });
    },
    revoke(actor: string, id: string, user: string) {
      return mutate(id, actor, true, async (tx) => {
        if (user === actor) throw invalid();
        await tx.query(
          "DELETE FROM docspace.document_shares WHERE document_id=$1 AND user_id=$2",
          [id, user],
        );
      });
    },
  };
}
