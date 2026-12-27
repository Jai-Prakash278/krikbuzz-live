import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInningsSummariesTable1766710000000 implements MigrationInterface {
  name = 'CreateInningsSummariesTable1766710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."innings_summary_status_enum" AS ENUM('PENDING', 'PROCESSING', 'GENERATED', 'FALLBACK', 'FAILED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."innings_summary_source_enum" AS ENUM('AI', 'TEMPLATE')`,
    );

    await queryRunner.query(
      `ALTER TABLE "innings" ADD CONSTRAINT "UQ_innings_id_identity" UNIQUE ("id", "match_id", "cycle_number", "innings_number")`,
    );

    await queryRunner.query(
      `CREATE TABLE "innings_summaries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "match_id" character varying(50) NOT NULL,
        "innings_id" uuid NOT NULL,
        "cycle_number" integer NOT NULL,
        "innings_number" integer NOT NULL,
        "as_of_seq" integer NOT NULL,
        "status" "public"."innings_summary_status_enum" NOT NULL DEFAULT 'PENDING',
        "source" "public"."innings_summary_source_enum" NOT NULL DEFAULT 'TEMPLATE',
        "summary" text NOT NULL,
        "highlights" jsonb NOT NULL,
        "stats_snapshot" jsonb NOT NULL,
        "model" character varying(100),
        "attempts" integer NOT NULL DEFAULT 0,
        "processing_token" uuid,
        "lease_expires_at" TIMESTAMP WITH TIME ZONE,
        "next_attempt_at" TIMESTAMP WITH TIME ZONE,
        "failure_code" character varying(64),
        "generated_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_innings_summaries_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_innings_summaries_match_cycle_innings" UNIQUE ("match_id", "cycle_number", "innings_number"),
        CONSTRAINT "CHK_innings_summaries_cycle_number" CHECK ("cycle_number" >= 1),
        CONSTRAINT "CHK_innings_summaries_innings_number" CHECK ("innings_number" IN (1, 2)),
        CONSTRAINT "CHK_innings_summaries_as_of_seq" CHECK ("as_of_seq" >= 1),
        CONSTRAINT "CHK_innings_summaries_attempts" CHECK ("attempts" >= 0),
        CONSTRAINT "CHK_innings_summaries_summary_nonempty" CHECK (char_length(btrim("summary")) > 0),
        CONSTRAINT "CHK_innings_summaries_highlights_three" CHECK (
          jsonb_typeof("highlights") = 'array' AND jsonb_array_length("highlights") = 3
        ),
        CONSTRAINT "CHK_innings_summaries_status_source" CHECK (
          ("status" = 'GENERATED' AND "source" = 'AI' AND "generated_at" IS NOT NULL AND "processing_token" IS NULL)
          OR ("status" = 'PROCESSING' AND "source" = 'TEMPLATE' AND "processing_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL)
          OR ("status" IN ('PENDING', 'FALLBACK', 'FAILED') AND "source" = 'TEMPLATE' AND "processing_token" IS NULL)
        ),
        CONSTRAINT "FK_innings_summaries_match_id" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_summaries_innings_identity" FOREIGN KEY ("innings_id", "match_id", "cycle_number", "innings_number") REFERENCES "innings"("id", "match_id", "cycle_number", "innings_number") ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );

    await queryRunner.query(
      `CREATE INDEX "IDX_innings_summaries_worker_poll" ON "innings_summaries" ("status", "lease_expires_at", "next_attempt_at") WHERE "status" IN ('PENDING', 'PROCESSING')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_innings_summaries_worker_poll"`);
    await queryRunner.query(`DROP TABLE "innings_summaries"`);
    await queryRunner.query(
      `ALTER TABLE "innings" DROP CONSTRAINT IF EXISTS "UQ_innings_id_identity"`,
    );
    await queryRunner.query(`DROP TYPE "public"."innings_summary_source_enum"`);
    await queryRunner.query(`DROP TYPE "public"."innings_summary_status_enum"`);
  }
}
