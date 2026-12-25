import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateChatMessagesTable1766690000000 implements MigrationInterface {
  name = 'CreateChatMessagesTable1766690000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."chat_moderation_status_enum" AS ENUM('APPROVED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "chat_messages" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "match_id" character varying(50) NOT NULL,
        "user_id" uuid NOT NULL,
        "cycle_number" integer NOT NULL,
        "text" character varying(500) NOT NULL,
        "moderation_status" "public"."chat_moderation_status_enum" NOT NULL DEFAULT 'APPROVED',
        "moderation_provider" character varying(50) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_chat_messages_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_chat_messages_cycle_number" CHECK ("cycle_number" >= 1),
        CONSTRAINT "CHK_chat_messages_text_nonempty" CHECK (char_length(btrim("text")) > 0 AND char_length("text") <= 500),
        CONSTRAINT "FK_chat_messages_match_id" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_chat_messages_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_match_history" ON "chat_messages" ("match_id", "created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_user_recent" ON "chat_messages" ("user_id", "created_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_chat_messages_user_recent"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_chat_messages_match_history"`);
    await queryRunner.query(`DROP TABLE "chat_messages"`);
    await queryRunner.query(`DROP TYPE "public"."chat_moderation_status_enum"`);
  }
}
