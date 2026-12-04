import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateWhatsappAutoReplies1796240105794 implements MigrationInterface {
    name = 'CreateWhatsappAutoReplies1796240105794'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "whatsapp_auto_replies" ("id" uuid NOT NULL, "updated_at" TIMESTAMP NOT NULL DEFAULT now(), "created_at" TIMESTAMP NOT NULL DEFAULT now(), "phone" character varying(16) NOT NULL, "message_id" character varying(256) NOT NULL, "message_type" character varying(64) NOT NULL, "message" jsonb NOT NULL, "received_at" TIMESTAMP NOT NULL, "replied_at" TIMESTAMP NOT NULL, CONSTRAINT "UQ_afc5c56570eaa691ef155bfb50a" UNIQUE ("message_id"), CONSTRAINT "PK_ab7b162f88d457c230977eab2b4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_whatsapp_auto_replies_phone_replied_at" ON "whatsapp_auto_replies"  ("phone", "replied_at") `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "IDX_whatsapp_auto_replies_phone_replied_at"`);
        await queryRunner.query(`DROP TABLE "whatsapp_auto_replies"`);
    }

}
