import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_ACCESS_RULES } from '../../app/core/access-rights/access-defaults';

/**
 * Droits de départ du module « Signalements et suggestions ».
 *
 * La matrice de droits a été créée avant ce module : ses règles de départ ont été insérées une
 * fois, à la création des tables, et le module FEEDBACK n'existait pas encore. Résultat sur une
 * base existante : le module existe, mais personne ne porte le droit — un administrateur voyait
 * « Accès refusé » sur le suivi des signalements, et l'entrée disparaissait du menu.
 *
 * On repose donc les règles par défaut du module, telles que décrites dans access-defaults
 * (ADMIN en MANAGE, décision du plan : le tableau de suivi est réservé aux administrateurs).
 *
 * Rejouable : une règle déjà présente n'est jamais écrasée, donc un réglage fait en
 * administration survit à un rejeu.
 */
const MODULE = 'FEEDBACK';

export class FeedbackAccessRights1793700000000 implements MigrationInterface {
  name = 'FeedbackAccessRights1793700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const rules = DEFAULT_ACCESS_RULES.filter((rule) => rule.module === MODULE);
    for (const rule of rules) {
      await queryRunner.query(
        `INSERT INTO access_rules (subject_kind, subject_key, module, level, scope)
         VALUES ($1::varchar, $2::varchar, $3::varchar, $4::varchar, $5::varchar)
         ON CONFLICT (subject_kind, subject_key, module) DO NOTHING`,
        [rule.subjectKind, rule.subjectKey, rule.module, rule.level, rule.scope],
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Ne retire que les règles posées ici, et seulement si personne ne les a modifiées.
    const rules = DEFAULT_ACCESS_RULES.filter((rule) => rule.module === MODULE);
    for (const rule of rules) {
      await queryRunner.query(
        `DELETE FROM access_rules
          WHERE subject_kind = $1::varchar
            AND subject_key = $2::varchar
            AND module = $3::varchar
            AND level = $4::varchar
            AND scope = $5::varchar`,
        [rule.subjectKind, rule.subjectKey, rule.module, rule.level, rule.scope],
      );
    }
  }
}
