import { useGameState } from '@/app/gameState';
import { navigate } from '@/app/router';
import { Button } from '@/ui/components';
import { FORGETTING_TRIAL, missingKnowledge } from '@/world/learning/knowledge';
import { getSanctuaryUnlockState, sanctuaryById } from '@/world/rpg/sanctuaries';

export function ForgettingTrialLink() {
  const game = useGameState();
  const prerequisite = missingKnowledge([FORGETTING_TRIAL.prerequisite], game.knowledge);
  const unlock = getSanctuaryUnlockState(sanctuaryById(FORGETTING_TRIAL.sanctuary)!, game);
  const disabled = Boolean(prerequisite) || !unlock.unlocked;
  return <div>
    {game.forgettingTrialPassed && <p role="status">✓ 学新忘旧已通过</p>}
    {disabled && <p>{prerequisite ? `先完成「${prerequisite.title}」。` : unlock.reason}</p>}
    <Button variant="primary" size="sm" disabled={disabled}
      onClick={() => navigate(`/world?sanctuary=${FORGETTING_TRIAL.sanctuary}&trial=forgetting`)}>
      {game.forgettingTrialPassed ? '复练学新忘旧' : '去圣殿，找回它忘了的样子'}
    </Button>
  </div>;
}
