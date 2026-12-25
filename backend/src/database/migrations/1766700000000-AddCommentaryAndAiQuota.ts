import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCommentaryAndAiQuota1766700000000 implements MigrationInterface {
  name = 'AddCommentaryAndAiQuota1766700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."commentary_source_enum" AS ENUM('TEMPLATE', 'AI')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."commentary_status_enum" AS ENUM('PENDING', 'GENERATED', 'FALLBACK', 'FAILED')`,
    );

    await queryRunner.query(
      `ALTER TABLE "balls"
        ADD COLUMN "commentary" text NOT NULL DEFAULT '',
        ADD COLUMN "commentary_source" "public"."commentary_source_enum" NOT NULL DEFAULT 'TEMPLATE',
        ADD COLUMN "commentary_status" "public"."commentary_status_enum" NOT NULL DEFAULT 'FALLBACK',
        ADD COLUMN "commentary_model" character varying(100),
        ADD COLUMN "commentary_updated_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN "commentary_attempts" integer NOT NULL DEFAULT 0`,
    );

    await queryRunner.query(
      `ALTER TABLE "balls"
        ADD CONSTRAINT "CHK_balls_commentary_attempts" CHECK ("commentary_attempts" >= 0)`,
    );

    // Safe deterministic backfill for existing historical deliveries (zero AI calls!)
    await queryRunner.query(
      `UPDATE "balls" SET
        "commentary" = CASE "outcome"
          WHEN 'DOT' THEN 'No runs scored on this delivery. Score is ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'SINGLE' THEN 'One run taken. Score moves to ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'DOUBLE' THEN 'Two runs added. Score moves to ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'TRIPLE' THEN 'Three runs taken. Score moves to ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'FOUR' THEN 'Four runs scored. Score moves to ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'SIX' THEN 'Six runs scored. Score moves to ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'WICKET' THEN 'A wicket falls. The batting side is now ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'WIDE' THEN 'A wide adds 1 extra run. Score is ' || "score_after" || '/' || "wickets_after" || '.'
          WHEN 'NO_BALL' THEN 'A no-ball adds 1 extra run. Free hit coming up. Score is ' || "score_after" || '/' || "wickets_after" || '.'
          ELSE 'Delivery completed. Score is ' || "score_after" || '/' || "wickets_after" || '.'
        END,
        "commentary_source" = 'TEMPLATE',
        "commentary_status" = 'FALLBACK',
        "commentary_updated_at" = "created_at"
      WHERE "commentary" = ''`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_balls_commentary_worker" ON "balls" ("match_id", "commentary_status", "created_at" DESC)`,
    );

    await queryRunner.query(
      `CREATE TABLE "ai_quota_usage" (
        "usage_date" date NOT NULL,
        "purpose" character varying(32) NOT NULL,
        "used_count" integer NOT NULL DEFAULT 0,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ai_quota_usage" PRIMARY KEY ("usage_date", "purpose"),
        CONSTRAINT "CHK_ai_quota_used_count" CHECK ("used_count" >= 0)
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "ai_quota_usage"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_balls_commentary_worker"`);
    await queryRunner.query(
      `ALTER TABLE "balls" DROP CONSTRAINT "CHK_balls_commentary_attempts"`,
    );
    await queryRunner.query(
      `ALTER TABLE "balls"
        DROP COLUMN "commentary_attempts",
        DROP COLUMN "commentary_updated_at",
        DROP COLUMN "commentary_model",
        DROP COLUMN "commentary_status",
        DROP COLUMN "commentary_source",
        DROP COLUMN "commentary"`,
    );
    await queryRunner.query(`DROP TYPE "public"."commentary_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."commentary_source_enum"`);
  }
}
