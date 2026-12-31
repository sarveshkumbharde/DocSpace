import type { Pool } from "pg";
import { z } from "zod";
import type { Metadata, DocumentPage } from "../../shared/model.js";
import { invalid, clean } from "./validate.js";

const querySchema = z.strictObject({
  scope: z.enum(["owned", "shared", "all"]).default("all"),
  search: z.string().trim().max(120).refine(clean).default(""),
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .pipe(z.number().max(50))
    .default(20),
  cursor: z
    .string()
    .max(160)
    .regex(/^[\w-]+$/)
    .optional(),
});
const position = z.tuple([z.iso.datetime({ precision: 6 }), z.uuid()]);
function decode(cursor: string) {
  try {
    return position.parse(
      JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")),
    );
  } catch {
    throw invalid();
  }
}
export async function listDocuments(
  pool: Pool,
  actor: string,
  query: unknown,
): Promise<DocumentPage> {
  const { scope, search, limit, cursor } = querySchema.parse(query);
  const params: (string | number)[] = [actor, limit + 1];
  const filters = ["d.deleted_at IS NULL"];
  if (search) {
    // Escape SQL pattern characters so the title search stays literal.
    const pattern = "%" + search.replace(/[!%_]/g, (c) => "!" + c) + "%";
    filters.push(`d.title ILIKE $${params.push(pattern)} ESCAPE '!'`);
  }
  if (cursor) {
    const [stamp, id] = decode(cursor);
    filters.push(
      `(d.updated_at,d.id)<($${params.push(stamp)}::timestamptz,$${params.push(id)}::uuid)`,
    );
  }
  // Only fixed SQL fragments enter the query. Each branch can stop at limit+1.
  const branch = (
    owned: boolean,
  ) => `(SELECT d.id,d.title,d.version,d.updated_at,d.created_at,d.owner_id,
 ${owned ? "'owner'::text" : "s.role"} AS "effectiveRole"
 FROM docspace.documents d
 ${owned ? "" : "JOIN docspace.document_shares s ON s.document_id=d.id AND s.user_id=$1"}
 WHERE ${owned ? "d.owner_id=$1" : "d.owner_id<>$1"} AND ${filters.join(" AND ")}
 ORDER BY d.updated_at DESC,d.id DESC LIMIT $2)`;
  const source =
    scope === "all"
      ? branch(true) + " UNION ALL " + branch(false)
      : branch(scope === "owned");
  // Keep the microseconds PostgreSQL stores, which a JS Date would round away.
  const { rows } = await pool.query<Metadata & { stamp: string }>(
    `
 SELECT p.id,p.title,p.version,p."effectiveRole",p.updated_at AS "updatedAt",p.created_at AS "createdAt",
 to_char(p.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp,
 json_build_object('id',u.id,'displayName',u.display_name) AS owner
 FROM (${source}) p JOIN docspace.users u ON u.id=p.owner_id
 ORDER BY p.updated_at DESC,p.id DESC LIMIT $2`,
    params,
  );
  const last = rows[limit - 1];
  return {
    documents: rows.slice(0, limit).map(({ stamp, ...row }) => row),
    nextCursor:
      rows.length > limit
        ? Buffer.from(JSON.stringify([last.stamp, last.id])).toString(
            "base64url",
          )
        : null,
  };
}
