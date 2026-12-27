import { playtest, switchPlayMode } from '@/app/playtest';
import { prepareTravelChart } from './ui/travelRelief';
import { FlatAtlas } from './ui/FlatAtlas';
import { TravelChart, TravelSheetSwitch, type ChartSite } from './ui/TravelChart';
import { AdventureAudio } from './adventureAudio';
import { beginBattle, prepareFighter, type PetBattle } from './combat/petBattle';
import { DuelView } from './combat/DuelView';
import { PetBattlePanel } from './ui/PetBattlePanel';
import { WorldPreferences } from './ui/WorldPreferences';
import { formatWorldKey, useWorldPreferences } from './ui/worldPreferenceStore';
import { appSave, readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { claimFieldStudy, claimWeeklyStudy, masterKnowledge, recordForgettingTrialPassed, submitKnowledgeCompetition } from '@/app/gameState';
import { FIELD_STUDIES, studyById, weeklyStudy } from './learning/fieldStudies';
import { TrainingControls } from './learning/TrainingControls';
import { TrainingAstrolabe } from './nodes/TrainingAstrolabe';
import { trainingAppearance, type TrainingInput, type TrainingResult } from './learning/companionTraining';
import { KnowledgeTrialControls } from './learning/KnowledgeTrialControls';
import { FORGETTING_TRIAL, KNOWLEDGE_NODES, KNOWLEDGE_REQUIREMENTS, knowledgeById, knowledgeByStation, missingKnowledge, type KnowledgeNode, type TrialValues } from './learning/knowledge';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from 'react';
import { phonePortrait } from './ui/fullscreenPlay';
import * as THREE from 'three';
import { patchPainterlyAir } from './render/painterly/globalAir';
import { figurePaint } from './render/painterly/figure';
import { painterlyAir } from './render/painterly/air';
import { createPainterlyOutput } from './render/painterly/tone';
import { shareStationBuffers } from './render/stationBuffers';
import { handheldSurface, prepareHandheldShadow } from './render/painterly/handheld';
import { preparePainterlyGrass } from './render/painterly/grass';
import { FrameMeter } from './ui/FrameMeter';
import { Scene3DManager } from '@/scene3d/manager/Scene3DManager';
import {
  cloneLook,
  isWeatherPreset,
  lerpLook,
  lookDistance,
  type SectorMood,
  type WeatherPreset,
  type WorldLook,
} from '@/world/render/look';
import { CLOCKS, RegionalSky, windowLight, type TimeOfDay } from './render/regionalSky';
import { WeatherSystem } from '@/world/render/WeatherSystem';
import { GrandWorldLandmarks } from '@/world/render/GrandWorldLandmarks';
import { createSunlitEscarpment, type SunlitEscarpmentHandle } from '@/world/render/sunlitEscarpment';
import {
  CosmicDustMotes,
  SciFiLightingRig,
  SciFiSkyDome,
} from '@/world/render/scifiEnvironment';
import {
  BossCombatArenas,
  CelestialNeuralDragon,
  RidgeWaterfalls,
  GoldenKnowledgeRoads,
  MacroContinentTerrain,
  sampleContinentHeight,
  MacroHeroLandmarks,
  PineAndCrystalGroves,
  SectorWarpGates,
} from '@/world/render/macroTerrain';
import { bindTerrainHorizon } from './render/terrainHorizon';
import { FrustumScheduler } from '@/world/render/FrustumScheduler';
import { GroundTravelController, glideSeconds } from '@/world/render/GroundTravelController';
import { HERO_PAVING, SUMMIT } from '@/world/render/heroSites';
import { AdventureCommons } from '@/world/render/AdventureCommons';
import { ADVENTURE_CAMPS, ADVENTURE_GATES, HARBOR_MEADOW } from '@/world/render/adventureLocations';
import { DataStarfield, BackpropAurora, NanStorm } from '@/world/render/cosmos';
import { LossIslandNode } from '@/world/nodes/LossIslandNode';
import type { LandmarkNode } from '@/world/nodes/LandmarkNodes';
import { createLandmark } from '@/world/nodes/FrontierMonuments';
import type { FusionForm } from './nodes/FusionSuit';
import { inferRole } from './rpg/rosterFighter';
import { PlayerAdventurer } from '@/world/nodes/PlayerAdventurer';
import { NpcNode } from '@/world/nodes/NpcNodes';
import { EnemyUnit } from '@/world/nodes/EnemySystem';
import { CombatEngine } from '@/world/combat/CombatEngine';
import {
  CRUISE,
  WORLD_ISLANDS,
  WORLD_SECTORS,
  islandByChapterId,
  islandById,
  type WorldIslandDef,
  type WorldSectorDef,
} from '@/world/graph/worldContent';
import { CITY_WARP, PLATFORMS, windBearing, windDeck, windInstrument, windObjective, type WindAction } from './graph/windReach';
import { WindCity } from './render/WindCity';
import { sampleWind } from '@/app/gameState';
import { HallSignals } from './render/HallSignals';
import { HallTrial } from './ui/HallTrial';
import { MECHANISMS } from './rpg/hallStudies';
import { crowdsLodge, deskAt, type LodgeSite } from './render/lodgeSites';
import { HALL_STOPS, HALL_REACH, hallAt, type HallStop } from './graph/hallStops';
import { FrontierLandmarks } from './render/FrontierLandmarks';
import { FarRanges } from './render/FarRanges';
import { Settlements } from './render/Settlements';
import { RoamingPets, type RoamingSpot } from './render/RoamingPets';
import { ROAMING_SPOTS } from './render/roamingCatalog';
import { citizenAt, citizenObstacles, type Citizen } from './render/citizens';
import { FAR_SITES, FRONTIER_SITES, SETTLEMENTS, settlementAt } from '@/world/graph/outerRanges';
import { hikeArrival, HIKE_REACH, HIKE_REWARD, resumeHike, RIDGE_HIKE, type HikeStop } from './rpg/ridgeHike';
import { EXPEDITION_PLACES, expeditionStageAt, expeditionTrailX, PREVIOUS_SOUTH_EDGE } from '@/world/graph/expeditionLayout';
import walkingApproaches from '@/world/graph/walkingApproaches.json' with { type: 'json' };
import { ExpeditionVistas } from '@/world/render/ExpeditionVistas';
import {
  MAIN_QUESTS,
  WORLD_ENEMIES,
  WORLD_NPCS,
  activeMainQuest,
  enemyById,
  npcById,
  type WorldEnemyDef,
  type WorldNpcDef,
} from '@/world/rpg/rpgContent';
import {
  computeLearningFlow,
  nextStationInFlow,
  sparkBossIntel,
  sparkEvolutionBeat,
  sparkSanctuaryWhisper,
  sparkSectorBeat,
  sparkStationWhisper,
  type CompanionStage,
  type SparkCommsMessage,
} from '@/world/rpg/knowledgeFlow';
import {
  SANCTUARIES,
  getSanctuaryUnlockState,
  sanctuaryById,
  sanctuaryApproach,
  type SanctuaryDef,
  type SanctuaryId,
} from '@/world/rpg/sanctuaries';
import { SanctuaryPortals } from '@/world/render/SanctuaryPortals';
import { PortalPreparation } from './render/PortalPreparation';
import { SanctuaryStage, type SanctuaryStageHud } from '@/world/render/SanctuaryStage';
import { worldReducer, INITIAL_WORLD_STATE, type WorldPhase } from '@/world/state/worldMachine';
import { createExplorationCheckpointWriter, readExplorationCheckpoint } from '@/world/state/explorationCheckpoint';
import {
  questEngine,
  QUESTS,
  onWorldEvent,
  onQuestEarned,
  emitWorldEvent,
  loadQuestRecords,
} from '@/world/state/quests';
import { navigate, useRoute } from '@/app/router';
import { hasLowRenderingCapacity, resolveTheme, useSettings } from '@/app/settings';
import { useReducedMotion } from '@/app/useReducedMotion';
import {
  captureCompanion,
  captureWildCompanion,
  FIELD_TRIAL_REWARD,
  recordFieldTrial,
  arrangeParty, equipCompanion,
  getGameSnapshot,
  recordChapterMastered,
  recordDiscovery,
  recordEnemyDefeated,
  recordNpcLesson,
  recordBattleLoss,
  recordSanctuaryClear,
  recordWildSighting,
  refreshGameState,
  trainCompanion,
  useGameState,
  chooseTraveller,
  stampRidgeHike,
} from '@/app/gameState';
// 战斗结算上报（T04）：任务进度 + 亲密事件。PVP 侧禁止调用，理由见 handleCombatVictory 注释。
import { reportQuestProgress } from './rpg/petQuest';
import { triggerBondEvent } from './rpg/petInteraction';
import { useT } from '@/i18n';
import { Button, Dialog, Icon } from '@/ui/components';
import { TravellerPicker } from './ui/TravellerPicker';
import { travellerById } from './rpg/travellers';
import { toast, useToasts } from '@/app/toast';
import { EnemyFieldLesson, MentorFieldLesson } from './theater/FieldLessonControls';
import { LessonRoom, lessonTitle } from './theater/LessonRoom';
import { StationExhibit, type ExhibitState } from './theater/StationExhibit';
import { StationLessonControls } from './theater/StationLessonControls';
import { RegionalLessonRig, regionalLessonName, stationApproachView } from './theater/RegionalLessonRig';
import { stationModel } from './theater/stationModels';
import { SkillTreeModal } from './ui/SkillTreeModal';
import { AdventureControls, CombatActionButton, NearbyActionButton } from './ui/AdventureControls';
import { FlightClimb, FlightReadout, CompanionAbilityButton, TrialAbilityHint, createCompanionAbilityFeedback } from './ui/CompanionAbilityControls';
import { CompanionCapture } from './ui/CompanionCapture';
import { CompanionRoster, type CompanionRosterControls } from './ui/CompanionRoster';
import { PartnerCenterModal, type TabId } from './ui/PartnerCenterModal';
import { FoundationCompanion } from './nodes/FoundationCompanion';
import { WorldSaveControls, downloadWorldFile } from './ui/WorldSaveControls';
import { ModelCompanion } from './nodes/ModelCompanion';
import { CompanionFieldSites } from './nodes/CompanionFieldSites';
import { FIELD_TRIALS, FieldTrialRun } from './rpg/fieldTrials';
import { SEED_MELODY, WILD_HABITATS, type WildHabitat } from './rpg/wildHabitats';
import { HabitatTrails } from './render/HabitatTrails';
import { RiverCascades } from './render/RiverCascades';
import { GorgeWater } from './render/GorgeWater';
import { GorgeRockRims } from './render/GorgeRockRims';
import { RiparianDetails } from './render/RiparianDetails';
import { renderedGround } from './render/renderedGround';
import { WildCapture, type WildCaptureControls } from './ui/WildCapture';
import { HabitatVisit } from './ui/HabitatVisit';
// 野外遭遇闭环（T02）：遭遇表 / 确定性种子 / 区域选择浮层 / 遭遇面板。
// 注意：遭遇数据源一律经 sectorRegions 门面导入，不在本文件直接引用其模块路径
// （R13：旧栖地系统已占用该模块路径对应的标识符，新增字面引用会污染验收基线）。
import { bumpEncounterSeq, captureWildPet, fieldParty, getPetSkills, meetTrackedPet, readRoster, recordFieldSteps, ROSTER_BOX_CAP, updateRosterPet } from './state/rosterState';
import { FieldPedometer, trailLength } from './rpg/fieldTrail';
import { FieldCamp, type CampPage } from './ui/FieldCamp';
import { TownBook, type TownPage } from './ui/TownBook';
import { CITY_STOPS, CITY_VISITS, COURSES, SERVICE_NAME, hostsByPerson, serviceFor, type CityStop, type Service } from './graph/cityGuide';
import { TownTrail } from './render/TownTrail';
import { finishCommission } from '@/app/gameState';
import type { RunStatus } from './rpg/townRun';
import type { RunId } from './rpg/townLife';
import { encounterSeed, rollEncounter, regionById, type WildEncounter } from './rpg/sectorRegions';
import { expandedSpeciesById } from './rpg/petStats';
// T08 · 世界战斗（扩展宠物 vs 野怪）：引擎纯函数 + 队伍适配器 + 战斗面板。
import { beginWorldBattle, spawnWildFoe, type WorldBattleState, type WorldRewardResult } from './combat/worldBattle';
import { prepareRosterFighter } from './rpg/rosterFighter';
import type { PetInstance } from './rpg/petBreeding';
import { WorldBattlePanel } from './ui/WorldBattlePanel';
// 任务16 · 训练师挑战入口：列表 + 回合战斗 + 奖励落盘（独立 HUD 按钮挂载，避开伙伴中心区间）。
import { TrainerPanel } from './ui/TrainerPanel';
import { todayKey } from './state/dailyQuests';
import { RegionPicker } from './ui/RegionPicker';
import { WildEncounterPanel } from './ui/WildEncounterPanel';
import {
  COMPANION_ABILITY_LABELS, COMPANION_MAX_RANK, FOUNDATION_ID, MODEL_COMPANIONS, companionById, companionPower, companionTrainCost,
} from './rpg/modelCompanions';
import { evolutionAbility } from './rpg/evolution';
import { SanctuaryHUD } from './ui/SanctuaryHUD';
import './world.css';
import './ui/rpg-ui.css';
import './ui/adventure.css';
import './ui/voyage.css';
import { FoldButton, FullscreenAction, LandscapePlay, TravelMenu, type MenuHandle, VoyageJournal } from './ui/RouteInstruments';
import './ui/station-console.css';
import './ui/sanctuary-hud.css';
import './ui/exploration.css';
import './ui/amber-surfaces.css';
import { FieldBearing, FieldParty, useFieldLayout } from './ui/FieldParty';
import { MenuIcon } from './ui/VoyageIcon';
import './ui/field-hud.css';
import './ui/field-atlas.css';
import './ui/field-panels.css';
import './ui/island-colours.css';
import './ui/storybook.css';
import './ui/sky-clock.css';
import { ScenePassage, useScenePassage } from './ui/ScenePassage';

const FIELD_PLACES = [...WILD_HABITATS, ...FIELD_TRIALS];
type BaseCompanion = typeof MODEL_COMPANIONS[number];
type Stages = Record<string, number> | undefined;

function fieldAbility(pet: BaseCompanion, stages: Stages) {
  return evolutionAbility(pet.id, stages?.[pet.id] ?? 0, pet.ability);
}

function fieldCompanion(id: string | null | undefined, stages: Stages) {
  const pet = companionById(id);
  if (!pet) return;
  const ability = fieldAbility(pet, stages);
  return ability === pet.ability ? pet : { ...pet, ability };
}

type FieldPlace = (typeof FIELD_PLACES)[number];
type Trial = (typeof FIELD_TRIALS)[number];
const GATE_PLACES = ADVENTURE_GATES.map((gate, gateIndex) => ({
  id: `gate-${gateIndex}`, gateIndex, x: gate.x, z: gate.z,
  name: `渡门 · ${WORLD_SECTORS.find((region) => region.id === gate.to)?.name ?? gate.to}`,
}));
type GatePlace = (typeof GATE_PLACES)[number];
type VistaPlace = (typeof EXPEDITION_PLACES)[number];
interface SanctuaryPlace {
  readonly id: string;
  readonly sanctuaryId: SanctuaryId;
  readonly x: number;
  readonly z: number;
  readonly name: string;
}
const SANCTUARY_PLACES: readonly SanctuaryPlace[] = SANCTUARIES.map((s) => ({
  id: `sanctuary-${s.id}`,
  sanctuaryId: s.id,
  x: s.entryX,
  z: s.entryZ,
  name: `秘境 · ${s.name}`,
}));
type TrackedPlace = (typeof SETTLEMENTS)[number] | (typeof FRONTIER_SITES)[number] | FieldPlace | GatePlace | VistaPlace | SanctuaryPlace | HallStop | typeof CITY_WARP | HikeStop | CityStop | typeof HARBOR_MEADOW;
const GATE_LESSON_ORDER = [
  ['1.2', '1.4', '1.5', '1.1', '1.3'],
  ['2.3', '2.4', '2.1', '2.7', '2.5', '2.6', '2.2'],
];
const FIELD_REACH = 5;
const FOOT_PATHS = new Map(Object.entries(walkingApproaches)
  .map(([destination, points]) => [destination, points.map(([x, z]) => ({ x, z }))]));

function nearestFieldPlace(x: number, z: number): FieldPlace | null {
  let nearest: FieldPlace | null = null;
  let range = FIELD_REACH;
  for (const place of FIELD_PLACES) {
    const distance = Math.hypot(x - place.x, z - place.z);
    if (distance <= range) { nearest = place; range = distance; }
  }
  return nearest;
}

function moodOfSector(sectorId: string): SectorMood {
  if (sectorId === 'sector-arch') return 'arch';
  if (sectorId === 'sector-deep') return 'deep';
  return 'start';
}

function stationExclusionRadius(def: WorldIslandDef): number {
  if (def.kind === 'terrain') return def.size * 0.85;
  return 16.0;
}

function projectRadar(x: number, z: number): { rx: number; ry: number } {
  const { minX, maxX, minZ, maxZ } = CRUISE.bounds;
  return { rx: THREE.MathUtils.clamp((x - minX) / (maxX - minX), 0, 1) * 184 + 8,
    ry: THREE.MathUtils.clamp((z - minZ) / (maxZ - minZ), 0, 1) * 88 + 8 };
}

function radarTrail(place: VistaPlace): string {
  return Array.from({ length: 16 }, (_, index) => {
    const z = THREE.MathUtils.lerp(place.approachZ, place.z, index / 15);
    const { rx, ry } = projectRadar(expeditionTrailX(place, z), z);
    return `${rx},${ry}`;
  }).join(' ');
}

function activeFieldFusion(world:WorldRefs) {
  // End the suit with the ability, including forced landings and blocked hits.
  const form = world.fieldFusion;
  if (!form) return;
  if (form.ability === 'flight') return world.cruise.companionFlying ? form : undefined;
  const until = form.ability === 'guard' ? world.companionGuardUntil : (world.assistUntil ?? 0);
  return until > performance.now() ? form : undefined;
}

function syncFusion(world:WorldRefs) {
  world.fieldFusion = activeFieldFusion(world);
  const fusion = world.battleFusion ?? world.fieldFusion;
  world.adventurer.setFusion(fusion);
  world.modelCompanion.setFused(!!fusion);
  world.cruise.fusionStride = world.fieldFusion?.ability === 'assist';
  return fusion;
}

interface WorldRefs {
  manager: Scene3DManager;
  cruise: GroundTravelController;
  adventurer: PlayerAdventurer;
  modelCompanion: ModelCompanion;
  foundation: FoundationCompanion;
  astrolabe: TrainingAstrolabe;
  fieldFusion?: FusionForm;
  battleFusion?: FusionForm;
  assistUntil?: number;
  foundationEquipped: boolean;
  fieldSites: CompanionFieldSites;
  hallSignals: HallSignals;
  city: WindCity;
  habitatTrails: HabitatTrails;
  observingHabitat: boolean;
  trial: FieldTrialRun;
  saveCheckpoint: () => void;
  companionReadyAt: number;
  lastShownCooldown: number;
  trialNoticeUntil: number;
  companionGuardUntil: number;
  combat: CombatEngine;
  terrain: MacroContinentTerrain;
  cascades: RiverCascades;
  gorgeWater: GorgeWater;
  ridgeWaterfalls: RidgeWaterfalls;
  dragon: CelestialNeuralDragon;
  roads: GoldenKnowledgeRoads;
  gates: SectorWarpGates;
  frustum: FrustumScheduler;
  arenas: BossCombatArenas;
  groves: PineAndCrystalGroves;
  heroLandmarks: MacroHeroLandmarks;
  grandLandmarks: GrandWorldLandmarks;
  escarpment: SunlitEscarpmentHandle;
  sky: SciFiSkyDome;
  commons: AdventureCommons;
  settlements: Settlements;
  frontier: FrontierLandmarks;
  farRanges: FarRanges;
  roamingPets: RoamingPets;
  townTrail: TownTrail;
  lights: SciFiLightingRig;
  motes: CosmicDustMotes;
  starfield: DataStarfield;
  aurora: BackpropAurora;
  storm: NanStorm;
  weatherSystem: WeatherSystem;
  weather: WeatherPreset;
  sanctuaryPortals: SanctuaryPortals;
  outdoorGroups: THREE.Object3D[];
  savedOutdoorVisibility: Map<THREE.Object3D, boolean>;
  sanctuary: SanctuaryStage | null;
  preparedRoom: PortalPreparation | null;
  lastExit: SanctuaryId | null;
  sanctuaryReturn: { x: number; z: number; yaw: number } | null;
  lowCapacity: boolean;
  postProcessor: ReturnType<typeof createPainterlyOutput> | null;
  visualProgress: string;
  stationViews: Map<string, ReturnType<typeof stationApproachView>>;
  islands: Map<string, LandmarkNode | LossIslandNode>;
  npcs: Map<string, NpcNode>;
  enemies: Map<string, EnemyUnit>;
  pickTargets: THREE.Object3D[];
  exhibit: StationExhibit | null;
  exhibitAspect: number;
  exhibitWidth: number;
  regionalRig: RegionalLessonRig;
  lessonRoom?: LessonRoom;
  inspectingRegion: boolean;
  currentLook: WorldLook;
  targetLook: WorldLook;
  sectorId: string;
  hoveredId: string | null;
  lockedEnemyId: string | null;

  shieldHp: number;
  lastHitTime: number;
  companionStage: CompanionStage;
  gate1Unlocked: boolean;
  gate2Unlocked: boolean;
  sheltered: boolean;
}

function setRegionalObservation(world: WorldRefs, inspecting: boolean): void {
  if (world.inspectingRegion === inspecting) return;
  world.inspectingRegion = inspecting;
  world.combat.group.visible = !inspecting;
  for (const unit of world.enemies.values()) {
    unit.group.visible = !inspecting && unit.state !== 'defeated';
  }
  if (inspecting) world.lockedEnemyId = null;
}

function endHabitatView(world: WorldRefs): void {
  if (!world.observingHabitat) return;
  world.observingHabitat = false;
  world.fieldSites.setCaptureProgress(null, 0);
  world.adventurer.setVisible(true);
  world.cruise.resumeFollow();
}

function detachExhibit(world: WorldRefs): void {
  if (!world.exhibit) return;
  world.exhibit.dispose();
  world.exhibit = null;
  world.adventurer.setVisible(true);
  world.cruise.unlockInput();
}

function placeAtCamp(cruise: GroundTravelController, camp: (typeof ADVENTURE_CAMPS)[string]): void {
  cruise.placeAt(camp.x + 1.65, camp.z + camp.arrivalOffsetZ, 0);
}

function nearestSector(x: number, z: number): WorldSectorDef {
  if (z > PREVIOUS_SOUTH_EDGE) return WORLD_SECTORS[expeditionStageAt(x, z) - 1];
  let nearest = WORLD_SECTORS[0];
  let best = Infinity;
  for (const sector of WORLD_SECTORS) {
    const distance = Math.hypot(x - sector.center[0], z - sector.center[2]);
    if (distance >= best) continue;
    best = distance;
    nearest = sector;
  }
  return nearest;
}

function nearbyGateIndex(x: number, z: number): number {
  return ADVENTURE_GATES.findIndex((gate) => Math.hypot(gate.x - x, gate.z - z) <= 10);
}

type NearbyInteraction =
  | { kind: 'citizen'; target: Citizen }
  | { kind: 'wildling'; target: RoamingSpot }
  | { kind: 'lodge'; target: LodgeSite }
  | { kind: 'hall'; target: HallStop }
  | { kind: 'wind'; target: WindAction }
  | { kind: 'field'; target: FieldPlace }
  | { kind: 'gate'; target: number }
  | { kind: 'sanctuary'; target: SanctuaryDef }
  | { kind: 'sanctuary-exit'; target: SanctuaryDef }
  | { kind: 'enemy'; target: WorldEnemyDef }
  | { kind: 'npc'; target: WorldNpcDef }
  | { kind: 'trail'; target: WildHabitat }
  | { kind: 'station'; target: WorldIslandDef };

// A walking player still has approach distance to spend on CPU work. Let
// measured frame pressure and camera input veto each slice. On a flight
// path a near miss is common, so avoid speculative work on smaller devices.
function pauseRoomWork(world: WorldRefs) {
  return world.manager.deferRoomPreparation || (world.lowCapacity && world.cruise.companionFlying);
}

function prepareSanctuary(world: WorldRefs, def: SanctuaryDef, reduceMotion: boolean, drip: () => void, teaching?: THREE.Group) {
  const stage = new SanctuaryStage(def.id, reduceMotion, handheldSurface(), false, drip, !!teaching);
  // A walk starts preheating well outside the prompt. A direct landing
  // lets the passage handle linking if the player chooses to go inside.
  const position = world.cruise.getPlayerPosition(new THREE.Vector3());
  const atDoor = !teaching && nearestSanctuaryPortal(position.x, position.z)?.id === def.id;
  const renderer = world.manager.renderer;
  return new PortalPreparation(stage, renderer, function* () {
    yield;
    patchPainterlyAir(stage.group, true);
    if (teaching) patchPainterlyAir(teaching, true);
    const post = world.postProcessor;
    if (!post || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
    // Keep the actual light set in every batch. Three includes its counts
    // in the program key. Children keep their parents and world transforms.
    const shared = teaching ? [teaching] : [world.adventurer.group, world.astrolabe.group, world.combat.group];
    const roots = [...shared, ...stage.group.children];
    const lights: { root: THREE.Object3D; object: THREE.Light }[] = [];
    for (const root of roots) root.traverseVisible(object => {
      if (object instanceof THREE.Light) lights.push({root, object});
    });
    yield;
    // A single root can introduce several programs. Limit new materials
    // per compile without changing the light set or cutting any meshes.
    const paints = new Set<THREE.Material>();
    let batch: THREE.Object3D[] = [];
    let objects = 0;
    let submitted = 0;
    for (const root of roots) {
      batch.push(root);
      root.traverse(object => {
        objects++;
        const m = (object as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach(material => paints.add(material));
        else if (m) paints.add(m);
      });
      if (paints.size < 5 && objects < 48 && root !== roots.at(-1)) continue;
      const ambient = lights.filter(light => !batch.includes(light.root)).map(light => light.object);
      post.prepareRoots([...ambient, ...batch]);
      paints.clear();
      submitted += batch.length;
      yield submitted / roots.length;
      batch = [];
      objects = 0;
    }
  }, () => pauseRoomWork(world), atDoor, world.lowCapacity ? 1 : 2);
}

function presentLesson(world: WorldRefs, chapter: string, model: THREE.Group, slate: boolean, reduced: boolean) {
  const room = new LessonRoom(chapter, model, slate);
  const release = () => {
    if (world.lessonRoom !== room) return;
    world.lessonRoom = undefined;
    world.postProcessor?.setLesson();
    room.dispose();
    world.manager.renderer.shadowMap.needsUpdate = true;
  };
  if (world.lessonRoom) {
    world.postProcessor?.setLesson();
    world.lessonRoom.dispose();
  }
  world.lessonRoom = room;
  const preparation = prepareSanctuary(world, sanctuaryById(room.id)!, reduced, () => {}, room.base);
  room.preparation = preparation;
  void preparation.enter().then(stage => {
    if (world.lessonRoom !== room) return;
    if (!stage) { release(); return; }
    room.show(stage, world.manager.container);
    world.postProcessor?.setLesson(room);
    world.manager.renderer.shadowMap.needsUpdate = true;
  });
  return release;
}

function portalDistance(s: SanctuaryDef, point: THREE.Vector3): number {
  const d = Math.hypot(point.x - s.entryX, point.z - s.entryZ);
  const trigger = s.hiddenTrigger;
  return trigger ? Math.min(d, Math.hypot(point.x - trigger.x, point.z - trigger.z)) : d;
}

function nearestSanctuaryPortal(x: number, z: number): SanctuaryDef | null {
  for (const s of SANCTUARIES) {
    if (Math.hypot(x - s.entryX, z - s.entryZ) <= 8.5) return s;
    if (s.hiddenTrigger && Math.hypot(x - s.hiddenTrigger.x, z - s.hiddenTrigger.z) <= s.hiddenTrigger.radius) return s;
  }
  return null;
}

function freezeStaticSubtree(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  let rigid = true;
  root.traverse(obj => {
    if (obj.userData.dynamicMatrix) { rigid = false; return; }
    obj.matrixAutoUpdate = false;
  });
  // These roots have no moving joints. Sway, spray and wave motion run in
  // the materials. A changed root matrix still invalidates its children.
  if (rigid) root.userData.fixedLandscape = true;
}

function setOutdoorVisibility(world: WorldRefs, visible: boolean): void {
  world.adventurer.setOutdoor(visible);
  if (!visible) {
    world.savedOutdoorVisibility.clear();
    for (const obj of world.outdoorGroups) {
      world.savedOutdoorVisibility.set(obj, obj.visible);
      obj.visible = false;
    }
    for (const node of world.islands.values()) node.group.visible = false;
    for (const npc of world.npcs.values()) npc.group.visible = false;
    for (const unit of world.enemies.values()) unit.group.visible = false;
    return;
  }
  for (const obj of world.outdoorGroups) {
    obj.visible = world.savedOutdoorVisibility.get(obj) ?? true;
  }
  for (const node of world.islands.values()) node.group.visible = true;
  for (const npc of world.npcs.values()) npc.group.visible = true;
  // Never blindly unmask distant enemies on sanctuary exit — keep only near undefeated enemies visible until next frustum pass!
  const p = world.adventurer.group.position;
  for (const unit of world.enemies.values()) {
    const up = unit.group.position;
    unit.group.visible = unit.state !== 'defeated' && Math.hypot(up.x - p.x, up.z - p.z) < 95;
  }
}

function nearestStation(x: number, z: number): WorldIslandDef | null {
  let station: WorldIslandDef | null = null;
  let closestEdge = 9;
  for (const def of WORLD_ISLANDS) {
    const edge = Math.hypot(x - def.position[0], z - def.position[2]) - stationExclusionRadius(def);
    if (edge > closestEdge) continue;
    closestEdge = edge;
    station = def;
  }
  return station;
}

function questStation(id: string): WorldIslandDef | null {
  return islandById(id) ?? islandByChapterId(id);
}

function questSector(target: NonNullable<ReturnType<typeof activeMainQuest>>['target'] | undefined): string | undefined {
  if (target?.type === 'npc') return npcById(target.id)?.sectorId;
  if (target?.type === 'enemy') return enemyById(target.id)?.sectorId;
  if (target?.type === 'station') return questStation(target.id)?.sectorId;
}

const NPC_PROMPT_REACH = 8;
const NPC_PROMPT_RELEASE_REACH = 9.5;
const HABITAT_TRAIL_REACH = 29;

function canUseChart(phase: WorldPhase) {
  return phase === 'cruising' || phase === 'approaching';
}

// The lens may be behind a different ruin. Probe on the selected ruin's
// walkable rim, using the camera only to choose the preferred side.
function stationLanding(world: WorldRefs, station: WorldIslandDef) {
  const [x,,z] = station.position;
  const eye = world.stationViews.get(station.id)!.position;
  const yaw = Math.atan2(eye.x - x, eye.z - z);
  const reach = stationExclusionRadius(station) + 6;
  const matches = (px: number, pz: number) => nearestStation(px, pz) === station;
  return world.cruise.outdoorApproach(x, z, reach, yaw, (px,pz) =>
    matches(px,pz) && !nearestFieldPlace(px,pz) && !nearestSanctuaryPortal(px,pz)
    && nearbyGateIndex(px,pz) < 0 && !deskAt(px,pz)
    && !WILD_HABITATS.some(site => Math.hypot(site.x-px,site.z-pz) <= HABITAT_TRAIL_REACH)
    && !WORLD_NPCS.some(npc => Math.hypot(npc.position[0]-px,npc.position[2]-pz) <= NPC_PROMPT_RELEASE_REACH))
    ?? world.cruise.outdoorApproach(x, z, reach, yaw, matches);
}

function resolveNearbyInteraction(
  world: WorldRefs,
  feet: THREE.Vector3,
  quest: NonNullable<ReturnType<typeof activeMainQuest>>['target'] | undefined,
  tracked: TrackedPlace | null,
  selectedId: string | null,
  station: WorldIslandDef | null,
  previous: NearbyInteraction | null,
): NearbyInteraction | null {
  if (world.lockedEnemyId || world.trial.id || world.cruise.companionFlying || world.exhibit || world.inspectingRegion) return null;
  if (world.sanctuary) {
    const p = world.cruise.getPlayerPosition();
    const nearEntry = Math.hypot(p.x - world.sanctuary.exitPortalPos.x, p.z - world.sanctuary.exitPortalPos.z) <= 4.0;
    const nearClear = world.sanctuary.eliteUnit?.state === 'defeated'
      && Math.hypot(p.x - world.sanctuary.clearPortalPos.x, p.z - world.sanctuary.clearPortalPos.z) <= 4.8;
    if (nearEntry || nearClear) return { kind: 'sanctuary-exit', target: world.sanctuary.def };
    return null;
  }
  const { x, z } = feet;
  const distance = (point: { x: number; z: number }) => Math.hypot(x - point.x, z - point.z);
  const animal = !world.cruise.gliding && world.roamingPets.nearby(feet);
  if (animal) return { kind:'wildling', target:animal };
  const citizen = citizenAt(x,z);
  if (citizen && !world.cruise.companionFlying && !world.trial.id && !world.lockedEnemyId)
    return { kind:'citizen', target:citizen };
  const desk = deskAt(x,z);
  if (desk) return {kind:'lodge',target:desk};
  const vane=windInstrument(x,z);
  if(vane && !world.cruise.companionFlying && !world.trial.id && !world.lockedEnemyId)return {kind:'wind',target:vane};
  const hall = hallAt(x,z);
  if(hall && !world.cruise.companionFlying && !world.trial.id && !world.lockedEnemyId)
    return {kind:'hall',target:hall};
  const nearbySanc = nearestSanctuaryPortal(x, z);
  // Tracking gives a nearby destination priority. A distant marker must
  // never suppress a different interaction in front of the traveller.
  if (tracked && 'sanctuaryId' in tracked && nearbySanc?.id === tracked.sanctuaryId) {
    return { kind: 'sanctuary', target: nearbySanc };
  }
  if (tracked && 'gateIndex' in tracked && distance(tracked) <= 10) {
    return { kind: 'gate', target: tracked.gateIndex };
  }
  const retainedField = previous?.kind === 'field' && distance(previous.target) <= FIELD_REACH + 1
    ? previous.target : null;
  const field = nearestFieldPlace(x, z) ?? retainedField;
  if (tracked && field?.id === tracked.id) return { kind: 'field', target: field };

  const retainedNpc = previous?.kind === 'npc' ? previous.target.id : null;
  const mentor = quest?.type === 'npc' ? world.npcs.get(quest.id) : undefined;
  if (mentor && distance(mentor.group.position) <= (retainedNpc === mentor.def.id ? NPC_PROMPT_RELEASE_REACH : NPC_PROMPT_REACH)) {
    return { kind: 'npc', target: mentor.def };
  }
  if (nearbySanc) return { kind: 'sanctuary', target: nearbySanc };
  if (field) return { kind: 'field', target: field };

  const gate = nearbyGateIndex(x, z);
  if (gate >= 0) return { kind: 'gate', target: gate };
  if (station && quest?.type === 'station' && station === questStation(quest.id) && station.id !== selectedId) {
    return { kind: 'station', target: station };
  }
  const enemy = quest?.type === 'enemy' ? world.enemies.get(quest.id) : undefined;
  // Engaging closes the last few metres to a safe foot position.
  if (enemy && enemy.state !== 'defeated') {
    const alreadyOffered = previous?.kind === 'enemy' && previous.target.id === enemy.def.id;
    const engageRange = enemy.strikeReach + (alreadyOffered ? 6 : 4);
    if (distance(enemy.group.position) <= engageRange) return { kind: 'enemy', target: enemy.def };
  }
  let npc: WorldNpcDef | null = null;
  let npcDistance = Infinity;
  for (const node of world.npcs.values()) {
    const next = distance(node.group.position);
    const reach = retainedNpc === node.def.id ? NPC_PROMPT_RELEASE_REACH : NPC_PROMPT_REACH;
    if (next > reach || next > npcDistance) continue;
    npcDistance = next;
    npc = node.def;
  }
  const { companions: owned, talkedNpcs } = getGameSnapshot();
  if (npc && (!talkedNpcs[npc.id] || npcDistance <= 2.5)) return { kind: 'npc', target: npc };
  const trail = WILD_HABITATS.find((site) => !owned[site.petId] && distance(site) <= HABITAT_TRAIL_REACH);
  if (trail) return { kind: 'trail', target: trail };
  if (npc) return { kind: 'npc', target: npc };
  return station && station.id !== selectedId ? { kind: 'station', target: station } : null;
}

function sameInteraction(a: NearbyInteraction | null, b: NearbyInteraction | null): boolean {
  return a?.kind === b?.kind && a?.target === b?.target;
}

const MAX_NATIVE_WORLD_PIXELS = 7680 * 4320;

interface LockedTargetHud {
  id: string;
  name: string;
  codename: string;
  level: number;
  isBoss: boolean;
  hp: number;
  maxHp: number;
  broken: boolean;
  engaged: boolean;
  inReach: boolean;
  attack: EnemyUnit['attackPhase'];
  echoActive: boolean;
  dist: number;
  chapterId: string;
}


// Only the switch changes. Its siblings follow aria-expanded in voyage.css.
// Remember the step while a conversation or room temporarily replaces the HUD.
function MissionSwitch({ step, memory }: {step: number; memory: {current: number | null}}) {
  const [expanded, setExpanded] = useState(() => memory.current === step);
  return (
    <button type="button" className="world__mission-switch"
      aria-expanded={expanded} aria-controls="mission-notes"
      onClick={() => {
        memory.current = expanded ? null : step;
        setExpanded(!expanded);
      }}>
      {expanded ? '操作' : '提示'}
    </button>
  );
}

// A checkpoint supplies the teardown for a partially assembled world. Give
// the compositor one paint while the terrain links, even on cached re-entry.
// Cancelling during that paint must not build the rest of the scene.
function startWorld(build: () => Generator<VoidFunction, void | VoidFunction>) {
  const steps = build();
  let frame = 0;
  let release: void | VoidFunction;
  function advance() {
    const step = steps.next();
    release = step.value;
    if (!step.done) frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(advance);
    });
  }
  // Let the progress screen reach the compositor before creating WebGL.
  frame = requestAnimationFrame(() => { frame = requestAnimationFrame(advance); });
  return () => {
    cancelAnimationFrame(frame);
    release?.();
  };
}

type WorldPageProps = { onProgress: (percent: number) => void; onOpeningChange: (visible: boolean) => void };

export function WorldPage(props: WorldPageProps) {
  return <LandscapePlay><WorldSession {...props} /></LandscapePlay>;
}

function WorldSession({ onOpeningChange, onProgress }: WorldPageProps) {
  const t = useT();
  const route = useRoute();
  const prefs = useWorldPreferences();
  const [audio] = useState(() => new AdventureAudio());
  const themePref = useSettings((s) => s.theme) ?? 'dark';
  const setTheme = useSettings((s) => s.setTheme);
  const theme = resolveTheme(themePref);
  const reduceMotion = useReducedMotion();
  const motionRef = useRef(reduceMotion);
  motionRef.current = reduceMotion;
  const game = useGameState();

  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<WorldRefs | null>(null);
  const hudRef = useRef<HTMLElement>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const playerMapElRef = useRef<SVGGElement>(null);
  const stationProgress = useRef<HTMLInputElement>(null);
  const speedElRef = useRef<HTMLSpanElement>(null);
  const boostBadgeRef = useRef<HTMLSpanElement>(null);
  const shieldFillRef = useRef<HTMLSpanElement>(null);
  const shieldTextRef = useRef<HTMLSpanElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const handHeld = useFieldLayout();
  const bearingStrip = useRef<HTMLSpanElement>(null);
  const bearingNeedle = useRef<SVGSVGElement>(null);
  const bearingDistance = useRef<HTMLSpanElement>(null);
  const questArrowRef = useRef<HTMLSpanElement>(null);
  const questDistanceRef = useRef<HTMLSpanElement>(null);
  const questDetourRef = useRef<HTMLElement>(null);
  const trialNoticeRef = useRef<HTMLDivElement>(null);

  const phaseRef = useRef(INITIAL_WORLD_STATE.phase);
  const selectedIdRef = useRef<string | null>(null);
  const modalOpenRef = useRef(false);
  const lessonOpenerRef = useRef<HTMLElement | null>(null);
  const fieldExhibitRef = useRef<{ exhibit: StationExhibit; chapterId: string } | null>(null);
  const fieldNpcRef = useRef<string | null>(null);

  const [machine, dispatch] = useReducer(worldReducer, INITIAL_WORLD_STATE);
  const [ready, setReady] = useState(false);
  const [display, setDisplay] = useState<'lost' | 'restoring' | 'ready'>('ready');
  const [showTiming,setShowTiming]=useState(()=>new URLSearchParams(location.search).get('fps')==='1');
  const { arrival, arrive } = useScenePassage();
  const [portalProgress, setPortalProgress] = useState(12);
  const [webgl, setWebgl] = useState(true);
  const softwareOnly = useRef(false);
  const tryThree = useRef(false);
  useLayoutEffect(() => {
    onOpeningChange(webgl && !ready);
    if (webgl && !ready) onProgress(32);
    // Let the browser paint the HUD under the opaque crossing, without
    // exposing buttons to focus or input before the player can move.
    containerRef.current?.parentElement?.toggleAttribute('inert', !ready);
  }, [webgl, ready, onOpeningChange, onProgress]);
  const [sectorId, setSectorId] = useState(WORLD_SECTORS[0].id);
  const [climate]=useState(()=>new RegionalSky(
    readSaveRecord('weather')==='night'?'night':'day',
    route.name==='world'&&isWeatherPreset(route.weather)?route.weather:null));
  const [timeOfDay,setTimeOfDay]=useState(climate.time);
  const [weather, setWeather] = useState<WeatherPreset>(climate.weather);
  const [district,setDistrict]=useState(climate.current.name);
  const [onWindDeck, setOnWindDeck] = useState(false);
  const [townName, setTownName] = useState<string>();
  useEffect(() => { audio.setScene(sectorId, weather); }, [audio, sectorId, weather]);
  useEffect(() => { audio.setVolumes(prefs.volumes); }, [audio, prefs.volumes]);
  useEffect(() => {
    const awaken = () => { void audio.begin().catch(() => undefined); };
    const feedback = (event: MouseEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('.world button')) audio.cue('ui');
    };
    const visibility = () => audio.setHidden(document.hidden);
    window.addEventListener('pointerdown', awaken, true);
    window.addEventListener('keydown', awaken, true);
    document.addEventListener('click', feedback);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pointerdown', awaken, true);
      window.removeEventListener('keydown', awaken, true);
      document.removeEventListener('click', feedback);
      document.removeEventListener('visibilitychange', visibility);
      audio.dispose();
    };
  }, [audio]);
  useEffect(() => {
    worldRef.current?.cruise.setLookSensitivity(prefs.sensitivity);
    worldRef.current?.cruise.setBindings(prefs.keys);
  }, [prefs.sensitivity, prefs.keys, ready]);

  const [questRecords, setQuestRecords] = useState(loadQuestRecords);
  const [logOpen, setLogOpen] = useState(false);
  // Mount the long journal on first use, keep its scroll position while
  // inspecting the map, and release it when the whole panel is dismissed.
  const [ledger, setLedger] = useState<boolean | null>(null);
  const [minimal, setMinimal] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) return true;
    try { return localStorage.getItem('skyvale.explore.panels') !== 'expanded'; }
    catch { return true; }
  });
  const foldedPanels = useRef(minimal);
  foldedPanels.current = minimal;
  function togglePanels() {
    travelToggle.current?.close();
    setMinimal(!minimal);
    try { localStorage.setItem('skyvale.explore.panels', minimal ? 'expanded' : 'folded'); }
    catch { /* Use this session's choice in private browsing. */ }
  }
  const [cosmosOn, setCosmosOn] = useState(true);

  // AAA RPG In-World Modal States (Zero-Jump Learning!)
  const [activeNpc, setActiveNpc] = useState<WorldNpcDef | null>(null);
  const [riding, setRiding] = useState(false);
  const [duel, setDuel] = useState<PetBattle | null>(null);
  const duelView = useRef<DuelView | null>(null);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');
  const photoBusy = useRef(false);
  const [trainingId, setTrainingId] = useState<string | null>(null);
  const [competition, setCompetition] = useState(false);
  const knowledgePurpose = useRef<{ studyId?: string; weekly?: boolean }>({});

  const [activeKnowledge, setActiveKnowledge] = useState<KnowledgeNode | null>(null);
  const [forgettingOpen, setForgettingOpen] = useState(false);
  const [memoryForm, setMemoryForm] = useState<'forgotten' | 'converged' | null>(null);
  const openedTrialRoute = useRef(false);
  const [breakingEnemy, setBreakingEnemy] = useState<WorldEnemyDef | null>(null);
  const [lessonStation, setLessonStation] = useState<WorldIslandDef | null>(null);
  const [forgeOpen, setForgeOpen] = useState(false);
  const rosterRef = useRef<CompanionRosterControls>(null);
  const rosterOpen = useRef(false);
  // T03 · 伙伴中心（扩展宠物九面板 + 知识伙伴互动的统一入口）。
  const [partnerCenter, setPartnerCenter] = useState(false);
  const [campOpen, setCampOpen] = useState(false);
  const [campPage, setCampPage] = useState<CampPage>();
  const [partnerTab, setPartnerTab] = useState<TabId>();
  const [cityPage, setCityPage] = useState<TownPage>();
  const [courier, setCourier] = useState<RunStatus>();
  const [choosingTraveller, setChoosingTraveller] = useState(false);
  const traveller = travellerById(game.travellerId);
  const stamps = game.ridgeStamps ?? 0;
  const hikeTarget = RIDGE_HIKE[stamps];
  const fieldRoster = useMemo(() => readRoster(game.roster), [game.roster]);
  const rosterPetCount = fieldRoster.instances.length;
  const { trail, daycare: { egg } } = fieldRoster;
  const trailLeft = trail ? trailLength(trail.speciesId) - trail.steps : Infinity;
  const eggLeft = egg ? egg.requiredSteps - egg.progress : Infinity;
  const [pedometer] = useState(() => new FieldPedometer());
  const untilMilestone = useRef(Infinity);
  untilMilestone.current = Math.min(trailLeft || Infinity, eggLeft || Infinity);
  const saveFieldSteps = useCallback(() => {
    if (pedometer.steps) recordFieldSteps(pedometer.takeSteps());
  }, [pedometer]);
  const otherInputLock = useRef(false);
  const otherOverlayOpen = useRef(false);
  const [captureId, setCaptureId] = useState<string | null>(null);
  const [endingDismissed, setEndingDismissed] = useState(false);
  const [wildEncounter, setWildEncounter] = useState<WildHabitat | null>(null);
  // T02 · 野外遭遇闭环。命名刻意避开旧栖地系统已占用的状态名（R13 强制约束，详见文件头注释）。
  const roamingSource = useRef<RoamingSpot | null>(null);
  const [wildMeet, setWildMeet] = useState<WildEncounter | null>(null);
  // T08 · 世界战斗（遭遇 → 战斗 → 捕捉闭环）：战斗状态 + 出战队伍实例 +
  // 胜利削弱标记（残血 1 点喂给 WildEncounterPanel 的 currentHp → 捕捉加成，不改 petCapture）。
  const [worldBattle, setWorldBattle] = useState<WorldBattleState | null>(null);
  const [battlePets, setBattlePets] = useState<readonly PetInstance[]>([]);
  const [battleWeaken, setBattleWeaken] = useState<{ hp: number; maxHp: number } | null>(null);
  const worldBattleRef = useRef<WorldBattleState | null>(null);
  worldBattleRef.current = worldBattle;
  const worldBeatTimer = useRef<number | null>(null);
  // 新遭遇（含关闭）时清空上一场的削弱标记与战斗残留。
  useEffect(() => { setBattleWeaken(null); }, [wildMeet]);
  useEffect(() => () => {
    if (worldBeatTimer.current) window.clearTimeout(worldBeatTimer.current);
  }, []);
  // 任务16 · 训练师挑战：独立 HUD 按钮挂载 TrainerPanel（列表 → 回合战斗 → 奖励落盘）。
  // beat 定时器与 worldBeatTimer 分离，关闭/卸载时各自清理。
  const [trainerPanel, setTrainerPanel] = useState(false);
  const trainerBeatTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (trainerBeatTimer.current) window.clearTimeout(trainerBeatTimer.current);
  }, []);
  const [regionPick, setRegionPick] = useState(false);
  const [practicing,setPracticing] = useState(false);
  const respondToVisit = useCallback((progress:number,angle:number,note:number,lane:number,rain:number,feedback:number)=>{
    if (wildEncounter) worldRef.current?.fieldSites.respond(wildEncounter.id,progress,angle,note,lane,rain,feedback);
  },[wildEncounter]);
  const wildControls = useRef<WildCaptureControls>(null);
  const recruitmentNotice = useRef<number | null>(null);
  const [activeHall,setActiveHall]=useState<HallStop|null>(null);
  const [nearbyInteraction, setNearbyInteraction] = useState<NearbyInteraction | null>(null);
  const [speaking, setSpeaking] = useState<Citizen | null>(null);
  useEffect(() => {
    if (!speaking) return;
    if (nearbyInteraction?.target !== speaking) { setSpeaking(null); return; }
    const timer = window.setTimeout(() => setSpeaking(null), 7000);
    return () => window.clearTimeout(timer);
  }, [nearbyInteraction, speaking]);
  const nearbyInteractionRef = useRef<NearbyInteraction | null>(null);
  nearbyInteractionRef.current = nearbyInteraction;
  useEffect(()=>{
    if (activeHall && (nearbyInteraction?.kind!=='hall'||nearbyInteraction.target!==activeHall)) setActiveHall(null);
  },[activeHall,nearbyInteraction]);
  const travelToggle = useRef<MenuHandle>(null);
  const questHintStep = useRef<number | null>(null);
  const [trackedField, setTrackedField] = useState<TrackedPlace | null>(null);
  const trackedFieldRef = useRef<TrackedPlace | null>(null);
  trackedFieldRef.current = trackedField;
  const [trialActive, setTrialActive] = useState(false);
  const [companionFeedback] = useState(createCompanionAbilityFeedback);
  const [stationChoice, setStationChoice] = useState<{ stationId: string; index: number; step?: number; paused?: boolean } | null>(null);
  const [stationCheck, setStationCheck] = useState<{ stationId: string; answer?: number } | null>(null);
  const [exploredModes, setExploredModes] = useState<{ stationId: string; indices: number[] } | null>(null);
  const [lockedTarget, setLockedTarget] = useState<LockedTargetHud | null>(null);
  const [crossing, setCrossing] = useState<SanctuaryDef | null>(null);
  const transfer = useRef<PortalPreparation | null>(null);
  useLayoutEffect(() => {
    if (!crossing && !logOpen) return;
    const manager = worldRef.current?.manager;
    manager?.setCovered(true);
    return () => manager?.setCovered(false);
  }, [crossing, logOpen]);
  useEffect(() => {
    const world = worldRef.current;
    if (!logOpen || !world || world.lowCapacity || typeof window.requestIdleCallback !== 'function') return;
    // The map covers the renderer. Yield to input and map paint between
    // small assembly steps, cancelling immediately on close or unmount.
    let job: number;
    const prepare = (idle: IdleDeadline) => {
      if (worldRef.current !== world) return;
      if (idle.timeRemaining() < 4 || world.settlements.prepareChartStep(world.gate2Unlocked)) {
        job = window.requestIdleCallback(prepare);
      }
    };
    job = window.requestIdleCallback(prepare);
    return () => window.cancelIdleCallback(job);
  }, [logOpen]);
  const cancelCrossing = useCallback(() => {
    const job = transfer.current;
    if (!job) return;
    transfer.current = null;
    const world = worldRef.current;
    if (world?.preparedRoom === job) {
      world.preparedRoom = null;
      world.lastExit = job.def.id;
      job.cancel();
    }
    setCrossing(null);
    containerRef.current?.focus({ preventScroll: true });
  }, []);
  const [sanctuaryHud, setSanctuaryHud] = useState<SanctuaryStageHud | null>(null);
  const [sparkComms, setSparkComms] = useState<SparkCommsMessage | null>(null);
  const commsTimerRef = useRef<number | null>(null);
  const seenCommsRef = useRef<Set<string>>(new Set());
  const prevStageRef = useRef<CompanionStage | null>(null);

  const triggerSparkComms = useCallback((msg: SparkCommsMessage | null, allowRepeat = false) => {
    if (!msg) return;
    if (!allowRepeat && seenCommsRef.current.has(msg.key)) return;
    seenCommsRef.current.add(msg.key);
    setSparkComms(msg);
    if (commsTimerRef.current) window.clearTimeout(commsTimerRef.current);
    commsTimerRef.current = window.setTimeout(() => {
      setSparkComms((curr) => (curr?.key === msg.key ? null : curr));
    }, 5600);
  }, []);
  const triggerSparkCommsRef = useRef(triggerSparkComms);
  triggerSparkCommsRef.current = triggerSparkComms;

  useEffect(() => () => {
    if (commsTimerRef.current) window.clearTimeout(commsTimerRef.current);
  }, []);

  phaseRef.current = machine.phase;
  selectedIdRef.current = machine.islandId;
  const fieldPanelOpen = Boolean(cityPage || choosingTraveller || campOpen || partnerCenter || regionPick || wildMeet || worldBattle || trainerPanel);
  otherOverlayOpen.current = Boolean(crossing || duel || activeNpc || activeKnowledge || trainingId || breakingEnemy || lessonStation || forgeOpen || logOpen || wildEncounter || fieldPanelOpen);
  fieldNpcRef.current = activeNpc?.id ?? null;

  const selectedIsland = machine.islandId ? islandById(machine.islandId) : null;
  const stationKnowledge = selectedIsland ? knowledgeByStation(selectedIsland.chapterId) : undefined;
  const localModel = selectedIsland ? stationModel(selectedIsland.chapterId) : undefined;
  const localChoice = stationChoice?.stationId === selectedIsland?.id
    ? stationChoice?.index ?? 0
    : localModel?.initial ?? 0;
  const localCheck = stationCheck?.stationId === selectedIsland?.id ? stationCheck : null;
  const localCheckPassed = localCheck?.answer === selectedIsland?.challenge.correct && localCheck?.answer !== undefined;
  const stationBody = useRef<HTMLDivElement>(null);
  const checking = Boolean(localCheck);
  useEffect(() => {
    const body = stationBody.current;
    if (!body) return;
    body.scrollTop = 0;
    if (checking) {
      const question = body.querySelector('fieldset');
      if (question) body.scrollTop = question.getBoundingClientRect().top - body.getBoundingClientRect().top - 5;
    }
  }, [selectedIsland?.id, checking]);
  const currentQuest = activeMainQuest(game);
  // The room may lend an ability from the player's team. This selection
  // belongs to the passage, not to the saved outdoor party or its order.
  const [roomPartner, setRoomPartner] = useState<string | null>(null);
  const travelingId = roomPartner ?? game.activeCompanion;
  const activeCompanion = useMemo(() => fieldCompanion(travelingId, game.evolutionStages), [travelingId, game.evolutionStages]);
  const trainingPet = companionById(trainingId);
  const trainingCost = trainingPet && !competition ? companionTrainCost(game.companions[trainingPet.id], trainingPet.id) : 0;
  const captureOptions = MODEL_COMPANIONS.filter((pet) => game.defeatedEnemies[pet.source] && !game.capturedCompanions[pet.id]);
  const capturePet = captureOptions.find((pet) => pet.id === captureId);
  const engagedEnemy = Boolean(lockedTarget?.engaged && worldRef.current?.lockedEnemyId === lockedTarget.id);
  const engagedBoss = engagedEnemy && Boolean(lockedTarget?.isBoss);
  const captureVisible = Boolean(capturePet && !logOpen && !engagedEnemy && !selectedIsland
    && !activeNpc && !activeKnowledge && !breakingEnemy && !forgeOpen && !lessonStation);
  const showCampaignEnding = !currentQuest && !endingDismissed && !trackedField && !wildEncounter
    && !captureVisible && !logOpen && !selectedIsland && !activeNpc && !activeKnowledge && !breakingEnemy && !forgeOpen && !engagedEnemy;
  otherOverlayOpen.current ||= captureVisible;
  modalOpenRef.current = otherOverlayOpen.current || rosterOpen.current;
  otherInputLock.current = Boolean(crossing || duel || logOpen || forgeOpen || wildEncounter || captureVisible || activeKnowledge || trainingId || fieldPanelOpen);
  const roster = useMemo(() => MODEL_COMPANIONS.flatMap((base) => {
    const pet = fieldCompanion(base.id, game.evolutionStages)!;
    const rank = game.companions[pet.id];
    if (!rank) return [];
    const trained = game.companionTraining[pet.id]?.summary;
    const power = companionPower(pet, rank, trained, Object.keys(game.knowledge).length, game.evolutionStages?.[pet.id]);
    const ability = COMPANION_ABILITY_LABELS[pet.ability];
    const effect = pet.ability === 'assist' ? `${power.damage} 护势伤害`
      : pet.ability === 'flight' ? `满体力约 ${Math.round(glideSeconds(power.flightDistance))} 秒` : `持续 ${power.guardMs / 1000} 秒`;
    return [{ ...pet, rank, fighter:prepareFighter(game,pet.id), rankCap: COMPANION_MAX_RANK, nextCost: companionTrainCost(rank, pet.id),
      trainingLabel: trained ? trainingAppearance(trained.quality, trained.quality === 'underfit' && trained.recommendation === 'evaluation').label : undefined,
      abilityLabel: `${ability} · ${effect}`,
      nextUnlock: rank >= COMPANION_MAX_RANK ? null : pet.ability === 'assist' ? '提高伤害并缩短冷却'
        : pet.ability === 'flight' ? '延长飞行时间，缩短冷却' : '延长护罩并缩短冷却' }];
  }), [game.companions, game.companionTraining, game.knowledge, game.maxShield, game.cannonDamage, game.level,
    // prepareFighter 现在会读 petPark（亲密度）/ petStatus（生活状态）→ 依赖必须跟上，
    // 否则摸一次伙伴后 roster 里的 fighter.power 会显示陈旧值。仅低频用户操作触发重算。
    game.petPark, game.petStatus, game.evolutionStages]);
  const learningFlow = useMemo(
    () => computeLearningFlow(game.completed, {
      sanctuaries: game.sanctuaries,
      discovered: game.discovered,
      defeatedEnemies: game.defeatedEnemies,
      knowledge: game.knowledge,
      legacyLearningPath: game.legacyLearningPath,
    }),
    [game.completed, game.sanctuaries, game.discovered, game.defeatedEnemies, game.knowledge, game.legacyLearningPath],
  );
  const questArea = questSector(currentQuest?.target);
  const sector = WORLD_SECTORS.find((entry) => entry.id === sectorId) ?? WORLD_SECTORS[0];
  const forwardGateIndex = WORLD_SECTORS.findIndex((region) => region.id === questArea) >= sector.stage ? sector.stage - 1 : -1;
  const forwardGate = GATE_PLACES[forwardGateIndex];
  const gateData = ADVENTURE_GATES[forwardGateIndex];
  const gateOpen = forwardGateIndex === 0 ? learningFlow.gate1Unlocked : learningFlow.gate2Unlocked;
  const gateProgress = gateData
    ? WORLD_ISLANDS.filter((item) => item.sectorId === gateData.from && game.completed[item.chapterId]).length : 0;
  const gateLessonId = forwardGate && gateData && !gateOpen && gateProgress < gateData.required
    ? GATE_LESSON_ORDER[forwardGate.gateIndex].find((id) => !game.completed[id]) : undefined;
  const gateLesson = gateLessonId ? islandByChapterId(gateLessonId) : undefined;
  const missingGateSanctuary = forwardGateIndex === 0 && !learningFlow.gate1SanctuaryCleared ? 'dawn-cavern'
    : forwardGateIndex === 1 && !learningFlow.gate2SanctuaryCleared ? 'waterfall-grotto' : undefined;
  const gateSanctuary = !gateOpen && !gateLesson && missingGateSanctuary
    ? SANCTUARY_PLACES.find((place) => place.sanctuaryId === missingGateSanctuary) : undefined;
  const navigationQuest = gateLesson ? { type: 'station' as const, id: gateLesson.id, label: gateLesson.stationName }
    : currentQuest?.target;
  const questTargetRef = useRef(navigationQuest);
  questTargetRef.current = navigationQuest;
  const mainWaypointRef = useRef<GatePlace | SanctuaryPlace | undefined>(undefined);
  mainWaypointRef.current = gateSanctuary ?? (gateOpen ? forwardGate : undefined);
  const nextFlowStation = selectedIsland ? nextStationInFlow(selectedIsland.chapterId) : null;
  const exploredCount = useMemo(() => {
    if (!selectedIsland || !localModel) return 0;
    if (exploredModes?.stationId === selectedIsland.id) return exploredModes.indices.length;
    return 1;
  }, [selectedIsland, localModel, exploredModes]);

  const recordExploredMode = useCallback((stationId: string, index: number, initialIndex = 0) => {
    setExploredModes((prev) => {
      const base = prev?.stationId === stationId ? prev.indices : [initialIndex];
      if (base.includes(index)) {
        return prev?.stationId === stationId ? prev : { stationId, indices: base };
      }
      return { stationId, indices: [...base, index] };
    });
  }, []);
  const recordExploredModeRef = useRef(recordExploredMode);
  recordExploredModeRef.current = recordExploredMode;

  /* ------------------------------------------------------------- actions */

  // The menu, a portal dialog and the roster can close/open in one event.
  // Releasing one owner must not restart WebGL under another panel.
  const panelPauses = useRef(new Set<'menu' | 'dialog' | 'roster' | 'replay'>());
  const pausePanel = useCallback((panel: 'menu' | 'dialog' | 'roster' | 'replay', open: boolean) => {
    const pauses = panelPauses.current;
    if (open) pauses.add(panel);
    else pauses.delete(panel);
    worldRef.current?.manager.setPaused(pauses.size > 0);
  }, []);
  const pauseForMenu = useCallback((open: boolean) => pausePanel('menu', open), [pausePanel]);

  const setRosterOpen = useCallback((open: boolean) => {
    const world = worldRef.current;
    if (!world || !rosterRef.current || open === rosterOpen.current) return;
    if (open) travelToggle.current?.close(true);
    // The roster lives in a portal on document.body. Its background must
    // ignore virtual keyboards and multi-touch until the dialog is dismissed.
    containerRef.current?.parentElement?.toggleAttribute('inert', open);
    rosterOpen.current = open;
    modalOpenRef.current = open || otherOverlayOpen.current;
    pausePanel('roster', open);
    if (open || otherInputLock.current) world.cruise.lockInput({pauseFlight: true});
    else if (!world.exhibit) world.cruise.unlockInput();
    rosterRef.current.setOpen(open);
  }, [pausePanel]);
  const closeRoster = useCallback(() => setRosterOpen(false), [setRosterOpen]);

  // Retain the last 3D frame while any DOM-only panel owns the controls, including
  // the transition from the partner center to camp or from a trail into combat.
  useLayoutEffect(() => {
    if (!ready) return;
    if (fieldPanelOpen) {
      travelToggle.current?.close(true);
      pedometer.interrupt();
      saveFieldSteps();
    }
    pausePanel('dialog', fieldPanelOpen || forgeOpen);
  }, [ready, fieldPanelOpen, forgeOpen, pausePanel, pedometer, saveFieldSteps]);
  // React portals sit outside the world. Remove its duplicate keyboard and
  // touch targets from the focus order while a dialog is on top.
  useLayoutEffect(() => {
    const world = containerRef.current?.parentElement;
    if (!world || !fieldPanelOpen || worldBattle) return;
    world.inert = true;
    return () => { world.inert = rosterOpen.current; };
  }, [fieldPanelOpen, worldBattle]);
  const openCamp = useCallback(() => {
    setCampPage(undefined);
    setPartnerCenter(false);
    setCampOpen(true);
  }, []);
  useLayoutEffect(() => {
    const world = worldRef.current;
    if (world && world.adventurer.setTraveller(traveller.id)) {
      patchPainterlyAir(world.adventurer.group, true);
      world.manager.renderer.shadowMap.needsUpdate = true;
    }
  }, [traveller, ready]);
  const openPartnerCenter = useCallback(() => {
    setPartnerTab(undefined);
    setPartnerCenter(true);
  }, []);
  const closePartnerCenter = useCallback(() => {
    setPartnerCenter(false);
    refreshGameState();
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  // 任务16 · 训练师挑战开关：沿用伙伴中心的暂停/输入锁模式；
  // 解锁由 otherInputLock 的 layout effect 统一收口（trainerPanel 在其依赖中）。
  const openTrainerPanel = useCallback(() => {
    setTrainerPanel(true);
  }, []);
  const closeTrainerPanel = useCallback(() => {
    if (trainerBeatTimer.current) { window.clearTimeout(trainerBeatTimer.current); trainerBeatTimer.current = null; }
    setTrainerPanel(false);
    refreshGameState();
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const leaveField = useCallback(() => {
    const world = worldRef.current;
    const wasInTrial = Boolean(world?.trial.id);
    const wasHiking = trackedFieldRef.current && 'hike' in trackedFieldRef.current;
    if (world) {
      endHabitatView(world);
      if (world.trial.id) {
        world.cruise.cancelCompanionFlight();
        if (world.trial.id === 'ward-crossing') world.companionGuardUntil = 0;
      }
      world.trial.reset();
    }
    setWildEncounter(null);
    setTrialActive(false);
    trackedFieldRef.current = null;
    setTrackedField(null);
    if (wasInTrial || wasHiking) world?.saveCheckpoint();
  }, []);

  const resetEncounter = useCallback((world: WorldRefs) => {
    if (world.townTrail.run) {
      world.townTrail.cancel();
      setCourier(undefined);
    }
    if (duelView.current) {
      duelView.current.dispose();
      duelView.current = null;
      setDuel(null);
    }
    if (world.cruise.riding) {
      world.cruise.setRiding(false);
      setRiding(false);
    }
    leaveField();
    const unit = world.lockedEnemyId ? world.enemies.get(world.lockedEnemyId) : undefined;
    if (unit?.state === 'broken') unit.recoverFromBreak();
    else unit?.resetAttack();
    world.lockedEnemyId = null;
    world.fieldFusion = undefined;
    world.companionGuardUntil = 0;
    setLockedTarget(null);
    setNearbyInteraction(null);
    setRegionalObservation(world, false);
    detachExhibit(world);
    fieldExhibitRef.current = null;
    lessonOpenerRef.current = null;
    setActiveNpc(null);
    setBreakingEnemy(null);
    setLessonStation(null);
    setForgeOpen(false);
    setRosterOpen(false);
    setCaptureId(null);
    setLogOpen(false);
  }, [leaveField, setRosterOpen]);

  const equipFromRoster = useCallback((id: string) => {
    const world = worldRef.current;
    if (world && travelingId !== id) {
      if (world.cruise.companionFlying) {
        toast('落地后再换伙伴。', 'warning');
        return;
      }
      world.fieldFusion = undefined;
      world.companionGuardUntil = 0;
      if (world.trial.id) leaveField();
    }
    setRoomPartner(null);
    equipCompanion(id);
  }, [leaveField, travelingId]);

  const trackField = useCallback((place: TrackedPlace) => {
    const world = worldRef.current;
    if (!world) return;
    if (world.lockedEnemyId || world.trial.id) {
      toast(world.trial.id ? '先退出试炼，再切换追踪。' : '先脱离战斗，再切换追踪。', 'warning');
      return;
    }
    if (phaseRef.current === 'approaching') {
      setRegionalObservation(world, false);
      world.cruise.resumeFollow();
      dispatch({ type: 'CANCEL' });
    }
    trackedFieldRef.current = place;
    setTrackedField(place);
    world.saveCheckpoint();
    travelToggle.current?.close();
    setLogOpen(false);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const purifySanctuaryElite = useCallback((world: WorldRefs) => {
    const stage = world.sanctuary;
    const elite = stage?.eliteUnit;
    if (!stage || !elite || elite.state === 'defeated') return;
    world.combat.triggerKnowledgeFinisher(elite.group.position.clone(), false, true);
    elite.shatter();
    world.lockedEnemyId = null;
    setLockedTarget(null);
    world.shieldHp = getGameSnapshot().maxShield;
    world.adventurer.triggerShieldFlash('#34d399', 1.0);
    if (!stage.clearRecorded) {
      stage.clearRecorded = true;
      const elapsedSec = (performance.now() - stage.enteredAtMs) / 1000;
      const res = recordSanctuaryClear(stage.def.id, elapsedSec);
      const petName = res.companionGranted ? companionById(res.companionGranted)?.name : null;
      if (res.firstClear) {
        const extras = [petName ? `专属伙伴「${petName}」` : '', res.relicGranted ? `行装「${res.relicGranted}」` : '']
          .filter(Boolean).join('与');
        toast(`✦ 首通秘境「${stage.def.name}」！+${res.shardsGained} 碎片${extras ? ` · 解锁${extras}` : ''}`, 'success');
      } else {
        toast(`✦ 重访通关「${stage.def.name}」 · +${res.shardsGained} 回响碎片`, 'success');
      }
    }
    setSanctuaryHud(stage.getHudSnapshot());
  }, []);

  const enterSanctuary = useCallback(async (def: SanctuaryDef, forceBypass = false) => {
    const world = worldRef.current;
    if (!world) return;
    const snap = getGameSnapshot();
    if (!forceBypass) {
      const unlock = getSanctuaryUnlockState(def, snap);
      if (!unlock.unlocked) {
        toast(unlock.reason ?? '秘境封印尚未解开。', 'warning');
        return;
      }
    }
    if (transfer.current?.def.id === def.id) return;
    if (world.preparedRoom?.def.id !== def.id) {
      world.preparedRoom?.cancel();
      world.preparedRoom = prepareSanctuary(world, def, motionRef.current, () => audio.cue('drip'));
    }
    const job = world.preparedRoom;
    transfer.current = job;
    setPortalProgress(12);
    setCrossing(def);
    // A prewarmed room can finish before a touch generates its click.
    // Give the visible cancel action one short boarding interval. The
    // preparation runs concurrently and the old checkpoint stays in force.
    const boarding = new Promise<void>(done => {
      requestAnimationFrame(() => window.setTimeout(done, 650));
    });
    // Weight the middle of the passage by submitted scene roots. Reserve
    // the last steps for program readiness and the first composited frame.
    let shown = 12;
    const entering = job.enter(fraction => {
      const progress = 32 + Math.floor(fraction * 44);
      if (transfer.current === job && (progress >= shown + 5 || fraction === 1)) {
        shown = progress;
        setPortalProgress(progress);
      }
    });
    const [stage] = await Promise.all([entering.then(room => {
      if (transfer.current === job && room) setPortalProgress(86);
      return room;
    }), boarding]);
    if (worldRef.current !== world || transfer.current !== job || world.preparedRoom !== job) return;
    transfer.current = null;
    world.preparedRoom = null;
    setCrossing(null);
    if (!stage) {
      world.lastExit = def.id;
      toast('秘境未能开启，请重新靠近入口。', 'warning');
      return;
    }

    // Commit the room and checkpoint together. A cancelled approach
    // retains the previous location, companion, quest and run clock.
    resetEncounter(world);
    if (world.sanctuary) {
      world.manager.scene.remove(world.sanctuary.group);
      world.sanctuary.dispose();
      world.sanctuary = null;
    }
    arrive(world.manager, def.name);
    stage.setReduceMotion(motionRef.current);
    stage.activate();
    world.sanctuary = stage;
    const landing = sanctuaryApproach(def);
    world.sanctuaryReturn = world.cruise.outdoorLanding(landing.x, landing.z, landing.yaw);
    setOutdoorVisibility(world, false);
    world.manager.scene.add(stage.group);
    world.manager.renderer.shadowMap.needsUpdate = true;
    world.manager.scene.background = stage.backgroundColor;
    world.manager.setExpFog(stage.fogColor, stage.fogDensity);
    if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn && !stage.disableBloom;
    world.shieldHp = snap.maxShield;
    world.companionGuardUntil = 0;

    const party=getGameSnapshot();
    const activePet=fieldCompanion(party.activeCompanion,party.evolutionStages);
    const match=activePet?.ability===def.requiredAbility ? undefined :
      MODEL_COMPANIONS.find(pet=>pet.id!==FOUNDATION_ID && fieldAbility(pet,party.evolutionStages)===def.requiredAbility && party.companions[pet.id]);
    setRoomPartner(match?.id ?? null);

    const [sx, , sz] = stage.spawnPoint;
    world.cruise.enterSanctuaryMode(stage.travelConfig, sx, sz, 0);
    world.saveCheckpoint();
    dispatch({ type: 'CANCEL' });
    setSanctuaryHud(stage.getHudSnapshot());
    triggerSparkCommsRef.current(sparkSanctuaryWhisper(def.id), true);
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, audio, cosmosOn, resetEncounter]);

  const exitSanctuary = useCallback(() => {
    const world = worldRef.current;
    if (transfer.current) { cancelCrossing(); return; }
    if (!world?.sanctuary) return;
    const stage = world.sanctuary;
    arrive(world.manager, '晴岚原野');
    const ret = world.sanctuaryReturn ?? sanctuaryApproach(stage.def);
    world.manager.scene.remove(stage.group);
    stage.dispose();
    world.sanctuary = null;
    world.lastExit = stage.def.id;
    world.sanctuaryReturn = null;
    world.lockedEnemyId = null;
    world.fieldFusion = undefined;
    world.companionGuardUntil = 0;
    setLockedTarget(null);
    setRoomPartner(null);
    setSanctuaryHud(null);
    setNearbyInteraction(null);
    world.manager.scene.background = null;
    world.manager.setExpFog(world.currentLook.fogColor, world.currentLook.fogDensity);
    if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn;
    setOutdoorVisibility(world, true);
    world.cruise.exitSanctuaryMode(ret.x, ret.z, ret.yaw);
    world.saveCheckpoint();
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, cancelCrossing, cosmosOn]);

  const retrySanctuary = useCallback((world: WorldRefs) => {
    const stage = world.sanctuary;
    if (!stage) return;
    stage.resetForRetry(true);
    world.lockedEnemyId = null;
    world.fieldFusion = undefined;
    world.companionGuardUntil = 0;
    setLockedTarget(null);
    world.shieldHp = getGameSnapshot().maxShield;
    const [sx, , sz] = stage.spawnPoint;
    world.cruise.enterSanctuaryMode(stage.travelConfig, sx, sz, 0);
    world.cruise.updateSanctuaryExclusions(stage.buildExclusions());
    world.adventurer.triggerShieldFlash('#38e2f0', 1.0);
    setSanctuaryHud(stage.getHudSnapshot());
    toast('护势重聚 · 已回到秘境入口重试', 'warning');
  }, []);

  const visitField = useCallback((place: FieldPlace) => {
    const world = worldRef.current;
    if (!world) return;
    const landing = world.cruise.outdoorApproach(place.x, place.z, FIELD_REACH - 0.5, 0);
    if (!landing) {
      toast('沿着路标靠近起点。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    world.cruise.placeAt(landing.x, landing.z);
    setRiding(false);
    resetEncounter(world);
    arrive(world.manager, place.name);
    world.cruise.facePoint(place.x, place.z);
    dispatch({ type: 'CANCEL' });
    setNearbyInteraction({ kind: 'field', target: place });
    trackedFieldRef.current = place;
    setTrackedField(place);
    world.saveCheckpoint();
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, exitSanctuary, resetEncounter]);

  const visitGate = useCallback((gate: GatePlace) => {
    const world = worldRef.current;
    if (!world) return;
    const landing = world.cruise.outdoorApproach(gate.x, gate.z, 7.5, -Math.PI / 2);
    if (!landing) {
      toast('请沿地面路标靠近渡门。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    world.cruise.placeAt(landing.x, landing.z);
    setRiding(false);
    resetEncounter(world);
    arrive(world.manager, gate.name);
    world.cruise.facePoint(gate.x, gate.z);
    dispatch({ type: 'CANCEL' });
    trackedFieldRef.current = gate;
    setTrackedField(gate);
    world.saveCheckpoint();
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, exitSanctuary, resetEncounter]);

  const visitSanctuary = useCallback((def: SanctuaryDef) => {
    const world = worldRef.current;
    if (!world) return;
    const approach = sanctuaryApproach(def, 3.5);
    const landing = world.cruise.outdoorLanding(approach.x, approach.z, approach.yaw);
    if (!landing || Math.hypot(landing.x - approach.x, landing.z - approach.z) > 1.51) {
      toast('请沿小径前往秘境入口。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    arrive(world.manager, def.name);
    world.cruise.placeAt(landing.x, landing.z, landing.yaw);
    setRiding(false);
    resetEncounter(world);
    world.cruise.facePoint(def.entryX, def.entryZ);
    dispatch({ type: 'CANCEL' });
    const place = SANCTUARY_PLACES.find((p) => p.sanctuaryId === def.id) ?? null;
    trackedFieldRef.current = place;
    setTrackedField(place);
    world.saveCheckpoint();
    setNearbyInteraction({ kind: 'sanctuary', target: def });
    setLogOpen(false);
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, exitSanctuary, resetEncounter]);

  const startField = useCallback((place: FieldPlace) => {
    const world = worldRef.current;
    if (!world) return;
    const snap = getGameSnapshot();
    if ('petId' in place) {
      setPracticing(Boolean(snap.capturedCompanions[place.petId]));
      if (recruitmentNotice.current !== null) {
        useToasts.getState().dismiss(recruitmentNotice.current);
        recruitmentNotice.current = null;
      }
      const soil = sampleContinentHeight(place.x, place.z);
      const flightHabitat = place.ability === 'flight';
      const distance = Math.max(3.9, (flightHabitat ? 3.9 : 2.95) / world.manager.camera.aspect);
      const centerX = place.x + (flightHabitat ? .61 : .51);
      const x = centerX + distance * 0.24, z = place.z + distance;
      const eye = new THREE.Vector3(x, Math.max(soil + 1.35 + distance * 0.22, sampleContinentHeight(x, z) + 1), z);
      const focus = new THREE.Vector3(centerX, soil + 1.28, place.z);
      world.observingHabitat = true;
      world.adventurer.setVisible(false);
      world.cruise.flyTo(eye, focus, motionRef.current ? 0 : 0.38, false);
      setWildEncounter(place);
      world.fieldSites.setCaptureProgress(place.id, 0);
      return;
    }
    const equipped = fieldCompanion(snap.activeCompanion, snap.evolutionStages);
    const partner = equipped?.ability === place.ability && equipped.id !== FOUNDATION_ID ? equipped
      : MODEL_COMPANIONS.find((pet) => pet.id !== FOUNDATION_ID && fieldAbility(pet,snap.evolutionStages) === place.ability && snap.companions[pet.id]);
    if (!partner) {
      const habitat = WILD_HABITATS.find((item) => item.sectorId === place.sectorId);
      if (habitat) trackField(habitat);
      return;
    }
    if (equipped?.id !== partner.id) {
      world.companionGuardUntil = 0;
      equipCompanion(partner.id);
    }
    arrive(world.manager, place.name);
    world.cruise.placeAt(place.x, place.z, Math.atan2(place.x - place.endX, place.z - place.endZ));
    if (!world.trial.start(place, world.cruise.getPlayerPosition())) return;
    if (recruitmentNotice.current !== null) {
      useToasts.getState().dismiss(recruitmentNotice.current);
      recruitmentNotice.current = null;
    }
    companionFeedback.update(world.lastShownCooldown, world.trial.stage);
    setTrialActive(true);
    trackedFieldRef.current = place;
    setTrackedField(place);
    world.saveCheckpoint();
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, companionFeedback, trackField]);

  const closeWildEncounter = useCallback(() => {
    setWildEncounter(null);
    if (worldRef.current) endHabitatView(worldRef.current);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  // ── T02 · 野外遭遇动作 ──────────────────────────────────
  // 确定性遭遇：seed = FNV(regionId|dayKey|roster.encounterSeq)，rollEncounter 只在
  // 按钮回调里调用（渲染循环零分配）；seq 成功 roll 后 +1 落盘，保证同日种子不重复。
  const exploreRegion = useCallback((regionId: string, animal?:RoamingSpot) => {
    const world = worldRef.current;
    if (!world || world.sanctuary || world.lockedEnemyId || world.trial.id) {
      toast('回到安全地面再探索野外。', 'warning');
      return;
    }
    const seed = encounterSeed(regionId, todayKey(), fieldRoster.encounterSeq);
    const region = regionById(regionId);
    const level = getGameSnapshot().level;
    if (region && level < region.requiredLevel) {
      toast(`这只伙伴需要旅行者达到 Lv.${region.requiredLevel} 才能接近。当前 Lv.${level}`, 'warning');
      return;
    }
    const encounter = rollEncounter(regionId, seed, { playerLevel:level, trackedSpecies:animal?.speciesId });
    if (!encounter || (animal && animal.speciesId !== encounter.speciesId)) {
      toast('这片区域现在没有野生伙伴出没。', 'warning');
      return;
    }
    roamingSource.current = animal ?? null;
    bumpEncounterSeq(); // roster.encounterSeq += 1，落盘
    recordWildSighting(encounter.speciesId,!!animal); // 图鉴「已遇到」点亮
    setRegionPick(false);
    setWildMeet(encounter);
  }, [fieldRoster.encounterSeq]);

  const meetTrail = () => {
    const world = worldRef.current;
    if (!world || world.sanctuary || world.lockedEnemyId || world.trial.id || world.cruise.companionFlying) {
      toast('请在野外安全地面上接近目标。', 'warning');
      return;
    }
    const meet = meetTrackedPet();
    if (!meet) return toast('线索尚未集齐。', 'warning');
    setCampOpen(false);
    setWildMeet(meet);
  };

  const closeWildMeet = useCallback(() => {
    roamingSource.current = null;
    setWildMeet(null);
    refreshGameState();
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  // ── T08 · 世界战斗动作（遭遇 → 战斗 → 捕捉闭环） ────────────────────────
  // 出战队伍：roster.party 优先，缺省按仓库顺序取前 ROSTER_PARTY_MAX 只；
  // 技能配置经 getPetSkills 取 loadout / book / upgrades（prepareRosterFighter 的输入；
  // T23 技能养成线：upgrades 让槽位技能在战斗中取升级后版本）。
  const applyBattleFusion = useCallback((form?:FusionForm) => {
    const world = worldRef.current;
    if (!world || (!form && !world.battleFusion)) return;
    if (form) {
      world.fieldFusion = undefined;
      world.companionGuardUntil = 0;
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    }
    world.battleFusion = form;
    // The panel freezes the ordinary simulation. Repaint only on a real
    // transition so an entire turn need not run a second render loop.
    const fusion = syncFusion(world);
    const { adventurer, cruise, foundation, manager } = world;
    companionFeedback.updateFusion(world.fieldFusion?.ability);
    adventurer.updateGround(0, cruise.getVisualPlayerPosition(new THREE.Vector3()), cruise.playerYaw + Math.PI,
      cruise.telemetry, cruise.companionFlying || cruise.jumping, false, false, cruise.immersion);
    foundation.update(0, !fusion && world.foundationEquipped, false, false, 0, true, cruise, cruise.immersion);
    manager.renderer.shadowMap.needsUpdate = true;
    manager.refreshPausedFrame();
  }, [companionFeedback]);

  const changeBattleFusion = useCallback((pet:PetInstance | null) => {
    const species = pet && expandedSpeciesById(pet.speciesId);
    applyBattleFusion(species ? { id:species.id, accent:species.accent, ability:inferRole(species.stats) } : undefined);
  }, [applyBattleFusion]);

  const changeLeagueFusion = useCallback((id:string | null) => {
    applyBattleFusion(fieldCompanion(id,getGameSnapshot().evolutionStages));
  }, [applyBattleFusion]);

  const startWorldBattle = useCallback(() => {
    if (!wildMeet) return;
    const pets = fieldParty(fieldRoster);
    if (!pets.length) {
      toast('仓库里还没有扩展伙伴，先收服一只再来应战。', 'warning');
      return;
    }
    const team = pets.map(pet => {
      const slot = getPetSkills(pet.uid, fieldRoster);
      return prepareRosterFighter(pet, slot.loadout, slot.book, slot.upgrades);
    });
    setBattlePets(pets);
    setWorldBattle(beginWorldBattle(team, spawnWildFoe(wildMeet)));
    setBattleWeaken(null);
    audio.cue('ability');
  }, [wildMeet, audio, fieldRoster]);

  // 战斗收尾：胜利时落盘结算实例（经验/等级/努力值）并打残野怪（捕捉加成）；
  // 撤离/败北只关面板，遭遇保留。reward 由 WorldBattlePanel 的 applyWorldRewards 产出。
  const finishWorldBattle = useCallback((reward?: WorldRewardResult) => {
    if (worldBeatTimer.current) { window.clearTimeout(worldBeatTimer.current); worldBeatTimer.current = null; }
    const foeMax = worldBattleRef.current?.foe.max;
    setWorldBattle(null);
    setBattlePets([]);
    if (!reward) return;
    updateRosterPet(reward.pet);
    const name = expandedSpeciesById(reward.pet.speciesId)?.name ?? '伙伴';
    toast(`${name} 获得 ${reward.expGained} 经验${reward.levelsGained > 0 ? `，升级到 Lv.${reward.pet.level}` : ''} · 野怪被打残，收服把握提升`, 'success');
    if (foeMax) setBattleWeaken({ hp: 1, maxHp: foeMax });
  }, []);

  const approachIsland = useCallback(
    (def: WorldIslandDef, preserveFeet = false) => {
      const world = worldRef.current;
      if (!world) return;
      const node = world.islands.get(def.id);
      if (!node) return;
      const landing = preserveFeet ? null : stationLanding(world, def);
      if (!preserveFeet && !landing) {
        toast('遗迹附近没有安全落点。', 'warning');
        return;
      }
      if (world.sanctuary) exitSanctuary();
      resetEncounter(world);
      setStationChoice(null);
      setStationCheck(null);
      setExploredModes(null);
      const view = world.stationViews.get(def.id)!;
      dispatch({ type: 'APPROACH', islandId: def.id });
      if (!preserveFeet) arrive(world.manager, def.stationName);
      world.cruise.flyTo(view.position, view.lookAt, reduceMotion ? 0 : 0.65, !preserveFeet, landing ?? undefined);
      if (landing) world.saveCheckpoint();
      if (reduceMotion) dispatch({ type: 'ARRIVED' });
      recordDiscovery(def.chapterId);
      emitWorldEvent({ type: 'chapter-enter', chapterId: def.chapterId });
    },
    [arrive, exitSanctuary, reduceMotion, resetEncounter],
  );

  const approachNpc = useCallback(
    (def: WorldNpcDef) => {
      const world = worldRef.current;
      if (!world) return;
      const node = world.npcs.get(def.id);
      if (!node) return;
      if (!world.cruise.placeNear(node.group.position.x, node.group.position.z, 8)) {
        toast('请沿山路靠近居民。', 'warning');
        return;
      }
      resetEncounter(world);
      world.cruise.resumeFollow();
      dispatch({ type: 'CANCEL' });
      arrive(world.manager, def.name);
      setActiveNpc(def);
    },
    [arrive, resetEncounter],
  );

  const challenge = useCallback((world:WorldRefs, unit:EnemyUnit, approach=activeFieldFusion(world)?.ability) => {
    if (duelView.current || world.cruise.companionFlying || world.trial.id) return;
    if (unit.state === 'broken') {
      if (world.sanctuary) purifySanctuaryElite(world);
      else setBreakingEnemy(unit.def);
      return;
    }
    if (world.cruise.riding) {
      world.cruise.setRiding(false);
      setRiding(false);
    }
    const snap = getGameSnapshot();
    world.fieldFusion = undefined;
    world.companionGuardUntil = 0;
    syncFusion(world);
    companionFeedback.updateFusion();
    const initial = beginBattle(snap, unit.def, Boolean(world.sanctuary?.mechanismReady), approach);
    unit.startChallenge();
    world.lockedEnemyId = unit.def.id;
    world.cruise.lockInput();
    duelView.current = new DuelView(world.manager.camera, world.manager.scene, world.adventurer.group,
      unit, snap, world.combat, initial,
      (from,to,radius)=>world.cruise.clearBattleView(from,to,radius) &&
        (!!world.sanctuary || !world.groves.canopyInView(from,to,radius)));
    setDuel(initial);
    audio.cue('ability');
  }, [audio, companionFeedback, purifySanctuaryElite]);

  const finishDuel = useCallback((won:boolean) => {
    const world=worldRef.current;
    const view=duelView.current;
    if (!world || !view) return;
    const unit=view.enemy;
    view.dispose();
    duelView.current=null;
    setDuel(null);
    setLockedTarget(null);
    if(won) {
      unit.showDuelHealth(0);
      if (world.sanctuary?.eliteUnit===unit) purifySanctuaryElite(world);
      else setBreakingEnemy(unit.def);
    } else {
      unit.resetAttack();
      unit.hp=unit.maxHp;
      world.lockedEnemyId=null;
      // 败北补漏：recordBattleLoss() 此前全仓零调用，导致野外连胜（winStreak）败北后不清零。
      // 胜利侧不在此处上报 —— 真正的结算在 EnemyFieldLesson.onVictory → handleCombatVictory，
      // 在这里上报会与「打赢后从知识收束教学撤退」的路径重复计数。
      recordBattleLoss();
      containerRef.current?.focus({preventScroll:true});
    }
  },[purifySanctuaryElite]);

  const engageEnemy = useCallback(
    (def: WorldEnemyDef) => {
      const world = worldRef.current;
      if (!world) return;
      const unit = world.enemies.get(def.id);
      if (!unit) return;
      const { x, z } = unit.group.position;
      if (!world.cruise.placeNear(x, z, unit.strikeReach + getGameSnapshot().upgrades.radar * 0.65)) {
        toast('附近没有落脚点，请沿陆地靠近。', 'warning');
        return;
      }
      const approach=activeFieldFusion(world)?.ability;
      resetEncounter(world);
      arrive(world.manager, def.name);
      world.cruise.facePoint(x, z, def.isBoss);
      dispatch({ type: 'CANCEL' });
      if (def.isBoss) triggerSparkCommsRef.current(sparkBossIntel(def.id), true);
      challenge(world, unit, approach);
    },
    [arrive, resetEncounter,challenge],
  );

  const sendPet = useCallback(() => {
    const world = worldRef.current;
    if (!world || phaseRef.current === 'cockpit' || modalOpenRef.current || world.cruise.companionFlying || world.trial.id) return;
    const feet=world.cruise.getPlayerPosition();
    const reach=getGameSnapshot().upgrades.radar*.65;
    let nearest:EnemyUnit|undefined;
    let best=Infinity;
    const pool=world.sanctuary ? (world.sanctuary.eliteUnit ? [world.sanctuary.eliteUnit] : []) : world.enemies.values();
    for (const unit of pool) {
      if (unit.state==='defeated') continue;
      const point=unit.group.position;
      const distance=Math.hypot(point.x-feet.x,point.z-feet.z);
      if(distance>unit.strikeReach+reach+2 || distance>=best) continue;
      nearest=unit;
      best=distance;
    }
    if (!nearest) {
      toast('靠近异象后，与伙伴合体迎战。', 'warning');
      return;
    }
    world.cruise.facePoint(nearest.group.position.x,nearest.group.position.z,nearest.def.isBoss);
    challenge(world,nearest);
  }, [challenge]);

  const approachIslandRef = useRef(approachIsland);
  approachIslandRef.current = approachIsland;
  const approachNpcRef = useRef(approachNpc);
  approachNpcRef.current = approachNpc;
  const engageEnemyRef = useRef(engageEnemy);
  engageEnemyRef.current = engageEnemy;
  const sendPetRef = useRef(sendPet);
  sendPetRef.current = sendPet;
  const enterSanctuaryRef = useRef(enterSanctuary);
  enterSanctuaryRef.current = enterSanctuary;
  const exitSanctuaryRef = useRef(exitSanctuary);
  exitSanctuaryRef.current = exitSanctuary;
  const switchSector = useCallback((world: WorldRefs, sectorId: string) => {
    if (world.sectorId === sectorId) return;
    world.sectorId = sectorId;
    world.targetLook = climate.look(world.currentLook.theme, moodOfSector(sectorId));
    setSectorId(sectorId);
    triggerSparkCommsRef.current(sparkSectorBeat(sectorId));
  }, []);

  const applyWorldWeather = useCallback((reference:WeatherPreset|null, immediate=false)=>{
    climate.reference=reference;
    const nextWeather=climate.weather;
    setWeather(nextWeather);
    setDistrict(climate.current.name);
    const world = worldRef.current;
    if (!world) return;
    world.weather = nextWeather;
    world.weatherSystem.setWeather(nextWeather, immediate);
    const nextLook = climate.look(world.currentLook.theme, moodOfSector(world.sectorId));
    world.targetLook = nextLook;
    if (immediate) {
      world.currentLook = cloneLook(nextLook);
      world.sky.applyLook(nextLook);
      world.terrain.applyLook(nextLook);
      world.groves.applyLook(nextLook);
      world.grandLandmarks.setWeatherGlow(windowLight(nextLook));
      world.cascades.applyLook(nextLook);
      world.gorgeWater.applyLook(nextLook);
      world.roads.applyLook(nextLook);
      world.lights.applyLook(nextLook);
      world.manager.renderer.shadowMap.needsUpdate = true;
      world.motes.applyLook(nextLook);
      world.starfield.applyLook(nextLook);
      world.weatherSystem.applyLook(nextLook);
      world.manager.setExpFog(nextLook.fogColor, nextLook.fogDensity);
      world.postProcessor?.setSun(nextLook.sunDir, nextLook.cloudLayers, nextLook.moonlight);
    }
  }, [climate]);
  const changeClock=(time:TimeOfDay)=>{
    climate.time=time;
    climate.reference=null;
    const p=worldRef.current?.cruise.getPlayerPosition();
    if(p)climate.move(p.x,p.z);
    setTimeOfDay(time);
    writeSaveRecord('weather',time==='night'?'night':'clear');
    applyWorldWeather(null);
    travelToggle.current?.close();
    containerRef.current?.focus({preventScroll:true});
  };
  const applyWorldWeatherRef = useRef(applyWorldWeather);
  applyWorldWeatherRef.current = applyWorldWeather;

  const travelToCamp = useCallback((sec: WorldSectorDef) => {
    const world = worldRef.current;
    const camp = ADVENTURE_CAMPS[sec.id];
    if (!world || !camp) return;
    if (sec.stage > 1 && !world.gate1Unlocked) {
      toast('先完成萤晶洞窟和铃风渡门条件，再前往银叶营地。', 'warning');
      return;
    }
    if (sec.stage > 2 && !world.gate2Unlocked) {
      toast('先完成银叶秘境和渡门条件，再前往星落营地。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    resetEncounter(world);
    dispatch({ type: 'CANCEL' });
    arrive(world.manager, sec.name);
    placeAtCamp(world.cruise, camp);
    setRiding(false);
    switchSector(world, sec.id);
    world.saveCheckpoint();
    containerRef.current?.focus({ preventScroll: true });
  }, [arrive, exitSanctuary, resetEncounter, switchSector]);

  const syncMasteryVisuals = useCallback((completed: Record<string, boolean>, talkedNpcs: Record<string, boolean>) => {
    const world = worldRef.current;
    if (!world) return;
    const snap = getGameSnapshot();
    const sancKey = SANCTUARIES.map((s) => `${Number(Boolean(snap.sanctuaries[s.id]?.cleared))}${Number(getSanctuaryUnlockState(s, snap).unlocked)}`).join('');
    const visualProgress = WORLD_ISLANDS.map(({ chapterId }) => Number(Boolean(completed[chapterId]))).join('')
      + WORLD_NPCS.map(({ id }) => Number(Boolean(talkedNpcs[id]))).join('')
      + sancKey + Object.keys(snap.knowledge).join(',');
    if (world.visualProgress === visualProgress) return;
    world.visualProgress = visualProgress;
    const flow = computeLearningFlow(completed, {
      sanctuaries: snap.sanctuaries,
      discovered: snap.discovered,
      defeatedEnemies: snap.defeatedEnemies,
      knowledge: snap.knowledge,
      legacyLearningPath: snap.legacyLearningPath,
    });
    const unlockMap = Object.fromEntries(
      SANCTUARIES.map((s) => [s.id, getSanctuaryUnlockState(s, snap).unlocked]),
    ) as Record<SanctuaryId, boolean>;
    world.sanctuaryPortals.syncState(unlockMap, snap.sanctuaries);
    world.roads.setProgress(completed, flow.nextStation?.chapterId);
    world.gates.setUnlocked(flow.gate1Unlocked, flow.gate2Unlocked);
    world.adventurer.setCompanionStage(flow.companion.stage);
    world.companionStage = flow.companion.stage;
    world.gate1Unlocked = flow.gate1Unlocked;
    world.gate2Unlocked = flow.gate2Unlocked;
    let lit = 0;
    WORLD_ISLANDS.forEach((def) => {
      const done = Boolean(completed[def.chapterId]);
      if (done) lit += 1;
      world.islands.get(def.id)?.setCompleted(done);
    });
    world.starfield.setProgress(lit, WORLD_ISLANDS.length);
    for (const npc of world.npcs.values()) {
      npc.setTalked(Boolean(talkedNpcs[npc.def.id]));
    }
  }, []);

  /* ------------------------------------------------------- scene lifecycle */

  useEffect(() => startWorld(function* () {
    if (!webgl || !containerRef.current) return;
    const container = containerRef.current;
    let disposed = false;
    let pendingRoom: number | undefined;
    let lowCapacity = hasLowRenderingCapacity();
    // Touch laptops with a precise primary pointer keep desktop pacing.
    // On phones, release idle GPU time even with eight CPU cores.
    const paceIdle = lowCapacity || handheldSurface() || window.matchMedia('(pointer: coarse)').matches;
    let softwareRendering = false;
    const firstSector = WORLD_SECTORS[0];
    const initialWeather: WeatherPreset = climate.weather;
    const initialLook = climate.look(theme,moodOfSector(firstSector.id));
    const snap = getGameSnapshot();

    let manager: Scene3DManager;
    try {
      // Reuse this canvas so a capability check never creates a second context.
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2', {
        alpha: false, depth: false, antialias: false, powerPreference: 'high-performance',
      });
      if (!context || !(context.getExtension('EXT_color_buffer_float')
          || context.getExtension('EXT_color_buffer_half_float'))) {
        softwareOnly.current = false;
        setWebgl(false);
        return;
      }
      const rendererInfo = context.getExtension('WEBGL_debug_renderer_info');
      const rendererName = String(context.getParameter(rendererInfo?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER));
      softwareRendering = /SwiftShader|llvmpipe|Software Rasterizer/i.test(rendererName);
      if (softwareRendering && !tryThree.current) {
        softwareOnly.current = true;
        setWebgl(false);
        return;
      }
      manager = new Scene3DManager({
        container, canvas,
        onDisplayInterrupted: state => {
          worldRef.current?.cruise.releaseControls();
          setDisplay(state);
        },
        // The canvas receives only the full-screen display transform.
        // Keep sample coverage on the HDR scene target, not the copy.
        antialias: false,
        adaptiveWorld: true,
        idleRenderIntervalMs: paceIdle ? 31 : 0,
        maxBufferPixels: MAX_NATIVE_WORLD_PIXELS,
      });
    } catch (error) {
      if (error instanceof DOMException || (error instanceof Error && /creating WebGL context/i.test(error.message))) {
        softwareOnly.current = false;
        setWebgl(false);
        return;
      }
      throw error;
    }
    // r170 caches this limit. The first anisotropic river texture used to
    // synchronously query it behind the initial world draw commands.
    manager.renderer.capabilities.getMaxAnisotropy();
    lowCapacity ||= softwareRendering;
    // Distant hero landmarks still mark the skyline. Keep full station models near the player.
    const stationRenderRange = 340;
    const worldElement = container.parentElement;
    // The world is graded once, after the full scene has been blended in linear light.
    manager.renderer.toneMapping = THREE.NoToneMapping;
    const missionControl = (event: Event) => event.target instanceof Element && event.target.closest('.world__mission-switch,.route-fold,#world-travel-actions,.field-bearing,.field-party,#travel-log,.rpg-dialog');
    let activeTouches = 0;
    let lastActiveWorldAt = performance.now();
    const lastCameraMatrix = new THREE.Matrix4();
    const wakeRendering = (event: Event) => {
      lastActiveWorldAt = performance.now();
      if (missionControl(event)) manager.prioritizeOverlay();
      else manager.prioritizeRendering();
    };
    const onPointerPress = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') activeTouches++;
      wakeRendering(event);
    };
    const wakeForAction = (event: Event) => {
      if (event instanceof PointerEvent && event.pointerType !== 'mouse') {
        activeTouches = Math.max(0, activeTouches - 1);
      }
      lastActiveWorldAt = performance.now();
      if (missionControl(event)) manager.prioritizeOverlay();
      else manager.prioritizeRendering(true);
    };
    const clearTouchHold = () => {
      activeTouches = 0;
    };
    const wakeWhileDragging = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && !event.buttons) return;
      lastActiveWorldAt = performance.now();
      if (event.pointerType === 'touch' && event.target === manager.renderer.domElement) manager.steerCamera();
      else wakeRendering(event);
    };
    manager.renderer.shadowMap.autoUpdate = false;
    manager.renderer.shadowMap.needsUpdate = true;
    manager.setExpFog(initialLook.fogColor, initialLook.fogDensity);
    manager.controls.enabled = false;
    manager.camera.layers.enable(1);
    const phoneView = matchMedia('(pointer: coarse) and (orientation: landscape) and (max-height: 700px)');
    // Keep 16:9 framing. Split additional width between peripheral vision and subject size.
    const fitPhone = () => {
      const aspect = container.clientWidth / Math.max(1, container.clientHeight);
      const widen = phoneView.matches ? Math.max(1, aspect / (16 / 9)) : 1;
      const halfHeight = Math.tan(49 * Math.PI / 360) / Math.pow(widen, 0.35);
      manager.camera.fov = Math.max(44, Math.atan(halfHeight) * 360 / Math.PI);
      manager.camera.updateProjectionMatrix();
    };
    fitPhone();
    const framing = new ResizeObserver(fitPhone);
    framing.observe(container);
    manager.camera.near = 0.5;
    manager.camera.far = 1500;
    manager.camera.updateProjectionMatrix();

    const exclusions = WORLD_ISLANDS.map((def) => ({
      x: def.position[0],
      z: def.position[2],
      radius: stationExclusionRadius(def),
      coping: {
        y: sampleContinentHeight(def.position[0], def.position[2]) + 1.65,
        radius: def.kind === 'terrain' ? def.size * .74 : 13.35,
      },
    }));

    const sky = new SciFiSkyDome(initialLook, reduceMotion);

    const compact = handheldSurface();
    const lights = new SciFiLightingRig(initialLook, Math.min(manager.renderer.capabilities.maxTextureSize, compact ? 2048 : 4096));
    if (compact) prepareHandheldShadow(lights.sun);
    const bridgeLight = GrandWorldLandmarks.bridgeLamp(compact);
    const weatherSystem = new WeatherSystem(initialLook, reduceMotion, compact, false);
    weatherSystem.applyLook(initialLook);
    const postProcessor = createPainterlyOutput(manager.renderer, manager.scene, manager.camera, initialLook.sunDir, sky.mesh);
    postProcessor.setSun(initialLook.sunDir, initialLook.cloudLayers,initialLook.moonlight);
    manager.setPostProcessor(postProcessor);
    // Link independent batches as their materials become available. The
    // final pass still prepares the complete scene, including hidden objects.
    const overlapCompilation = !softwareRendering && manager.renderer.extensions.has('KHR_parallel_shader_compile');
    // Three keys custom programs by light counts as well. Keep the
    // outdoor lights (including weather) consistent across HDR batches.
    const outdoorLights: THREE.Light[] = [];
    const linkOutdoor = (...roots: THREE.Object3D[]) => {
      if (!overlapCompilation) return;
      for (const root of roots) patchPainterlyAir(root, true);
      postProcessor.prepareRoots([...outdoorLights, ...roots]);
    };
    const terrain = new MacroContinentTerrain(initialLook, reduceMotion, compact);
    bindTerrainHorizon(manager.camera, terrain.group);
    postProcessor.setOutdoorPass((renderer, scene, camera) =>
      terrain.reflection.renderWorld(renderer, scene, camera, manager.canReuseWaterFrame));
    const visualHeightAt = renderedGround(terrain.group);
    const meadow = preparePainterlyGrass(painterlyAir(), terrain.group, visualHeightAt);
    // Start the longest terrain program while constructing the harbour.
    // Include the actual bridge light now so the HDR program key still
    // matches when the lamp is parented to the finished landmarks.
    const opening: THREE.Object3D[] = [lights.group, terrain.group, sky.mesh, weatherSystem.group];
    if (bridgeLight) opening.push(bridgeLight);
    linkOutdoor(...opening);
    if (overlapCompilation) for (const root of opening) root.traverseVisible(object => {
      if (object instanceof THREE.Light) outdoorLights.push(object);
    });
    // No partial scene can draw or satisfy onNextFrameSubmitted.
    manager.setPaused(true);
    onProgress(58);
    const releaseTerrain = () => {
      disposed = true;
      meadow.cancel();
      framing.disconnect();
      bridgeLight?.dispose();
      terrain.dispose();
      sky.dispose();
      weatherSystem.dispose();
      manager.dispose();
    };
    yield releaseTerrain;
    const grandLandmarks = new GrandWorldLandmarks(reduceMotion, compact, bridgeLight);
    const hallSignals = new HallSignals(grandLandmarks.group,
      sampleContinentHeight(SUMMIT.x,SUMMIT.z)+1.49*SUMMIT.scale-SUMMIT.drop);
    hallSignals.sync(snap.hallSeals);
    grandLandmarks.setWeatherGlow(windowLight(initialLook));
    // The bridge light is now included by the group itself.
    if (overlapCompilation) {
      patchPainterlyAir(grandLandmarks.group, true);
      postProcessor.prepareRoots([lights.group, weatherSystem.group, grandLandmarks.group]);
    }
    // Let the field worker deliver its buffer and the loading page paint.
    // Keep the partially assembled landscape out of the render loop.
    if (meadow.pending()) {
      onProgress(69);
      yield () => {
        grandLandmarks.dispose();
        releaseTerrain();
      };
    }
    if (paceIdle) {
      worldElement?.addEventListener('pointerdown', onPointerPress, true);
      worldElement?.addEventListener('pointerup', wakeForAction, true);
      worldElement?.addEventListener('pointercancel', clearTouchHold, true);
      worldElement?.addEventListener('pointermove', wakeWhileDragging, true);
      window.addEventListener('blur', clearTouchHold);
      window.addEventListener('keydown', wakeForAction, true);
    }
    const escarpment = createSunlitEscarpment();
    const city = new WindCity();
    let onSkyWalk = false;
    let lastTown: string | undefined;
    city.setSignals(snap.windSignals);
    const expedition = new ExpeditionVistas(EXPEDITION_PLACES, visualHeightAt);
    const gorgeRock = new GorgeRockRims(visualHeightAt, compact);
    const outdoorObstacles = [...expedition.obstacles, ...gorgeRock.obstacles];
    // 画家口径的草：围着相机重复铺设的实例草，替换原来的稀疏卡片草
    const riparian = new RiparianDetails(terrain.group);
    const cascades = new RiverCascades(reduceMotion, terrain.group);
    cascades.applyLook(initialLook);
    const gorgeWater = new GorgeWater(visualHeightAt, reduceMotion, compact, terrain.riverbed);
    gorgeWater.applyLook(initialLook);
    const ridgeWaterfalls = new RidgeWaterfalls(reduceMotion);
    const dragon = new CelestialNeuralDragon(reduceMotion);
    const roads = new GoldenKnowledgeRoads(reduceMotion);
    roads.applyLook(initialLook);
    const gates = new SectorWarpGates(reduceMotion);
    const frustum = new FrustumScheduler();
    const arenas = new BossCombatArenas(reduceMotion);
    // 1. All 21 Bespoke Hard-Surface Sci-Fi Stations
    const islands = new Map<string, LandmarkNode | LossIslandNode>();
    for (const def of WORLD_ISLANDS) {
      const node =
        def.kind === 'terrain' && def.terrain
          ? new LossIslandNode({ def, theme, reduceMotion })
          : createLandmark({ def, reduceMotion });
      node.applyTheme(theme);
      node.setCompleted(Boolean(snap.completed[def.chapterId]));
      islands.set(def.id, node);
    }

    linkOutdoor(escarpment.mesh, expedition.group, city.group, riparian.group, cascades.group,
      gorgeWater.group, gorgeRock.group, ridgeWaterfalls.group, dragon.group, roads.group,
      gates.group, arenas.group, ...Array.from(islands.values(), node => node.group));
    const barriers = [...arenas.paving,...gorgeRock.outcrops];
    const stationViews = new Map(WORLD_ISLANDS.map(def => [def.id,
      stationApproachView(def, islands.get(def.id)!.approachView(), barriers)]));
    const groves = new PineAndCrystalGroves(compact, [...stationViews.values()], visualHeightAt, SANCTUARIES, crowdsLodge);
    groves.applyLook(initialLook);
    if (overlapCompilation && lights.sun.castShadow && manager.renderer.shadowMap.enabled) {
      postProcessor.prepareShadows(outdoorLights, groves.crownDepth);
    }
    const heroLandmarks = new MacroHeroLandmarks();
    const commons = new AdventureCommons(visualHeightAt, compact);
    const settlements = new Settlements(compact, postProcessor.stageVertices);
    const frontier = new FrontierLandmarks(visualHeightAt, compact);
    const farRanges = new FarRanges(visualHeightAt, compact);
    const roamingPets = new RoamingPets(visualHeightAt, compact);
    const townTrail = new TownTrail(visualHeightAt);
    const motes = new CosmicDustMotes(initialLook, reduceMotion);

    const adventurer = new PlayerAdventurer(reduceMotion, snap.travellerId);
    // Include the hidden armour and both transparent wave passes in the
    // same air treatment and HDR program warm-up as the moving rig.
    adventurer.prepareFusion();
    const modelCompanion = new ModelCompanion();
    const foundation = new FoundationCompanion(false);
    const astrolabe = new TrainingAstrolabe(false);
    manager.scene.add(astrolabe.group);
    foundation.sync(snap.knowledge);
    const fieldSites = new CompanionFieldSites();
    const habitatTrails = new HabitatTrails();
    const trial = new FieldTrialRun();
    fieldSites.setRun(trial);
    adventurer.group.add(modelCompanion.group, foundation.group);
    adventurer.applyTheme(theme);
    const combat = new CombatEngine();
    const regionalRig = new RegionalLessonRig(reduceMotion, (chapter, model, slate) =>
      presentLesson(worldRef.current!, chapter, model, slate, motionRef.current));

    const starfield = new DataStarfield();
    starfield.applyLook(initialLook);
    starfield.setReduceMotion(reduceMotion);
    const aurora = new BackpropAurora();
    const storm = new NanStorm(reduceMotion);
    const sanctuaryPortals = new SanctuaryPortals(reduceMotion, compact);
    linkOutdoor(groves.group, heroLandmarks.group, frontier.group, commons.group, adventurer.group, astrolabe.group,
      sanctuaryPortals.group, fieldSites.group, habitatTrails.group, starfield.points, aurora.mesh, storm.group);
    let skinProgramOwner: THREE.Material | undefined;
    if (overlapCompilation) {
      // Pre-warm the skinned painterly figure program during loading so meeting
      // the first wild roaming pet never stalls a walk frame for shader linking.
      const skinGeo = new THREE.BufferGeometry();
      skinGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
      skinGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      skinGeo.setAttribute('color', new THREE.Uint8BufferAttribute([255, 255, 255, 255, 255, 255, 255, 255, 255], 3, true));
      skinGeo.setAttribute('uv', new THREE.Float32BufferAttribute([-6, 0, -6, 0, -6, 0], 2));
      skinGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
      skinGeo.setAttribute('skinWeight', new THREE.Uint8BufferAttribute([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0], 4, true));
      const skinMat = figurePaint('#fff', 'story', { vertexColors: true });
      const rootBone = new THREE.Bone();
      const skinProbe = new THREE.SkinnedMesh(skinGeo, skinMat);
      skinProbe.add(rootBone);
      const skinSkel = new THREE.Skeleton([rootBone]);
      skinProbe.bind(skinSkel);
      try {
        linkOutdoor(skinProbe);
        // The material owns the program reference. Disposing it while
        // parallel linking is in flight can invalidate the driver's query
        // and force a second compilation on the first pet encounter.
        skinProgramOwner = skinMat;
      } finally {
        skinGeo.dispose();
        skinSkel.dispose();
        if (!skinProgramOwner) skinMat.dispose();
      }
    }

    // Resolve the matrices of the fixed outdoor geometry once.
    for (const staticObj of [
      terrain.group,
      escarpment.mesh,
      expedition.group,
      riparian.group,
      cascades.group,
      gorgeWater.group,
      gorgeRock.group,
      ridgeWaterfalls.group,
      arenas.group,
      groves.group,
      heroLandmarks.group,
      frontier.group,
      commons.group,
      roads.group,
      habitatTrails.group,
    ]) {
      freezeStaticSubtree(staticObj);
    }

    const outdoorGroups: THREE.Object3D[] = [
      city.group,
      lights.group,
      sky.mesh,
      terrain.group,
      escarpment.mesh,
      expedition.group,
      riparian.group,
      cascades.group,
      gorgeWater.group,
      gorgeRock.group,
      ridgeWaterfalls.group,
      dragon.group,
      roads.group,
      gates.group,
      arenas.group,
      groves.group,
      heroLandmarks.group,
      grandLandmarks.group,
      settlements.group,
      frontier.group,
      farRanges.group,
      roamingPets.group,
      townTrail.group,
      commons.group,
      fieldSites.group,
      habitatTrails.group,
      motes.points,
      starfield.points,
      aurora.mesh,
      storm.group,
      weatherSystem.group,
      sanctuaryPortals.group,
    ];

    manager.scene.add(
      ...outdoorGroups,
      adventurer.group,
      combat.group,
    );


    if (handheldSurface()) {
      // The scene stays at the origin. Updating its identity matrix would
      // force every frozen descendant to multiply again on every pass.
      manager.scene.matrixAutoUpdate = false;
      const shared = [...Array.from(islands.values(), node => node.group), sanctuaryPortals.group, gates.group];
      shareStationBuffers(shared);
      // All of these containers stay anchored. Three propagates a forced
      // world-matrix rebuild through every descendant of an auto-updating
      // parent, including the hidden gates and the frozen plinths.
      for (const root of shared) {
        root.updateMatrix();
        root.matrixAutoUpdate = false;
      }
    }
    const pickTargets: THREE.Object3D[] = [];

    for (const node of islands.values()) {
      pickTargets.push(node.group);
      manager.scene.add(node.group);
    }

    // 2. All 6 Articulated 3D Cyber-Mentor NPCs
    const npcs = new Map<string, NpcNode>();
    for (const def of WORLD_NPCS) {
      const node = new NpcNode(def, reduceMotion, compact);
      node.setTalked(Boolean(snap.talkedNpcs[def.id]));
      npcs.set(def.id, node);
      pickTargets.push(node.group);
      manager.scene.add(node.group);
    }

    // 3. All 12 Patrolling Monsters + 3 Colossal Sector Bosses
    const enemies = new Map<string, EnemyUnit>();
    WORLD_ENEMIES.forEach((def, idx) => {
      const unit = new EnemyUnit(def, reduceMotion, idx);
      if (snap.defeatedEnemies[def.id]) unit.shatter();
      enemies.set(def.id, unit);
      pickTargets.push(unit.group);
      manager.scene.add(unit.group);
    });

    const cruise = new GroundTravelController({
      camera: manager.camera,
      domElement: manager.renderer.domElement,
      reduceMotion,
      portalFloor: (x, z, h) => sanctuaryPortals.floor.standingHeight(x, z, h),
      visibleGround: (x,z) => commons.lane.heightAt(x,z,arenas.standingHeight(x,z,visualHeightAt(x,z))),
      groveTop: (x,z,pad) => groves.obstacleTop(x,z,pad),
      trunkLimit: (eye,boom) => groves.trunkLimit(eye,boom),
      rockSurface: (x,z) => gorgeRock.surface.heightAt(x,z),
    });
    const portrait = matchMedia(phonePortrait);
    // Adopt the phone framing once. Browser chrome and the orientation
    // prompt must not reset a pinch or an intentional camera angle.
    let framedPhone = false;
    const fitPlayer = () => {
      if (framedPhone || !phoneView.matches) return;
      framedPhone = true;
      cruise.usePhoneCamera();
    };
    phoneView.addEventListener('change', fitPlayer);
    fitPlayer();
    const rotateScreen = () => {
      if (portrait.matches) cruise.releaseControls();
      manager.setOrientationPaused(portrait.matches);
    };
    portrait.addEventListener('change', rotateScreen);
    rotateScreen();
    useToasts.setState({ recording: true });
    const neighbors = WORLD_NPCS.map(({ position }) => ({ x: position[0], z: position[2], radius: 0.62 }));
    cruise.setExclusions([...exclusions, ...commons.obstacles, ...frontier.obstacles, ...farRanges.obstacles,
      ...citizenObstacles, ...neighbors, ...outdoorObstacles,
      ...sanctuaryPortals.obstacles, ...arenas.obstacles, ...gates.obstacles]);
    cruise.setSpeedMultiplier(snap.speedMultiplier);

    const camp = ADVENTURE_CAMPS[firstSector.id];
    const saved = readExplorationCheckpoint();
    const overlook = HARBOR_MEADOW;
    // Only migrate an untouched legacy starting pose. A changed heading,
    // tracked route, trial or deliberate return to camp is a real checkpoint.
    const legacyStart = saved && !saved.visitedWorld && !saved.trackId && !saved.retryTrial &&
      saved.x === camp.x + 1.65 && saved.z === camp.z + camp.arrivalOffsetZ && saved.yaw === 0 &&
      !snap.completedCount && !snap.discoveredCount && !snap.talkedNpcCount && !snap.defeatedCount;
    const landing = !saved || legacyStart ? overlook : saved;
    if (cruise.restoreGroundPosition(landing.x, landing.z, landing.yaw)) {
      if (landing.x === overlook.x && landing.z === overlook.z && Math.abs(landing.yaw-overlook.yaw) < 1e-6) {
        cruise.frameHallEntrance(overlook.tilt, overlook.zoom, true);
      }
    } else if (saved && !legacyStart) {
      const savedSector = nearestSector(saved.x, saved.z).id;
      const safe = cruise.recoverCheckpoint(saved.x, saved.z, saved.yaw,
        (x,z) => nearestSector(x,z).id === savedSector,
        (from,to) => groves.canopyInView(from,to,.3));
      if (!safe) {
        placeAtCamp(cruise, ADVENTURE_CAMPS[savedSector]);
      }
    } else placeAtCamp(cruise, camp);
    const resumeTrack = saved
      ? resumeHike(saved.trackId, snap.ridgeStamps)
        ?? [...FIELD_PLACES, ...GATE_PLACES, ...EXPEDITION_PLACES, ...FRONTIER_SITES, overlook, ...SETTLEMENTS, ...HALL_STOPS, ...CITY_VISITS, CITY_WARP, ...SANCTUARY_PLACES].find(({ id }) => id === saved.trackId) ?? null
      : null;
    const checkpointPosition = new THREE.Vector3();
    const writeCheckpoint = createExplorationCheckpointWriter();
    const saveCheckpoint = () => {
      saveFieldSteps();
      // A local arena coordinate has no meaning in the outdoor save schema.
      if (cruise.inSanctuary) {
        const landing = worldRef.current?.sanctuaryReturn;
        if (landing) writeCheckpoint({ ...landing, trackId: trackedFieldRef.current?.id });
        return;
      }
      const activeTrial = trial.id ? FIELD_TRIALS.find(({ id }) => id === trial.id) : undefined;
      if (activeTrial) {
        writeCheckpoint({
          x: activeTrial.x, z: activeTrial.z,
          yaw: Math.atan2(activeTrial.x - activeTrial.endX, activeTrial.z - activeTrial.endZ),
          trackId: activeTrial.id, retryTrial: true,
        });
      } else if (!cruise.companionFlying) {
        cruise.getCheckpointPosition(checkpointPosition);
        writeCheckpoint({
          x: checkpointPosition.x, z: checkpointPosition.z, yaw: cruise.groundYaw,
          trackId: trackedFieldRef.current?.id,
        });
      }
    };
    const onPageHidden = () => { if (document.hidden) saveCheckpoint(); };
    const checkpointTimer = window.setInterval(saveCheckpoint, 2500);
    window.addEventListener('pagehide', saveCheckpoint);
    document.addEventListener('visibilitychange', onPageHidden);

    const initFlow = computeLearningFlow(snap.completed, {
      sanctuaries: snap.sanctuaries,
      discovered: snap.discovered,
      defeatedEnemies: snap.defeatedEnemies,
      knowledge: snap.knowledge,
      legacyLearningPath: snap.legacyLearningPath,
    });
    sanctuaryPortals.syncState(
      Object.fromEntries(SANCTUARIES.map((s) => [s.id, getSanctuaryUnlockState(s, snap).unlocked])) as Record<SanctuaryId, boolean>,
      snap.sanctuaries,
    );

    worldRef.current = {
      manager,
      cruise,
      adventurer,
      modelCompanion,
      foundation,
      astrolabe,
      foundationEquipped: snap.activeCompanion === FOUNDATION_ID,
      fieldSites,
      hallSignals,
      city,
      habitatTrails,
      observingHabitat: false,
      trial,
      saveCheckpoint,
      companionReadyAt: 0,
      lastShownCooldown: 0,
      trialNoticeUntil: 0,
      companionGuardUntil: 0,
      combat,
      terrain,
      cascades,
      gorgeWater,
      ridgeWaterfalls,
      dragon,
      roads,
      gates,
      frustum,
      arenas,
      stationViews,
      groves,
      heroLandmarks,
      grandLandmarks,
      escarpment,
      sky,
      commons,
      settlements,
      frontier,
      farRanges,
      roamingPets,
      townTrail,
      lights,
      motes,
      starfield,
      aurora,
      storm,
      weatherSystem,
      weather: initialWeather,
      sanctuaryPortals,
      outdoorGroups,
      savedOutdoorVisibility: new Map<THREE.Object3D, boolean>(),
      sanctuary: null,
      preparedRoom: null,
      lastExit: null,
      sanctuaryReturn: null,
      lowCapacity,
      postProcessor,
      visualProgress: '',
      islands,
      npcs,
      enemies,
      pickTargets,
      exhibit: null,
      exhibitAspect: 0,
      exhibitWidth: 0,
      regionalRig,
      inspectingRegion: false,
      sheltered: true,
      currentLook: cloneLook(initialLook),
      targetLook: cloneLook(initialLook),
      sectorId: firstSector.id,
      hoveredId: null,
      lockedEnemyId: null,

      shieldHp: snap.maxShield,
      lastHitTime: 0,
      companionStage: initFlow.companion.stage,
      gate1Unlocked: initFlow.gate1Unlocked,
      gate2Unlocked: initFlow.gate2Unlocked,
    };
    cruise.getPlayerPosition(checkpointPosition);
    switchSector(worldRef.current, nearestSector(checkpointPosition.x, checkpointPosition.z).id);
    if(climate.move(checkpointPosition.x,checkpointPosition.z))applyWorldWeatherRef.current(null,true);
    if (saved) {
      trackedFieldRef.current = resumeTrack;
      setTrackedField(resumeTrack);
      if (saved.retryTrial && resumeTrack) toast('已回到试炼起点，互动后重试。');
    }

    roads.setProgress(snap.completed, initFlow.nextStation?.chapterId);
    gates.setUnlocked(initFlow.gate1Unlocked, initFlow.gate2Unlocked);
    adventurer.setCompanionStage(initFlow.companion.stage);
    starfield.setProgress(snap.completedCount, WORLD_ISLANDS.length);

    // 3D Direct Raycast Picking (Stations + NPCs + Monsters/Bosses!)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPt: { id: number; x: number; y: number; dragged: boolean } | null = null;
    let lastHoverTime = 0;

    type PickHit =
      | { kind: 'station' | 'npc' | 'enemy'; id: string }
      | { kind: 'part'; id: string; index: number }
      | null;

    const pickCenter = new THREE.Vector3();
    const pickToCenter = new THREE.Vector3();

    const aimPointer = (clientX: number, clientY: number) => {
      const rect = manager.renderer.domElement.getBoundingClientRect();
      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      const room = worldRef.current?.lessonRoom;
      raycaster.setFromCamera(pointerNdc, room?.stage ? room.camera : manager.camera);
    };
    const pick3D = (clientX: number, clientY: number): PickHit => {
      const world = worldRef.current;
      if (!world || phaseRef.current === 'cockpit' || modalOpenRef.current) return null;
      aimPointer(clientX, clientY);
      const stationId = selectedIdRef.current;
      if (world.lessonRoom && !world.lessonRoom.stage) return null;
      const part = world.regionalRig.pick(raycaster);
      if (stationId && part !== undefined) return { kind: 'part', id: stationId, index: part };
      if (world.lessonRoom) return null;

      // Fast O(1) analytic bounding-sphere ray picking (0.01ms vs ~60ms recursive 150k-tri raycast!)
      const ray = raycaster.ray;
      let bestHit: PickHit = null;
      let bestDistSq = Infinity;
      const testSphere = (kind: 'station' | 'npc' | 'enemy', id: string, cx: number, cy: number, cz: number, radius: number) => {
        pickCenter.set(cx, cy, cz);
        pickToCenter.subVectors(pickCenter, ray.origin);
        const along = pickToCenter.dot(ray.direction);
        if (along < 0) return;
        const distSq = pickToCenter.lengthSq();
        if (distSq >= bestDistSq) return;
        const perpSq = distSq - along * along;
        if (perpSq <= radius * radius) {
          bestDistSq = distSq;
          bestHit = { kind, id };
        }
      };

      if (!world.inspectingRegion) {
        for (const unit of world.enemies.values()) {
          if (unit.state === 'defeated') continue;
          const p = unit.group.position;
          const r = unit.def.isBoss ? 10.5 : 4.6;
          testSphere('enemy', unit.def.id, p.x, p.y + (unit.def.isBoss ? 5.2 : 2.2), p.z, r);
        }
      }
      for (const npc of world.npcs.values()) {
        const p = npc.group.position;
        testSphere('npc', npc.def.id, p.x, p.y + 1.6, p.z, 2.0);
      }
      for (const def of WORLD_ISLANDS) {
        const node = world.islands.get(def.id);
        if (!node) continue;
        const p = node.group.position;
        testSphere('station', def.id, p.x, p.y + 5.2, p.z, Math.max(def.size * 0.62, 13.5));
      }
      return bestHit;
    };

    const dom = manager.renderer.domElement;
    // Block pull-to-refresh and edge-swipe browser reloads across all fixed HUD
    // and scenery surfaces while preserving native scrolling inside modal sheets.
    const canScrollTouch = (node: Element) => {
      if (node.closest('input, textarea, select')) return true;
      for (let el: Element | null = node; el && el !== worldElement; el = el.parentElement) {
        const style = window.getComputedStyle(el);
        const oy = style.overflowY;
        const ox = style.overflowX;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return true;
        if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1) return true;
      }
      return false;
    };
    const ownWorldGesture = (event: TouchEvent) => {
      const source = event.target;
      if (!event.cancelable || !(source instanceof Element)) return;
      if (source === dom || source === container || source.closest('.adventure-controls__stick-zone') || !canScrollTouch(source)) {
        event.preventDefault();
      }
    };
    worldElement?.addEventListener('touchmove', ownWorldGesture, { capture: true, passive: false });
    const onPointerDown = (e: PointerEvent) => {
      // The first fingertip may remain still while the other one moves.
      // A pinch must never also select a character underneath that finger.
      if (e.pointerType === 'touch' && !e.isPrimary) downPt = null;
      if (e.isPrimary && e.button === 0) downPt = { id: e.pointerId, x: e.clientX, y: e.clientY, dragged: false };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (downPt?.id === e.pointerId) {
        if (Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) > 6) downPt.dragged = true;
        if (downPt.dragged) {
          dom.style.cursor = 'grabbing';
          return;
        }
      }
      if (e.pointerType === 'touch') return;
      const world = worldRef.current;
      if (!world || phaseRef.current === 'cockpit' || modalOpenRef.current) return;
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      const hit = pick3D(e.clientX, e.clientY);
      const hitId = hit?.kind === 'part' ? null : hit?.id ?? null;
      if (hitId !== world.hoveredId) {
        if (world.hoveredId) pinElsRef.current.get(world.hoveredId)?.classList.remove('is-hovered');
        world.hoveredId = hitId;
        if (hitId) pinElsRef.current.get(hitId)?.classList.add('is-hovered');
      }
      dom.style.cursor = hit?.kind === 'enemy' ? 'crosshair' : hit ? 'pointer' : 'grab';
    };
    const onPointerUp = (e: PointerEvent) => {
      if (downPt?.id !== e.pointerId || e.button !== 0) return;
      const press = downPt;
      downPt = null;
      const world = worldRef.current;
      if (!world || press.dragged || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6 || phaseRef.current === 'cockpit') return;
      if (world.observingHabitat && wildControls.current) {
        aimPointer(e.clientX, e.clientY);
        const part = world.fieldSites.pickCaptureProp(raycaster);
        if (part !== undefined) wildControls.current.touchProp(part);
        return;
      }
      if (modalOpenRef.current || world.trial.id) return;
      const touch = e.pointerType === 'touch';
      if (touch && world.cruise.companionFlying) return;
      const hit = pick3D(e.clientX, e.clientY);
      if (!hit) {

        return;
      }
      const feet = touch ? world.cruise.getPlayerPosition() : null;
      const withinReach = (x: number, z: number, reach: number) =>
        !feet || Math.hypot(feet.x - x, feet.z - z) <= reach;
      if (hit.kind === 'part') {
        world.regionalRig.setMode(hit.index, true);
        setStationChoice({ stationId: hit.id, index: hit.index });
        const def = islandById(hit.id);
        const mdl = def ? stationModel(def.chapterId) : undefined;
        recordExploredModeRef.current(hit.id, hit.index, mdl?.initial ?? 0);
      } else if (hit.kind === 'station') {
        const def = islandById(hit.id);
        if (def && withinReach(def.position[0], def.position[2], stationExclusionRadius(def) + 9)) approachIslandRef.current(def, touch);
      } else if (hit.kind === 'npc') {
        const def = npcById(hit.id);
        if (def && withinReach(def.position[0], def.position[2], 8)) approachNpcRef.current(def);
      } else if (hit.kind === 'enemy') {
        const def = enemyById(hit.id);
        const unit = world.enemies.get(hit.id);
        if (def && unit && withinReach(unit.group.position.x, unit.group.position.z, unit.strikeReach + 6)) {
          if (unit.state === 'broken') {
            setBreakingEnemy(def);
          } else if (world.lockedEnemyId === hit.id) {
            if (!touch) sendPetRef.current();
          } else {
            engageEnemyRef.current(def);
          }
        }
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (downPt?.id === e.pointerId) downPt = null;
    };
    const onPointerLeave = (e: PointerEvent) => {
      onPointerCancel(e);
      const world = worldRef.current;
      if (world?.hoveredId) {
        pinElsRef.current.get(world.hoveredId)?.classList.remove('is-hovered');
        world.hoveredId = null;
      }
    };

    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerCancel);
    dom.addEventListener('pointerleave', onPointerLeave);

    // Zero-GC screen-space pin projection with visibility-state cache to prevent redundant DOM writes
    const proj = new THREE.Vector3();
    const viewportSize = new THREE.Vector2();
    const fieldAnchors = FIELD_PLACES.map((place) => ({
      place, anchor: new THREE.Vector3(place.x, sampleContinentHeight(place.x, place.z) + 2.8, place.z),
    }));
    const hikeAnchors = RIDGE_HIKE.map(place => new THREE.Vector3(place.x, place.y + 2.8, place.z));
    const placedBoxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const pinVisibleCache = new WeakMap<HTMLButtonElement, boolean>();
    const landscapeTouch = window.matchMedia('(orientation: landscape) and (max-height: 540px) and (pointer: coarse)');
    const hud = hudRef.current;
    let hudHeight = hud?.offsetHeight ?? 0;
    const hudObserver = hud ? new ResizeObserver(([entry]) => {
      if (entry) hudHeight = entry.borderBoxSize[0]?.blockSize ?? hud.offsetHeight;
    }) : null;
    if (hud && hudObserver) hudObserver.observe(hud, { box: 'border-box' });
    const hidePin = (el: HTMLButtonElement) => {
      if (pinVisibleCache.get(el) === false) return;
      pinVisibleCache.set(el, false);
      el.hidden = true;
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    };

    const updatePins = (world: WorldRefs) => {
      if (foldedPanels.current) return;
      const pins = pinElsRef.current;
      const hidden = phaseRef.current === 'cockpit' || modalOpenRef.current || Boolean(world.trial.id);
      if (hidden) {
        pins.forEach(hidePin);
        return;
      }
      const { x: w, y: h } = world.manager.renderer.getSize(viewportSize);
      if (w < 100) {
        pins.forEach(hidePin);
        return;
      }

      const camPos = world.manager.camera.position;
      const focusedId = selectedIdRef.current;
      const hoveredId = world.hoveredId;
      const lockedId = world.lockedEnemyId;
      const questId = questTargetRef.current?.id;
      const nearby = nearbyInteractionRef.current;
      const nearbyNpcId = nearby?.kind === 'npc' ? nearby.target.id : undefined;

      type Candidate = {
        id: string;
        el: HTMLButtonElement;
        sx: number;
        sy: number;
        dist: number;
        priority: number;
        halfW: number;
        dockSide?: 'left' | 'right';
      };
      const candidates: Candidate[] = [];

      const consider = (id: string, anchor: THREE.Vector3, maxDist: number, basePriority: number, halfW: number, resident = false) => {
        const el = pins.get(id);
        if (!el) return;
        const isHot = id === focusedId || id === hoveredId || id === lockedId || id === questId || id === nearbyNpcId;
        const dist = camPos.distanceTo(anchor);
        if (!isHot && dist > maxDist) {
          hidePin(el);
          return;
        }
        proj.copy(anchor).project(world.manager.camera);
        if (proj.z < -1 || proj.z > 1) {
          hidePin(el);
          return;
        }
        let sx = (proj.x * 0.5 + 0.5) * w;
        let sy = (-proj.y * 0.5 + 0.5) * h;
        let dockSide: Candidate['dockSide'];
        // The current resident label may sit beside its projected anchor when the stacked HUD covers it.
        const canDockResident = (w <= 700 || landscapeTouch.matches) && resident && (id === questId || id === nearbyNpcId) &&
          dist <= 42 && sx >= 20 && sx <= w - 20 && sy >= Math.max(34, hudHeight - 120);
        if (canDockResident && sy < hudHeight + 50 && hudHeight + 50 < h - 104) {
          dockSide = sx <= w / 2 ? 'right' : 'left';
          const sideRoom = (dockSide === 'right' ? w - sx : sx) - 32;
          halfW = Math.min(76, sideRoom / 2);
          sx += (dockSide === 'right' ? 1 : -1) * (halfW + 24);
          sy = hudHeight + 50;
        }
        const topMargin = Math.max(w < 650 ? 181 : 86, landscapeTouch.matches ? hudHeight + 18 : 0);
        if (!dockSide && (sx < 84 || sx > w - 84 || sy < topMargin || sy > h - 104)) {
          hidePin(el);
          return;
        }
        const priority = (isHot ? 10000 : 0) + basePriority - dist;
        candidates.push({ id, el, sx, sy, dist, priority, halfW, dockSide });
      };

      if (world.inspectingRegion || world.sanctuary) {
        pins.forEach(hidePin);
        return;
      }

      for (const s of SANCTUARIES) {
        const node = world.sanctuaryPortals.nodes.get(s.id);
        if (node) consider(`sanctuary-${s.id}`, node.labelAnchor, 165, 740, 82);
      }
      for (const { place, anchor } of fieldAnchors) {
        consider(place.id, anchor, 55, trackedFieldRef.current?.id === place.id ? 1200 : 830, 66);
      }
      const hike = trackedFieldRef.current;
      if (hike && 'hike' in hike) consider(hike.id, hikeAnchors[hike.hike], 90, 1250, 74);
      for (const npc of world.npcs.values()) {
        consider(npc.def.id, npc.labelAnchor, 165, 620, 86, true);
      }
      for (const enemy of world.enemies.values()) {
        const el = pins.get(enemy.def.id);
        if (world.inspectingRegion || world.sheltered || enemy.state === 'defeated') {
          if (el) hidePin(el);
          continue;
        }
        consider(enemy.def.id, enemy.labelAnchor, enemy.def.isBoss ? 220 : 145, enemy.def.isBoss ? 780 : 420, 90);
      }
      for (const def of WORLD_ISLANDS) {
        const node = world.islands.get(def.id);
        if (node) consider(def.id, node.labelAnchor, 175, def.live ? 280 : 180, 88);
      }

      candidates.sort((a, b) => b.priority - a.priority);
      placedBoxes.length = 0;

      const cardSafeTop = h - 255;
      const cardSafeRight = 468;
      const radarSafeTop = h - 190;
      const radarSafeLeft = w - 252;
      const questSafeBottom = 210;
      const questSafeLeft = w - 310;

      for (const c of candidates) {
        const isHot = c.id === focusedId || c.id === hoveredId || c.id === lockedId || c.id === questId || c.id === nearbyNpcId;
        const halfH = c.dockSide ? 25 : 19;
        const inCardZone = c.sx - c.halfW < cardSafeRight && c.sy + halfH > cardSafeTop;
        const inRadarZone = c.sx + c.halfW > radarSafeLeft && c.sy + halfH > radarSafeTop;
        const inQuestZone = c.sx + c.halfW > questSafeLeft && c.sy - halfH < questSafeBottom;
        let collides = (inCardZone || inRadarZone || inQuestZone) && !isHot;
        if (!collides && !isHot) {
          for (const box of placedBoxes) {
            if (c.sx + c.halfW > box.x0 && c.sx - c.halfW < box.x1 && c.sy + halfH > box.y0 && c.sy - halfH < box.y1) {
              collides = true;
              break;
            }
          }
        }
        if (collides) {
          hidePin(c.el);
          continue;
        }
        placedBoxes.push({ x0: c.sx - c.halfW - 5, y0: c.sy - halfH - 4, x1: c.sx + c.halfW + 5, y1: c.sy + halfH + 4 });
        const distAlpha = isHot ? 1 : THREE.MathUtils.clamp(1.25 - c.dist / 250, 0.4, 0.96);
        if (pinVisibleCache.get(c.el) !== true) {
          pinVisibleCache.set(c.el, true);
          c.el.hidden = false;
        }
        if (c.dockSide) {
          if (c.el.dataset.dock !== c.dockSide) c.el.dataset.dock = c.dockSide;
          const maxWidth = `${Math.floor(c.halfW * 2)}px`;
          if (c.el.style.maxWidth !== maxWidth) c.el.style.maxWidth = maxWidth;
        } else if (c.el.dataset.dock) {
          delete c.el.dataset.dock;
          c.el.style.removeProperty('max-width');
        }
        c.el.style.transform = `translate3d(${c.sx.toFixed(1)}px, ${c.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        c.el.style.opacity = distAlpha.toFixed(2);
        c.el.style.pointerEvents = 'auto';
        c.el.style.zIndex = isHot ? '15' : '9';
      }
    };

    let proxTimer = 0;
    let hudTimer = 0;
    let lastThunder = false;
    let pinTimer = 0;
    let lookSyncTimer = 0;
    let pinsClearedForInspect = false;
    const playerPosScratch = new THREE.Vector3();
    const playerGroundScratch = new THREE.Vector3();
    const groundScratch = new THREE.Vector3();
    const previewScratch = new THREE.Vector3();
    const approachingRoom = (def: SanctuaryDef) => {
      const here = portalDistance(def, cruise.getPlayerPosition(previewScratch));
      return here < 36 || (here < 58 && portalDistance(def, cruise.previewPosition(previewScratch)) < 36);
    };
    const lastShadowCamPos = new THREE.Vector3(Infinity, 0, Infinity);
    // Climb input and position must reflect the same simulation step even
    // between two 12 Hz HUD refreshes. Read without allocating per frame.
    const sampledFeet = new THREE.Vector3();
    const perfTelemetry = {
      get stamina() { return cruise.stamina; },
      get climbing() { return cruise.climbing; },
      get jumping() { return cruise.jumping; },
      get heading() { return cruise.headingYaw; },
      get immersion() { return cruise.immersion; },
      get fusionId() { return (duelView.current?.fusion ?? adventurer.fusion)?.id ?? null; },
      get fusionAbility() { return (duelView.current?.fusion ?? adventurer.fusion)?.ability ?? null; },
      get companionVisible() { return adventurer.group.visible && (modelCompanion.group.visible || foundation.group.visible); },
      get petActivity() { return (foundation.group.visible ? foundation : modelCompanion).roam.activity; },
      get petRadius() { const p=(foundation.group.visible ? foundation : modelCompanion).group.position; return Math.hypot(p.x,p.z); },
      get gliding() { return cruise.gliding; },
      get landing() { return cruise.landing; },
      get aspect() { return manager.camera.aspect; },
      get fov() { return manager.camera.fov; },
      active: 0, scheduledActive: 0, dormant: 0, companionStage: initFlow.companion.stage,
      gate1: initFlow.gate1Unlocked, gate2: initFlow.gate2Unlocked,
      get x() { return cruise.getPlayerPosition(sampledFeet).x; },
      get y() { return cruise.getPlayerPosition(sampledFeet).y; },
      get z() { return cruise.getPlayerPosition(sampledFeet).z; },
      get speed() { return cruise.telemetry.speed; },
      sanctuaryId: null as SanctuaryId | null,
      sanctuaryLowSpec: false,
      sanctuaryMode: 0,
      sanctuaryCleared: false,
      weather: initialWeather as WeatherPreset,
      get district(){return climate.current.name;},
      get weatherWeight(){return climate.current.weight;},
      get clock(){return climate.time;},
      get moonlight(){return worldRef.current?.currentLook.moonlight??0;},
      get localClouds(){return worldRef.current?.currentLook.cloudLayers.toArray();},
      get skyDelta(){
        const view=worldRef.current;
        return view?lookDistance(view.currentLook,view.targetLook):1;
      },
    };
    (window as unknown as Record<string, unknown>).__worldPerf = perfTelemetry;
    (window as unknown as Record<string, unknown>).__worldEnterSanctuary = (id: SanctuaryId, forceBypass = false) => {
      const def = sanctuaryById(id);
      if (def) enterSanctuaryRef.current(def, forceBypass);
    };
    (window as unknown as Record<string, unknown>).__worldExitSanctuary = () => exitSanctuaryRef.current();
    (window as unknown as Record<string, unknown>).__worldSetWeather = (mode: string, immediate = true) => {
      if (isWeatherPreset(mode)) applyWorldWeatherRef.current(mode, immediate);
    };
    (window as unknown as Record<string, unknown>).__worldPlacePlayer = (x: number, z: number, yaw = 0, tilt?: number, zoom?: number) => {
      worldRef.current?.cruise.placeAt(x, z, yaw);
      if (tilt !== undefined || zoom !== undefined) {
        worldRef.current?.cruise.setCameraView(tilt ?? 0.14, zoom);
      }
    };
    (window as unknown as Record<string, unknown>).__worldFrameCamera = (
      eye: [number, number, number], target: [number, number, number],
    ) => {
      if (eye.length !== 3 || target.length !== 3 || !eye.every(Number.isFinite) || !target.every(Number.isFinite)) return;
      worldRef.current?.cruise.flyTo(new THREE.Vector3(...eye), new THREE.Vector3(...target), 0, false);
    };
    // 评审用：临时换出一只随行宠物，返回它的世界坐标（供特写截帧对焦）。
    // 只改本帧之后的显示状态，不动玩家存档；下一次正式的 setSpecies 会把它换回去。
    (window as unknown as Record<string, unknown>).__worldShowPet = (id: string) => {
      const world = worldRef.current;
      const pet = companionById(id);
      if (!world || !pet) return null;
      world.foundationEquipped = pet.id === FOUNDATION_ID;
      world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : pet);
      world.foundation.update(0, world.foundationEquipped, false, false, 0, true);
      world.modelCompanion.update(0, false, true);
      const subject = world.foundationEquipped ? world.foundation : world.modelCompanion;
      const box = new THREE.Box3().setFromObject(subject.group);
      if (box.isEmpty()) return null;
      return box.getCenter(new THREE.Vector3()).toArray();
    };

    manager.setFrameHandler((dt) => {
      if (disposed) return;
      const world = worldRef.current;
      if (!world) return;

      if (duelView.current) {
        if (paceIdle) manager.setIdleRendering(!duelView.current.playing);
        duelView.current.update(dt,motionRef.current);
        return;
      }
      const paused = modalOpenRef.current;
      world.lessonRoom?.update(dt, container, motionRef.current, world.regionalRig.progress);
      world.astrolabe.update(dt, motionRef.current);
      if (!world.lockedEnemyId) world.cruise.releaseBattleView();
      if (!paused || ((world.exhibit || world.observingHabitat) && world.cruise.flying)) {
        world.cruise.update(dt);
      }
      const route = trackedFieldRef.current;
      const hiking = route && 'hike' in route && !world.lockedEnemyId && !world.trial.id;
      if ((untilMilestone.current !== Infinity || hiking) && !paused && !world.sanctuary && !world.exhibit &&
          !world.cruise.flying && !world.cruise.companionFlying && !world.cruise.riding &&
          !world.cruise.jumping && !world.cruise.climbing && world.cruise.immersion < 0.5 &&
          world.cruise.telemetry.speed > 0.1 && phaseRef.current === 'cruising') {
        world.cruise.getPlayerPosition(groundScratch);
        if (untilMilestone.current !== Infinity) {
          pedometer.sample(groundScratch.x, groundScratch.z, dt);
          if (pedometer.steps >= untilMilestone.current) saveFieldSteps();
        } else pedometer.interrupt();
        if (hiking && hikeArrival(route, groundScratch)) {
          const stamp = stampRidgeHike(route.hike, groundScratch);
          if (stamp) {
            const next = RIDGE_HIKE[stamp.stamps] ?? null;
            trackedFieldRef.current = next;
            setTrackedField(next);
            world.saveCheckpoint();
            toast(next ? `风信远足 · ${stamp.stamps}/${RIDGE_HIKE.length} 印章 · 下一站 ${next.name}`
              : `风信已越过白羽雪脊 · +${stamp.reward} 回响碎片`, 'success');
          }
        }
      } else pedometer.interrupt();
      if (world.inspectingRegion && world.cruise.telemetry.speed > 1) {
        setRegionalObservation(world, false);
        dispatch({ type: 'CANCEL' });
      }
      const shadowMap = world.manager.renderer.shadowMap;
      const camera = world.manager.camera;
      const fusion = syncFusion(world);
      companionFeedback.updateFusion(world.fieldFusion?.ability);
      if (world.sanctuary) {
        const stage = world.sanctuary;
        patchPainterlyAir(stage.group);
        const flying = world.cruise.companionFlying;
        const mounted = world.cruise.riding;
        world.cruise.getPlayerPosition(groundScratch);
        const guardActive = world.companionGuardUntil > performance.now();
        world.adventurer.updateGround(dt, world.cruise.getVisualPlayerPosition(playerGroundScratch), world.cruise.playerYaw + Math.PI,
          world.cruise.telemetry, flying, guardActive, mounted);
        world.modelCompanion.update(dt, false, motionRef.current, phoneView.matches);
        world.foundation.update(dt, !fusion && (world.foundationEquipped || mounted), mounted,
          false, world.cruise.telemetry.speed, motionRef.current, world.cruise);
        if (mounted) world.adventurer.alignRider(world.foundation.saddleHeight);
        world.adventurer.getWorldPosition(playerPosScratch);

        const sEvents = stage.update(dt, groundScratch, guardActive);
        if (sEvents.thornBlocked) {
          world.cruise.placeAt(groundScratch.x, groundScratch.z + 2.6, 0);
          world.adventurer.triggerShieldFlash('#e879f9', 0.9);
          toast('棘光阻路 · 展开伙伴护罩 [E] 穿过！', 'warning');
        } else if (sEvents.thornShielded) {
          world.companionGuardUntil = 0;
          world.adventurer.triggerShieldFlash('#a5e2bd', 1.0);
          toast('护罩抵御棘光，通道已开启！', 'success');
          setSanctuaryHud(stage.getHudSnapshot());
        }
        if (sEvents.modeChanged !== undefined) {
          setSanctuaryHud(stage.getHudSnapshot());
        }
        if (sEvents.eliteAwakened) {
          world.adventurer.triggerShieldFlash(stage.def.accent, 0.8);
          toast(`${stage.def.knowledgeLabel}共鸣完成 · 异象护势大幅削弱！`, 'success');
        }

        // Guard the arena without dealing real-time damage while the player explores.
        const elite = stage.eliteUnit;
        if (!paused && elite && elite.state !== 'defeated') {
          elite.update(dt,playerPosScratch,true,true);
        }
        world.combat.update(dt,playerPosScratch,[]);
        if (!paused && performance.now() - world.lastHitTime > 3800) {
          world.shieldHp = Math.min(getGameSnapshot().maxShield, world.shieldHp + dt * 18);
        }

        // Minimal sanctuary telemetry & proximity checks
        hudTimer += dt;
        if (hudTimer >= 0.08) {
          hudTimer = 0;
          if (world.companionReadyAt > 0) {
            const remaining = Math.max(0, Math.ceil((world.companionReadyAt - performance.now()) / 1000));
            if (remaining !== world.lastShownCooldown) {
              world.lastShownCooldown = remaining;
              companionFeedback.update(remaining);
            }
            if (remaining === 0) world.companionReadyAt = 0;
          }
          const maxS = getGameSnapshot().maxShield;
          const pct = Math.round((world.shieldHp / Math.max(maxS, 1)) * 100);
          if (shieldFillRef.current) shieldFillRef.current.style.width = `${pct}%`;
          const shield = `${Math.round(world.shieldHp)}/${maxS}`;
          if (shieldTextRef.current && shieldTextRef.current.textContent !== shield) shieldTextRef.current.textContent = shield;
          perfTelemetry.sanctuaryId = stage.def.id;
          perfTelemetry.sanctuaryLowSpec = stage.lowSpec;
          perfTelemetry.sanctuaryMode = stage.activeMode;
          perfTelemetry.sanctuaryCleared = Boolean(elite?.state === 'defeated');
        }
        proxTimer += dt;
        if (proxTimer >= 0.25) {
          proxTimer = 0;
          const interaction = resolveNearbyInteraction(world, groundScratch, questTargetRef.current, trackedFieldRef.current, null, null, nearbyInteractionRef.current);
          setNearbyInteraction((prev) => sameInteraction(prev, interaction) ? prev : interaction);
          if (elite && elite.state !== 'defeated' && Math.hypot(groundScratch.x - elite.group.position.x, groundScratch.z - elite.group.position.z) < 22) {
            const targetDistance = Math.hypot(groundScratch.x - elite.group.position.x, groundScratch.z - elite.group.position.z);
            const hud: LockedTargetHud = {
              id: elite.def.id,
              name: elite.def.name,
              codename: elite.def.codename,
              level: elite.def.level,
              isBoss: false,
              hp: Math.ceil(elite.hp),
              maxHp: elite.maxHp,
              broken: elite.state === 'broken',
              engaged: true,
              dist: Math.round(targetDistance),
              inReach: targetDistance <= elite.strikeReach + getGameSnapshot().upgrades.radar * 0.65,
              attack: elite.attackPhase,
              echoActive: elite.echoActive,
              chapterId: elite.def.chapterId,
            };
            setLockedTarget((prev) => prev?.id === hud.id && prev.hp === hud.hp && prev.dist === hud.dist
              && prev.inReach === hud.inReach && prev.broken === hud.broken && prev.attack === hud.attack
              && prev.echoActive === hud.echoActive ? prev : hud);
          } else {
            setLockedTarget(null);
          }
        }
        if (paceIdle) {
          const camMoving = !camera.matrixWorld.equals(lastCameraMatrix);
          if (camMoving) lastCameraMatrix.copy(camera.matrixWorld);
          const activeNow = activeTouches > 0 || camMoving || world.cruise.telemetry.speed >= 0.05
            || Math.abs(world.cruise.telemetry.yawRate) > 0.005 || world.cruise.jumping || world.cruise.climbing
            || world.cruise.companionFlying || Boolean(world.lockedEnemyId)
            || world.companionGuardUntil > performance.now();
          if (activeNow) lastActiveWorldAt = performance.now();
          manager.setIdleRendering(!activeNow && performance.now() - lastActiveWorldAt >= 4500, activeNow);
        }
        return;
      }

      world.fieldSites.group.visible = !world.exhibit && !world.inspectingRegion;
      world.habitatTrails.group.visible = !world.exhibit && !world.inspectingRegion && !world.observingHabitat && !world.trial.id;
      if (world.exhibit) {
        if (!world.cruise.flying && (world.exhibitAspect !== camera.aspect ||
            world.exhibitWidth !== container.clientWidth)) {
          const view = world.exhibit.focusView(camera, container.clientWidth, container.clientHeight);
          world.cruise.flyTo(view.position, view.lookAt, 0, false);
          world.exhibitAspect = camera.aspect;
          world.exhibitWidth = container.clientWidth;
          shadowMap.needsUpdate = true;
        }
        const preparing = !!world.lessonRoom && !world.lessonRoom.stage;
        world.exhibit.update(preparing ? 0 : dt, world.cruise.flying || preparing, world.cruise.guideProgress);
      } else {
        const flying = world.cruise.companionFlying;
        companionFeedback.updateFlight(world.cruise.gliding, world.cruise.landing, world.cruise.stamina);
        const mounted = world.cruise.riding;
        world.cruise.getPlayerPosition(groundScratch);
        world.adventurer.updateGround(dt, world.cruise.getVisualPlayerPosition(playerGroundScratch), world.cruise.playerYaw + Math.PI,
          world.cruise.telemetry, flying || world.cruise.jumping, world.companionGuardUntil > performance.now(), mounted,
          world.cruise.immersion);
        const field = painterlyAir().field;
        if (flying || world.cruise.jumping || !world.adventurer.group.visible) field.clear();
        else if (!paused) field.step(playerGroundScratch, world.cruise.telemetry.speed, world.cruise.immersion, dt, motionRef.current);
        const roaming = !paused && !world.lockedEnemyId && world.companionGuardUntil <= performance.now() && !world.trial.id
          ? world.cruise : undefined;
        world.modelCompanion.update(dt, false, motionRef.current, phoneView.matches,
          roaming,world.cruise.telemetry.speed);
        if (world.modelCompanion.group.visible) world.modelCompanion.group.position.y += world.cruise.immersion * .58;
        world.foundation.update(dt, !fusion && (world.foundationEquipped || mounted), mounted,
          false, world.cruise.telemetry.speed, motionRef.current, world.cruise, world.cruise.immersion, roaming);
        if (mounted) world.adventurer.alignRider(world.foundation.saddleHeight);
        world.adventurer.getWorldPosition(playerPosScratch);
        world.fieldSites.update(dt, groundScratch.x, groundScratch.z, motionRef.current);
        const trialId = world.trial.id;
        if (trialId && !paused) {
          const before = world.trial.stage;
          const result = world.trial.update(groundScratch, flying, world.companionGuardUntil > performance.now());
          if (result === 'complete') {
            const rewarded = recordFieldTrial(trialId);
            const notice = trialNoticeRef.current;
            if (notice) {
              notice.textContent = rewarded ? `试炼完成 · 获得 ${FIELD_TRIAL_REWARD} 回响碎片` : '复练完成';
              notice.dataset.active = 'true';
              world.trialNoticeUntil = performance.now() + 4200;
            }
            leaveField();
          } else if (result === 'abandoned') {
            leaveField();
          } else {
            if (result === 'blocked') {
              const site = FIELD_TRIALS.find((entry) => entry.id === trialId)!;
              world.cruise.placeAt(site.x, site.z, Math.atan2(site.x - site.endX, site.z - site.endZ));
              world.trial.start(site, world.cruise.getPlayerPosition(groundScratch));
              toast(site.hint);
            } else if (result === 'shielded') {
              world.companionGuardUntil = 0;
              world.adventurer.triggerShieldFlash('#99d9aa', 1);
            }
            const needsStage = before !== world.trial.stage && (world.trial.stage !== 'crossed' || result === 'shielded');
            if (needsStage || result === 'blocked') {
              companionFeedback.update(world.lastShownCooldown, world.trial.stage);
            }
          }
        }
      }
      world.sky.follow(camera.position);
      // Tier 1 still samples the directional map. Keep its focus in the current
      // region after long walks or portal returns, even at reduced pixel ratio.
      if (shadowMap.enabled && world.lights.sun.castShadow && !world.exhibit &&
          camera.position.distanceToSquared(lastShadowCamPos) > 24 * 24) {
        lastShadowCamPos.copy(camera.position);
        world.lights.updateShadowFocus(camera);
        shadowMap.needsUpdate = true;
      }

      // Smooth sector & weather look interpolation (throttled to 20Hz on compact mobile so weather clicks NEVER drop FPS!)
      if (lookDistance(world.currentLook, world.targetLook) > 0.008) {
        lerpLook(world.currentLook, world.targetLook, Math.min(1, dt * 1.65));
        lookSyncTimer += dt;
        // Land on the exact lighting key so a full weather cycle restores
        // the original colour and the final shadow projection.
        if (lookDistance(world.currentLook, world.targetLook) <= 0.008) {
          lerpLook(world.currentLook, world.targetLook, 1);
        }
        const shouldSync = !lowCapacity || lookSyncTimer >= 0.05 || lookDistance(world.currentLook, world.targetLook) <= 0.015;
        if (shouldSync) {
          lookSyncTimer = 0;
          world.sky.applyLook(world.currentLook);
          world.terrain.applyLook(world.currentLook);
          world.groves.applyLook(world.currentLook);
          world.grandLandmarks.setWeatherGlow(windowLight(world.currentLook));
          world.cascades.applyLook(world.currentLook);
          world.gorgeWater.applyLook(world.currentLook);
          world.roads.applyLook(world.currentLook);
          const sun = world.lights.sun;
          if (shadowMap.enabled && sun.castShadow && world.lights.directionChanged(world.currentLook.sunDir)) {
            shadowMap.needsUpdate = true;
          }
          world.lights.applyLook(world.currentLook);
          world.motes.applyLook(world.currentLook);
          world.starfield.applyLook(world.currentLook);
          world.weatherSystem.applyLook(world.currentLook);
          world.manager.setExpFog(world.currentLook.fogColor, world.currentLook.fogDensity);
          world.postProcessor?.setSun(world.currentLook.sunDir, world.currentLook.cloudLayers,world.currentLook.moonlight);

        }
      }

      world.frustum.beginFrame(camera);
      const lightningFlash = world.weatherSystem.update(dt, camera.position);
      const charged = lightningFlash > 0.32;
      if (charged && !lastThunder) audio.cue('thunder');
      lastThunder = charged;
      world.sky.setLightningFlash(lightningFlash, world.weatherSystem.lightningDirection);
      painterlyAir().setDischarge(world.weatherSystem.lightningSource, lightningFlash);
      world.terrain.update(dt, camera.position);
      world.cascades.update(dt, world.frustum);
      world.gorgeWater.update(dt, world.frustum);
      world.ridgeWaterfalls.update(dt, world.frustum, false);
      world.roads.update(dt, world.frustum, false);
      world.gates.update(dt, world.frustum, false);
      world.commons.update(world.frustum, compact, motionRef.current ? 0 : dt);
      world.settlements.update(groundScratch, dt, motionRef.current);
      world.frontier.update(motionRef.current ? 0 : dt, groundScratch);
      world.farRanges.update(motionRef.current ? 0 : dt, groundScratch);
      world.roamingPets.update(paused ? 0 : dt, groundScratch, motionRef.current);
      const street=trackedFieldRef.current;
      const status=townTrail.update(paused ? 0 : dt,groundScratch,motionRef.current,getGameSnapshot().townLife,
        street && 'street' in street ? street : undefined,
        !world.cruise.companionFlying && !world.cruise.flying && !world.cruise.gliding && !world.sanctuary);
      if(status?.score) {
        const receipt=finishCommission({job:status.job,score:status.score});
        setCourier(undefined);
        setCityPage({focus:status.job,feet:{x:groundScratch.x,z:groundScratch.z},
          message:'用时 '+(status.score/1000).toFixed(2)+' 秒。'+receipt.message});
      }else if(status?.message) {
        setCourier(undefined);
        toast(status.message);
      }else if(status)setCourier(status);
      world.heroLandmarks.update(world.frustum, false);
      world.grandLandmarks.update(dt, world.frustum, false, groundScratch, camera.position);
      world.hallSignals.update(dt,groundScratch,motionRef.current);
      city.update(dt,motionRef.current);
      world.sanctuaryPortals.update(dt, world.frustum, false);
      world.sky.update(dt);
      world.aurora.update(dt);
      if (world.exhibit) {
        const id = selectedIdRef.current;
        if (id) world.islands.get(id)?.update(dt);
        const npcId = fieldNpcRef.current;
        if (npcId) world.npcs.get(npcId)?.update(dt, camera.position, true);
      } else {
        world.dragon.update(dt, world.frustum);
        world.arenas.update(dt, world.frustum, false);
        world.groves.update(dt, world.frustum, false);
        world.motes.update(dt);
        world.starfield.update(dt);
        world.storm.update(dt);
        const activeId = selectedIdRef.current;
        for (const [id, node] of world.islands) {
          const p = node.group.position;
          const q = world.frustum.evaluate(`st:${id}`, p.x, p.y + 4, p.z, 22, dt, {
            maxVisibleDist: stationRenderRange,
            maxActiveDist: Math.min(180, stationRenderRange),
            nearFullRateDist: 92,
            forceVisible: id === activeId,
          });
          if (phaseRef.current !== 'cockpit') node.group.visible = q.visible;
          if (q.animateDt > 0) node.update(q.animateDt);
        }
        const npcVisDist = 280;
        for (const npc of world.npcs.values()) {
          const p = npc.group.position;
          const q = world.frustum.evaluate(`npc:${npc.def.id}`, p.x, p.y + 3, p.z, 9, dt, {
            maxVisibleDist: npcVisDist,
            maxActiveDist: Math.min(150, npcVisDist),
            nearFullRateDist: 75,
          });
          npc.group.visible = q.visible;
          if (q.animateDt > 0) npc.update(q.animateDt, playerPosScratch);
        }
      }

      const camp = ADVENTURE_CAMPS[world.sectorId];
      const inCamp = camp && !world.lockedEnemyId
        && Math.hypot(playerPosScratch.x - camp.x, playerPosScratch.z - camp.z) < 21;
      world.sheltered = Boolean(inCamp);
      if (inCamp && !paused && !world.inspectingRegion && phaseRef.current !== 'cockpit') {
        // Keep distant enemies strictly culled even while sheltered in camp so exiting a sanctuary never causes an FPS drop!
        const campEnemyDist = 220;
        for (const unit of world.enemies.values()) {
          if (unit.state === 'defeated') {
            unit.group.visible = false;
            continue;
          }
          const p = unit.group.position;
          unit.group.visible = world.frustum.isSphereVisible(
            p.x, p.y + (unit.def.isBoss ? 5 : 2), p.z, unit.def.isBoss ? 18 : 8, campEnemyDist,
          );
        }
      }
      if (!paused && !world.inspectingRegion && !inCamp && phaseRef.current !== 'cockpit') {
        for (const unit of world.enemies.values()) {
          if (unit.state === 'defeated') {
            unit.group.visible = false;
            continue;
          }
          const p = unit.group.position;
          const isLocked = unit.def.id === world.lockedEnemyId;
          const enemyVisDist = 280;
          const q = world.frustum.evaluate(
            `en:${unit.def.id}`,
            p.x,
            p.y + (unit.def.isBoss ? 5 : 2),
            p.z,
            unit.def.isBoss ? 18 : 8,
            dt,
            {
              maxVisibleDist: enemyVisDist,
              maxActiveDist: Math.min(230, enemyVisDist),
              nearFullRateDist: 120,
              forceVisible: isLocked,
            },
          );
          unit.group.visible = q.visible;
          if (q.visible && (q.animateDt > 0 || isLocked)) {
            const stepDt = q.animateDt > 0 ? q.animateDt : (isLocked ? dt : 0);
            if (stepDt > 0) {
              unit.update(stepDt, playerPosScratch, isLocked, true);
            }
          }
        }
      }
      if (!world.exhibit) world.combat.update(dt, playerPosScratch, []);
      if (!paused && (inCamp || (!world.lockedEnemyId && performance.now() - world.lastHitTime > 3800))) {
        world.shieldHp = Math.min(getGameSnapshot().maxShield, world.shieldHp + dt * (inCamp ? 55 : 16));
      }

      if (!world.exhibit) {
        if (world.inspectingRegion) {
          if (!pinsClearedForInspect) {
            updatePins(world);
            pinsClearedForInspect = true;
          }
        } else {
          pinsClearedForInspect = false;
          pinTimer += dt;
          if (pinTimer >= (lowCapacity ? 0.105 : 0.055)) {
            pinTimer = 0;
            updatePins(world);
          }
        }
        // Loading a sanctuary can span several seconds on a phone. Start the
        // teaching clock only when the instrument can actually be seen.
        if (world.lessonRoom?.stage) world.regionalRig.update(dt);
        const slider = stationProgress.current;
        if (slider && world.regionalRig.active) {
          const value = Math.round(world.regionalRig.progress * 7) + 1;
          if (slider.valueAsNumber !== value) slider.valueAsNumber = value;
        }
      }

      // Zero-GC HUD telemetry updates (~12Hz)
      hudTimer += dt;
      if (hudTimer >= 0.08 && !world.exhibit) {
        hudTimer = 0;
        if (world.trialNoticeUntil > 0 && performance.now() >= world.trialNoticeUntil) {
          world.trialNoticeUntil = 0;
          if (trialNoticeRef.current) {
            trialNoticeRef.current.dataset.active = 'false';
            trialNoticeRef.current.textContent = '';
          }
        }
        if (world.companionReadyAt > 0) {
          const remaining = Math.max(0, Math.ceil((world.companionReadyAt - performance.now()) / 1000));
          if (remaining !== world.lastShownCooldown) {
            world.lastShownCooldown = remaining;
            companionFeedback.update(remaining);
          }
          if (remaining === 0) world.companionReadyAt = 0;
        }
        const p = world.cruise.getPlayerPosition(groundScratch);
        // One unlocked room at most. Keep hysteresis so walking along the
        // boundary never repeatedly allocates and disposes the same stage.
        // The transfer ref is synchronous. React may not have committed the
        // pause overlay yet when a remote entry arrives just before a frame.
        if (!transfer.current && !paused && !world.cruise.flying && !softwareRendering && !world.sanctuary &&
            pendingRoom === undefined) {
          if (world.preparedRoom && portalDistance(world.preparedRoom.def, p) > 64) {
            world.preparedRoom.cancel();
            world.preparedRoom = null;
          }
          const last = world.lastExit && sanctuaryById(world.lastExit);
          if (last && portalDistance(last, p) > 44) world.lastExit = null;
          const next = !world.preparedRoom && !pauseRoomWork(world) && SANCTUARIES.find(s => s.id !== world.lastExit && approachingRoom(s));
          if (next && getSanctuaryUnlockState(next, getGameSnapshot()).unlocked) {
            const prepare = () => {
              pendingRoom = undefined;
              if (disposed || world.sanctuary || world.preparedRoom || modalOpenRef.current ||
                  pauseRoomWork(world) || !approachingRoom(next)) return;
              world.preparedRoom = prepareSanctuary(world, next, motionRef.current, () => audio.cue('drip'));
            };
            pendingRoom = typeof window.requestIdleCallback === 'function'
              ? window.requestIdleCallback(prepare, {timeout:400})
              : window.setTimeout(prepare, 32);
          }
        }
        if (playerMapElRef.current && !foldedPanels.current) {
          const { rx, ry } = projectRadar(p.x, p.z);
          const deg = ((-world.cruise.headingYaw * 180) / Math.PI).toFixed(1);
          const transform = `translate(${rx.toFixed(1)} ${ry.toFixed(1)}) rotate(${deg})`;
          if (playerMapElRef.current.getAttribute('transform') !== transform) playerMapElRef.current.setAttribute('transform', transform);
        }
        if (speedElRef.current) {
          const speed = world.cruise.telemetry.speed > 0.25 ? '行进中' : '站立';
          if (speedElRef.current.textContent !== speed) speedElRef.current.textContent = speed;
        }
        const quest = questTargetRef.current;
        const field = trackedFieldRef.current;
        const waypoint = mainWaypointRef.current;
        const targetEnemy = quest?.type === 'enemy' ? world.enemies.get(quest.id) : undefined;
        const targetStation = quest?.type === 'station' ? questStation(quest.id) : null;
        const wind = field && 'sky' in field ? windBearing(p.x,p.z,getGameSnapshot().windSignals) : undefined;
        const marker = townTrail.run?.target ?? (field && world.trial.id && 'endX' in field && world.trial.stage !== 'ready'
          ? { x: field.endX, z: field.endZ } : wind ?? field ?? waypoint ?? (quest?.type === 'npc'
            ? world.npcs.get(quest.id)?.group.position : targetEnemy?.group.position ?? (targetStation
              ? world.islands.get(targetStation.id)?.group.position : undefined)));
        if (bearingStrip.current) {
          const yaw = world.cruise.headingYaw;
          const px = Math.round(Math.atan2(Math.sin(yaw), Math.cos(yaw)) * 136 / Math.PI);
          const offset = 'translateX('+px+'px)';
          if (bearingStrip.current.style.transform !== offset) bearingStrip.current.style.transform = offset;
          if (!marker && bearingDistance.current?.textContent) bearingDistance.current.textContent = '';
        }
        if (marker && ((questDistanceRef.current && questArrowRef.current) || bearingNeedle.current)) {
          const id = field?.id ?? waypoint?.id ?? targetStation?.id ?? quest?.id ?? '';
          const reach = townTrail.run || (field && 'street' in field) ? 2.5 : field ? ('gateIndex' in field ? 10 : 'hall' in field ? HALL_REACH : 'hike' in field ? HIKE_REACH : FIELD_REACH) : waypoint ? ('gateIndex' in waypoint ? 10 : 8)
            : targetStation ? stationExclusionRadius(targetStation) + 9 : targetEnemy ? targetEnemy.strikeReach + 4 : 8;
          const trailZ = field && 'trailStart' in field && p.z < field.z - 7
            ? Math.min(field.z, Math.max(field.approachZ, p.z + 11)) : null;
          const waymark = trailZ !== null && field && 'trailStart' in field
            ? { x: expeditionTrailX(field, trailZ), z: trailZ } : marker;
          const footPath = FOOT_PATHS.get(field?.id ?? waypoint?.id ?? targetStation?.chapterId ?? '');
          const detour = townTrail.run || (field && 'street' in field) ? townTrail.waypoint : world.trial.id || wind || world.cruise.gliding || (field && 'yaw' in field) ? null : world.cruise.walkingWaypoint(waymark, reach, id, footPath);
          const point = detour ?? waymark;
          const dx = point.x - p.x;
          const dz = point.z - p.z;
          const distance = Math.hypot(marker.x - p.x, marker.z - p.z);
          const text = distance <= (world.trial.id ? 2.75 : reach) ? '就在附近' : `${Math.round(distance)} m`;
          if (questDistanceRef.current && questDistanceRef.current.textContent !== text) questDistanceRef.current.textContent = text;
          const bearing = Math.atan2(dx, -dz) + world.cruise.headingYaw;
          const turn = `rotate(${bearing.toFixed(3)}rad)`;
          if (questArrowRef.current) questArrowRef.current.style.transform = turn;
          if (bearingNeedle.current) bearingNeedle.current.style.transform = turn;
          if (bearingDistance.current && bearingDistance.current.textContent !== text) bearingDistance.current.textContent = text;
          if (questDetourRef.current && questDetourRef.current.hidden === Boolean(detour)) questDetourRef.current.hidden = !detour;
        }
        if (boostBadgeRef.current) {
          const active = world.cruise.telemetry.boosting ? 'true' : 'false';
          if (boostBadgeRef.current.dataset.active !== active) boostBadgeRef.current.dataset.active = active;
        }
        const maxS = getGameSnapshot().maxShield;
        const pct = Math.round((world.shieldHp / Math.max(maxS, 1)) * 100);
        if (shieldFillRef.current) shieldFillRef.current.style.width = `${pct}%`;
        const shield = `${Math.round(world.shieldHp)}/${maxS}`;
        if (shieldTextRef.current && shieldTextRef.current.textContent !== shield) shieldTextRef.current.textContent = shield;
        // The animated traveller runs outside the station/NPC scheduler.
        // Looking out over open water can put every scheduled actor behind us.
        const visibleTraveller = world.adventurer.group.visible && world.frustum.isSphereVisible(
          playerPosScratch.x, playerPosScratch.y + 1, playerPosScratch.z, 2, camera.far);
        perfTelemetry.scheduledActive = world.frustum.visibleActiveCount;
        perfTelemetry.active = perfTelemetry.scheduledActive + Number(visibleTraveller);
        perfTelemetry.dormant = world.frustum.dormantCulledCount;
        perfTelemetry.companionStage = world.companionStage;
        perfTelemetry.gate1 = world.gate1Unlocked;
        perfTelemetry.gate2 = world.gate2Unlocked;
        perfTelemetry.sanctuaryId = null;
        perfTelemetry.sanctuaryLowSpec = false;
        perfTelemetry.sanctuaryMode = 0;
        perfTelemetry.sanctuaryCleared = false;
        perfTelemetry.weather = world.weather;
      }

      // Proximity Discovery, Active Target Lock HUD, Nearby NPC prompt & Sector check (~4Hz)
      proxTimer += dt;
      if (proxTimer >= 0.25) {
        proxTimer = 0;
        const p = world.cruise.getPlayerPosition(groundScratch);
        if (!world.exhibit && climate.move(p.x,p.z)) applyWorldWeatherRef.current(null);
        if (phaseRef.current !== 'cockpit' && !world.exhibit) {
          world.habitatTrails.update(p.x, p.z, getGameSnapshot().capturedCompanions);
          // Natural lantern spirit discovery cues when wandering near a Sanctuary entrance!
          for (const s of SANCTUARIES) {
            if (Math.hypot(p.x - s.entryX, p.z - s.entryZ) <= 32) {
              triggerSparkCommsRef.current(sparkSanctuaryWhisper(s.id));
              break;
            }
          }
          const district=settlementAt(p.x,p.z)?.name;
          if (district !== lastTown) {
            lastTown=district;
            setTownName(district);
          }
          const onDeck = windDeck(p.x,p.z) !== undefined;
          if (onDeck !== onSkyWalk) {
            onSkyWalk = onDeck;
            setOnWindDeck(onDeck);
          }
          const station = nearestStation(p.x, p.z);
          if (station && !getGameSnapshot().discovered[station.chapterId]) recordDiscovery(station.chapterId);
          const interaction = resolveNearbyInteraction(world, p, questTargetRef.current, trackedFieldRef.current, selectedIdRef.current,
            station, nearbyInteractionRef.current);
          setNearbyInteraction((prev) => sameInteraction(prev, interaction) ? prev : interaction);

          // Update Locked / Nearest Combat Target Bar
          let activeUnit: EnemyUnit | null = null;
          if (world.lockedEnemyId) {
            const u = world.enemies.get(world.lockedEnemyId);
            if (u && u.state !== 'defeated' &&
              Math.hypot(p.x - u.group.position.x, p.z - u.group.position.z) < u.strikeReach + 14) {
              activeUnit = u;
            } else {
              u?.resetAttack();
              world.lockedEnemyId = null;
            }
          }
          if (!activeUnit && !world.inspectingRegion && !inCamp) {
            let nearestD = 18;
            for (const u of world.enemies.values()) {
              if (u.state === 'defeated') continue;
              const d = u.group.position.distanceTo(playerPosScratch);
              if (d < nearestD) {
                nearestD = d;
                activeUnit = u;
              }
            }
          }

          if (reticleRef.current) {
            reticleRef.current.dataset.locked = activeUnit ? 'true' : 'false';
          }

          if (activeUnit) {
            if (activeUnit.def.isBoss) {
              triggerSparkCommsRef.current(sparkBossIntel(activeUnit.def.id));
            }
            const targetDistance = Math.hypot(p.x - activeUnit.group.position.x, p.z - activeUnit.group.position.z);
            const hud: LockedTargetHud = {
              id: activeUnit.def.id,
              name: activeUnit.def.name,
              codename: activeUnit.def.codename,
              level: activeUnit.def.level,
              isBoss: activeUnit.def.isBoss,
              hp: Math.ceil(activeUnit.hp),
              maxHp: activeUnit.maxHp,
              broken: activeUnit.state === 'broken',
              engaged: world.lockedEnemyId === activeUnit.def.id,
              dist: Math.round(targetDistance),
              inReach: targetDistance <= activeUnit.strikeReach + getGameSnapshot().upgrades.radar * 0.65,
              attack: activeUnit.attackPhase,
              echoActive: activeUnit.echoActive,
              chapterId: activeUnit.def.chapterId,
            };
            setLockedTarget((prev) => prev?.id === hud.id && prev.hp === hud.hp && prev.dist === hud.dist
              && prev.inReach === hud.inReach && prev.broken === hud.broken && prev.attack === hud.attack
              && prev.engaged === hud.engaged && prev.echoActive === hud.echoActive ? prev : hud);
          } else {
            setLockedTarget(null);
          }
        }

        // Sector atmosphere transition
        switchSector(world, nearestSector(p.x, p.z).id);
      }
      if (paceIdle) {
        const camMoving = !camera.matrixWorld.equals(lastCameraMatrix);
        if (camMoving) lastCameraMatrix.copy(camera.matrixWorld);
        const activeNow = activeTouches > 0 || camMoving || world.cruise.telemetry.speed >= 0.05
          || Math.abs(world.cruise.telemetry.yawRate) > 0.005 || world.cruise.jumping || world.cruise.climbing
          || world.cruise.flying || world.cruise.companionFlying
          || Boolean(world.trial.id && world.trial.stage !== 'ready') || Boolean(world.lockedEnemyId)
          || Boolean(world.exhibit) || world.inspectingRegion || world.observingHabitat
          || world.companionGuardUntil > performance.now();
        if (activeNow) lastActiveWorldAt = performance.now();
        manager.setIdleRendering(!activeNow && performance.now() - lastActiveWorldAt >= 4500, activeNow);
      }
      // 画家内核：之后才进入场景的材质（例如秘境）也要接上统一的空气，每秒最多遍历一次
      patchPainterlyAir(manager.scene);
    });

    let chartFrame = 0;
    let residentWarmTimer = 0;
    const releaseWorld = () => {
      disposed = true;
      meadow.cancel();
      cancelAnimationFrame(chartFrame);
      window.clearTimeout(residentWarmTimer);
      duelView.current?.dispose();
      duelView.current = null;
      hudObserver?.disconnect();
      if (paceIdle) {
        worldElement?.removeEventListener('pointerdown', onPointerPress, true);
        worldElement?.removeEventListener('pointerup', wakeForAction, true);
        worldElement?.removeEventListener('pointercancel', clearTouchHold, true);
        worldElement?.removeEventListener('pointermove', wakeWhileDragging, true);
        window.removeEventListener('blur', clearTouchHold);
        window.removeEventListener('keydown', wakeForAction, true);
      }
      saveCheckpoint();
      window.clearInterval(checkpointTimer);
      window.removeEventListener('pagehide', saveCheckpoint);
      document.removeEventListener('visibilitychange', onPageHidden);
      worldElement?.removeEventListener('touchmove', ownWorldGesture, true);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerCancel);
      dom.removeEventListener('pointerleave', onPointerLeave);
      cruise.dispose();
      fieldSites.dispose();
      habitatTrails.dispose();
      skinProgramOwner?.dispose();
      modelCompanion.dispose();
      foundation.dispose();
      astrolabe.dispose();
      painterlyAir().field.clear();
      adventurer.dispose();
      combat.dispose();
      regionalRig.clear();
      for (const node of islands.values()) node.dispose();
      for (const npc of npcs.values()) npc.dispose();
      for (const unit of enemies.values()) unit.dispose();
      worldRef.current?.exhibit?.dispose();
      if (pendingRoom !== undefined) {
        if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(pendingRoom);
        else window.clearTimeout(pendingRoom);
      }
      transfer.current = null;
      worldRef.current?.preparedRoom?.cancel();
      worldRef.current?.sanctuary?.dispose();
      sanctuaryPortals.dispose();
      fieldExhibitRef.current = null;
      terrain.dispose();
      expedition.dispose();
      city.dispose();
      cascades.dispose();
      gorgeWater.dispose();
      gorgeRock.dispose();
      riparian.dispose();
      ridgeWaterfalls.dispose();
      dragon.dispose();
      roads.dispose();
      gates.dispose();
      arenas.dispose();
      groves.dispose();
      heroLandmarks.dispose();
      grandLandmarks.dispose();
      escarpment.dispose();
      sky.dispose();
      frontier.dispose();
      farRanges.dispose();
      roamingPets.dispose();
      townTrail.dispose();
      settlements.dispose();
      commons.dispose();
      motes.dispose();
      starfield.dispose();
      aurora.dispose();
      storm.dispose();
      weatherSystem.dispose();
      manager.setFrameHandler(null);
      phoneView.removeEventListener('change', fitPlayer);
      portrait.removeEventListener('change', rotateScreen);
      framing.disconnect();
      useToasts.setState({ recording: false });
      manager.dispose();
      worldRef.current = null;
    };

    // A slow worker may miss the first paint. Give its queued message a
    // turn before deciding on the synchronous fallback, with teardown armed.
    if (meadow.pending()) {
      onProgress(84);
      yield releaseWorld;
    }
    meadow.bake({
      heightAt: visualHeightAt,
      paving: [...grandLandmarks.paving, ...sanctuaryPortals.paving, ...arenas.paving, ...frontier.obstacles,
        ...farRanges.obstacles, ...commons.paving, ...HERO_PAVING],
      exclusions: [...exclusions, ...outdoorObstacles],
    });
    manager.setPaused(false);

    // Queue shader links together while the first camp is loading. Linking on
    // first draw serializes driver waits when a new district comes into view,
    // especially if the renderer changes from the HDR buffer to the canvas.
    if (manager.renderer.extensions.has('KHR_parallel_shader_compile') || softwareRendering) {
      queueMicrotask(() => {
        if (disposed) return;
        // 先接上统一的空气，再一次性下发编译，避免之后逐个重编译
        patchPainterlyAir(manager.scene, true);
        void manager.warmupShaders();
        if (overlapCompilation) audio.prepareOutput();
      });
    }
    onProgress(92);
    manager.onNextFrameSubmitted(() => {
      if (disposed) return;
      setReady(true);
      // Pre-stage shared town resident geometries one slice at a time during post-entry idle ticks.
      const warmNextResident = () => {
        if (disposed) return;
        if (settlements.prewarmStep()) {
          residentWarmTimer = window.setTimeout(warmNextResident, 48);
        }
      };
      residentWarmTimer = window.setTimeout(warmNextResident, 180);
      // Schedule the existing relief worker after the first frame. Cache
      // against the terrain buffer, so a later visit cannot reuse a stale map.
      if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
        chartFrame = requestAnimationFrame(() => {
          if (!disposed) void prepareTravelChart();
        });
      }
    });

    return releaseWorld;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [webgl]);

  /* Deep-link warp /world?node=island-2-3, /world?sanctuary=dawn-cavern, /world?weather=snow */
  useEffect(() => {
    if (!ready || route.name !== 'world') return;
    if (isWeatherPreset(route.weather)) {
      applyWorldWeatherRef.current(route.weather, true);
    }
    if (route.sanctuary) {
      const def = sanctuaryById(route.sanctuary);
      if (!def) return;
      const timer = window.setTimeout(() => enterSanctuaryRef.current(def), 260);
      return () => {
        window.clearTimeout(timer);
        if (transfer.current?.def === def) cancelCrossing();
      };
    }
    if (!route.node) return;
    const def = questStation(route.node);
    if (!def) return;
    const timer = window.setTimeout(() => approachIslandRef.current(def), 260);
    return () => window.clearTimeout(timer);
  }, [ready, route, cancelCrossing]);

  /* Sync upgrades (speed & shield max) + mastery visuals & Spark-Ω evolution milestones */
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    world.cruise.setSpeedMultiplier(game.speedMultiplier);
    if (world.shieldHp > game.maxShield) world.shieldHp = game.maxShield;
    syncMasteryVisuals(game.completed, game.talkedNpcs);

    const stage = learningFlow.companion.stage;
    if (prevStageRef.current !== null && stage > prevStageRef.current) {
      triggerSparkComms(sparkEvolutionBeat(stage), true);
      world.adventurer.triggerShieldFlash('#f2a63b', 1.0);
      world.aurora.trigger();
    }
    prevStageRef.current = stage;
  }, [game.completed, game.talkedNpcs, game.sanctuaries, game.defeatedEnemies, game.speedMultiplier, game.maxShield, ready, syncMasteryVisuals, learningFlow.companion.stage, triggerSparkComms]);

  /* Opening Spark-Ω awakening beat on initial cruise entry */
  useEffect(() => {
    if (!ready || (route.name === 'world' && route.node)) return;
    const timer = window.setTimeout(() => {
      triggerSparkComms(sparkEvolutionBeat(learningFlow.companion.stage));
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  /* Live Theme Sync */
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const nextLook = climate.look(theme, moodOfSector(world.sectorId));
    world.currentLook = cloneLook(nextLook);
    world.targetLook = cloneLook(nextLook);
    world.sky.applyLook(nextLook);
    world.terrain.applyLook(nextLook);
    world.groves.applyLook(nextLook);
    world.cascades.applyLook(nextLook);
    world.gorgeWater.applyLook(nextLook);
    world.roads.applyLook(nextLook);
    world.lights.applyLook(nextLook);
    world.motes.applyLook(nextLook);
    world.starfield.applyLook(nextLook);
    world.weatherSystem.applyLook(nextLook);
    world.adventurer.applyTheme(theme);
    world.manager.setExpFog(nextLook.fogColor, nextLook.fogDensity);
    world.postProcessor?.setSun(nextLook.sunDir, nextLook.cloudLayers, nextLook.moonlight);
    world.manager.renderer.shadowMap.needsUpdate = true;
    for (const node of world.islands.values()) node.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    world.terrain.setReduceMotion(reduceMotion);
    world.cascades.setReduceMotion(reduceMotion);
    world.gorgeWater.setReduceMotion(reduceMotion);
    world.ridgeWaterfalls.setReduceMotion(reduceMotion);
    world.dragon.setReduceMotion(reduceMotion);
    world.roads.setReduceMotion(reduceMotion);
    world.gates.setReduceMotion(reduceMotion);
    world.arenas.setReduceMotion(reduceMotion);
    world.groves.setReduceMotion(reduceMotion);
    world.grandLandmarks.setReduceMotion(reduceMotion);
    world.sky.setReduceMotion(reduceMotion);
    world.cruise.setReduceMotion(reduceMotion);
    world.adventurer.setReduceMotion(reduceMotion);
    world.motes.setReduceMotion(reduceMotion);
    world.starfield.setReduceMotion(reduceMotion);
    world.weatherSystem.setReduceMotion(reduceMotion);
    world.sanctuaryPortals.setReduceMotion(reduceMotion);
    world.sanctuary?.setReduceMotion(reduceMotion);
    world.regionalRig.setReducedMotion(reduceMotion);
    for (const node of world.islands.values()) node.setReduceMotion(reduceMotion);
    for (const npc of world.npcs.values()) npc.setReduceMotion(reduceMotion);
    for (const e of world.enemies.values()) e.setReduceMotion(reduceMotion);
  }, [reduceMotion]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const node = selectedIsland && world.islands.get(selectedIsland.id);
    if (!node || !selectedIsland || !machine.arrived || machine.phase !== 'approaching'
      || lessonStation || activeNpc || breakingEnemy || forgeOpen) {
      setRegionalObservation(world, false);
      world.regionalRig.clear();
      return;
    }
    setRegionalObservation(world, true);
    setLockedTarget(null);
    world.regionalRig.attach(selectedIsland);
    triggerSparkComms(sparkStationWhisper(selectedIsland.chapterId));
  }, [selectedIsland, machine.phase, machine.arrived, ready, lessonStation, activeNpc, breakingEnemy, forgeOpen, triggerSparkComms]);

  useEffect(() => {
    worldRef.current?.regionalRig.setMode(localChoice);
  }, [selectedIsland, localChoice, lessonStation, activeNpc, breakingEnemy, forgeOpen]);

  useEffect(() => {
    const refresh = () => refreshGameState();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  useEffect(() => {
    return onQuestEarned((earned) => {
      setQuestRecords(questEngine.getRecords());
      for (const item of earned) {
        const quest = QUESTS.find((q) => q.id === item.questId);
        if (!worldRef.current?.exhibit) toast(`${t(quest?.titleKey ?? '')} ${'⭐'.repeat(item.stars)}`, 'success');
      }
      worldRef.current?.aurora.trigger();
    });
  }, [t]);

  useEffect(() => {
    return onWorldEvent((event) => {
      if (event.type === 'train-diverged') worldRef.current?.storm.setIntensity(1);
      if (event.type === 'train-recovered') {
        worldRef.current?.storm.setIntensity(0);
        worldRef.current?.aurora.trigger();
      }
      if (event.type === 'terrain-goal') worldRef.current?.aurora.trigger();
    });
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    if (world.sanctuary) {
      if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn && !world.sanctuary.disableBloom;
      return;
    }
    const showForeground = !lessonStation && !activeNpc && !breakingEnemy;
    world.starfield.setVisible(cosmosOn && showForeground);
    world.aurora.setVisible(cosmosOn);
    world.roads.group.visible = cosmosOn && !breakingEnemy;
    world.dragon.group.visible = cosmosOn && showForeground && engagedBoss;
    world.motes.points.visible = showForeground;
    world.groves.group.visible = !breakingEnemy;
    world.groves.setFirefliesVisible(showForeground);
    world.combat.group.visible = showForeground && !world.inspectingRegion;
    if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn;
    if (!cosmosOn) world.storm.setIntensity(0);
  }, [cosmosOn, ready, lessonStation, activeNpc, breakingEnemy, engagedBoss]);

  useEffect(() => {
    if (machine.phase !== 'approaching' || reduceMotion) return;
    const timer = window.setInterval(() => {
      const world = worldRef.current;
      if (world && !world.cruise.flying) dispatch({ type: 'ARRIVED' });
    }, 150);
    return () => window.clearInterval(timer);
  }, [machine.phase, reduceMotion]);

  /* --------------------------------------------------- RPG Combat & Modal Handlers */

  const openKnowledge = useCallback((node: KnowledgeNode, purpose: { studyId?: string; weekly?: boolean } = {}) => {
    const missing = missingKnowledge(node.prerequisites, getGameSnapshot().knowledge);
    if (missing) {
      toast('先完成「' + missing.title + '」。', 'warning');
      return;
    }
    knowledgePurpose.current = purpose;
    setLogOpen(false);
    setActiveKnowledge(node);
  }, []);

  const closeKnowledge = useCallback(() => {
    setActiveKnowledge(null);
    setForgettingOpen(false);
    setMemoryForm(null);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const openForgetting = useCallback(() => {
    if (worldRef.current?.sanctuary?.def.id !== FORGETTING_TRIAL.sanctuary) return;
    const snapshot = getGameSnapshot();
    const prerequisite = missingKnowledge([FORGETTING_TRIAL.prerequisite], snapshot.knowledge);
    const unlock = getSanctuaryUnlockState(sanctuaryById(FORGETTING_TRIAL.sanctuary)!, snapshot);
    if (prerequisite || !unlock.unlocked) {
      toast(prerequisite ? `先完成「${prerequisite.title}」。` : (unlock.reason ?? '秘境封印尚未解开。'), 'warning');
      return;
    }
    setForgettingOpen(true);
    setMemoryForm(null);
    setActiveKnowledge(knowledgeById(FORGETTING_TRIAL.prerequisite)!);
  }, []);

  useEffect(() => {
    if (route.name !== 'world' || route.trial !== 'forgetting') {
      openedTrialRoute.current = false;
    } else if (!openedTrialRoute.current && sanctuaryHud?.id === FORGETTING_TRIAL.sanctuary) {
      openedTrialRoute.current = true;
      openForgetting();
    }
  }, [route, sanctuaryHud?.id, openForgetting]);

  const completeKnowledge = useCallback((values: TrialValues) => {
    if (!activeKnowledge) return;
    const mentor = activeKnowledge.id === 'data' ? npcById('npc-turing') : undefined;
    if (!masterKnowledge(activeKnowledge.id, values, mentor)) return;
    const { studyId, weekly } = knowledgePurpose.current;
    if (studyId) claimFieldStudy(studyId, values);
    if (weekly) claimWeeklyStudy(activeKnowledge.id, values);
    const world = worldRef.current;
    world?.aurora.trigger();
    world?.adventurer.triggerShieldFlash(activeKnowledge.reward.color, 0.85);
    audio.cue(activeKnowledge.id === 'architecture' ? 'evolve' : 'learn');
  }, [activeKnowledge, audio]);

  const handleCompleteNpcLesson = useCallback((npc: WorldNpcDef) => {
    recordNpcLesson(npc.id, npc.chapters, npc.rewardXp, npc.rewardCores);
    worldRef.current?.aurora.trigger();
    worldRef.current?.adventurer.triggerShieldFlash('#34d399', 1.0);
  }, []);

  const handleCombatVictory = useCallback((def: WorldEnemyDef) => {
    const before = getGameSnapshot();
    const recruit = MODEL_COMPANIONS.find((pet) => pet.source === def.id && !before.capturedCompanions[pet.id]);
    recordEnemyDefeated(def.id, def.chapterId, def.rewardXp, def.rewardCores);
    // ── 先结算（上面的 recordEnemyDefeated）后上报：任务进度 + 亲密事件 ──
    // 出战伙伴取结算后的快照，避免 recordEnemyDefeated 的 writeGame 覆盖上报结果。
    const winnerId = getGameSnapshot().activeCompanion;
    reportQuestProgress('battle', 1);
    // ⚠️ T04-12：`victory-parade` 的**每日上限未实现**（bondSystem.ts:130 注释称
    // 「每日一次由调用方控制」但没有提供控制所需的存储）。当前**每次战斗胜利 +8 亲密度**。
    // 数值失衡时需复用 `petInteraction.daily` 加一个 `parades` 计数器来限流。
    if (winnerId) triggerBondEvent(winnerId, 'victory-parade');
    // ⚠️ PVP 侧（PVPPanel）**禁止**调用 reportQuestProgress / triggerBondEvent：
    // PVP 结算写 localStorage（mtlab.pvp.*）与 'game' 存档隔离，在此上报会让玩家
    // 反复打 AI 刷任务进度与亲密度（'victory-parade' 是 once:false，可无限触发）。
    const campaignCompleted = Boolean(activeMainQuest(before)) && !activeMainQuest(getGameSnapshot());
    const world = worldRef.current;
    if (world) {
      const unit = world.enemies.get(def.id);
      if (unit) {
        world.combat.triggerKnowledgeFinisher(unit.group.position.clone(), def.isBoss, Boolean(recruit && !campaignCompleted));
        unit.shatter();
      }
      if (!recruit || campaignCompleted) world.aurora.trigger();
      world.shieldHp = getGameSnapshot().maxShield;
      world.adventurer.triggerShieldFlash('#34d399', 1.0);
      world.lockedEnemyId = null;
      world.saveCheckpoint();
    }
    setCaptureId(campaignCompleted ? null : recruit?.id ?? null);
    if (campaignCompleted) setEndingDismissed(false);
    setBreakingEnemy(null);
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    const shown = captureVisible ? capturePet : activeCompanion;
    if (!world) return;
    if (world.fieldFusion && world.fieldFusion.id !== shown?.id) {
      world.fieldFusion = undefined;
      world.companionGuardUntil = 0;
    }
    world.foundationEquipped = shown?.id === FOUNDATION_ID;
    const trained = shown ? game.companionTraining[shown.id]?.summary : undefined;
    world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : shown, memoryForm ?? trained?.quality);
    world.foundation.setQuality(memoryForm ?? game.companionTraining[FOUNDATION_ID]?.summary.quality);
  }, [activeCompanion, capturePet, captureVisible, ready, game.companionTraining, memoryForm]);

  useEffect(() => { worldRef.current?.foundation.sync(game.knowledge); }, [game.knowledge, ready]);

  useEffect(() => {
    worldRef.current?.hallSignals.sync(game.hallSeals);
    worldRef.current?.city.setSignals(game.windSignals);
    worldRef.current?.fieldSites.sync(game.fieldTrials, game.capturedCompanions);
  }, [ready, game.fieldTrials, game.capturedCompanions, game.hallSeals, game.windSignals]);

  const openTraining = useCallback((id: string, asCompetition = false) => {
    const world = worldRef.current;
    if (!world || world.sanctuary || world.lockedEnemyId || world.trial.id) {
      toast('回到安全地面再启动星盘。', 'warning');
      return;
    }
    if (world.cruise.companionFlying) return;
    const pet = companionById(id);
    if (!pet || !getGameSnapshot().companions[id]) return;
    closeRoster();
    setLogOpen(false);
    world.cruise.setRiding(false);
    setRiding(false);
    world.cruise.resumeFollow();
    dispatch({ type: 'CANCEL' });
    const feet = world.cruise.getPlayerPosition();
    const angle = world.cruise.playerYaw;
    const x = feet.x - Math.sin(angle + 0.46) * 2.1;
    const z = feet.z - Math.cos(angle + 0.46) * 2.1;
    const y = sampleContinentHeight(x, z);
    world.astrolabe.group.position.set(x, Math.max(y, feet.y - 0.45), z);
    world.astrolabe.group.visible = true;
    setCompetition(asCompetition);
    setTrainingId(id);
  }, [closeRoster]);

  const closeTraining = useCallback(() => {
    setTrainingId(null);
    setCompetition(false);
    const world = worldRef.current;
    if (world) {
      world.astrolabe.group.visible = false;
      const snap = getGameSnapshot();
      const current = activeCompanion;
      world.foundationEquipped = current?.id === FOUNDATION_ID;
      world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : current,
        current ? snap.companionTraining[current.id]?.summary.quality : undefined);
      world.foundation.setQuality(snap.companionTraining[FOUNDATION_ID]?.summary.quality);
    }
    containerRef.current?.focus({ preventScroll: true });
  }, [activeCompanion]);

  const pauseForReplay = useCallback((open: boolean) => pausePanel('replay', open), [pausePanel]);

  const previewTraining = useCallback((_input: TrainingInput, result: TrainingResult) => {
    const world = worldRef.current;
    const pet = companionById(trainingId);
    if (!world || !pet) return;
    world.astrolabe.preview(result.appearance.accent, result.appearance.intensity);
    world.foundationEquipped = pet.id === FOUNDATION_ID;
    world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : pet, result.summary.quality);
    if (world.foundationEquipped) world.foundation.setQuality(result.summary.quality);
  }, [trainingId]);

  const capturePhoto = useCallback(async () => {
    const world = worldRef.current;
    if (!world || photoBusy.current) return;
    photoBusy.current = true;
    const name = 'echo-isles-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    try {
      const photo = await world.manager.capturePng();
      try {
        await appSave.savePhoto(name, photo);
        setPhotoStatus('照片已存入相册并下载。');
      } catch {
        setPhotoStatus('照片已下载。');
      }
      downloadWorldFile(photo, name);
    } catch {
      setPhotoStatus('照片生成失败，可以重试。');
    } finally {
      photoBusy.current = false;
    }
  }, []);

  const toggleRiding = useCallback(() => {
    const world = worldRef.current;
    if (!world || world.trial.id || world.lockedEnemyId || modalOpenRef.current || phaseRef.current !== 'cruising') return;
    const mount = !world.cruise.riding;
    if (!world.cruise.setRiding(mount)) return;
    if (mount) { world.fieldFusion = undefined; world.companionGuardUntil = 0; }
    setRiding(mount);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const climb = useCallback((active:boolean)=>worldRef.current?.cruise.setClimbing(active), []);
  const useCompanionAbility = useCallback((restoreFocus = true) => {
    const world = worldRef.current;
    const snap = getGameSnapshot();
    const pet = fieldCompanion(roomPartner ?? snap.activeCompanion, snap.evolutionStages);
    if (!world || !pet || modalOpenRef.current || phaseRef.current !== 'cruising') return;
    if (world.cruise.gliding) { world.cruise.landGlide(); return; }
    if (world.cruise.companionFlying) return;
    const now = performance.now();
    if (world.companionReadyAt > now) return;
    const trained = snap.companionTraining[pet.id]?.summary;
    const power = companionPower(pet, snap.companions[pet.id], trained, Object.keys(snap.knowledge).length, snap.evolutionStages?.[pet.id]);
    const feet = world.cruise.getPlayerPosition();
    const trial = FIELD_TRIALS.find((site) => site.id === world.trial.id);
    if (trial && (world.trial.stage !== 'ready' || pet.ability !== trial.ability)) return;
    if (trial && Math.hypot(feet.x - trial.x, feet.z - trial.z) > FIELD_REACH) {
      toast('回到起点光环，再发动伙伴能力。', 'warning');
      return;
    }
    if (pet.ability === 'flight') {
      if (!world.sanctuary) world.saveCheckpoint();
      const chasmTarget = world.sanctuary?.flightChasmTarget(feet);
      const targetLanding = chasmTarget ?? (trial ? { x: trial.endX, z: trial.endZ } : undefined);
      const free = !world.sanctuary && !trial && !world.lockedEnemyId;
      if (free && world.cruise.stamina < .15) {
        toast('飞行体力恢复至 15% 后可以再起飞。', 'warning');
        return;
      }
      const lifted = free ? world.cruise.startGlide(power.flightDistance)
        : world.lockedEnemyId && !chasmTarget ? world.cruise.startBattleLift()
        : world.cruise.startCompanionFlight(power.flightDistance, targetLanding);
      if (!lifted) {
        toast(world.sanctuary ? '靠近断隙边缘面向对岸，再乘风起飞。' : trial ? '站到起点光环中央，再乘风起飞。' : '前方找不到落脚点，换个方向试试。', 'warning');
        return;
      }
      if (trial) world.trial.activate('flight', feet);
    } else if (pet.ability === 'assist') {
      const shatteredPos = world.sanctuary?.tryAssistBreak(feet);
      if (shatteredPos && world.sanctuary) {
        world.combat.spawnSparkBurst(shatteredPos, pet.accent, 22, 10);
        world.cruise.updateSanctuaryExclusions(world.sanctuary.buildExclusions());
        setSanctuaryHud(world.sanctuary.getHudSnapshot());
        toast('协击破障成功！', 'success');
      } else if (trial && world.trial.activate('assist', feet)) {
        const x = (trial.x + trial.endX) / 2, z = (trial.z + trial.endZ) / 2;
        world.combat.spawnSparkBurst(new THREE.Vector3(x, sampleContinentHeight(x, z) + 1, z), pet.accent, 10, 6);
      } else {
        const target = world.sanctuary?.eliteUnit
          ? world.sanctuary.eliteUnit
          : (world.lockedEnemyId ? world.enemies.get(world.lockedEnemyId) : undefined);
        if (!target || target.state === 'broken' || target.state === 'defeated' ||
          Math.hypot(feet.x - target.group.position.x, feet.z - target.group.position.z) > target.strikeReach + 6) {
          if (world.sanctuary || trial || world.lockedEnemyId) {
            toast('靠近晶壁屏障或异象再发动合体协击。', 'warning');
            return;
          }
          toast(pet.name + ' · 疾行合体，地面加速 42% 持续 4 秒，期间迎战异象可获得 1 点共鸣。');
        } else {
          challenge(world,target,'assist');
          return;
        }
      }
      world.assistUntil = now + 4000;
      world.adventurer.triggerFire();
    } else {
      world.companionGuardUntil = now + power.guardMs;
      world.adventurer.triggerShieldFlash(pet.accent, 1);
      if (trial) world.trial.activate('guard', feet);
      else toast(world.sanctuary ? '护罩已展开，可穿过棘光幕或抵御冲击。' : '合体护罩已展开，期间迎战异象可抵挡首次攻击。');
    }
    world.fieldFusion = pet;
    if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    audio.cue('ability');
    const scaledCooldown = world.cruise.gliding ? 0 : Math.round(power.cooldownMs * snap.companionCooldownScale);
    world.companionReadyAt = now + scaledCooldown;
    world.lastShownCooldown = Math.ceil(scaledCooldown / 1000);
    companionFeedback.update(world.lastShownCooldown, trial ? world.trial.stage : undefined);
    const surface = containerRef.current;
    if (restoreFocus && surface && document.activeElement !== surface) surface.focus({ preventScroll: true });
  }, [audio, companionFeedback, challenge, roomPartner]);

  const handleCombatRetreat = useCallback((def: WorldEnemyDef) => {
    const world = worldRef.current;
    if (world) {
      const unit = world.enemies.get(def.id);
      if (unit && unit.state === 'broken') {
        unit.recoverFromBreak();
      }
    }
    setBreakingEnemy(null);
  }, []);

  const handleFollowQuest = useCallback(() => {
    if (!currentQuest) return;
    if (gateLesson) {
      approachIsland(gateLesson);
      return;
    }
    if (gateSanctuary) {
      const def = sanctuaryById(gateSanctuary.sanctuaryId);
      if (def) visitSanctuary(def);
      return;
    }
    if (forwardGate) {
      if (gateOpen) visitGate(forwardGate);
      else toast('完成本区的知识应用与秘境试炼后，渡门才会开放。', 'warning');
      return;
    }
    const { type, id } = currentQuest.target;
    if (type === 'npc') {
      const npc = npcById(id);
      if (npc) approachNpc(npc);
    } else if (type === 'enemy') {
      const enemy = enemyById(id);
      if (enemy) engageEnemy(enemy);
    } else if (type === 'upgrade') {
      setForgeOpen(true);
    } else {
      const st = questStation(id);
      if (st) approachIsland(st);
    }
  }, [currentQuest, gateLesson, gateSanctuary, forwardGate, gateOpen, visitGate, visitSanctuary, approachNpc, engageEnemy, approachIsland]);

  const backToCruise = useCallback(() => {
    dispatch({ type: 'CANCEL' });
    worldRef.current?.cruise.resumeFollow();
  }, []);

  const openStationLesson = useCallback((chapterId: string) => {
    const world = worldRef.current;
    const station = islandByChapterId(chapterId);
    const node = station && world?.islands.get(station.id);
    if (!world || !station || !node) return;
    if (stationModel(chapterId)) {
      if (world.exhibit) {
        detachExhibit(world);
        setLessonStation(null);
      }
      setLogOpen(false);
      const control = document.querySelector<HTMLButtonElement>('.world__model-choices button[aria-pressed="true"]');
      if (station.id === selectedIdRef.current && control) control.focus({ preventScroll: true });
      else approachIsland(station);
      return;
    }
    const landing = stationLanding(world, station);
    if (!landing) {
      toast('遗迹附近没有安全落点。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    if (!world.exhibit) {
      lessonOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    const approach = node.approachView();
    world.exhibit?.dispose();
    const exhibit = new StationExhibit(node.group.position, approach.position, chapterId);
    world.exhibit = exhibit;
    exhibit.present((id, model, slate) => presentLesson(world, id, model, slate, motionRef.current), chapterId);
    world.manager.renderer.shadowMap.needsUpdate = true;
    world.lockedEnemyId = null;
    world.adventurer.setVisible(false);
    world.cruise.lockInput();
    const camera = world.manager.camera;
    const container = world.manager.container;
    world.exhibitAspect = camera.aspect;
    world.exhibitWidth = container.clientWidth;
    const view = exhibit.focusView(camera, container.clientWidth, container.clientHeight);
    world.cruise.flyTo(view.position, view.lookAt, reduceMotion ? 0 : 1.2, true, landing);
    world.saveCheckpoint();
    dispatch({ type: 'APPROACH', islandId: station.id });
    if (reduceMotion) dispatch({ type: 'ARRIVED' });
    recordDiscovery(chapterId);
    setLogOpen(false);
    setLessonStation(station);
  }, [approachIsland, exitSanctuary, reduceMotion]);

  const openLocalStation = useCallback(() => {
    const chapterId = selectedIsland?.chapterId ?? lockedTarget?.chapterId ?? gateLesson?.chapterId;
    if (chapterId) {
      openStationLesson(chapterId);
      return;
    }
    const world = worldRef.current;
    if (!world) return;
    const feet = world.cruise.getPlayerPosition();
    const nearby = nearestStation(feet.x, feet.z);
    if (nearby) {
      approachIsland(nearby, true);
      return;
    }
    let closest: WorldIslandDef | undefined;
    let distance = Infinity;
    for (const station of WORLD_ISLANDS) {
      if (station.sectorId !== world.sectorId) continue;
      const next = Math.hypot(feet.x - station.position[0], feet.z - station.position[2]);
      if (next >= distance) continue;
      distance = next;
      closest = station;
    }
    if (closest) openStationLesson(closest.chapterId);
  }, [selectedIsland, lockedTarget, gateLesson, openStationLesson, approachIsland]);

  const closeStationLesson = useCallback(() => {
    const world = worldRef.current;
    if (world?.exhibit) {
      detachExhibit(world);
      world.cruise.resumeFollow();
    }
    setLessonStation(null);
  }, []);

  useEffect(() => {
    if (lessonStation || !lessonOpenerRef.current) return;
    const opener = lessonOpenerRef.current;
    lessonOpenerRef.current = null;
    const focusTarget = opener !== document.body && opener.isConnected && !opener.closest('[hidden]')
      ? opener
      : document.querySelector<HTMLElement>('[data-station-lesson-opener]');
    focusTarget?.focus({ preventScroll: true });
  }, [lessonStation]);

  const updateLesson = useCallback((state: ExhibitState) => {
    worldRef.current?.exhibit?.setState(state);
  }, []);

  const updateFieldLesson = useCallback((state: ExhibitState) => {
    const world = worldRef.current;
    const actor = activeNpc ? world?.npcs.get(activeNpc.id)
      : breakingEnemy ? world?.enemies.get(breakingEnemy.id) : undefined;
    if (!world || !actor) return;
    // A map jump may open an exhibit before the resident's next visibility pass.
    if (activeNpc && actor instanceof NpcNode) {
      actor.group.visible = true;
      actor.emphasize();
    }

    const previous = fieldExhibitRef.current;
    if (previous?.chapterId === state.chapterId && world.exhibit === previous.exhibit) {
      previous.exhibit.setState(state);
      return;
    }

    previous?.exhibit.dispose();
    const approach = actor.approachView();
    if (breakingEnemy && !breakingEnemy.isBoss) {
      const feet = world.cruise.getPlayerPosition();
      const from = feet.sub(actor.group.position).setY(0);
      if (from.lengthSq() > 1) {
        approach.position.copy(actor.group.position).addScaledVector(from.normalize(), 15);
        approach.position.y += 4;
      }
    }
    const exhibit = new StationExhibit(
      actor.group.position, approach.position, state.chapterId, activeNpc ? 'mentor' : breakingEnemy?.isBoss ? 'boss' : 'field',
      breakingEnemy?.patrolCenter,
    );
    fieldExhibitRef.current = { exhibit, chapterId: state.chapterId };
    world.exhibit = exhibit;
    exhibit.present((id, model, slate) => presentLesson(world, id, model, slate, motionRef.current), state.chapterId);
    world.manager.renderer.shadowMap.needsUpdate = true;
    world.adventurer.setVisible(false);
    world.cruise.lockInput();
    const { camera, container } = world.manager;
    world.exhibitAspect = camera.aspect;
    world.exhibitWidth = container.clientWidth;
    const view = exhibit.focusView(camera, container.clientWidth, container.clientHeight);
    world.cruise.flyTo(view.position, view.lookAt, reduceMotion || previous ? 0 : 1.1, false);
    exhibit.setState(state);
  }, [activeNpc, breakingEnemy, reduceMotion]);

  useEffect(() => {
    const enemy = breakingEnemy && worldRef.current?.enemies.get(breakingEnemy.id);
    if (!enemy) return;
    enemy.setLessonFocused(true);
    return () => enemy.setLessonFocused(false);
  }, [breakingEnemy]);

  useEffect(() => {
    if (activeNpc || breakingEnemy) return;
    const field = fieldExhibitRef.current;
    if (!field) return;
    field.exhibit.dispose();
    fieldExhibitRef.current = null;
    const world = worldRef.current;
    if (world?.exhibit === field.exhibit) {
      world.exhibit = null;
      world.adventurer.setVisible(true);
      if (!rosterOpen.current && !otherInputLock.current) world.cruise.unlockInput();
      world.cruise.resumeFollow();
      if (!modalOpenRef.current) containerRef.current?.focus({ preventScroll: true });
    }
  }, [activeNpc, breakingEnemy]);

  const masterStation = useCallback((station: WorldIslandDef) => {
    recordChapterMastered(station.chapterId, 120, 35);
    worldRef.current?.aurora.trigger();
  }, []);

  const openCity=useCallback((host?:CityStop)=>{
    const world=worldRef.current;
    if(!world)return;
    if(world.sanctuary || world.trial.id || world.lockedEnemyId || world.townTrail.run || world.cruise.companionFlying) {
      toast('先返回安全地面，结束当前活动再翻开城镇手册。');
      return;
    }
    const {x,z}=world.cruise.getPlayerPosition();
    const person=citizenAt(x,z);
    const local=person && hostsByPerson.get(person);
    const track=trackedFieldRef.current;
    const closest=host ?? local ?? (track && 'street' in track ? track : undefined)
      ?? (settlementAt(x,z)?.id==='cloud-crown'?CITY_STOPS.outpost:CITY_STOPS.orchard);
    setLogOpen(false);
    travelToggle.current?.close();
    setSpeaking(null);
    if(local && local.id===track?.id) {
      trackedFieldRef.current=null;
      setTrackedField(null);
    }
    world.saveCheckpoint();
    setCityPage({focus:closest.job,nearby:local?.job,feet:{x,z}});
  },[]);
  const closeCity=()=>{
    setCityPage(undefined);
    containerRef.current?.focus({preventScroll:true});
  };
  const offerService=(service:Service)=>{
    setCityPage(undefined);
    setSpeaking(null);
    if(service==='trainers'){openTrainerPanel();return;}
    if(service==='team'||service==='nest') {
      setCampPage(service);
      setCampOpen(true);
    }else{
      setPartnerTab(service);
      setPartnerCenter(true);
    }
  };
  const startDelivery=(job:RunId)=>{
    const world=worldRef.current;
    closeCity();
    if(!world)return;
    const feet=world.cruise.getPlayerPosition();
    if(citizenAt(feet.x,feet.z)!==CITY_STOPS[job].npc || world.cruise.gliding) {
      toast('请在驿站长或驯鹰师身边落地后开始。');
      return;
    }
    trackedFieldRef.current=null;
    setTrackedField(null);
    setCourier(world.townTrail.start(job,feet));
    const [x,z]=COURSES[job][0];
    world.cruise.facePoint(x,z);
    world.cruise.frameHallEntrance(.18,8);
    world.saveCheckpoint();
  };
  const cancelDelivery=()=>{
    worldRef.current?.townTrail.cancel();
    setCourier(undefined);
    containerRef.current?.focus({preventScroll:true});
  };
  const interact = useCallback((displayed?: NearbyInteraction) => {
    if (modalOpenRef.current) return;
    const world = worldRef.current;
    const feet = world?.cruise.getPlayerPosition();
    if (!world || !feet || world.cruise.companionFlying || world.townTrail.run) return;
    if (lockedTarget?.broken) {
      if (world.sanctuary && world.sanctuary.eliteUnit?.def.id === lockedTarget.id) {
        purifySanctuaryElite(world);
        return;
      }
      const def = enemyById(lockedTarget.id);
      if (def) setBreakingEnemy(def);
      return;
    }
    const action = resolveNearbyInteraction(world, feet, questTargetRef.current, trackedField, selectedIsland?.id ?? null,
      world.sanctuary ? null : nearestStation(feet.x, feet.z), displayed?.kind === 'npc' ? displayed : nearbyInteractionRef.current);
    if (displayed && !sameInteraction(displayed, action)) {
      setNearbyInteraction(action);
      return;
    }
    if (!action) return;
    if (action.kind === 'wildling') {
      exploreRegion(action.target.regionId, action.target);
      return;
    }
    if (action.kind === 'citizen') {
      const host=hostsByPerson.get(action.target);
      if(host)openCity(host);
      else setSpeaking(prev => prev === action.target ? null : action.target);
      return;
    }
    if (action.kind === 'lodge') {
      world.saveCheckpoint();
      switch(action.target.use) {
        case 'companions': setRosterOpen(true); break;
        case 'forge': setForgeOpen(true); break;
        case 'routes': setLedger(false); setLogOpen(true); break;
      }
      return;
    }
    if(action.kind==='wind'){
      const text=sampleWind(action.target);
      world.saveCheckpoint();
      toast(text);
      return;
    }
    if (action.kind === 'hall') {
      if (trackedField && 'hall' in trackedField && trackedField.id===action.target.id) {
        trackedFieldRef.current=null;
        setTrackedField(null);
      }
      world.cruise.setRiding(false);
      setRiding(false);
      world.saveCheckpoint();
      setActiveHall(action.target);
      return;
    }
    if (action.kind === 'sanctuary') {
      enterSanctuary(action.target);
      return;
    }
    if (action.kind === 'sanctuary-exit') {
      exitSanctuary();
      return;
    }
    if (action.kind === 'gate') {
      const gate = ADVENTURE_GATES[action.target];
      const unlocked = action.target === 0 ? world.gate1Unlocked : world.gate2Unlocked;
      const source = WORLD_SECTORS.find((region) => region.id === gate.from);
      const target = WORLD_SECTORS.find((region) => region.id === gate.to);
      if (unlocked && target) travelToCamp(target);
      else {
        const sancNote = action.target === 0
          ? (!learningFlow.gate1SanctuaryCleared ? '并通关「萤晶洞窟」秘境' : '')
          : (!learningFlow.gate2SanctuaryCleared ? '并通关银叶秘境（月镜水廊或飞瀑花庭）' : '');
        toast(`点亮${source?.name ?? '本地区'}的 ${gate.required} 座遗迹${sancNote}即可开启渡门。`);
      }
      return;
    }
    if (action.kind === 'field') startField(action.target);
    if (action.kind === 'enemy') engageEnemy(action.target);
    if (action.kind === 'npc') approachNpc(action.target);
    if (action.kind === 'trail') trackField(action.target);
    if (action.kind === 'station') approachIsland(action.target, true);
  }, [openCity, exploreRegion, lockedTarget, selectedIsland, approachNpc, approachIsland, engageEnemy, travelToCamp, startField, trackedField, trackField, enterSanctuary, exitSanctuary, purifySanctuaryElite, learningFlow.gate1SanctuaryCleared, learningFlow.gate2SanctuaryCleared]);

  const disengage = useCallback(() => {
    const world = worldRef.current;
    if (!world?.lockedEnemyId) return;
    world.enemies.get(world.lockedEnemyId)?.resetAttack();
    world.lockedEnemyId = null;
    setLockedTarget(null);
  }, []);

  useLayoutEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    if (rosterOpen.current || otherInputLock.current) world.cruise.lockInput({pauseFlight: true});
    else if (!world.exhibit) world.cruise.unlockInput();
  }, [crossing, duel, logOpen, forgeOpen, wildEncounter, captureVisible, activeKnowledge, trainingId, fieldPanelOpen, ready]);
  // Resolve against terrain before changing sector, checkpoint, or camera.
  function warpToSite(site: Pick<ChartSite, 'id'|'kind'|'name'|'sectorId'|'x'|'z'|'arrival'>, hike?: HikeStop) {
    const world = worldRef.current;
    if (!world || transfer.current || duelView.current || !canUseChart(phaseRef.current) ||
        (!playtest && (world.sanctuary || world.lockedEnemyId || world.trial.id ||
          (world.cruise.companionFlying && !world.cruise.gliding) || world.observingHabitat))) {
      toast('先返回地面并结束当前活动，再使用传送。', 'warning');
      return;
    }
    const destination = WORLD_SECTORS.find(s => s.id === site.sectorId);
    if (!destination || (destination.stage > 1 && !world.gate1Unlocked) ||
      (destination.stage > 2 && !world.gate2Unlocked)) {
      toast('先解锁目标区域的渡门。', 'warning');
      return;
    }
    // Validate in outdoor coordinates before abandoning a room, delivery,
    // or airborne position. Authored doorways are already safe approaches.
    const room = SANCTUARIES.find(s => s.id === site.id);
    const street = CITY_VISITS.find(stop => stop.id === site.id);
    const animal = ROAMING_SPOTS.find(spot => spot.id === site.id);
    const town = SETTLEMENTS.find(stop => stop.id === site.id);
    const hall = HALL_STOPS.find(stop => stop.id === site.id);
    const station = WORLD_ISLANDS.find(island => island.id === site.id);
    const meadow = site.id === HARBOR_MEADOW.id ? HARBOR_MEADOW : undefined;
    const entry = site.arrival ?? meadow ?? street ?? town?.landing ?? hall?.landing;
    const reach = room ? 1.5 : entry ? .32 : animal ? 3 : site.kind === 'gate' ? 7.5 : site.kind === 'view' ? 4 : FIELD_REACH - .5;
    const heading = animal?.facing ?? EXPEDITION_PLACES.find(place => place.id === site.id)?.arrivalYaw
      ?? FRONTIER_SITES.find(place => place.id === site.id)?.yaw ?? (site.kind === 'gate' ? -Math.PI / 2 : 0);
    const landing = station ? stationLanding(world, station)
      : entry ? world.cruise.outdoorLanding(entry.x, entry.z, 0)
      : world.cruise.outdoorApproach(site.x, site.z, reach, heading);
    if (!landing || (entry && Math.hypot(landing.x-entry.x, landing.z-entry.z) > reach + .001)) {
      toast('落点被占用，请沿路线靠近。', 'warning');
      return;
    }
    if (world.sanctuary) exitSanctuary();
    resetEncounter(world);
    const focusX = street ? street.npc.x : hall?.hall === 'summit' ? landing.x : site.x;
    const focusZ = street ? street.npc.z : site.kind === 'sky' ? CITY_WARP.z - 24 : site.z;
    world.cruise.placeAt(landing.x, landing.z, meadow?.yaw ?? Math.atan2(landing.x-focusX, landing.z-focusZ));
    setRiding(false);
    if (meadow) world.cruise.frameHallEntrance(meadow.tilt, meadow.zoom, true);
    if (street || animal) world.cruise.frameHallEntrance(.075,6);
    if (hall) world.cruise.frameHallEntrance();
    if (town) world.cruise.frameHallEntrance(town.id==='cloud-crown' ? -.18 : -.08, town.id==='cloud-crown' ? 18 : 11);
    const vistaView = FAR_SITES.find(place => place.id === site.id);
    if (vistaView) world.cruise.frameHallEntrance(vistaView.tilt, vistaView.zoom);
    if (site.id === 'tide-pools') world.cruise.frameHallEntrance(.37, 8);
    const route = hike ?? street ?? hall ?? (site.kind === 'sky' ? CITY_WARP
      : room ? SANCTUARY_PLACES.find(p => p.sanctuaryId === room.id)
      : GATE_PLACES.find(p => p.id === site.id) ?? FIELD_PLACES.find(p => p.id === site.id)) ?? null;
    if (hike) {
      const heading = RIDGE_HIKE[Math.max(1, hike.hike)];
      world.cruise.facePoint(heading.x, heading.z);
    }
    trackedFieldRef.current=route;
    setTrackedField(route);
    setNearbyInteraction(null);
    arrive(world.manager, site.name);
    switchSector(world, destination.id);
    dispatch({ type:'CANCEL' });
    world.saveCheckpoint();
    travelToggle.current?.close();
    setLogOpen(false);
    containerRef.current?.focus({ preventScroll:true });
  }

  function startHike() {
    if (!hikeTarget) return;
    if (stamps) return trackField(hikeTarget);
    warpToSite({ ...hikeTarget, kind: 'view' }, hikeTarget);
  }

  function chartSites(): ChartSite[] {
    const sites: ChartSite[] = [];
    for (const region of WORLD_SECTORS) {
      const { x, z } = ADVENTURE_CAMPS[region.id];
      const locked = region.stage > 1 && !learningFlow.gate1Unlocked ? '铃风' :
        region.stage > 2 && !learningFlow.gate2Unlocked ? '银叶' : '';
      sites.push({
        id: region.id, sectorId: region.id, x, z, layer: 'routes', kind: 'camp', name: ['铃风', '银叶', '星落'][region.stage - 1] + '营地',
        hint: locked ? '先通过' + locked + '渡门，解锁此处的营地。' : region.name + ' · 在营地落脚并保存进度。',
        action: '返回营地', disabled: !!locked, select: () => { travelToggle.current?.close(); setLogOpen(false); travelToCamp(region); },
      });
    }
    for (const place of GATE_PLACES) {
      const gate = ADVENTURE_GATES[place.gateIndex];
      const mastered = WORLD_ISLANDS.filter(i => i.sectorId === gate.from && game.completed[i.chapterId]).length;
      const first = place.gateIndex === 0;
      const open = first ? learningFlow.gate1Unlocked : learningFlow.gate2Unlocked;
      const cleared = first ? learningFlow.gate1SanctuaryCleared : learningFlow.gate2SanctuaryCleared;
      const need = first ? '萤晶洞窟' : '银叶秘境';
      sites.push({
        ...place, sectorId: gate.from, layer: 'routes', kind: 'gate', name: first ? '铃风渡门' : '银叶渡门',
        hint: open ? place.name + ' · 已开启' : `点亮遗迹 ${Math.min(mastered, gate.required)}/${gate.required} · ${need}${cleared ? '已通关' : '未通关'}`,
        action: '追踪渡门', select: () => trackField(place),
      });
    }
    sites.push({...CITY_WARP, x: PLATFORMS.center.x, z: PLATFORMS.center.z, arrival: CITY_WARP.landing,
      layer:'routes',kind:'sky',action:'追踪风桥',
      hint:windObjective(game.windSignals)+'。'+CITY_WARP.hint, select:()=>trackField(CITY_WARP)});
    for (const place of SETTLEMENTS) sites.push({
      ...place, layer: 'routes', kind: 'hall', arrival: place.landing,
      action: place.id === 'bell-market' ? '追踪集市' : '追踪王城', select: () => trackField(place),
    });
    for (const place of HALL_STOPS) sites.push({
      ...place, layer: 'routes', kind: 'hall', arrival: place.landing,
      hint:(game.hallSeals[place.hall]===MECHANISMS[place.hall].stages.length ? '已获'+MECHANISMS[place.hall].seal+' · ' : '')+place.hint,
      action: '追踪城门', select: () => trackField(place),
    });
    for (const place of EXPEDITION_PLACES) sites.push({
      ...place, layer: 'routes', kind: 'view', hint: '沿南境步道走向观景台，金色虚线标出山道。',
      action: '追踪步道', select: () => trackField(place),
    });
    sites.push({
      ...HARBOR_MEADOW, layer:'routes', kind:'view',
      hint:'沿着湖畔的野花走上山坡，向西眺望帆船和城堡。',
      action:'追踪风景', select:()=>trackField(HARBOR_MEADOW),
    });
    for (const place of FRONTIER_SITES) {
      const species = ROAMING_SPOTS.filter(spot=>spot.siteId===place.id)
        .map(spot=>expandedSpeciesById(spot.speciesId)?.name).filter(Boolean);
      const hint=place.hint ?? (place.shore ? '西海群岛 · 乘风越过浅海，在岛上的高地降落。' : `群山观景点 · 海拔 ${Math.round(place.y)} 米，沿山脊飞行。`);
      sites.push({
        ...place, layer:'routes', kind:'view',
        hint:species.length ? `出没 · ${species.join('、')}。${hint}` : hint,
        action:'追踪风景', select:()=>trackField(place),
      });
    }
    for (const def of SANCTUARIES) {
      const unlock = getSanctuaryUnlockState(def, game);
      sites.push({
        id: def.id, sectorId: def.sectorId, x: def.entryX, z: def.entryZ, name: def.name, layer: 'routes', kind: 'grotto',
        arrival: { ...sanctuaryApproach(def, 3.5), name: '秘境入口' },
        hint: unlock.unlocked ? def.subtitle + ' · ' + COMPANION_ABILITY_LABELS[def.requiredAbility] : unlock.reason ?? '入口封印中',
        action: '前往入口', select: () => visitSanctuary(def),
      });
    }
    for (const island of WORLD_ISLANDS) sites.push({
      id: island.id, sectorId: island.sectorId, x: island.position[0], z: island.position[2], name: island.stationName,
      chapter: island.chapterId, layer: 'ruins', kind: 'ruin',
      hint: island.title + (game.completed[island.chapterId] ? ' · 已点亮' : ' · 待探索'),
      action: '前往遗迹', select: () => { setLogOpen(false); approachIsland(island); },
    });
    for (const site of WILD_HABITATS) sites.push({
      ...site, layer: 'wild', kind: 'wild', hint: (companionById(site.petId)?.name ?? '野生伙伴') + ' · ' + site.cue,
      action: '追踪栖地', select: () => trackField(site),
    });
    for (const trial of FIELD_TRIALS) sites.push({
      ...trial, layer: 'trials', kind: 'trial', action: '抵达起点', select: () => visitField(trial),
    });
    for (const site of sites) {
      if (site.kind === 'camp') continue;
      const area = WORLD_SECTORS.find(s => s.id === site.sectorId);
      site.warpLocked = !area || (area.stage > 1 && !learningFlow.gate1Unlocked) || (area.stage > 2 && !learningFlow.gate2Unlocked);
      site.warp = () => warpToSite(site);
    }
    // Revisit each earned stamp independently. Only the next unstamped
    // marker can start/continue a hike. Walking still earns each stamp.
    for (const stop of RIDGE_HIKE) {
      const visited = stop.hike < stamps;
      const next = stop === hikeTarget;
      sites.push({
        ...stop, layer: 'hike', kind: 'view',
        hint: hikeTarget
          ? `风信远足 ${stamps}/${RIDGE_HIKE.length} · 步行到${hikeTarget.name}集章，集齐得 ${HIKE_REWARD} 碎片。${stop.hint}`
          : `风信远足已完成 · ${HIKE_REWARD} 回响碎片已领取。${stop.hint}`,
        action: visited ? '已集印章' : !next ? '先集前站印章' : stamps ? '追踪本站' : '从垭口出发',
        select: () => { if (next) startHike(); }, disabled: !next,
        warp: visited ? () => warpToSite({ ...stop, kind: 'view' }, hikeTarget) : undefined,
      });
    }
    return sites;
  }
  const mapPanel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!logOpen) {
      setLedger(null);
      return;
    }
    travelToggle.current?.close();
    const opener = document.activeElement;
    const panel = mapPanel.current;
    const covered = [...(panel?.parentElement?.children ?? [])].filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el !== panel && !el.inert);
    for (const element of covered) element.inert = true;
    panel?.querySelector<HTMLButtonElement>('.rpg-close')?.focus({preventScroll:true});
    return () => {
      for (const element of covered) element.inert = false;
      if (opener instanceof HTMLElement && (panel?.contains(document.activeElement) || document.activeElement === document.body)) {
        requestAnimationFrame(() => {
          if (document.activeElement !== document.body) return;
          const fallback = hudRef.current?.querySelector<HTMLElement>('.chart-shortcut') ?? containerRef.current;
          (opener.isConnected && opener.getClientRects().length ? opener : fallback)?.focus({preventScroll:true});
        });
      }
    };
  }, [logOpen]);
  const touchMove = useCallback((x: number, z: number) => worldRef.current?.cruise.setMoveInput(x, z), []);
  const touchSprint = useCallback((active: boolean) => worldRef.current?.cruise.setSprintInput(active), []);
  const jump = useCallback(() => {
    if (!modalOpenRef.current) worldRef.current?.cruise.jump();
  }, []);
  const dodge = useCallback(() => {
    if (!modalOpenRef.current && worldRef.current?.cruise.dodge()) audio.cue('dodge');
  }, [audio]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || rosterOpen.current || duelView.current) return;
      if (fieldPanelOpen) return;
      if (transfer.current) {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelCrossing();
        }
        return;
      }
      if (photoMode) {
        if (event.key === 'Escape' || event.key.toLowerCase() === prefs.keys.photo) setPhotoMode(false);
        return;
      }
      if (trainingId) {
        if (event.key === 'Escape') closeTraining();
        return;
      }
      if (activeKnowledge) {
        if (event.key === 'Escape') closeKnowledge();
        return;
      }
      if (event.key === 'Escape' && wildEncounter) {
        closeWildEncounter();
        return;
      }
      if (event.key === 'Escape' && capturePet) {
        setCaptureId(null);
        return;
      }
      if (event.key === 'Escape' && lessonStation) {
        closeStationLesson();
        return;
      }
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (event.key.toLowerCase() === 'm' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey &&
          !event.repeat && !Object.values(prefs.keys).includes('m') &&
          (logOpen || (!modalOpenRef.current && canUseChart(phaseRef.current)))) {
        event.preventDefault();
        setLogOpen(!logOpen);
        return;
      }
      if (event.key === 'Escape') {
        if (logOpen) {
          setLogOpen(false);
          return;
        }
        if (localCheck) {
          setStationCheck(null);
          document.querySelector<HTMLButtonElement>('.world__island-actions button[aria-expanded]')?.focus({ preventScroll: true });
          return;
        }
        if (activeNpc) {
          setActiveNpc(null);
          return;
        }
        if (forgeOpen) {
          setForgeOpen(false);
          return;
        }
        if (breakingEnemy) {
          handleCombatRetreat(breakingEnemy);
          return;
        }
        if (travelToggle.current?.close(true)) return;
        if (worldRef.current?.trial.id) {
          leaveField();
          return;
        }
        if (worldRef.current?.cruise.landGlide() || worldRef.current?.cruise.cancelCompanionFlight()) return;
        if (trackedField) {
          leaveField();
          return;
        }
        if (machine.phase === 'approaching') backToCruise();
        else if (worldRef.current?.lockedEnemyId) disengage();
        else setLogOpen(true);
        return;
      }

      if (modalOpenRef.current || captureVisible) return;

      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if ((event.key === ' ' || event.code === 'Space') && worldRef.current?.cruise.gliding) return;
      if (event.key.toLowerCase() === prefs.keys.strike && phaseRef.current !== 'cockpit') {
        if (target?.closest('button')) return;
        event.preventDefault();
        sendPetRef.current();
        return;
      }

      const lower = event.key.toLowerCase();
      if (lower === prefs.keys.photo && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        setPhotoStatus('');
        setPhotoMode(true);
        return;
      }
      if (lower === prefs.keys.ride && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        toggleRiding();
        return;
      }
      if (lower === prefs.keys.companion && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        useCompanionAbility();
        return;
      }
      if (lower === prefs.keys.jump && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        jump();
        return;
      }
      if (lower === prefs.keys.dodge && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        dodge();
        return;
      }
      if (lower === prefs.keys.stations) {
        event.preventDefault();
        openLocalStation();
        return;
      }
      if (lower === prefs.keys.workshop) {
        event.preventDefault();
        setForgeOpen((v) => !v);
        return;
      }
      if (lower === prefs.keys.interact) {
        event.preventDefault();
        if (!event.repeat) interact();
        return;
      }
      if (event.key === 'Backspace' && machine.phase !== 'cockpit') {
        const world = worldRef.current;
        if (world?.cruise.canGoBack) {
          event.preventDefault();
          if (world.trial.id) leaveField();
          world.cruise.goBack();
          dispatch({ type: 'CANCEL' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    machine.phase,
    fieldPanelOpen,
    cancelCrossing,
    backToCruise,
    lessonStation,
    openLocalStation,
    closeStationLesson,
    activeKnowledge,
    closeKnowledge,
    trainingId,
    closeTraining,
    activeNpc,
    forgeOpen,
    breakingEnemy,
    localCheck,
    handleCombatRetreat,
    logOpen,
    capturePet,
    captureVisible,
    wildEncounter,
    closeWildEncounter,
    trackedField,
    leaveField,
    useCompanionAbility,
    toggleRiding,
    photoMode,
    prefs.keys,
    disengage,
    selectedIsland,
    lockedTarget,
    interact,
    jump,
    dodge,
  ]);

  // Keyboard and touch use the same outdoor party, compass and ability.
  // Keep input modality separate from presentation (no joystick on PC).
  const travelAbility = activeCompanion && !capturePet && !wildEncounter && !engagedEnemy && !logOpen && !selectedIsland && (
    <div className="world__companion-actions" data-hand aria-label="同行伙伴">
      <FlightClimb feedback={companionFeedback} climb={climb} />
      <FlightReadout feedback={companionFeedback}
        caption={activeCompanion.name+' · 训练 '+game.companions[activeCompanion.id]+' 阶'} />
      <CompanionAbilityButton ability={activeCompanion.ability} feedback={companionFeedback} label={COMPANION_ABILITY_LABELS[activeCompanion.ability]}
        activate={useCompanionAbility} />
    </div>
  );
  const weekly = weeklyStudy();
  const canCompete = playtest || !currentQuest && !missingKnowledge(KNOWLEDGE_REQUIREMENTS.competition, game.knowledge);
  const questRegion = questArea !== sector.id ? WORLD_SECTORS.find((region) => region.id === questArea) : undefined;
  const trialHint = (site: Trial) => {
    const pet = activeCompanion?.ability === site.ability ? activeCompanion
      : MODEL_COMPANIONS.find((entry) => fieldAbility(entry,game.evolutionStages) === site.ability && game.companions[entry.id]);
    return pet ? `与${pet.name}${game.fieldTrials[site.id] ? '复练' : '试炼'}` : '寻找当地伙伴';
  };
  let prompt: { label: string; name: string } | undefined;
  if (nearbyInteraction) {
    switch (nearbyInteraction.kind) {
      case 'lodge': {
        const {use,name}=nearbyInteraction.target;
        prompt={name,label:use==='companions'?'照看伙伴':use==='forge'?'打开工坊':'查看旅图'};
        break;
      }
      case 'wind': {
        const item=nearbyInteraction.target;
        prompt={name:item.name,label:item.key==='dial'?'选择 '+item.value:item.key==='north'?'读取风衡':'采集风速'};
        break;
      }
      case 'hall': {
        const key=nearbyInteraction.target.hall;
        const steps=game.hallSeals[key]??0;
        const mechanism=MECHANISMS[key];
        const label=steps===mechanism.stages.length?'再次练习':steps>0?'继续校准':'校准机关';
        prompt={label,name:mechanism.name};
        break;
      }
      case 'field': {
        const site = nearbyInteraction.target;
        const label = 'petId' in site ? (game.capturedCompanions[site.petId] ? '默契合练' : '接近伙伴') : trialHint(site);
        prompt = { label, name: site.name };
        break;
      }
      case 'gate': {
        const index = nearbyInteraction.target;
        const gate = ADVENTURE_GATES[index];
        const open = index === 0 ? learningFlow.gate1Unlocked : learningFlow.gate2Unlocked;
        prompt = { label: open ? '通行' : '开启条件',
          name: `渡门 · ${WORLD_SECTORS.find((region) => region.id === gate.to)?.name}` };
        break;
      }
      case 'sanctuary': {
        const def = nearbyInteraction.target;
        const unlock = getSanctuaryUnlockState(def, game);
        const cleared = Boolean(game.sanctuaries[def.id]?.cleared);
        prompt = {
          label: !unlock.unlocked ? '封印未解' : cleared ? '重访秘境' : '踏入秘境',
          name: `${def.name} · ${def.subtitle}`,
        };
        break;
      }
      case 'sanctuary-exit':
        prompt = { label: '返回群岛', name: `离开${nearbyInteraction.target.name}` };
        break;
      case 'enemy': prompt = { label: '迎战', name: nearbyInteraction.target.name }; break;
      case 'wildling': {
        const spot=nearbyInteraction.target;
        const level=regionById(spot.regionId)?.requiredLevel ?? 1;
        prompt={label:level>game.level ? 'Lv.'+level+' 可接近' : '接近',name:expandedSpeciesById(spot.speciesId)?.name ?? '野生精灵'};
        break;
      }
      case 'citizen': prompt = { label: speaking ? '道别' : hostsByPerson.has(nearbyInteraction.target) ? '委托' : '交谈', name: nearbyInteraction.target.name }; break;
      case 'npc': prompt = { label: '交谈', name: nearbyInteraction.target.name }; break;
      case 'trail':
        prompt = { label: '跟随足迹', name: `${companionById(nearbyInteraction.target.petId)?.name}出没` }; break;
      case 'station': {
        const lesson = knowledgeByStation(nearbyInteraction.target.chapterId);
        const sensed = activeCompanion?.id === FOUNDATION_ID && lesson && !game.knowledge[lesson.id];
        prompt = { label: sensed ? '启灵感知到试炼' : '查看遗迹', name: nearbyInteraction.target.stationName };
        break;
      }
    }
  }
  const radarStations = useMemo(
    () => WORLD_ISLANDS.map((def) => ({ def, ...projectRadar(def.position[0], def.position[2]) })),
    [],
  );
  const radarNpcs = useMemo(
    () => WORLD_NPCS.map((def) => ({ def, ...projectRadar(def.position[0], def.position[2]) })),
    [],
  );
  const radarEnemies = useMemo(
    () => WORLD_ENEMIES.map((def) => ({ def, ...projectRadar(def.patrolCenter[0], def.patrolCenter[2]) })),
    [],
  );

  if (!webgl) {
    return <FlatAtlas requested={route.name === 'world' ? route.node : undefined} completed={game.completed} next={learningFlow.nextStation?.chapterId}
      software={softwareOnly.current} retry={() => { tryThree.current = true; setWebgl(true); }} />;
  }

  const weatherStrip = !sanctuaryHud && (
    <div className="world__weather-strip sky-clock" role="group" aria-label="切换昼夜">
      {CLOCKS.map(w=><button key={w.key} type="button"
        className={'world__weather-pill'+(timeOfDay===w.key?' is-active':'')}
        aria-pressed={timeOfDay===w.key} title={'切换至'+w.name} onClick={()=>changeClock(w.key)}>
        <MenuIcon name={w.icon}/><span>{w.name}</span>
      </button>)}
      <span className="sky-clock__district" title="天气随所在地变化">
        <MenuIcon name={weather}/>{district}
      </span>
    </div>
  );

  const pocketRoute = minimal && !trialActive;
  const fieldRoute = !sanctuaryHud && trackedField && !wildEncounter && !captureVisible && !logOpen && !forgeOpen && !engagedEnemy && !activeNpc && !breakingEnemy && !selectedIsland && (
    <section key={trackedField.id} data-wind-signals={'sky' in trackedField?game.windSignals:undefined} className={pocketRoute ? "field-guide" : "world__main-objective world__field-route"} aria-label="野外探索目标">
      {pocketRoute && <FoldButton className="field-guide__handle" label={trackedField.name+"路线"} controls="field-directions field-actions">
        <span>{'hike' in trackedField && `风信 ${stamps}/${RIDGE_HIKE.length} · 步行到`}{trackedField.name}</span>
      </FoldButton>}
      <span className="world__objective-arrow" aria-hidden="true" ref={questArrowRef}>↑</span>
      <div id="field-directions"><strong>{trackedField.name} · <span ref={questDistanceRef} /></strong>
        <small>{'sanctuaryId' in trackedField ? '顺着入口光印靠近秘境，互动进入'
          : 'hike' in trackedField ? `风信远足 ${stamps}/${RIDGE_HIKE.length} · 步行到路标自动集章`
          : 'sky' in trackedField ? windObjective(game.windSignals)
          : 'street' in trackedField ? '进城沿蓝色箭头找'+trackedField.npc.name+'，靠近后互动'
          : 'hall' in trackedField || 'halfX' in trackedField ? trackedField.hint
          : 'trailStart' in trackedField ? '沿石径登上观景台'
          : trackedField.id === HARBOR_MEADOW.id ? '沿罗盘走向湖边，在花坡上向西看'
          : 'yaw' in trackedField ? '沿罗盘方向飞行，到达观景点上空后降落'
          : 'gateIndex' in trackedField ? '沿指向找到渡门，靠近后互动'
          : 'petId' in trackedField ? '沿地面足迹到栖地，再互动'
            : trialActive ? <TrialAbilityHint feedback={companionFeedback} trial={trackedField} />
              : <>走到起点光环<span className="world__key-hint"> [F]</span>，再互动</>}</small>
        <small className="world__detour-cue" ref={questDetourRef} hidden>沿箭头绕开前方障碍</small>
      </div>
      <div id="field-actions" className="world__objective-actions">
        {!trialActive && !('hike' in trackedField) && !('yaw' in trackedField) && !('trailStart' in trackedField) && !('halfX' in trackedField) && !('hall' in trackedField) && !('sky' in trackedField) && <Button size="sm" variant="ghost" onClick={() => {
          if ('sanctuaryId' in trackedField) {
            const def = sanctuaryById(trackedField.sanctuaryId);
            if (def) visitSanctuary(def);
          } else if ('gateIndex' in trackedField) visitGate(trackedField);
          else visitField(trackedField);
        }}>
          {'sanctuaryId' in trackedField ? '抵达秘境' : 'gateIndex' in trackedField ? '抵达渡门' : 'petId' in trackedField ? '抵达栖地' : '前往起点'}
        </Button>}
        <Button size="sm" variant="ghost" onClick={leaveField}>
          {trialActive ? '退出试炼' : currentQuest ? '返回主线' : '取消追踪'}
        </Button>
      </div>
    </section>
  );

  const isSelectedDone = selectedIsland ? Boolean(game.completed[selectedIsland.chapterId]) : false;

  return (
    <div className="world world--adventure" data-land={sectorId} data-clock={timeOfDay} data-weather={weather} data-field-ui={handHeld || undefined} data-playtest={playtest || undefined} data-panels={minimal ? 'folded' : 'expanded'} data-colors={prefs.colors} style={{ "--world-captions": prefs.captions } as CSSProperties} data-photo={photoMode ? "active" : undefined} data-phase={machine.phase} data-wild={wildEncounter ? 'active' : undefined}>
      <div ref={containerRef} className="world__canvas" tabIndex={-1} aria-label="群岛探索场景" />
      {display !== 'ready' && <div className="world__context-note" role="status">
        <span>{display==='lost'?'画面暂时中断，旅程已暂停':'正在恢复画面，稍候即可继续'}</span>
      </div>}
      {wildEncounter && !practicing && (
        <WildCapture ref={wildControls} key={wildEncounter.id} habitat={wildEncounter} onClose={closeWildEncounter}
          onPractice={playtest ? ()=>setPracticing(true) : undefined}
          onStep={(progress, angle) => {
            if (wildEncounter.id==='seed-hollow') audio.ringSeed(SEED_MELODY[Math.round(progress*SEED_MELODY.length)-1]);
            worldRef.current?.fieldSites.setCaptureProgress(wildEncounter.id, progress, angle);
          }}
          onCapture={(proof) => {
            if (!captureWildCompanion(wildEncounter.id, proof)) return;
            const world = worldRef.current;
            if (world) world.companionGuardUntil = 0;
            closeWildEncounter();
            setTrackedField(FIELD_TRIALS.find((site) => site.sectorId === wildEncounter.sectorId) ?? null);
            recruitmentNotice.current = toast(`${companionById(wildEncounter.petId)?.name}与你同行 · 附近有训练试炼`, 'success');
          }} />
      )}
      {wildEncounter && practicing && (
        <HabitatVisit ref={wildControls} key={wildEncounter.id} site={wildEncounter}
          best={game.habitatVisits[wildEncounter.id] ?? 0} onClose={closeWildEncounter}
          onSound={sound=>typeof sound==='number' ? audio.ringSeed(sound)
            : audio.cue(sound==='done'?'learn':sound==='miss'?'drip':'ui')}
          onAct={respondToVisit}
          onTrail={()=>{
            const trial = FIELD_TRIALS.find(t=>t.sectorId===wildEncounter.sectorId);
            closeWildEncounter();
            if (trial) trackField(trial);
          }} />
      )}
      {/* T02 · 区域选择浮层（仅在没有进行中的遭遇时显示） */}
      {regionPick && !wildMeet && (
        <RegionPicker level={game.level} onPick={exploreRegion} onClose={() => setRegionPick(false)} />
      )}
      {wildMeet && !worldBattle && (
        <Dialog open bodyScroll onClose={closeWildMeet} title="野外遭遇" closeOnBackdrop={false}>
          <WildEncounterPanel
            key={wildMeet.seed}
            encounter={wildMeet}
            inventory={game.inventory}
            boxFull={rosterPetCount >= ROSTER_BOX_CAP}
            onBattle={rosterPetCount && !battleWeaken ? startWorldBattle : undefined}
            currentHp={battleWeaken?.hp}
            maxHp={battleWeaken?.maxHp}
            onOutcome={(outcome) => {
              const animal = roamingSource.current;
              if (animal && outcome.result === 'fled') worldRef.current?.roamingPets.retire(animal.id);
              if (outcome.result !== 'caught') return;
              const result = captureWildPet(wildMeet, outcome.itemId);
              if (!result.ok) toast(result.reason ?? '收服失败', 'warning');
              else {
                if (animal) worldRef.current?.roamingPets.retire(animal.id);
                toast(`收服了 ${expandedSpeciesById(result.pet!.speciesId)?.name ?? '伙伴'}！已加入伙伴仓库`, 'success');
              }
            }}
            onClose={closeWildMeet}
            onExplore={roamingSource.current ? undefined : () => exploreRegion(wildMeet.regionId)}
          />
        </Dialog>
      )}
      {/* 野战首发与换人同步场景合体，DuelView 负责知识伙伴对战。
          impact（落数值）与 finish（进下一拍）由定时器驱动，页面卸载时清理。 */}
      {worldBattle && <WorldBattlePanel initial={worldBattle} pets={battlePets} onFusionChange={changeBattleFusion}
        onBeat={(beat, impact, finish) => {
          if (worldBeatTimer.current) window.clearTimeout(worldBeatTimer.current);
          audio.cue(beat.source === 'foe' ? 'hit' : 'ability');
          worldBeatTimer.current = window.setTimeout(() => {
            impact?.();
            worldBeatTimer.current = window.setTimeout(() => {
              worldBeatTimer.current = null;
              finish?.();
            }, 380);
          }, 300);
        }}
        onVictory={finishWorldBattle}
        onLeave={() => finishWorldBattle()} />}
      {/* 任务16 · 训练师挑战面板：战斗状态与结算全部在面板内自管（recordTrainerVictory 落盘）；
          本层只驱动 beat 节奏并接 audio 提示（与 worldBattle 同一拍机制，定时器独立）。 */}
      {trainerPanel && <TrainerPanel onFusionChange={changeLeagueFusion} onClose={closeTrainerPanel}
        onBeat={(beat, impact, finish) => {
          if (trainerBeatTimer.current) window.clearTimeout(trainerBeatTimer.current);
          audio.cue(beat.damage > 0 ? 'hit' : 'ability');
          trainerBeatTimer.current = window.setTimeout(() => {
            impact?.();
            trainerBeatTimer.current = window.setTimeout(() => {
              trainerBeatTimer.current = null;
              finish?.();
            }, 380);
          }, 300);
        }} />}
      <div ref={trialNoticeRef} className="world__trial-notice" role="status" aria-live="polite" aria-atomic="true" />

      {duel && <PetBattlePanel initial={duel}
        onBeat={(beat, impact, finish) => {
          const view = duelView.current;
          if (!view) return;
          view.animate(beat, () => {
            impact?.();
            audio.cue(beat.source==='foe'?'hit':'ability');
          }, finish);
        }}
        onVictory={()=>finishDuel(true)} onLeave={()=>finishDuel(false)} />}
      <div hidden={Boolean(crossing || duel || worldBattle || lessonStation || activeNpc || activeKnowledge || breakingEnemy || trainingId)}>
      {/* Center Minimal Sci-Fi Targeting Crosshair */}
      {machine.phase !== 'cockpit' && !modalOpenRef.current && (
        <div ref={reticleRef} className="world__reticle" data-locked="false" data-firing="false" aria-hidden="true">
          <i />
        </div>
      )}

      {/* Zero-GC Screen-Space Pins: 4 Sanctuaries + Field Sites + 21 Stations + 6 NPCs + 15 Monsters/Bosses */}
      <div className="world__pins" aria-label="群岛地标导航" hidden={Boolean(sanctuaryHud)}>
        {SANCTUARIES.map((s) => {
          const unlock = getSanctuaryUnlockState(s, game);
          const cleared = Boolean(game.sanctuaries[s.id]?.cleared);
          return (
            <button
              key={`sanctuary-${s.id}`}
              type="button"
              hidden
              className={`world__pin world__pin--sanctuary ${!unlock.unlocked ? 'is-locked' : ''} ${cleared ? 'is-done' : ''}`}
              ref={(el) => { if (el) pinElsRef.current.set(`sanctuary-${s.id}`, el); else pinElsRef.current.delete(`sanctuary-${s.id}`); }}
              onClick={() => visitSanctuary(s)}
              title={s.discoveryCue}
            >
              <span aria-hidden="true">{!unlock.unlocked ? '🔒' : cleared ? '✦' : '◈'}</span>
              <span>{s.name}</span>
            </button>
          );
        })}
        {trackedField && 'hike' in trackedField && (
          <button key={trackedField.id} type="button" className="world__pin world__pin--field" hidden
            ref={el => { if (el) pinElsRef.current.set(trackedField.id,el); else pinElsRef.current.delete(trackedField.id); }}
            onClick={() => toast(trackedField.hint)}>
            <span aria-hidden="true">{trackedField.hike + 1}</span><span>{trackedField.name}</span>
          </button>
        )}
        {FIELD_PLACES.map((place) => (
          <button key={place.id} type="button" className="world__pin world__pin--field" hidden
            ref={(el) => { if (el) pinElsRef.current.set(place.id, el); else pinElsRef.current.delete(place.id); }}
            onClick={() => visitField(place)}>
            <span aria-hidden="true">{'petId' in place ? '♧' : '◇'}</span>
            <span>{place.name}</span>
          </button>
        ))}
        {WORLD_ISLANDS.map((island) => {
          const done = Boolean(game.completed[island.chapterId]);
          const active = machine.islandId === island.id;
          return (
            <button
              key={island.id}
              ref={(el) => {
                if (el) pinElsRef.current.set(island.id, el);
                else pinElsRef.current.delete(island.id);
              }}
              type="button"
              hidden
              className={`world__pin ${done ? 'is-done' : ''} ${active ? 'is-active' : ''}`}
              onClick={() => approachIsland(island)}
              title={island.stationName}
            >
              <span className="world__pin-dot" aria-hidden="true" />
              <span className="world__pin-id">{island.chapterId}</span>
              <span className="world__pin-title">{island.stationName}</span>
            </button>
          );
        })}

        {WORLD_NPCS.map((npc) => {
          const talked = Boolean(game.talkedNpcs[npc.id]);
          return (
            <button
              key={npc.id}
              ref={(el) => {
                if (el) pinElsRef.current.set(npc.id, el);
                else pinElsRef.current.delete(npc.id);
              }}
              type="button"
              hidden
              className={`world__pin world__pin--npc ${talked ? 'is-done' : ''} ${currentQuest?.target.id === npc.id ? 'is-objective' : ''}`}
              onClick={() => approachNpc(npc)}
              title={npc.role}
            >
              <span className="world__pin-icon">{talked ? '✓' : '💬'}</span>
              <span className="world__pin-title">{npc.name}</span>
            </button>
          );
        })}

        {WORLD_ENEMIES.map((enemy) => (
          <button
            key={enemy.id}
            ref={(el) => {
              if (el) pinElsRef.current.set(enemy.id, el);
              else pinElsRef.current.delete(enemy.id);
            }}
            type="button"
            hidden
            className={`world__pin world__pin--enemy ${enemy.isBoss ? 'is-boss' : ''} ${
              lockedTarget?.id === enemy.id ? 'is-active' : ''
            } ${currentQuest?.target.id === enemy.id ? 'is-objective' : ''}`}
            onClick={() => engageEnemy(enemy)}
            title={enemy.lore}
          >
            <span className="world__pin-icon">{enemy.isBoss ? '👑' : '👾'}</span>
            <span className="world__pin-id">LV.{enemy.level}</span>
            <span className="world__pin-title">{enemy.name}</span>
          </button>
        ))}
      </div>

      {ready && showTiming && worldRef.current && !photoMode && !crossing && !fieldPanelOpen &&
        !duel && !wildEncounter && !activeNpc && !activeKnowledge && !lessonStation && !activeHall &&
        !forgeOpen && !logOpen && !trainingId && !breakingEnemy && !captureVisible && !selectedIsland &&
        <FrameMeter manager={worldRef.current.manager} close={()=>setShowTiming(false)}/>}
      {/* Top AAA Action-RPG Command HUD */}
      {!activeHall && ready && !crossing && !duel && !wildEncounter && !activeNpc && !activeKnowledge && !lessonStation && !forgeOpen && !logOpen && !trainingId && !breakingEnemy && !captureVisible && !selectedIsland && !engagedEnemy &&
        !trialActive && !photoMode && !showCampaignEnding && <>
        {(!handHeld || minimal || sanctuaryHud) && <FieldParty active={travelingId} order={game.battleOrder} ranks={game.companions}
          feedback={companionFeedback} roster={()=>setRosterOpen(true)}
          switchPet={id=>{
            const world = worldRef.current;
            if (!world || world.trial.id || world.cruise.companionFlying || world.lockedEnemyId ||
                modalOpenRef.current || !getGameSnapshot().companions[id]) return false;
            equipFromRoster(id);
            return true;
          }}/>}
        {!sanctuaryHud && minimal && !fieldPanelOpen && (trail || egg) && (
          <button className="camp-record" type="button" onClick={openCamp} title="查看巡野营地">
            {trail && <span data-ready={!trailLeft}>{expandedSpeciesById(trail.speciesId)?.name} · {trailLeft ? '还差 ' + trailLeft + ' 步' : '发现踪迹'}</span>}
            {egg && <span data-ready={!eggLeft}>暖巢 · {eggLeft ? '还差 ' + eggLeft + ' 步' : '可孵化'}</span>}
          </button>
        )}
        {!sanctuaryHud && minimal && <FieldBearing strip={bearingStrip} needle={bearingNeedle}
          distance={bearingDistance} showMap={()=>setLogOpen(true)}/>}
      </>}
      {pocketRoute && !photoMode && !activeHall && !crossing && !duel && fieldRoute}
      {!activeHall && !forgeOpen && !photoMode && !duel && !lessonStation && !activeNpc && !activeKnowledge && travelAbility}
      <header ref={hudRef} className="world__hud-top" data-room={sanctuaryHud?.id}>
        <div className="world__pilot-deck">
          <div className="world__brand-row">
            <div className="world__brand-meta">
              {!handHeld && !sanctuaryHud && (
                <button type="button" className="world__detail-switch" onClick={togglePanels}
                  aria-expanded={!minimal} aria-label={minimal ? '展开旅途详情' : '收起旅途详情'}
                  title={minimal ? '展开旅途详情' : '收起旅途详情'}>
                  <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14">
                    <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>
              )}
              <strong>{onWindDeck ? CITY_WARP.name : nearbyInteraction?.kind==='hall' ? nearbyInteraction.target.name :
                townName ? <button className="city-open" type="button" onClick={()=>openCity()} aria-label={townName+'城镇手册'}>{townName} ▾</button>
                : sector.name}</strong>
              <span className="world__phase">
                <span>{playtest ? '自由试玩' : '晴岚物语'}</span>
                <span>战力 {game.combatPower} CP</span>
                <span>净化 {game.defeatedCount}/{WORLD_ENEMIES.length}</span>
              </span>
            </div>
            <button
              type="button"
              className="world__cores-pill"
              aria-label={`打开行装工坊，拥有 ${game.cores} 回响碎片`}
              onClick={() => setForgeOpen(true)}
              title={`打开行装工坊 [${formatWorldKey(prefs.keys.workshop)}]`}
            >
              <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M2 7 6 3h8l4 4-8 10Z" stroke="currentColor" fill="#2b888e" strokeLinejoin="round" />
                <path d="m6 3 4 4-8 0zm4 4 4-4 4 4z" fill="#b2f2dc" />
                <path d="M6 7h8l-4 10z" fill="#69c8c2" />
                <path d="M6 3h8l-4 4z" fill="#ffedba" />
              </svg>
              {game.cores}
            </button>
          </div>

          <div className="world__pilot-stats">
            <span className="world__rank-chip">
              LV.{game.level} {game.rankTitle}
            </span>
            <span className="world__xp-bar" title={`经验值 ${game.xp} XP`}>
              <span style={{ width: `${Math.round(game.levelProgress * 100)}%` }} />
            </span>
            <span className="world__shield-hud" title="旅人的护势">
              <svg width="13" height="15" viewBox="0 0 14 16" aria-hidden="true">
                <path d="M7 1 13 3v4q0 5-6 8-6-3-6-8V3z" fill="var(--cyber-soft)" stroke="currentColor" strokeWidth="1.25" />
                <path d="m7 4 3.5 1v2q0 3-3.5 5z" fill="currentColor" />
              </svg>
              <span className="world__shield-track">
                <span ref={shieldFillRef} style={{ width: '100%' }} />
              </span>
              <em ref={shieldTextRef}>
                {game.maxShield}/{game.maxShield}
              </em>
            </span>
            <span className="world__speed-readout" ref={speedElRef}>
              站立
            </span>
            <span className="world__warp-tag" ref={boostBadgeRef} data-active="false">
              奔跑
            </span>
          </div>
        </div>

        {/* Center Stack: Sanctuary Minimal Stage Bar OR 3 Star-Sector Warp Pills + Live Locked Enemy/Boss Health Bar */}
        <div className="world__center-stack">
          {sanctuaryHud ? (
            <SanctuaryHUD compact={handHeld} key={sanctuaryHud.id} hud={sanctuaryHud} leave={exitSanctuary}
              select={(idx) => {
                const stage = worldRef.current?.sanctuary;
                if (!stage) return;
                stage.setMode(idx);
                setSanctuaryHud(stage.getHudSnapshot());
                containerRef.current?.focus({ preventScroll: true });
              }}
              retry={() => {
                if (worldRef.current) retrySanctuary(worldRef.current);
                containerRef.current?.focus({ preventScroll: true });
              }}>
              {sanctuaryHud.id === FORGETTING_TRIAL.sanctuary && <Button size="sm" variant="primary"
                disabled={Boolean(missingKnowledge([FORGETTING_TRIAL.prerequisite], game.knowledge))}
                onClick={openForgetting}>{game.forgettingTrialPassed ? '复练学新忘旧' : FORGETTING_TRIAL.title}</Button>}
              {(() => {
                const needed = sanctuaryHud.requiredAbility;
                const match = activeCompanion?.ability === needed
                  ? null
                  : MODEL_COMPANIONS.find((pet) => fieldAbility(pet,game.evolutionStages) === needed && game.companions[pet.id]);
                if (!match) return null;
                return (
                  <Button size="sm" variant="primary" onClick={() => equipFromRoster(match.id)}>
                    切换 {match.name} ({COMPANION_ABILITY_LABELS[needed]})
                  </Button>
                );
              })()}
            </SanctuaryHUD>
          ) : (
          <div className="world__nav-bar">
            <nav className="world__sectors" aria-label="前往地区营地">
              {WORLD_SECTORS.map((s) => {
                const secItems = WORLD_ISLANDS.filter((i) => i.sectorId === s.id);
                const secDone = secItems.filter((i) => game.completed[i.chapterId]).length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`world__sector-pill ${s.id === sector.id ? 'is-current' : ''}`}
                    onClick={() => travelToCamp(s)}
                  >
                    <span>{s.name}</span>
                    <em>
                      {secDone}/{secItems.length}
                    </em>
                  </button>
                );
              })}
            </nav>
          </div>
          )}

          {!pocketRoute && fieldRoute}
          {!sanctuaryHud && currentQuest && !trackedField && !wildEncounter && !captureVisible && !logOpen && !selectedIsland && !activeNpc && !breakingEnemy && !forgeOpen && !engagedEnemy && (
            <section key="world-objective" className="world__main-objective world__mission" aria-label="当前主线任务">
              <FoldButton key={currentQuest.step} className="world__mission-bearing" label="主线任务" controls="mission-notes mission-actions">
                {currentQuest.target.type !== 'upgrade' && (
                  <span className="world__objective-arrow" aria-hidden="true" ref={questArrowRef}>
                    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor">
                      <path d="M12 2 4 20l8-4 8 4Z"/><path d="M12 2v14l8 4Z" fill="#cf873b"/>
                    </svg>
                  </span>
                )}
                <span>主线 {currentQuest.step}/{MAIN_QUESTS.length}</span>
              </FoldButton>
              <div className="world__mission-route">
                <strong>{currentQuest.title.split(' · ').map((part, i) => (
                  <span key={i}>{i > 0 && ' · '}{part}</span>
                ))}</strong>
                <small>
                  <span className="route-target">{gateLesson && gateData ? `渡门 ${gateProgress}/${gateData.required} · 掌握 ${gateLesson.stationName}`
                    : gateSanctuary ? `通关${gateSanctuary.name}`
                    : forwardGate && gateOpen ? forwardGate.name
                      : `${questRegion ? `${questRegion.name} · ` : ''}${currentQuest.target.label}`}
                  {currentQuest.target.type !== 'upgrade' && ' · '}</span>
                  {currentQuest.target.type !== 'upgrade' && <span ref={questDistanceRef} className="route-distance" />}
                </small>
                <small className="world__detour-cue" ref={questDetourRef} hidden>沿箭头绕开前方障碍</small>
              </div>
              <MissionSwitch key={'mission-' + currentQuest.step} step={currentQuest.step} memory={questHintStep} />
              <div className="world__mission-notes" id="mission-notes">
                <small>{currentQuest.desc}</small>
                {gateLesson && <small>靠近遗迹互动，完成「验证知识」</small>}
                {gateSanctuary?.sanctuaryId === 'dawn-cavern'
                  && !MODEL_COMPANIONS.some((companion) => fieldAbility(companion,game.evolutionStages) === 'assist' && game.companions[companion.id]) && (
                  <small>可先在籽铃坡结伴，带会协击的伙伴破开晶壁。</small>
                )}
              </div>
              <div className="world__objective-actions" id="mission-actions">
                <Button size="sm" variant="ghost" onClick={() => navigate(`/chapter/${currentQuest.trialChapter}`)}>
                  章末试炼
                </Button>
                {game.knowledge.data && !game.companionTraining[FOUNDATION_ID] && game.companions[FOUNDATION_ID] === 1 && (
                  <Button size="sm" onClick={() => openTraining(FOUNDATION_ID)}>基座初训</Button>
                )}
                <Button size="sm" variant="ghost" onClick={handleFollowQuest}>
                  {currentQuest.target.type === 'upgrade' ? '打开工坊' : gateLesson ? '抵达遗迹'
                    : gateSanctuary ? '抵达秘境' : forwardGate ? '抵达渡门' : '快捷抵达'}
                </Button>
              </div>
            </section>
          )}
          {!sanctuaryHud && showCampaignEnding && (
            <section className="world__main-objective world__homecoming" aria-label="主线完成">
              <svg className="world__homecoming-mark" viewBox="0 0 44 44" aria-hidden="true">
                <circle cx="22" cy="22" r="16" fill="none" stroke="currentColor" strokeDasharray="27 6.51" strokeDashoffset="-3" />
                <path d="M22 1 26 17 38 22 26 26 22 43 18 26 6 22 18 17Z" />
                <path d="M22 10 24 22 22 34 20 22Z" fill="none" stroke="currentColor" />
                <g fill="currentColor">
                  <circle cx="22" cy="22" r="3"/><circle cx="8" cy="14" r="2.3"/>
                  <circle cx="36" cy="14" r="2.3"/><circle cx="22" cy="38" r="2.3"/>
                </g>
              </svg>
              <div role="status">
                <strong>主线完成 · 晴岚物语</strong>
                <small>三地回响已重连，旅程已记入旅图。</small>
              </div>
              <Button size="sm" variant="primary" onClick={() => {
                setEndingDismissed(true);
                setSparkComms(null);
                containerRef.current?.focus({ preventScroll: true });
              }}>继续探索</Button>
            </section>
          )}

          {capturePet && captureVisible && (
            <CompanionCapture key={capturePet.id} pet={capturePet} onClose={() => setCaptureId(null)}
              onCapture={(tuning) => {
                if (!captureCompanion(capturePet.id, tuning)) return;
                toast(`${capturePet.name}加入了伙伴名册。`, 'success');
                setCaptureId(null);
              }} />
          )}


          {sparkComms && !showCampaignEnding && !wildEncounter && !captureVisible && !trackedField && !currentQuest && !lockedTarget && !(localModel && machine.arrived) && (
            <div className={`world__spark-comms is-${sparkComms.tone}`} role="status" aria-live="polite">
              <span className="world__spark-comms-dot" aria-hidden="true" />
              <div className="world__spark-comms-body">
                <strong>{sparkComms.tag}</strong>
                <span>{sparkComms.text}</span>
              </div>
              <button
                type="button"
                className="world__spark-comms-close"
                aria-label="关闭灯灵通讯"
                onClick={() => setSparkComms(null)}
              >
                ×
              </button>
            </div>
          )}

          {lockedTarget && !wildEncounter && (!trackedField || engagedEnemy) && (!capturePet || engagedEnemy) && (
            <div className={`world__target-bar ${lockedTarget.isBoss ? 'is-boss' : ''} ${lockedTarget.broken ? 'is-broken' : ''} ${engagedEnemy ? 'is-engaged' : ''}`}>
              <div className="world__target-head">
                <strong>
                  <Icon name={lockedTarget.isBoss ? 'spark' : 'target'} size={13} className="world__target-icon" />{' '}
                  LV.{lockedTarget.level} {lockedTarget.name}
                </strong>
                <span>
                  {lockedTarget.broken ? '⚡ 护盾已碎 · 破防就绪！' : `${lockedTarget.hp} / ${lockedTarget.maxHp} · ${lockedTarget.dist}m`}
                </span>
              </div>
              <div className="world__target-hp">
                <span style={{ width: `${Math.round((lockedTarget.hp / Math.max(lockedTarget.maxHp, 1)) * 100)}%` }} />
              </div>
              <div className="world__target-actions">
                {lockedTarget.broken ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const world = worldRef.current;
                      if (world?.sanctuary?.eliteUnit?.def.id === lockedTarget.id) {
                        purifySanctuaryElite(world);
                        return;
                      }
                      const def = enemyById(lockedTarget.id);
                      if (def) setBreakingEnemy(def);
                    }}
                  >
                    {sanctuaryHud ? '✦ 原位净化异象 [F]' : '⚡ 发动知识破防终结技 [F]'}
                  </Button>
                ) : (
                  <CombatActionButton key={lockedTarget.id} engaged={engagedEnemy} inReach={lockedTarget.inReach}
                    activate={() => {
                      if (worldRef.current?.sanctuary || worldRef.current?.lockedEnemyId === lockedTarget.id) sendPet();
                      else {
                        const enemy = enemyById(lockedTarget.id);
                        if (enemy) engageEnemy(enemy);
                      }
                    }} />
                )}
                {engagedEnemy && !lockedTarget.broken && !sanctuaryHud && (
                  <Button variant="ghost" size="sm" onClick={disengage} title="脱离战斗，恢复当前任务">
                    {currentQuest ? '脱离 · 回主线' : '脱离'}
                  </Button>
                )}
                {activeCompanion &&
                  engagedEnemy && !lockedTarget.broken && (
                    <CompanionAbilityButton ability={activeCompanion.ability} feedback={companionFeedback} activate={useCompanionAbility}
                      label={activeCompanion.ability === 'flight' ? '凌空避击' : COMPANION_ABILITY_LABELS[activeCompanion.ability]} />
                  )}
                {!sanctuaryHud && (
                  <Button variant="ghost" size="sm" onClick={() => openStationLesson(lockedTarget.chapterId)}>
                    前往演示 · {lockedTarget.chapterId}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Top-Right Action Bar */}
        <div id="world-travel-actions" className="world__hud-actions" role="group" aria-label="旅行操作"
          onClick={event => {
            if ((event.target as Element).closest('.btn, .voyage-mail')) travelToggle.current?.close(true);
          }}>
          {!sanctuaryHud && (
            <>
              <button type="button" className="explore-tool chart-shortcut" aria-label="打开地图" title="地图 M"
                onClick={() => setLogOpen(true)}>
                <MenuIcon name="map"/>
                <svg viewBox="0 0 24 22" width="23" height="21" fill="none" aria-hidden="true">
                  <path d="M2 5l6-3 8 3 6-3v15l-6 3-8-3-6 3zM8 2v15M16 5v15" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
                  <path d="M5 13q3-7 7-2t7-3" stroke="currentColor" strokeDasharray="2 2"/>
                </svg>地图
              </button>
              <button type="button" className="explore-tool explore-fold" aria-expanded={!minimal}
                aria-label={minimal ? '展开侧栏' : '收起侧栏'} onClick={togglePanels}>
                <MenuIcon name={minimal ? "panels" : "close"}/>
                <svg viewBox="0 0 24 22" width="23" height="21" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <rect x="2" y="3" width="20" height="16" rx="3"/><path d="M9 3v16M5 8h1m-1 3h1"/>
                  <path d={minimal ? 'm14 8 3 3-3 3' : 'm17 8-3 3 3 3'} strokeLinecap="round" strokeLinejoin="round"/>
                </svg>{minimal ? '侧栏' : '收起'}
              </button>
              <div className="travel-pocket-title" aria-hidden="true">
                <MenuIcon name="bag"/><strong>旅行行囊</strong>
                <span>{game.completedCount}/{WORLD_ISLANDS.length} 点亮</span>
              </div>
              <TravelMenu handle={travelToggle} pause={pauseForMenu} />
            </>
          )}
          <VoyageJournal pause={pauseForReplay} />
          {!sanctuaryHud && <Button variant="ghost" className="traveller-open" size="sm"
            title={'当前角色 · ' + traveller.name} onClick={() => setChoosingTraveller(true)}>
            <MenuIcon name="traveller"/>角色选择
          </Button>}
          {!sanctuaryHud && <Button className="explore-mode" size="sm" variant="ghost"
            title={playtest ? '试玩档 · 切回冒险存档' : '冒险档 · 切换到独立的全开放试玩档'}
            onClick={switchPlayMode}><MenuIcon name="swap"/>{playtest ? '切回冒险' : '自由试玩'}</Button>}

          <Button
            variant="ghost"
            size="sm"
            onClick={openLocalStation}
            data-station-lesson-opener
          >
            <MenuIcon name="ruins"/>遗迹<span className="world__key-hint"> [{formatWorldKey(prefs.keys.stations)}]</span>
          </Button>
          {!sanctuaryHud && (
            <Button variant="ghost" size="sm" aria-pressed={riding} onClick={toggleRiding}>
              <MenuIcon name="hoof"/>{riding ? '下坐骑' : '基座骑行'} <span className="world__key-hint">[{formatWorldKey(prefs.keys.ride)}]</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setForgeOpen(true)} title={`打开行装工坊 [${formatWorldKey(prefs.keys.workshop)}]`}>
            <MenuIcon name="workshop"/>行装工坊
          </Button>
          <Button className="world__log-toggle" variant="ghost" size="sm" aria-label={`旅图 (${game.completedCount}/${WORLD_ISLANDS.length}) · 群岛地图`} aria-expanded={logOpen} aria-controls={logOpen ? "travel-log" : undefined} onClick={() => setLogOpen((v) => !v)}>
            <MenuIcon name="map"/>群岛地图<span className="field-total"> ({game.completedCount}/{WORLD_ISLANDS.length})</span>
          </Button>
          {!sanctuaryHud && <Button className="city-shortcut" variant="ghost" size="sm" title="铃帆集与云冠王城街道地图" onClick={() => openCity()}>
            <MenuIcon name="shop"/>城镇地图
          </Button>}
          {/* T02 · 野外探索入口：打开区域选择浮层（rollEncounter 只在选定区域后调用一次）。
              刻意放在「伙伴」按钮之前：5027 行附近是 T03 伙伴中心的改动区间，避免锚点冲突。 */}
          <Button variant="ghost" size="sm" aria-label="野外探索" onClick={() => setRegionPick(true)}>
            <MenuIcon name="explore"/>野外探索
          </Button>
          {!sanctuaryHud && <Button variant="ghost" size="sm" onClick={openCamp} title="寻迹、孵化与编队">
            <MenuIcon name="camp"/>巡野营地
          </Button>}
          {/* 任务16 · 训练师挑战入口：独立按钮挂载 TrainerPanel（训练师列表 + 回合战斗 + 奖励落盘）。 */}
          <Button variant="ghost" size="sm" aria-label="训练师挑战" title="挑战分区训练师与道馆馆主"
            onClick={openTrainerPanel}>
            <MenuIcon name="trainer"/>训练师
          </Button>
          <Button variant="ghost" size="sm"
            aria-label={`伙伴 (${roster.length})`} className="field-crew" onClick={() => setRosterOpen(true)}><MenuIcon name="call"/>伙伴<span className="field-total"> ({roster.length})</span></Button>
          <Button variant="ghost" size="sm" aria-label={`伙伴中心 (扩展宠物 ${rosterPetCount})`} title="图鉴 / 技能 / 进化 / 特训 / 互动 / 道馆 / 徽章 / 对战 / 排行"
            onClick={openPartnerCenter}>
            <MenuIcon name="companion"/>伙伴中心<span className="field-total"> ({rosterPetCount})</span>
          </Button>
          {captureOptions.length > 0 && !capturePet && (
            <Button variant="ghost" size="sm" className="field-capture" onClick={() => {
              if (worldRef.current?.lockedEnemyId) {
                toast('先脱离战斗，再校准伙伴信号。', 'warning');
                return;
              }
              backToCruise();
              setLogOpen(false);
              setCaptureId(captureOptions[0].id);
            }}><MenuIcon name="capture"/>可收服<span className="field-total"> ({captureOptions.length})</span></Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => {
            setPhotoStatus('');
            setPhotoMode(true);
          }}><MenuIcon name="camera"/>摄影</Button>
          <Button variant="ghost" size="sm" aria-label="切换界面主题" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            <MenuIcon name={theme === 'dark' ? 'clear' : 'moon'}/>
            <span className="travel-color-name">{theme === 'dark' ? '浅色' : '深色'}</span>
          </Button>
          <Button variant="ghost" size="sm" aria-pressed={showTiming} onClick={()=>{
            setShowTiming(value=>!value);
            travelToggle.current?.close();
          }}><MenuIcon name="timing"/>{showTiming?'关闭帧率':'帧率'}</Button>
          {handHeld && <FullscreenAction pause={pauseForReplay} />}
          <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
            <MenuIcon name="cottage"/>首页
          </Button>
          {weatherStrip && <div id="world-weather-actions">{weatherStrip}</div>}
        </div>
      </header>

      {/* Right-Side 3-Act Narrative, Spark-Ω Evolution & Directed Knowledge Flow */}
      {!sanctuaryHud && machine.phase !== 'cockpit' && !showCampaignEnding && !logOpen && !captureVisible && !wildEncounter && (
        <aside className="world__quest-box" aria-label="灯灵 觉醒协议与知识流向">
          <FoldButton className="world__quest-head" controls="learning-path" label="知识路线">
            <span>{learningFlow.currentAct.name}</span>
            <b className="world__spark-tag" title={learningFlow.companion.summary}>
              灯灵 · {learningFlow.companion.title}
            </b>
          </FoldButton>
          <div id="learning-path">
          <div className="world__flow-chain" aria-label="知识学习流向">
            {learningFlow.prevStation && (
              <>
                <button
                  type="button"
                  className="world__flow-node is-done"
                  onClick={() => approachIsland(learningFlow.prevStation!)}
                  title={`重温 ${learningFlow.prevStation.chapterId} ${learningFlow.prevStation.stationName}`}
                >
                  {learningFlow.prevStation.chapterId} ✓
                </button>
                <span className="world__flow-arrow" aria-hidden="true">→</span>
              </>
            )}
            {learningFlow.nextStation ? (
              <button
                type="button"
                className="world__flow-node is-next"
                onClick={() => approachIsland(learningFlow.nextStation!)}
                title={`前往下一站 ${learningFlow.nextStation.chapterId} ${learningFlow.nextStation.stationName}`}
              >
                {learningFlow.nextStation.chapterId} 推荐
              </button>
            ) : (
              <span className="world__flow-node is-done">21/21 完全体 ✓</span>
            )}
            {learningFlow.afterNextStation && (
              <>
                <span className="world__flow-arrow" aria-hidden="true">→</span>
                <button
                  type="button"
                  className="world__flow-node"
                  onClick={() => approachIsland(learningFlow.afterNextStation!)}
                  title={`预览后续 ${learningFlow.afterNextStation.chapterId} ${learningFlow.afterNextStation.stationName}`}
                >
                  {learningFlow.afterNextStation.chapterId}
                </button>
              </>
            )}
          </div>

          <p className="world__flow-reason">{learningFlow.bridgeReason}</p>

          <div className="world__quest-actions">
            {learningFlow.nextStation && (
              <button
                type="button"
                className="world__quest-btn"
                onClick={() => approachIsland(learningFlow.nextStation!)}
              >
                ⚡ 顺流前往 {learningFlow.nextStation.chapterId} {learningFlow.nextStation.stationName} →
              </button>
            )}
          </div>
          </div>
        </aside>
      )}

      {activeHall && nearbyInteraction?.kind==='hall' && activeHall===nearbyInteraction.target &&
        !logOpen && !forgeOpen && !photoMode && !crossing && !engagedEnemy && !duel && !trainingId &&
        !activeKnowledge && !activeNpc && !captureVisible && !wildEncounter && !selectedIsland && (
          <HallTrial key={activeHall.id} hall={activeHall.hall} saved={game.hallSeals[activeHall.hall]??0}
            companion={activeCompanion?.name}
            send={(side,correct,index)=>{
              const world=worldRef.current;
              if(!world)return;
              const source=world.foundationEquipped ? world.foundation.group :
                world.modelCompanion.group.visible ? world.modelCompanion.group : world.adventurer.group;
              world.hallSignals.send(source,side,correct,index);
              world.saveCheckpoint();
            }}
            exit={()=>{
              setActiveHall(null);
              containerRef.current?.focus({preventScroll:true});
            }}/>
        )}

      {/* Nearby NPC Quick Talk Prompt Pill */}
      {!courier && nearbyInteraction && !activeHall && prompt && !trialActive && !wildEncounter && !captureVisible && !activeNpc && !breakingEnemy && !lessonStation && !forgeOpen && !logOpen
        && !worldRef.current?.lockedEnemyId
        && !(localModel && machine.arrived) && (
        <>
        {speaking && nearbyInteraction.target === speaking && (
          <aside className="world__citizen" role="status">
            <strong>{speaking.name}</strong>
            <span>{speaking.line}</span>
            {serviceFor(speaking) && <button type="button" className="city-service" onClick={()=>offerService(serviceFor(speaking)!)}>{SERVICE_NAME[serviceFor(speaking)!]} →</button>}
          </aside>
        )}
        <NearbyActionButton
          key={`${nearbyInteraction.kind}:${typeof nearbyInteraction.target === 'number' ? nearbyInteraction.target : nearbyInteraction.target.id}`}
          returnGate={nearbyInteraction.kind === 'sanctuary-exit'}
          portal={nearbyInteraction.kind === 'sanctuary'}
          label={prompt.label}
          name={prompt.name}
          keyHint={formatWorldKey(prefs.keys.interact)}
          activate={() => interact(nearbyInteraction)}
        />
        </>
      )}

      {/* Full-screen terrain and the on-demand journal share one focus boundary. */}
      {logOpen && (
        <nav className="world__log" id="travel-log" data-tab={ledger ? "journal" : "chart"} ref={mapPanel} aria-label="群岛居民、遗迹与首领">
          <div className="world__log-head">
            <div>
              <strong>群岛旅图</strong>
              {playtest && <span className="explore-badge">自由试玩</span>}
              <p className="world__log-sub">
                LV.{game.level} {game.rankTitle} · {game.xp} XP · {game.cores} 回响碎片
                {!currentQuest && ' · 主线已完成'}
              </p>
            </div>
            <span>
              {game.completedCount}/{WORLD_ISLANDS.length} 点亮
            </span>
            <div id="travel-feedback" />
            <TravelSheetSwitch journal={ledger === true} onChange={setLedger} onCities={()=>openCity()} />
            <button type="button" className="rpg-close" aria-label="关闭旅图" onClick={() => setLogOpen(false)}>
              <Icon name="close" size={17} />
            </button>
          </div>

          <TravelChart sites={chartSites()} current={sector.id} stamps={stamps} yaw={worldRef.current?.cruise.playerYaw}
            origin={worldRef.current?.sanctuary ? undefined : worldRef.current?.cruise.getPlayerPosition()} />
          {ledger !== null && <div className="world__ledger">
          <nav className="world__log-camps" aria-label="营地快捷通行">
            {WORLD_SECTORS.map((region) => (
              <Button key={region.id} size="sm" variant="ghost" onClick={() => travelToCamp(region)}>
                {region.name}
              </Button>
            ))}
          </nav>

          <section>
            <h3>白羽雪脊 · 风信远足 ({stamps}/{RIDGE_HIKE.length})</h3>
            <button type="button" className="world__log-item" onClick={() => startHike()} disabled={!hikeTarget}>
              <span className="world__log-main">{hikeTarget ? '下一站 · ' + hikeTarget.name : '风信已送达'}
                <small>{hikeTarget ? `沿山道步行集章，集齐获得 ${HIKE_REWARD} 回响碎片。` : `${HIKE_REWARD} 回响碎片已领取`}</small>
              </span>
              <em>{!hikeTarget ? '已完成' : stamps ? '继续远足' : '从垭口出发'}</em>
            </button>
          </section>
          <section>
            <h3>知识图谱 ({Object.keys(game.knowledge).length}/{KNOWLEDGE_NODES.length})</h3>
            <ul>{KNOWLEDGE_NODES.map(node => {
              const missing = missingKnowledge(node.prerequisites, game.knowledge);
              return (
                <li key={node.id}>
                  <button type="button" className="world__log-item" disabled={Boolean(missing)}
                    onClick={() => {
                      const station = islandByChapterId(node.stationChapter);
                      setLogOpen(false);
                      if (station) approachIsland(station);
                    }}>
                    <span className="world__log-main">{node.title}
                      <small>{missing ? '前置 · ' + missing.title : node.objective}</small>
                    </span>
                    <em>{game.knowledge[node.id] ? '掌握' : missing ? '前置' : '可实践'}</em>
                  </button>
                </li>
              );
            })}</ul>
          </section>
          <section>
            <h3>{sector.name}专题委托</h3>
            <ul>{FIELD_STUDIES.filter(study => study.region === sector.id).map(study => {
              const done = game.studies[study.id];
              const evidence = study.kind === 'habitat' ? game.capturedCompanions[study.source]
                : study.kind === 'route' ? game.fieldTrials[study.source] : false;
              return (
                <li key={study.id}>
                  <button type="button" className="world__log-item" disabled={Boolean(done)} onClick={() => {
                    if (evidence) {
                      if (claimFieldStudy(study.id)) toast('图鉴已收录「' + study.title + '」。', 'success');
                      return;
                    }
                    if (study.kind === 'application') {
                      const node = knowledgeById(study.source);
                      if (node) openKnowledge(node, { studyId: study.id });
                    } else {
                      const place = study.kind === 'route' ? FIELD_TRIALS.find(route => route.id === study.source)
                        : WILD_HABITATS.find(habitat => habitat.petId === study.source);
                      if (place) trackField(place);
                    }
                  }}>
                    <span className="world__log-main">{study.title}<small>{done ? study.codex : study.hint}</small></span>
                    <em>{done ? '已收录' : evidence ? '领取' : '＋' + study.reward}</em>
                  </button>
                </li>
              );
            })}</ul>
          </section>
          <section>
            <h3>每周重温 · {weekly.nodes.filter(node => game.weekly?.completed[node.id]).length}/2</h3>
            <ul>{weekly.nodes.map(node => (
              <li key={node.id}>
                <button type="button" className="world__log-item" disabled={!playtest && !game.knowledge[node.id]}
                  onClick={() => openKnowledge(node, { weekly: true })}>
                  <span className="world__log-main">{node.title}</span>
                  <em>{game.weekly?.completed[node.id] ? '已通过' : '复练'}</em>
                </button>
              </li>
            ))}</ul>
          </section>
          <section>
            <h3>知识大赛</h3>
            <Button size="sm" disabled={!canCompete} onClick={() => openTraining(travelingId ?? FOUNDATION_ID, true)}>
              {game.competitionBest > 0 ? '最高 ' + game.competitionBest + ' 分 · 再参赛' : canCompete ? '开启终局考核' : '完成主线与七项应用试炼后开放'}
            </Button>
          </section>

          <WorldPreferences />
          <WorldSaveControls />

          <section>
            <h3>秘境探索 ({game.sanctuariesClearedCount}/{SANCTUARIES.length})</h3>
            <ul>{SANCTUARIES.map((s) => {
              const unlock = getSanctuaryUnlockState(s, game);
              const prog = game.sanctuaries[s.id];
              const status = !unlock.unlocked ? '封印中' : prog?.cleared ? `已通关 ×${prog.clears}` : '可探索';
              return <li key={s.id}>
                <button type="button" className={`world__log-item ${prog?.cleared ? 'is-done' : ''}`} onClick={() => visitSanctuary(s)}>
                  <span className="world__log-main">{s.name} · {s.subtitle}
                    <small>{!unlock.unlocked ? unlock.reason : `${COMPANION_ABILITY_LABELS[s.requiredAbility]} · 碎片 +${prog?.cleared ? s.replayShards : s.firstClearShards}`}</small>
                  </span>
                  <em>{status}</em>
                </button>
              </li>;
            })}</ul>
          </section>

          <section>
            <h3>地面渡门</h3>
            <ul>{GATE_PLACES.map((place) => {
              const gate = ADVENTURE_GATES[place.gateIndex];
              const mastered = WORLD_ISLANDS.filter((item) => item.sectorId === gate.from && game.completed[item.chapterId]).length;
              const open = place.gateIndex === 0 ? learningFlow.gate1Unlocked : learningFlow.gate2Unlocked;
              const sancOk = place.gateIndex === 0 ? learningFlow.gate1SanctuaryCleared : learningFlow.gate2SanctuaryCleared;
              const source = WORLD_SECTORS.find((region) => region.id === gate.from)?.name;
              const sancNeed = place.gateIndex === 0 ? '萤晶洞窟' : '银叶秘境';
              return <li key={place.id}>
                <button type="button" className="world__log-item" onClick={() => trackField(place)}>
                  <span className="world__log-main">{place.name}
                    <small>{source}遗迹 {Math.min(mastered, gate.required)}/{gate.required} · {sancNeed}{sancOk ? '✓' : '未通'} · {open ? '已开启' : '尚未开启'}</small>
                  </span>
                  <em>追踪</em>
                </button>
              </li>;
            })}</ul>
          </section>

          <section>
            <h3>南境观景路线</h3>
            <ul>{EXPEDITION_PLACES.map((place) => (
              <li key={place.id}>
                <button type="button" className="world__log-item" onClick={() => trackField(place)}>
                  <span className="world__log-main">{place.name}
                    <small>{WORLD_SECTORS.find((region) => region.id === place.sectorId)?.name}</small>
                  </span>
                  <em>追踪</em>
                </button>
              </li>
            ))}</ul>
          </section>

          <section>
            <h3>野外栖地与试炼</h3>
            <ul>{WILD_HABITATS.map((site) => {
              const trial = FIELD_TRIALS.find((item) => item.sectorId === site.sectorId)!;
              const owned = Boolean(game.capturedCompanions[site.petId]);
              return <li key={site.id} className="world__habitat-row">
                <button type="button" className="world__log-item" onClick={() => trackField(site)}>
                  <span className="world__log-main">{site.name} · {companionById(site.petId)?.name}
                    <small>{WORLD_SECTORS.find((item) => item.id === site.sectorId)?.name} · {owned || playtest ? `默契 ${game.habitatVisits[site.id] ?? 0} / 3 · 回访合练` : site.cue}</small></span>
                  <em>{owned ? '已结伴 · 追踪' : '追踪'}</em>
                </button>
                <button type="button" className="world__log-item" onClick={() => visitField(trial)}>
                  <span className="world__log-main">{trial.name}<small>{trial.hint}</small></span>
                  <em>{game.fieldTrials[trial.id] ? '已通过 · 抵达' : '抵达起点'}</em>
                </button>
              </li>;
            })}</ul>
          </section>
          <section>
            <h3>异象伙伴线索</h3>
            <ul>
              {MODEL_COMPANIONS.map((pet) => {
                const source = enemyById(pet.source);
                if (!source) return null;
                const owned = Boolean(game.companions[pet.id]);
                const purified = Boolean(game.defeatedEnemies[pet.source]);
                return (
                  <li key={pet.id}>
                    <button className="world__log-item" type="button" onClick={() => {
                      if (owned) {
                        setLogOpen(false);
                        setRosterOpen(true);
                      } else if (purified) {
                        if (worldRef.current?.lockedEnemyId) {
                          toast('先脱离战斗，再校准伙伴信号。', 'warning');
                          return;
                        }
                        backToCruise();
                        setLogOpen(false);
                        setCaptureId(pet.id);
                      } else engageEnemy(source);
                    }}>
                      <span className="world__log-dot" aria-hidden="true" />
                      <span className="world__log-main">{pet.name} · {pet.role}<small>{source.name}</small></span>
                      <em>{owned ? '已收服' : purified ? '可收服' : '前往挑战'}</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h3>居民授业</h3>
            <ul>
              {WORLD_NPCS.map((npc) => {
                const done = Boolean(game.talkedNpcs[npc.id]);
                return (
                  <li key={npc.id}>
                    <button
                      type="button"
                      className={`world__log-item ${done ? 'is-done' : ''}`}
                      onClick={() => {
                        setLogOpen(false);
                        approachNpc(npc);
                      }}
                    >
                      <span className="world__log-dot" />
                      <span className="world__log-main">
                        {npc.name}
                        <small>{npc.role}</small>
                      </span>
                      <em>{done ? '已授业' : '待对话'}</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h3>异象首领</h3>
            <ul>
              {WORLD_ENEMIES.filter((e) => e.isBoss).map((boss) => {
                const done = Boolean(game.defeatedEnemies[boss.id]);
                return (
                  <li key={boss.id}>
                    <button
                      type="button"
                      className={`world__log-item ${done ? 'is-done' : ''}`}
                      onClick={() => {
                        setLogOpen(false);
                        engageEnemy(boss);
                      }}
                    >
                      <span className="world__log-dot" />
                      <span className="world__log-main">
                        <b>LV.{boss.level}</b> {boss.name}
                        <small>对应第 {boss.chapterId} 章 · 碎片 +{boss.rewardCores}</small>
                      </span>
                      <em>{done ? '已净化' : '迎战'}</em>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {WORLD_SECTORS.map((s) => (
            <section key={s.id}>
              <h3>{s.name}</h3>
              <ul>
                {WORLD_ISLANDS.filter((i) => i.sectorId === s.id).map((island) => {
                  const done = Boolean(game.completed[island.chapterId]);
                  return (
                    <li key={island.id}>
                      <button
                        type="button"
                        className={`world__log-item ${done ? 'is-done' : ''}`}
                        onClick={() => {
                          setLogOpen(false);
                          approachIsland(island);
                        }}
                      >
                        <span className="world__log-dot" aria-hidden="true" />
                        <span className="world__log-main">
                          <b>{island.chapterId}</b> {island.stationName}
                          <small>{island.title}</small>
                        </span>
                        <em>{done ? '已点亮' : '前往'}</em>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          <section className="world__log-quests">
            <h3>{t('world.quest.title')}</h3>
            <ul>
              {QUESTS.map((quest) => (
                <li key={quest.id}>
                  <span>{t(quest.titleKey)}</span>
                  <span className="world__quest-stars">
                    {questRecords[quest.id] ? '⭐'.repeat(questRecords[quest.id].stars) : '—'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
          </div>}
        </nav>
      )}

      {/* Bottom Interactive Mission Deck & Tactical Radar Minimap */}
      <footer className="world__hud-bottom">
        {selectedIsland ? (
          <div className="world__island-card station-console">
            <div className="world__island-head">
              <svg viewBox="0 0 48 48" className="station-console__seal" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="24" cy="24" r="18" strokeDasharray="23 5.27" transform="rotate(9 24 24)"/>
                <path d="M24 1 29 18 46 24 29 29 24 47 19 29 2 24 19 18Z" fill="currentColor" fillOpacity=".13"/>
                <path d="m24 11 4 13-4 13-4-13Z" fill="currentColor" stroke="none"/>
                <circle cx="24" cy="24" r="5" fill="var(--world-glass)"/>
                <circle cx="24" cy="24" r="2" fill="currentColor" stroke="none"/>
              </svg>
              <div>
                <span className="world__station-code">
                  遗迹 {selectedIsland.chapterId} · {lessonTitle(selectedIsland.chapterId)}
                </span>
                <strong title={selectedIsland.title}>{selectedIsland.stationName}</strong>
              </div>
              <span className={`world__badge ${isSelectedDone ? 'is-done' : ''}`}>
                {isSelectedDone ? '已点亮 ✓' : '待点亮'}
              </span>
            </div>
            <div className="station-console__body" ref={stationBody}>
              {machine.arrived && stationKnowledge && (
                <Button size="sm" onClick={() => openKnowledge(stationKnowledge)}>
                  {game.knowledge[stationKnowledge.id] ? '复练知识试炼' : '开始应用试炼'}
                </Button>
              )}
              {machine.arrived && localModel && (
                <div className="world__model-controls">
                  <div className="world__model-caption">
                    <span>{localModel.parameter}</span>
                    <output aria-live="polite">{localModel.choices[localChoice]?.caption}</output>
                    <em
                      className={`world__explored-pill ${exploredCount >= localModel.choices.length ? 'is-full' : ''}`}
                      title="对比切换全部参数档位，观察 3D 机理如何随参数变化"
                    >
                      已对比 {exploredCount}/{localModel.choices.length}
                      {exploredCount >= localModel.choices.length ? ' ✓' : ''}
                    </em>
                  </div>
                  {localModel.choices[localChoice]?.metrics && (
                    <div className="world__model-metrics" aria-live="polite">
                      {localModel.choices[localChoice].metrics!.map((m) => (
                        <span key={m} className="world__metric-chip">
                          {m}
                        </span>
                      ))}
                    </div>
                  )}
                  {localModel.legend && <div className="world__model-legend">{localModel.legend}</div>}
                  <div className="world__model-inputs">
                    <div className="world__model-choices" role="group" aria-label={localModel.parameter}>
                      {localModel.choices.map((choice, index) => (
                        <button key={choice.label} type="button" aria-pressed={index === localChoice} onClick={() => {
                          worldRef.current?.regionalRig.setMode(index, true);
                          setStationChoice({ stationId: selectedIsland.id, index, paused: false });
                          recordExploredMode(selectedIsland.id, index, localModel.initial ?? 0);
                        }}>
                          {choice.label}
                        </button>
                      ))}
                    </div>
                    <div className="world__model-playback" role="group" aria-label="动画播放与单步控制">
                      <button
                        className="world__model-step"
                        type="button"
                        aria-pressed={Boolean(stationChoice?.paused)}
                        title="暂停或继续当前三维机理动画"
                        onClick={() => {
                          const paused = worldRef.current?.regionalRig.togglePause() ?? false;
                          setStationChoice({
                            stationId: selectedIsland.id,
                            index: localChoice,
                            paused,
                            step: paused ? stationChoice?.step : undefined,
                          });
                        }}
                      >
                        {stationChoice?.paused ? '▶ 播放' : '⏸ 暂停'}
                      </button>
                      <input type="range" className="station-console__track" ref={stationProgress}
                        min={1} max={8} step={1} defaultValue={1}
                        aria-label="定位演示步骤" onInput={event => {
                          const step = worldRef.current?.regionalRig.seekStep(event.currentTarget.valueAsNumber - 1);
                          if (step) setStationChoice({ stationId:selectedIsland.id, index:localChoice, paused:true, step });
                        }}
                      />
                      <button
                        className="world__model-step"
                        type="button"
                        aria-label="单步推进三维动画"
                        title="按 1/8 步帧精细拆解三维演示过程"
                        onClick={() => {
                          const step = worldRef.current?.regionalRig.stepMode();
                          setStationChoice({ stationId: selectedIsland.id, index: localChoice, step, paused: true });
                        }}
                      >
                        单步{stationChoice?.step ? ` ${stationChoice.step}/8` : ''}
                      </button>
                    </div>
                  </div>
                  {localModel.takeaway && <p className="world__model-takeaway">{localModel.takeaway}</p>}
                </div>
              )}
              {machine.arrived && !localModel && <span className="world__station-preview">
                {regionalLessonName(selectedIsland.sectorId)}
              </span>}
              {localCheck && (
                <fieldset className="world__model-check">
                  <legend>{selectedIsland.challenge.question}</legend>
                  {selectedIsland.challenge.options.map((option, index) => (
                    <button key={option} type="button" aria-pressed={localCheck.answer === index} aria-disabled={localCheckPassed}
                      onClick={() => {
                        if (localCheckPassed) return;
                        setStationCheck({ stationId: selectedIsland.id, answer: index });
                        if (index === selectedIsland.challenge.correct) masterStation(selectedIsland);
                      }}>
                      {option}
                    </button>
                  ))}
                  {localCheck.answer !== undefined && (
                    localCheckPassed ? (
                      <div className="world__check-result" role="status">
                        <span>✓ 验证通过 · 遗迹已点亮</span>
                        <p className="world__check-explain">{selectedIsland.challenge.explain}</p>
                        {nextFlowStation && (
                          <button
                            type="button"
                            className="world__next-flow-btn"
                            onClick={() => approachIsland(nextFlowStation)}
                          >
                            顺流前往下一站 {nextFlowStation.chapterId} {nextFlowStation.stationName} →
                          </button>
                        )}
                      </div>
                    ) : (
                      <span role="status">请对照上方参数与实时指标再试一次</span>
                    )
                  )}
                </fieldset>
              )}
            </div>
            <div className="world__island-actions">
              {localModel ? (
                <Button variant="primary" disabled={!machine.arrived} aria-expanded={Boolean(localCheck)} onClick={() => {
                  setStationCheck(localCheck ? null : { stationId: selectedIsland.id });
                }}>
                  {localCheck ? '收起验证' : '验证知识'}
                </Button>
              ) : (
                <Button variant="primary" onClick={() => openStationLesson(selectedIsland.chapterId)}>开启原位演示</Button>
              )}
              <Button variant="ghost" onClick={backToCruise}>
                继续探索
              </Button>
            </div>
          </div>
        ) : !sanctuaryHud ? (
          <div className="world__island-card world__sector-card">
            <div className="world__island-head">
              <div>
                <span className="world__station-code">旅人营地</span>
                <strong>{sector.name}</strong>
              </div>
              <span className="world__badge">
                {game.completedCount}/21 遗迹 · {game.sanctuariesClearedCount}/{SANCTUARIES.length} 秘境
              </span>
            </div>
            <div className="world__island-actions">
              <Button variant="ghost" onClick={openLocalStation}>
                遗迹 [{formatWorldKey(prefs.keys.stations)}]
              </Button>
              <Button variant="ghost" onClick={() => setForgeOpen(true)}>
                🔧 行装强化 [{formatWorldKey(prefs.keys.workshop)}]
              </Button>
              <Button variant="ghost" onClick={() => setCosmosOn((v) => !v)}>
                {cosmosOn ? '特效开' : '特效关'}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Right Column: Live 2D Tactical Radar (Stations + NPCs + Monsters + Bosses + Sanctuaries!) */}
        {!sanctuaryHud && machine.phase !== 'cockpit' && (
          <aside className="world__radar-dock" aria-label="群岛小地图">
            <FoldButton className="world__radar-head" controls="island-radar" label="群岛小地图">
              <span>群岛小地图</span>
            </FoldButton>
            <svg id="island-radar" className="world__radar-svg" viewBox="0 0 200 104" role="group" aria-label="三片地区的遗迹、居民、异象兽与观景台">
              {WORLD_SECTORS.map((region) => {
                const { rx, ry } = projectRadar(region.center[0], region.center[2]);
                return <ellipse key={region.id} cx={rx} cy={ry} rx={region.radius * 0.223} ry={region.radius * 0.159}
                  className="world__radar-ring" />;
              })}
              <line x1="8" y1={projectRadar(0, 0).ry} x2="192" y2={projectRadar(0, 0).ry} className="world__radar-axis" />
              {EXPEDITION_PLACES.map((place) => {
                const { rx, ry } = projectRadar(place.x, place.z);
                return <g key={place.id}>
                  <polyline points={radarTrail(place)} className="world__radar-trail" />
                  <g transform={`translate(${rx} ${ry})`} className="world__radar-vista" role="button" tabIndex={0}
                    aria-label={`追踪观景台 ${place.name}`} onClick={() => trackField(place)} onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        trackField(place);
                      }
                    }}>
                    <title>{place.name}</title>
                    <circle r="7" fill="transparent" stroke="none" />
                    <path d="M -3.5 2.5 0 -3.2 3.5 2.5 Z" />
                  </g>
                </g>;
              })}

              {/* 21 Stations */}
              {radarStations.map(({ def, rx, ry }) => {
                const done = Boolean(game.completed[def.chapterId]);
                const sel = machine.islandId === def.id;
                return (
                  <g
                    key={def.id}
                    className={`world__radar-dot ${done ? 'is-done' : ''} ${sel ? 'is-sel' : ''}`}
                    onClick={() => approachIsland(def)}
                  >
                    <title>{`遗迹 ${def.chapterId} ${def.stationName}`}</title>
                    <circle cx={rx} cy={ry} r={sel ? 3.8 : 2.3} />
                  </g>
                );
              })}

              {/* 6 NPC Mentors (Cyan Diamonds) */}
              {radarNpcs.map(({ def, rx, ry }) => (
                <g
                  key={def.id}
                  className="world__radar-npc"
                  transform={`translate(${rx} ${ry})`}
                  onClick={() => approachNpc(def)}
                >
                  <title>{`导师 ${def.name}`}</title>
                  <polygon points="0,-3.6 3.6,0 0,3.6 -3.6,0" />
                </g>
              ))}

              {/* 4 Sanctuary Portals (Glowing Diamonds) */}
              {SANCTUARIES.map((s) => {
                const { rx, ry } = projectRadar(s.entryX, s.entryZ);
                const unlock = getSanctuaryUnlockState(s, game);
                const cleared = Boolean(game.sanctuaries[s.id]?.cleared);
                return (
                  <g
                    key={s.id}
                    className={`world__radar-sanctuary ${cleared ? 'is-done' : ''} ${!unlock.unlocked ? 'is-locked' : ''}`}
                    transform={`translate(${rx} ${ry})`}
                    onClick={() => visitSanctuary(s)}
                  >
                    <title>{`秘境 ${s.name} (${s.subtitle})`}</title>
                    <polygon points="0,-4.4 4.4,0 0,4.4 -4.4,0" />
                  </g>
                );
              })}

              {/* 12 Monsters + 3 Bosses (Red Blips / Pulsing Boss Stars) */}
              {radarEnemies.map(({ def, rx, ry }) => {
                const defeated = Boolean(game.defeatedEnemies[def.id]);
                return (
                  <g
                    key={def.id}
                    className={`world__radar-enemy ${def.isBoss ? 'is-boss' : ''} ${defeated ? 'is-purified' : ''}`}
                    onClick={() => engageEnemy(def)}
                  >
                    <title>{`${def.isBoss ? 'BOSS ' : ''}LV.${def.level} ${def.name}`}</title>
                    <circle cx={rx} cy={ry} r={def.isBoss ? 3.8 : 2.1} />
                  </g>
                );
              })}

              {/* Player Starship */}
              <g ref={playerMapElRef} className="world__radar-ship" transform="translate(46 70)">
                <polygon points="0,-12 -6,-1 6,-1" className="world__radar-cone" />
                <polygon points="0,-5 -3.5,3.5 0,1.5 3.5,3.5" className="world__radar-hull" />
              </g>
            </svg>
            <p className="world__controls-hint">
              <span><kbd>{[prefs.keys.forward, prefs.keys.left, prefs.keys.back, prefs.keys.right].map(formatWorldKey).join('')}</kbd> 行走</span>
              <span><kbd>{formatWorldKey(prefs.keys.sprint)}</kbd> 奔跑</span>
              <span><kbd>{formatWorldKey(prefs.keys.dodge)}</kbd> 闪避</span>
              <span><kbd>{formatWorldKey(prefs.keys.jump)}</kbd> 跳跃</span>
              <span><kbd>{formatWorldKey(prefs.keys.strike)}</kbd> 出战</span>
              <span><kbd>{formatWorldKey(prefs.keys.interact)}</kbd> 互动</span>
            </p>
          </aside>
        )}
      </footer>

      {!duel && !activeHall && !wildEncounter && !captureVisible && !activeNpc && !breakingEnemy && !forgeOpen && !logOpen && !lessonStation && !(localModel && machine.arrived) && (
        <AdventureControls move={touchMove} sprint={touchSprint} interact={interact} dodge={dodge} strike={sendPet}
          jump={!sanctuaryHud && !riding ? jump : undefined} strikeDisabled={trialActive}
          showStrike={Boolean(lockedTarget || (sanctuaryHud && worldRef.current?.sanctuary?.eliteUnit))}
          showInteract={false} />
      )}

      {/* === AAA In-World Action-RPG Modals (Zero-Jump Learning!) === */}
      {forgeOpen && (
        <SkillTreeModal
          onUpgraded={() => {
            const world = worldRef.current;
            if (world) {
              world.shieldHp = getGameSnapshot().maxShield;
              world.adventurer.triggerShieldFlash('#34d399', 1.0);
              world.aurora.trigger();
            }
          }}
          onClose={() => setForgeOpen(false)}
        />
      )}
      {ready && (
        <CompanionRoster ref={rosterRef} owned={roster} order={game.battleOrder} onArrange={arrangeParty} activeId={travelingId} cores={game.cores}
          onEquip={equipFromRoster} onTrain={openTraining} onClose={closeRoster} />
      )}
      {partnerCenter && (
        <PartnerCenterModal initialTab={partnerTab} onFusionChange={changeLeagueFusion} game={game} onClose={closePartnerCenter} onOpenCamp={openCamp} />
      )}
      {cityPage && <TownBook initial={cityPage} game={game} gate1={learningFlow.gate1Unlocked} gate2={learningFlow.gate2Unlocked}
        onClose={closeCity} onStart={startDelivery} onService={offerService}
        onVisit={site=>{closeCity();warpToSite({...site,kind:'view'});}}
        onGo={(spot,walk)=>{closeCity();if(walk)trackField(spot);else warpToSite({...spot,kind:'hall'});}}/>}
      {courier && !fieldPanelOpen && !photoMode && !logOpen && <div className="city-run">
        <strong>{CITY_STOPS[courier.job].title}</strong>
        <span aria-live="polite">金环 {courier.next} / {COURSES[courier.job].length}</span>
        <b>{courier.seconds} 秒</b>
        <button type="button" onClick={cancelDelivery}>结束</button>
      </div>}
      {campOpen && <FieldCamp initialPage={campPage} game={game} roster={fieldRoster} onMeet={meetTrail} onClose={() => setCampOpen(false)} />}
      {choosingTraveller && <TravellerPicker active={traveller.id} reduceMotion={reduceMotion}
        onClose={() => setChoosingTraveller(false)} onChoose={id => {
          chooseTraveller(id);
          setChoosingTraveller(false);
          toast(travellerById(id).name + '已加入旅程', 'success');
        }}/>}
      </div>

      {activeNpc && (
        <MentorFieldLesson
          key={activeNpc.id}
          npc={activeNpc}
          reducedMotion={reduceMotion}
          completed={Boolean(game.talkedNpcs[activeNpc.id])}
          trials={KNOWLEDGE_NODES.filter(node => node.mentorId === activeNpc.id && (playtest || game.talkedNpcs[activeNpc.id] || node.id !== 'data'))
            .map(node => ({ node, locked: Boolean(missingKnowledge(node.prerequisites, game.knowledge)) }))}
          onTrial={node => { setActiveNpc(null); openKnowledge(node); }}
          onProjection={updateFieldLesson}
          onComplete={() => {
            if (!playtest && activeNpc.id === 'npc-turing' && !game.legacyLearningPath && !game.knowledge.data) {
              const trial = knowledgeById('data');
              if (trial) openKnowledge(trial);
            } else {
              handleCompleteNpcLesson(activeNpc);
            }
            setActiveNpc(null);
          }}
          onClose={() => setActiveNpc(null)}
        />
      )}

      {trainingPet && (
        <TrainingControls
          pet={trainingPet}
          knowledge={game.knowledge}
          initialInput={competition ? undefined : game.companionTraining[trainingPet.id]?.input}
          competition={competition}
          cost={trainingCost}
          canCommit={game.cores >= trainingCost}
          blockReason="回响碎片不足，可以继续预演。"
          reducedMotion={reduceMotion}
          onPreview={previewTraining}
          onReplayChange={pauseForReplay}
          onCommit={(input) => {
            const result = competition ? submitKnowledgeCompetition(trainingPet.id, input) : trainCompanion(trainingPet.id, input);
            if (!result) return null;
            if (competition) toast('知识大师 · 评测已通过。', 'success');
            worldRef.current?.adventurer.triggerShieldFlash(result.appearance.accent, 0.95);
            worldRef.current?.aurora.trigger();
            audio.cue(result.summary.quality === 'converged' ? 'evolve' : 'ability');
            return result;
          }}
          onExit={closeTraining}
        />
      )}

      {activeKnowledge && (
        <KnowledgeTrialControls
          node={activeKnowledge}
          mastered={game.knowledge[activeKnowledge.id] === true}
          onPass={completeKnowledge}
          onExit={closeKnowledge}
          reducedMotion={reduceMotion}
          incident={knowledgePurpose.current.studyId ? studyById(knowledgePurpose.current.studyId)?.incident : undefined}
          forgetting={forgettingOpen ? {
            onPass: () => { recordForgettingTrialPassed(); audio.cue('learn'); },
            onMemoryChange: setMemoryForm,
            onReturnToCard: () => navigate(`/atlas/${FORGETTING_TRIAL.concept}`),
          } : undefined}
        />
      )}

      {breakingEnemy && (
        <EnemyFieldLesson
          key={breakingEnemy.id}
          enemy={breakingEnemy}
          reducedMotion={reduceMotion}
          onProjection={updateFieldLesson}
          onVictory={() => handleCombatVictory(breakingEnemy)}
          onClose={() => handleCombatRetreat(breakingEnemy)}
        />
      )}

      {lessonStation && (
        <StationLessonControls
          station={lessonStation}
          reducedMotion={reduceMotion}
          mastered={Boolean(game.completed[lessonStation.chapterId])}
          onSelect={openStationLesson}
          onState={updateLesson}
          onMastered={masterStation}
          onClose={closeStationLesson}
        />
      )}

      {photoMode && (
        <div className="world__photo-tools" aria-label="摄影模式">
          <Button size="sm" onClick={() => void capturePhoto()}>拍摄</Button>
          <Button size="sm" variant="ghost" onClick={() => {
            setPhotoMode(false);
            containerRef.current?.focus({ preventScroll: true });
          }}>返回</Button>
          {photoStatus && <span role="status">{photoStatus}</span>}
        </div>
      )}

      {ready && (crossing ? <ScenePassage destination={crossing.name} progress={portalProgress} cancel={cancelCrossing} />
        : arrival && <ScenePassage destination={arrival.destination} revealed={arrival.submitted} />)}
    </div>
  );
}
