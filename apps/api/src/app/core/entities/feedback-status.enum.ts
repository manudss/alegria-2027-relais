/**
 * État d'un signalement. Le libellé public dépend du type (un bug est « Corrigé », une
 * suggestion « Retenu », une question « Répondu ») : voir feedbackStatusLabel côté API.
 */
export enum FeedbackStatus {
  NEW = 'NEW',
  IN_PROGRESS = 'IN_PROGRESS',
  FIXED = 'FIXED',
  REJECTED = 'REJECTED',
}
