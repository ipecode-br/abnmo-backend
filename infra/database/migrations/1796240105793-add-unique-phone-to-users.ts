import { MigrationInterface, QueryRunner } from "typeorm";

export class AddUniquePhoneToUsers1796240105793 implements MigrationInterface {
    name = 'AddUniquePhoneToUsers1796240105793'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "UQ_a000cca60bcf04454e727699490" UNIQUE ("phone")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_a000cca60bcf04454e727699490"`);
    }

}
