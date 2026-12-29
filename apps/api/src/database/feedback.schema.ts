/**
 * Schéma du module Signaler / Suggérer. Source unique du DDL : la migration l'applique, et les
 * tests le rejouent sur une base réelle en mémoire. Aucune donnée de référence ici.
 *
 * Trois principes portés par les contraintes :
 * - un signalement a toujours une référence courte lisible (A12) et un type fermé ;
 * - le contexte technique est un jsonb, jamais une colonne libre : il ne contient que du
 *   technique (page, version, navigateur, dernières erreurs), jamais de donnée de personne ;
 * - rien n'est jamais réécrit : chaque changement laisse une ligne dans feedback_events, et
 *   une suppression (fin du rassemblement) emporte le tout en cascade.
 */
export const FEEDBACK_SCHEMA: readonly string[] = [
  // Référence courte et stable, indépendante des identifiants techniques.
  `CREATE SEQUENCE IF NOT EXISTS public.feedback_ref_seq`,
  `CREATE TABLE IF NOT EXISTS public.feedback_reports (
    id serial PRIMARY KEY,
    public_ref varchar(12) NOT NULL UNIQUE,
    kind varchar(16) NOT NULL,
    body text NOT NULL,
    status varchar(16) NOT NULL DEFAULT 'NEW',
    page_path varchar(512) NOT NULL DEFAULT '',
    app_version varchar(64) NOT NULL DEFAULT '',
    context jsonb NOT NULL DEFAULT '{}'::jsonb,
    reporter_user_id integer NULL REFERENCES public.users(id) ON DELETE SET NULL,
    reporter_email varchar(320) NOT NULL DEFAULT '',
    reporter_name varchar(200) NOT NULL DEFAULT '',
    notify_reporter boolean NOT NULL DEFAULT true,
    admin_reply text NULL,
    replied_at timestamptz NULL,
    replied_by_user_id integer NULL REFERENCES public.users(id) ON DELETE SET NULL,
    vote_count integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz NULL,
    CONSTRAINT "CHK_feedback_reports_kind" CHECK (kind IN ('BUG','SUGGESTION','QUESTION')),
    CONSTRAINT "CHK_feedback_reports_status"
      CHECK (status IN ('NEW','IN_PROGRESS','FIXED','REJECTED')),
    CONSTRAINT "CHK_feedback_reports_body" CHECK (char_length(body) BETWEEN 1 AND 4000)
  )`,
  // Le tableau de suivi lit par statut et date ; les suggestions par type et statut ;
  // « mes signalements » par auteur.
  `CREATE INDEX IF NOT EXISTS "IDX_feedback_reports_status_created"
    ON public.feedback_reports(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS "IDX_feedback_reports_kind_status"
    ON public.feedback_reports(kind, status)`,
  `CREATE INDEX IF NOT EXISTS "IDX_feedback_reports_reporter"
    ON public.feedback_reports(reporter_user_id)`,
  // Une seule capture par signalement, plafonnée à 5 Mo (la limite est aussi tenue par l'API).
  `CREATE TABLE IF NOT EXISTS public.feedback_attachments (
    id serial PRIMARY KEY,
    report_id integer NOT NULL REFERENCES public.feedback_reports(id) ON DELETE CASCADE,
    filename varchar(200) NOT NULL,
    mime_type varchar(64) NOT NULL,
    byte_size integer NOT NULL,
    content bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_feedback_attachments_mime"
      CHECK (mime_type IN ('image/png','image/jpeg')),
    CONSTRAINT "CHK_feedback_attachments_size" CHECK (byte_size BETWEEN 1 AND 5242880)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_feedback_attachments_report"
    ON public.feedback_attachments(report_id)`,
  // Un vote par personne et par signalement, retirable : la clé primaire le garantit.
  `CREATE TABLE IF NOT EXISTS public.feedback_votes (
    report_id integer NOT NULL REFERENCES public.feedback_reports(id) ON DELETE CASCADE,
    user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (report_id, user_id)
  )`,
  // L'historique vu par l'administration : jamais réécrit, jamais supprimé seul.
  `CREATE TABLE IF NOT EXISTS public.feedback_events (
    id serial PRIMARY KEY,
    report_id integer NOT NULL REFERENCES public.feedback_reports(id) ON DELETE CASCADE,
    actor_user_id integer NULL REFERENCES public.users(id) ON DELETE SET NULL,
    type varchar(16) NOT NULL,
    from_status varchar(16) NULL,
    to_status varchar(16) NULL,
    note text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT "CHK_feedback_events_type" CHECK (type IN ('CREATED','STATUS','REPLY','VOTE'))
  )`,
  `CREATE INDEX IF NOT EXISTS "IDX_feedback_events_report"
    ON public.feedback_events(report_id, created_at)`,
];
