/** Shared real-time cue for the player and their independently posed partner. */
export type PartnerAction = 'pet' | 'feed' | 'highFive' | 'cheer' | 'guard' | 'flight' | 'assist';

export const PARTNER_ACTION_SECONDS: Readonly<Record<PartnerAction, number>> = {
  pet: 1.42,
  feed: 1.32,
  highFive: 1.08,
  cheer: 1.24,
  guard: 1.10,
  flight: .92,
  assist: .49,
};
