-- CreateEnum
CREATE TYPE "MailAliasStatus" AS ENUM ('none', 'active', 'failed');

-- AlterTable
ALTER TABLE "Domain" ADD COLUMN     "mailAlias" TEXT,
ADD COLUMN     "mailAliasError" TEXT,
ADD COLUMN     "mailAliasStatus" "MailAliasStatus" NOT NULL DEFAULT 'none',
ADD COLUMN     "mailAliasTo" TEXT;
