-- Ship the initial report template catalogue with the schema, so that
-- `prisma migrate deploy` is enough to populate it. The keys must match
-- REPORT_TEMPLATE_REGISTRY in the frontend. Existing rows are left alone.
INSERT INTO "report_templates" ("id", "key", "name", "version", "isActive")
VALUES
  ((gen_random_uuid())::text, 'classic', 'Classic (Corporate Edition)', 1, true),
  ((gen_random_uuid())::text, 'modern', 'Modern', 1, true)
ON CONFLICT ("key") DO NOTHING;
