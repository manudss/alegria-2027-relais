/** Ce qui arrive à un signalement : création, changement d'état, réponse, vote. */
export enum FeedbackEventType {
  CREATED = 'CREATED',
  STATUS = 'STATUS',
  REPLY = 'REPLY',
  VOTE = 'VOTE',
}
