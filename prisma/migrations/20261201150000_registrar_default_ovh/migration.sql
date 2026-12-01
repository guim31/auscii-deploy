-- The registrar is OVH from now on (decision of 2026-12-01). Changing a column
-- default is compatible with the previous version of the application.
ALTER TABLE "Domain" ALTER COLUMN "registrar" SET DEFAULT 'ovh';
