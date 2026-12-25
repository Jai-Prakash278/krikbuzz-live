import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePredictionsTable1766680000000 implements MigrationInterface {
  name = 'CreatePredictionsTable1766680000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."prediction_bucket_enum" AS ENUM('0-5', '6-10', '11+')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."prediction_status_enum" AS ENUM('PENDING', 'SETTLED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "predictions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "match_id" character varying(50) NOT NULL,
        "cycle_number" integer NOT NULL,
        "innings_number" integer NOT NULL,
        "over_number" integer NOT NULL,
        "bucket" "public"."prediction_bucket_enum" NOT NULL,
        "status" "public"."prediction_status_enum" NOT NULL DEFAULT 'PENDING',
        "actual_runs" integer,
        "actual_bucket" "public"."prediction_bucket_enum",
        "points" integer,
        "settled_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_predictions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_predictions_user_match_cycle_innings_over" UNIQUE ("user_id", "match_id", "cycle_number", "innings_number", "over_number"),
        CONSTRAINT "CHK_predictions_cycle_number" CHECK ("cycle_number" >= 1),
        CONSTRAINT "CHK_predictions_innings_number" CHECK ("innings_number" IN (1, 2)),
        CONSTRAINT "CHK_predictions_over_number" CHECK ("over_number" >= 0 AND "over_number" <= 19),
        CONSTRAINT "CHK_predictions_actual_runs" CHECK ("actual_runs" IS NULL OR "actual_runs" >= 0),
        CONSTRAINT "CHK_predictions_points" CHECK ("points" IS NULL OR "points" IN (0, 3, 10)),
        CONSTRAINT "CHK_predictions_status_consistency" CHECK (
          ("status" = 'PENDING' AND "actual_runs" IS NULL AND "actual_bucket" IS NULL AND "points" IS NULL AND "settled_at" IS NULL)
          OR ("status" = 'SETTLED' AND "actual_runs" IS NOT NULL AND "actual_bucket" IS NOT NULL AND "points" IS NOT NULL AND "settled_at" IS NOT NULL)
          OR ("status" = 'CANCELLED' AND "actual_runs" IS NULL AND "actual_bucket" IS NULL AND "points" IS NULL AND "settled_at" IS NOT NULL)
        ),
        CONSTRAINT "FK_predictions_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_predictions_match_id" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_predictions_settlement" ON "predictions" ("match_id", "cycle_number", "innings_number", "over_number", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_predictions_user_history" ON "predictions" ("user_id", "match_id", "cycle_number")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_predictions_leaderboard" ON "predictions" ("match_id", "cycle_number", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_predictions_leaderboard"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_predictions_user_history"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_predictions_settlement"`);
    await queryRunner.query(`DROP TABLE "predictions"`);
    await queryRunner.query(`DROP TYPE "public"."prediction_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."prediction_bucket_enum"`);
  }
}
