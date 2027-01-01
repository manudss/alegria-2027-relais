/**
 * Premiere connexion d'un benevole valide, et modeles de courriel.
 *
 * Deux tables seulement : les jetons d'acces a usage unique, et les modeles de
 * courriel que l'administration peut modifier. Le jeton n'est jamais stocke en
 * clair : la base ne garde que son empreinte, comme pour les tentatives de lien.
 */
export const FIRST_ACCESS_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS public.first_access_tokens (
     id serial PRIMARY KEY,
     user_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
     token_hash text NOT NULL UNIQUE,
     expires_at timestamptz NOT NULL,
     used_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE INDEX IF NOT EXISTS first_access_tokens_user_idx ON public.first_access_tokens (user_id)`,
  `CREATE TABLE IF NOT EXISTS public.mail_templates (
     code text PRIMARY KEY,
     subject text NOT NULL,
     body text NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
   )`,
];
