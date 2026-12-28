// Optional study actions. Keep all data, trial evaluators and simulation code
// behind the study route, including settlement of the original academic awards.
import { playtest } from './playtest';
import { readGame, writeGame, type GamePersist } from './gameState';
import { markChapterCompleted } from './progress';
import { evaluateTrial, FORGETTING_TRIAL, KNOWLEDGE_NODES, KNOWLEDGE_REQUIREMENTS, knowledgeById, missingKnowledge, type KnowledgeId, type TrialValues } from '@/world/learning/knowledge';
import { qualifiesForCompetition, simulateCompanionTraining, TRAINING_ECONOMY, type TrainingInput, type TrainingResult } from '@/world/learning/companionTraining';
import { FIELD_STUDIES, studyById, weeklyStudy } from '@/world/learning/fieldStudies';
import { COMPANION_MAX_RANK, companionById, companionTrainCost } from '@/world/rpg/modelCompanions';

function settleStudyAchievements(game: GamePersist) {
  const marks = game.achievements ??= {};
  const earned = (id: string, complete: boolean, reward: number) => {
    if (!complete || marks[id] !== undefined) return;
    marks[id] = Date.now();
    game.cores += reward;
  };
  const topics = KNOWLEDGE_NODES.filter(node => game.knowledge[node.id]).length;
  earned('acc-know-1', topics >= 1, 30);
  earned('acc-know-3', topics >= 3, 70);
  earned('acc-know-5', topics >= 5, 120);
  earned('acc-know-7', topics === KNOWLEDGE_NODES.length, 200);
  earned('acc-app-all', FIELD_STUDIES.every(s => s.kind !== 'application' || game.studies[s.id]), 120);
  earned('acc-study-all', FIELD_STUDIES.every(s => game.studies[s.id]), 150);
}

export function masterKnowledge(id: KnowledgeId, values: TrialValues, mentor?: {
  id: string;
  chapters: readonly string[];
  rewardXp: number;
  rewardCores: number;
}): boolean {
  const game = readGame();
  const node = knowledgeById(id);
  if (!node || missingKnowledge(node.prerequisites, game.knowledge) || !evaluateTrial(id, values).passed) return false;
  if (game.knowledge[id]) return true;
  game.knowledge[id] = true;
  game.quizSolved[node.stationChapter] = true;
  game.xp += 32;
  game.cores += 8;
  if (mentor && mentor.id === node.mentorId && !game.talkedNpcs[mentor.id]) {
    game.talkedNpcs[mentor.id] = true;
    game.xp += mentor.rewardXp;
    game.cores += mentor.rewardCores;
  }
  settleStudyAchievements(game);
  writeGame(game);
  return true;
}

export function claimFieldStudy(id: string, values?: TrialValues): boolean {
  const game = readGame();
  const study = studyById(id);
  if (!study || game.studies[id]) return false;
  if (study.kind === 'application' && (!values || !game.knowledge[study.source] || !evaluateTrial(study.source, values).passed)) return false;
  if (study.kind === 'habitat' && !game.companions[study.source]) return false;
  if (study.kind === 'route' && !game.fieldTrials[study.source]) return false;
  game.studies[id] = true;
  game.cores += study.reward;
  game.xp += 20;
  settleStudyAchievements(game);
  writeGame(game);
  return true;
}

export function claimWeeklyStudy(id: KnowledgeId, values: TrialValues): boolean {
  const game = readGame();
  const round = weeklyStudy();
  if (!round.nodes.some(node => node.id === id) || (!playtest && !game.knowledge[id]) || !evaluateTrial(id, values).passed) return false;
  const marks = game.weekly?.key === round.key ? { ...game.weekly.completed } : {};
  if (marks[id]) return false;
  marks[id] = true;
  game.weekly = { key: round.key, completed: marks };
  if (round.nodes.every(node => marks[node.id])) game.cores += 42;
  writeGame(game);
  return true;
}

export function submitKnowledgeCompetition(id: string, input: TrainingInput): TrainingResult | null {
  const game = readGame();
  const pet = companionById(id);
  if (!pet || (!playtest && (!game.companions[id] || !game.defeatedEnemies['boss-entropy-overlord']))
    || missingKnowledge(KNOWLEDGE_REQUIREMENTS.competition, game.knowledge)) return null;
  const result = simulateCompanionTraining(input, game.knowledge, pet.shape);
  if (!qualifiesForCompetition(result)) return null;
  const { accuracy, robustness, validationLoss, convergence } = result.summary;
  const score = Math.round(100 * (accuracy * 0.31 + robustness * 0.31 + (1 - validationLoss) * 0.24 + convergence * 0.14));
  if (game.competitionBest === 0) game.cores += TRAINING_ECONOMY.competitionReward;
  game.competitionBest = Math.max(score, game.competitionBest);
  game.companionTraining[id] = { input: result.input, summary: result.summary };
  writeGame(game);
  return result;
}

export function recordForgettingTrialPassed(): void {
  const game = readGame();
  if (game.forgettingTrialPassed || missingKnowledge([FORGETTING_TRIAL.prerequisite], game.knowledge)) return;
  game.forgettingTrialPassed = true;
  game.quizSolved[FORGETTING_TRIAL.chapter] = true;
  markChapterCompleted(FORGETTING_TRIAL.chapter);
  writeGame(game);
}

export function trainCompanion(id: string, input: TrainingInput): TrainingResult | null {
  const game = readGame();
  const rank = game.companions[id] ?? (playtest ? 1 : 0);
  const pet = companionById(id);
  if (!pet || !rank || (!playtest && !game.knowledge.data)) return null;
  const cost = rank >= COMPANION_MAX_RANK ? TRAINING_ECONOMY.retrain : companionTrainCost(rank, id);
  if (!playtest && game.cores < cost) return null;
  const result = simulateCompanionTraining(input, game.knowledge, pet.shape);
  if (!playtest) game.cores -= cost;
  game.companionTraining[id] = { input: result.input, summary: result.summary };
  // A replay must not promote the adventuring partner or advance its dailies.
  writeGame(game);
  return result;
}
