-- Indexes on the record fields read in part (#276, src/lib/admin/docs-query.ts). Adds only: no record changes. Written by hand: drizzle-kit
-- quotes an expression as if it were a column. Each expression is exactly as the queries write it, so SQLite uses it.
CREATE INDEX `admin_docs_status_idx` ON `admin_docs` (`collection`, json_extract(`data`, '$.status'));--> statement-breakpoint
CREATE INDEX `admin_docs_created_at_idx` ON `admin_docs` (`collection`, json_extract(`data`, '$.createdAt'));--> statement-breakpoint
CREATE INDEX `admin_docs_assigned_to_idx` ON `admin_docs` (`collection`, json_extract(`data`, '$.assignedTo'));--> statement-breakpoint
CREATE INDEX `admin_docs_at_idx` ON `admin_docs` (`collection`, json_extract(`data`, '$.at'));--> statement-breakpoint
CREATE INDEX `admin_docs_last_contact_at_idx` ON `admin_docs` (`collection`, json_extract(`data`, '$.lastContactAt'));
