import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMatchTables1766670000000 implements MigrationInterface {
  name = 'CreateMatchTables1766670000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."player_role_enum" AS ENUM('BATTER', 'ALL_ROUNDER', 'WICKET_KEEPER', 'BOWLER')`,
    );
    await queryRunner.query(`CREATE TYPE "public"."match_format_enum" AS ENUM('T20')`);
    await queryRunner.query(
      `CREATE TYPE "public"."match_status_enum" AS ENUM('LIVE', 'COMPLETED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."innings_status_enum" AS ENUM('IN_PROGRESS', 'COMPLETED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."delivery_outcome_enum" AS ENUM('DOT', 'SINGLE', 'DOUBLE', 'TRIPLE', 'FOUR', 'SIX', 'WICKET', 'WIDE', 'NO_BALL')`,
    );

    await queryRunner.query(
      `CREATE TABLE "teams" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying(100) NOT NULL,
        "short_name" character varying(10) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_teams_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_teams_name" UNIQUE ("name"),
        CONSTRAINT "UQ_teams_short_name" UNIQUE ("short_name")
      )`,
    );

    await queryRunner.query(
      `CREATE TABLE "players" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "team_id" uuid NOT NULL,
        "name" character varying(100) NOT NULL,
        "role" "public"."player_role_enum" NOT NULL,
        "batting_order" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_players_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_players_team_batting_order" UNIQUE ("team_id", "batting_order"),
        CONSTRAINT "UQ_players_team_name" UNIQUE ("team_id", "name"),
        CONSTRAINT "CHK_players_batting_order" CHECK ("batting_order" >= 1 AND "batting_order" <= 11),
        CONSTRAINT "FK_players_team_id" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );

    await queryRunner.query(
      `CREATE TABLE "matches" (
        "id" character varying(50) NOT NULL,
        "team_a_id" uuid NOT NULL,
        "team_b_id" uuid NOT NULL,
        "format" "public"."match_format_enum" NOT NULL DEFAULT 'T20',
        "status" "public"."match_status_enum" NOT NULL DEFAULT 'LIVE',
        "current_cycle" integer NOT NULL DEFAULT 1,
        "current_innings_number" integer NOT NULL DEFAULT 1,
        "last_seq" integer NOT NULL DEFAULT 0,
        "max_overs" integer NOT NULL DEFAULT 20,
        "winner_team_id" uuid,
        "result_summary" character varying(255),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_matches_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_matches_current_cycle" CHECK ("current_cycle" >= 1),
        CONSTRAINT "CHK_matches_current_innings" CHECK ("current_innings_number" IN (1, 2)),
        CONSTRAINT "CHK_matches_last_seq" CHECK ("last_seq" >= 0),
        CONSTRAINT "CHK_matches_max_overs" CHECK ("max_overs" >= 1),
        CONSTRAINT "FK_matches_team_a_id" FOREIGN KEY ("team_a_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_matches_team_b_id" FOREIGN KEY ("team_b_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_matches_winner_team_id" FOREIGN KEY ("winner_team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )`,
    );

    await queryRunner.query(
      `CREATE TABLE "innings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "match_id" character varying(50) NOT NULL,
        "cycle_number" integer NOT NULL,
        "innings_number" integer NOT NULL,
        "batting_team_id" uuid NOT NULL,
        "bowling_team_id" uuid NOT NULL,
        "total_runs" integer NOT NULL DEFAULT 0,
        "wickets" integer NOT NULL DEFAULT 0,
        "legal_balls" integer NOT NULL DEFAULT 0,
        "extras" integer NOT NULL DEFAULT 0,
        "target_runs" integer,
        "striker_id" uuid,
        "non_striker_id" uuid,
        "current_bowler_id" uuid,
        "last_bowler_id" uuid,
        "next_batter_index" integer NOT NULL DEFAULT 3,
        "free_hit_pending" boolean NOT NULL DEFAULT false,
        "status" "public"."innings_status_enum" NOT NULL DEFAULT 'IN_PROGRESS',
        "started_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "completed_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_innings_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_innings_match_cycle_number" UNIQUE ("match_id", "cycle_number", "innings_number"),
        CONSTRAINT "CHK_innings_cycle_number" CHECK ("cycle_number" >= 1),
        CONSTRAINT "CHK_innings_number" CHECK ("innings_number" IN (1, 2)),
        CONSTRAINT "CHK_innings_total_runs" CHECK ("total_runs" >= 0),
        CONSTRAINT "CHK_innings_wickets" CHECK ("wickets" >= 0 AND "wickets" <= 10),
        CONSTRAINT "CHK_innings_legal_balls" CHECK ("legal_balls" >= 0),
        CONSTRAINT "CHK_innings_extras" CHECK ("extras" >= 0),
        CONSTRAINT "CHK_innings_target_runs" CHECK ("target_runs" IS NULL OR "target_runs" >= 1),
        CONSTRAINT "CHK_innings_next_batter_index" CHECK ("next_batter_index" >= 1),
        CONSTRAINT "FK_innings_match_id" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_batting_team_id" FOREIGN KEY ("batting_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_bowling_team_id" FOREIGN KEY ("bowling_team_id") REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_striker_id" FOREIGN KEY ("striker_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_non_striker_id" FOREIGN KEY ("non_striker_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_current_bowler_id" FOREIGN KEY ("current_bowler_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_innings_last_bowler_id" FOREIGN KEY ("last_bowler_id") REFERENCES "players"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_innings_match_cycle" ON "innings" ("match_id", "cycle_number")`,
    );

    await queryRunner.query(
      `CREATE TABLE "balls" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "match_id" character varying(50) NOT NULL,
        "cycle_number" integer NOT NULL,
        "innings_id" uuid NOT NULL,
        "innings_number" integer NOT NULL,
        "seq" integer NOT NULL,
        "over_number" integer NOT NULL,
        "delivery_in_over" integer NOT NULL,
        "batter_id" uuid NOT NULL,
        "bowler_id" uuid NOT NULL,
        "outcome" "public"."delivery_outcome_enum" NOT NULL,
        "batter_runs" integer NOT NULL,
        "extra_runs" integer NOT NULL,
        "total_runs" integer NOT NULL,
        "is_legal" boolean NOT NULL,
        "is_wicket" boolean NOT NULL,
        "score_after" integer NOT NULL,
        "wickets_after" integer NOT NULL,
        "legal_balls_after" integer NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_balls_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_balls_match_seq" UNIQUE ("match_id", "seq"),
        CONSTRAINT "CHK_balls_cycle_number" CHECK ("cycle_number" >= 1),
        CONSTRAINT "CHK_balls_innings_number" CHECK ("innings_number" IN (1, 2)),
        CONSTRAINT "CHK_balls_seq" CHECK ("seq" >= 1),
        CONSTRAINT "CHK_balls_over_number" CHECK ("over_number" >= 0),
        CONSTRAINT "CHK_balls_delivery_in_over" CHECK ("delivery_in_over" >= 1),
        CONSTRAINT "CHK_balls_batter_runs" CHECK ("batter_runs" >= 0),
        CONSTRAINT "CHK_balls_extra_runs" CHECK ("extra_runs" >= 0),
        CONSTRAINT "CHK_balls_total_runs" CHECK ("total_runs" >= 0),
        CONSTRAINT "CHK_balls_score_after" CHECK ("score_after" >= 0),
        CONSTRAINT "CHK_balls_wickets_after" CHECK ("wickets_after" >= 0 AND "wickets_after" <= 10),
        CONSTRAINT "CHK_balls_legal_balls_after" CHECK ("legal_balls_after" >= 0),
        CONSTRAINT "FK_balls_match_id" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_balls_innings_id" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_balls_batter_id" FOREIGN KEY ("batter_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_balls_bowler_id" FOREIGN KEY ("bowler_id") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_balls_match_cycle_innings" ON "balls" ("match_id", "cycle_number", "innings_number")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_balls_over_lookup" ON "balls" ("match_id", "cycle_number", "innings_number", "over_number")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_balls_over_lookup"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_balls_match_cycle_innings"`);
    await queryRunner.query(`DROP TABLE "balls"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_innings_match_cycle"`);
    await queryRunner.query(`DROP TABLE "innings"`);
    await queryRunner.query(`DROP TABLE "matches"`);
    await queryRunner.query(`DROP TABLE "players"`);
    await queryRunner.query(`DROP TABLE "teams"`);
    await queryRunner.query(`DROP TYPE "public"."delivery_outcome_enum"`);
    await queryRunner.query(`DROP TYPE "public"."innings_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."match_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."match_format_enum"`);
    await queryRunner.query(`DROP TYPE "public"."player_role_enum"`);
  }
}
