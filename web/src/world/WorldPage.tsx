import { bindMenuTaps } from './ui/menuTaps';
import { beginDevicePerf, toggleDevicePerf } from './ui/devicePerfEntry';
import { playtest, switchPlayMode } from '@/app/playtest';
import { cancelTravelChart, prepareTravelChart } from './ui/travelRelief';
import { FlatAtlas } from './ui/FlatAtlas';
import { AtlasSettings } from './ui/AtlasMark';
import { TravelChart, TravelSheetSwitch, type ChartSite } from './ui/TravelChart';
import { AdventureAudio } from './adventureAudio';
import { beginBattle, prepareFighter } from './combat/petBattle';
import { createPortal } from 'react-dom';
import { ActionArena } from './combat/ActionArena';
import { FieldSurface } from './combat/fieldSurface';
import { fieldMatch, wildMatch } from './combat/actionMatches';
import type { ActionStart } from './combat/actionTypes';
import { ActionHud } from './ui/ActionHud';
import './ui/arena-active.css';
import { WorldPreferences } from './ui/WorldPreferences';
import { formatWorldKey, useWorldPreferences, updateWorldPreferences } from './ui/worldPreferenceStore';
import { appSave, readSaveRecord, writeSaveRecord } from '@/app/appSave';
import { BRAND } from '@/app/brand';
import { ASSET_TIER } from './nodes/assetRegistry';
import { setGroundMotion } from './render/painterly/worldUniforms';
import { alignHdSockets, configureHdRenderer, disposeHdPool, setHdFailureHandler, waitForHdActors } from './nodes/hdActors';
import { stationApproachView } from './render/stationApproach';
import { GuideVisit, SpiritPractice, WindSeal } from './ui/AdventureRituals';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { phonePortrait, watchLandscapePause } from './ui/fullscreenPlay';
import * as THREE from 'three';
import { patchPainterlyAir, resetPainterlyScene, setPainterlyReducedMotion } from './render/painterly/globalAir';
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
import { CLOCKS, RegionalSky, readClock, windowLight, type TimeOfDay } from './render/regionalSky';
import { WeatherSystem } from '@/world/render/WeatherSystem';
import { GrandWorldLandmarks } from '@/world/render/GrandWorldLandmarks';
import { assembleSunlitEscarpment, primeEscarpment, cancelEscarpment,
  type SunlitEscarpmentHandle } from '@/world/render/sunlitEscarpment';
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
  primeTerrainGeometry,
  cancelTerrainGeometry,
  sampleContinentHeight,
  MacroHeroLandmarks,
  PineAndCrystalGroves,
  SectorWarpGates,
} from '@/world/render/macroTerrain';
import { bindTerrainHorizon } from './render/terrainHorizon';
import { StartupResources, startWorld } from './render/worldStartup';
import { FrustumScheduler } from '@/world/render/FrustumScheduler';
import { GroundTravelController, glideSeconds, waterSurfaceAt } from '@/world/render/GroundTravelController';
import { HERO_PAVING, SUMMIT } from '@/world/render/heroSites';
import { AdventureCommons } from '@/world/render/AdventureCommons';
import { LakeLanding } from './render/lakeLanding';
import { ADVENTURE_CAMPS, ADVENTURE_GATES, HARBOR_MEADOW } from '@/world/render/adventureLocations';
import { arrivalView } from './graph/arrivalViews';
import { DataStarfield, BackpropAurora, NanStorm } from '@/world/render/cosmos';
import type { LandmarkNode } from '@/world/nodes/LandmarkNodes';
import { createLandmark } from '@/world/nodes/FrontierMonuments';
import { VisitingPartner } from './nodes/VisitingPartner';
import { PARTNER_ACTION_SECONDS, type PartnerAction } from './nodes/partnerActions';
import { releaseFieldTouch } from './nodes/partnerReactions';
import { PartnerGestures, type PartnerSceneAction } from './ui/PartnerGestures';
import { PartnerScene } from './render/partnerScene';
import { GestureCamera } from './render/gestureCamera';
import { inferRole } from './rpg/rosterFighter';
import { PlayerAdventurer } from '@/world/nodes/PlayerAdventurer';
import { NpcNode } from '@/world/nodes/NpcNodes';
import { EnemyUnit } from '@/world/nodes/EnemySystem';
import { CombatEngine } from '@/world/combat/CombatEngine';
import {
  CRUISE,
  stationNumber,
  WORLD_ISLANDS,
  WORLD_SECTORS,
  islandByChapterId,
  islandById,
  type WorldIslandDef,
  type WorldSectorDef,
} from '@/world/graph/worldContent';
import { CITY_WARP, INSTRUMENTS, windActionLabel, windBearing, windDeck, windInstrument, windObjective, type WindAction } from './graph/windReach';
import { SkyCapital } from './render/SkyCapital';
import { SkyTrailBeacons } from './render/skyTrailBeacons';
import { nearbySkyTrailVisit, type SkyTrailVisit } from './render/skyTrailVisits';
import { nearbySkyLookout } from './render/skyLookouts';
import { SkyTrailGame, useSkyTrailButton } from './ui/SkyTrailVisit';
import { skyArrival } from './render/skyArrival';
import { SKY_STOPS, SKY_PORTS, skyBearing, skyDistrict, skyHint, skyPort, windExitBearing, type SkyPort, type SkyStop } from './graph/skyTrail';
import { WindCity } from './render/WindCity';
import { CrownHorizon } from './render/CrownHorizon';
import { sampleWind, discoverSkyIsland } from '@/app/gameState';
import { HallSignals } from './render/HallSignals';
import { HallTrial } from './ui/HallTrial';
import { MECHANISMS } from './rpg/hallStudies';
import { crowdsLodge, deskAt, nearLodge, type LodgeSite } from './render/lodgeSites';
import { HALL_STOPS, HALL_REACH, hallAt, type HallStop } from './graph/hallStops';
import { FrontierLandmarks } from './render/FrontierLandmarks';
import { FarRanges } from './render/FarRanges';
import { Settlements } from './render/Settlements';
import { RoamingPets, type RoamingSpot } from './render/RoamingPets';
import { WanderingFriends, type WanderingFriend } from './nodes/WanderingFriends';
import { nearbyTrailVisit, type TrailVisit } from './render/trailVisits';
import { FORAGE_SITES, FORAGE_REACH, type ForageSite } from './graph/forageSites';
import { ForageWorld } from './render/ForageWorld';
import { SECRET_SITES, SECRET_POND_WATER, type SecretSite } from './graph/secretSites';
import { SecretWorld } from './render/SecretWorld';
import { SecretCelebration } from './render/SecretCelebration';
import { SecretEncounter } from './ui/SecretEncounter';
import { SecretJournal } from './ui/SecretJournal';
import { finishDiscovery, type DiscoveryReceipt } from '@/app/gameState';
import { MerchantStalls, type MerchantStall } from './render/MerchantStalls';
import { StreetMargins } from './render/StreetMargins';
import { readTradeLedger } from './state/tradeLedger';
import { gatherHerb } from './state/workshop';
import { ITEMS, type ItemId } from './state/items';
import { ROAMING_SPOTS } from './render/roamingCatalog';
import { citizenAt, citizenFeet, citizenObstacles, type Citizen } from './render/citizens';
import { FAR_SITES, FRONTIER_SITES, SETTLEMENTS, settlementAt } from '@/world/graph/outerRanges';
import { hikeArrival, HIKE_REACH, HIKE_REWARD, resumeHike, RIDGE_HIKE, type HikeStop } from './rpg/ridgeHike';
import { EXPEDITION_PLACES, expeditionStageAt, PREVIOUS_SOUTH_EDGE } from '@/world/graph/expeditionLayout';
import { compassRoute, expeditionTrailX, expeditionWaypoint } from './graph/compassRoutes';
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
  computeAdventureFlow,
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
import { useRoute } from '@/app/router';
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
  claimTreasure,
  refreshGameState,
  useGameState,
  chooseTraveller,
  stampRidgeHike,
} from '@/app/gameState';
// 战斗结算上报（T04）：任务进度 + 亲密事件。PVP 侧禁止调用，理由见 仅奖励野外战斗。
import { reportQuestProgress } from './rpg/petQuest';
import { triggerBondEvent } from './rpg/petInteraction';
import { Button, Dialog, Icon } from '@/ui/components';
import { TravellerPicker } from './ui/TravellerPicker';
import { PlaytestDesk, type DeskAction } from './ui/PlaytestDesk';
import { activeAppearance, prepareAppearance } from './rpg/travellerAppearance';
import { prepareHd } from './nodes/hdActors';
import { toast, useToasts } from '@/app/toast';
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
import { LakeFalls } from './render/lakeFalls';
import { LakeHabitat } from './render/lakeHabitat';
import { CliffFlocks } from './render/CliffFlocks';
import { RiparianDetails } from './render/RiparianDetails';
import { renderedGround } from './render/renderedGround';
import { WildCapture, type WildCaptureControls } from './ui/WildCapture';
import { HabitatVisit } from './ui/HabitatVisit';
// 野外遭遇闭环（T02）：遭遇表 / 确定性种子 / 区域选择浮层 / 遭遇面板。
// 注意：遭遇数据源一律经 sectorRegions 门面导入，不在本文件直接引用其模块路径
// （R13：旧栖地系统已占用该模块路径对应的标识符，新增字面引用会污染验收基线）。
import { bumpEncounterSeq, captureWildPet, fieldParty, getPetSkills, meetTrackedPet, previewWildPet, readRoster, recordFieldSteps, rosterBoxCount, ROSTER_BOX_CAP, updateRosterPet } from './state/rosterState';
import { FieldPedometer, trailLength } from './rpg/fieldTrail';
import { FieldCamp, type CampPage } from './ui/FieldCamp';
import { TownBook, type TownPage } from './ui/TownBook';
import { CITY_STOPS, CITY_VISITS, COURSES, SERVICE_NAME, hostsByPerson, serviceFor, type CityStop, type Service } from './graph/cityGuide';
import { TownTrail } from './render/TownTrail';
import { finishCommission } from '@/app/gameState';
import { TREASURE_SITES, readTreasure, type TreasureAction, type TreasureSite, type TreasureResult } from './rpg/treasure';
import { TreasureWorld, TREASURE_REACH } from './render/TreasureWorld';
import { TreasureJournal } from './ui/TreasureJournal';
import { springObstacles } from './render/springTrail';
import { watchPlayInput } from './ui/playInput';
import type { RunStatus } from './rpg/townRun';
import type { RunId } from './rpg/townLife';
import { encounterSeed, rollEncounter, regionById, type WildEncounter } from './rpg/sectorRegions';
import { expandedSpeciesById } from './rpg/petStats';
// T08 · 世界战斗（野外精灵 vs 野外异象）：引擎纯函数 + 队伍适配器 + 战斗面板。
import { applyWorldRewards, beginWorldBattle, spawnWildFoe } from './combat/worldBattle';
import { prepareRosterFighter } from './rpg/rosterFighter';
// 任务16 · 旅人切磋入口：列表 + 即时战斗 + 奖励落盘（独立 HUD 按钮挂载，避开伙伴中心区间）。
import { TrainerPanel } from './ui/TrainerPanel';
import { todayKey } from './state/dailyQuests';
import { RegionPicker } from './ui/RegionPicker';
import { WildMeetPanel } from './ui/WildMeetPanel';
import { WildMeetHud } from './ui/WildMeetHud';
import {
  COMPANION_ABILITY_LABELS, COMPANION_MAX_RANK, FOUNDATION_ID, MODEL_COMPANIONS, companionById, fieldCompanionPower, companionTrainCost,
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
import './ui/field-prompt-shadow.css';
import './ui/field-atlas.css';
import './ui/field-panels.css';
import './ui/island-colours.css';
import './ui/storybook.css';
import './ui/sky-clock.css';
import './ui/traveller-dialogs.css';
import './ui/trail-receipt.css';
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
type TreasureStop = Pick<TreasureSite, 'id' | 'name' | 'x' | 'z' | 'hint' | 'sectorId'> & { treasure: true };
function treasureStop({ id, name, x, z, hint, sectorId }: TreasureSite): TreasureStop {
  return { id, name, x, z, hint, sectorId, treasure: true };
}
function forageStop(site: ForageSite) {
  const name = ITEMS[site.itemId].name;
  return { ...site, name, forage: true as const, hint: site.place + ' · 在发光的植株旁采集 ' + name + ' ×' + site.count };
}
const FORAGE_STOPS = FORAGE_SITES.map(forageStop);
const SECRET_ACTIONS = {prism:'折光寻虹',beacon:'回应灯号',trail:'循迹寻宝',garden:'唤蝶开花',chime:'拨响风铃',pond:'引鱼跃水'};
const SECRET_STOPS = SECRET_SITES.map(site => ({
  id:site.id, name:site.name, x:site.x, z:site.z, hint:site.hint, secret:true as const,
  deck:site.y == null ? undefined : skyDistrict({x:site.x,y:site.y,z:site.z}),
}));
const UNDISCOVERED: readonly string[] = [];
type TrackedPlace = SkyStop | (typeof SECRET_STOPS)[number] | TreasureStop | ReturnType<typeof forageStop> | (typeof SETTLEMENTS)[number] | (typeof FRONTIER_SITES)[number] | FieldPlace | GatePlace | VistaPlace | SanctuaryPlace | HallStop | typeof CITY_WARP | HikeStop | CityStop | typeof HARBOR_MEADOW;
const FIELD_REACH = 5;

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

interface PartnerVisit {
  id: string;
  ability: BaseCompanion['ability'];
  action?: PartnerAction;
  /** A player-invited individual stays until the tray is closed. */
  guestLabel?: string;
  /** A field selection stays with the player after the gesture tray closes. */
  preview?: boolean;
  shiny?: boolean;
  uid?: string;
  dismiss?: () => void;
}

function activeFieldAssist(world:WorldRefs) {
  // Only the movement or guard benefit expires. The partner stays at our side.
  const form = world.fieldAssist;
  if (!form) return;
  if (form.ability === 'flight') return world.cruise.companionFlying ? form : undefined;
  const until = form.ability === 'guard' ? world.companionGuardUntil : (world.assistUntil ?? 0);
  return until > performance.now() ? form : undefined;
}

function syncAssist(world: WorldRefs) {
  world.fieldAssist = activeFieldAssist(world);
  world.cruise.assistedStride = world.fieldAssist?.ability === 'assist';
}

function fieldPartner(world: WorldRefs) {
  return world.foundationEquipped ? world.foundation : world.modelCompanion;
}

// Cancel both sides before reusing a companion's scene node or pausing
// the field for a duel. A newly selected visitor queues its own cue below.
function cancelFieldGesture(world: WorldRefs, dismissVisitor = true, easeGuest = false) {
  world.partnerScene?.cancel();
  world.gestureCamera?.reset();
  world.incomingGuest = undefined;
  world.pendingGesture = undefined;
  if (dismissVisitor) world.returnGesture = undefined;
  // The guest's unmount also runs this routine. Keep the wrist release intact
  // across that follow-up, but interrupt immediately before riding or combat.
  const guestCleared = !dismissVisitor && !!world.scenePartner?.guestLabel && !world.visitor.present;
  if (!guestCleared && !(easeGuest && releaseFieldTouch(world.visitor.group))) world.adventurer.cancelPartnerAction();
  world.modelCompanion.cancelInteraction();
  world.foundation.cancelInteraction();
  world.visitRemaining = undefined;
  if (dismissVisitor && world.scenePartner?.dismiss) {
    // A guest may still be waiting for its asset when the rider leaves.
    // Releasing both the actor and its request also clears the contact mark.
    world.visitor.select();
    world.scenePartner.dismiss();
  }
}

function contactRequiresLanding(cruise: GroundTravelController, action?: PartnerAction | null) {
  return (action === 'pet' || action === 'feed' || action === 'highFive') &&
    (!canMeetOnFoot(cruise) || cruise.immersion >= .54);
}

function advancePartner(world: WorldRefs, dt: number, reduced: boolean) {
  const visitor = world.visitor;
  const active = world.pendingGesture ?? (visitor.present ? visitor.partnerAction : fieldPartner(world).partnerAction);
  if (contactRequiresLanding(world.cruise, active)) {
    cancelFieldGesture(world);
    return;
  }
  if (visitor.present) visitor.update(dt, reduced);
  const action = world.pendingGesture;
  if (!action) {
    // Count only active animation time. Cold loading, paused menus and a hidden
    // tab must not use up a visitor's greeting before it has even begun.
    if (world.scenePartner?.dismiss && !world.scenePartner.guestLabel && world.visitRemaining !== undefined) {
      world.visitRemaining -= dt;
      if (world.visitRemaining <= 0) {
        world.visitRemaining = undefined;
        world.scenePartner.dismiss();
      }
    }
    return;
  }
  if (visitor.present) {
    if (!visitor.ready) return;
    visitor.play(action);
    world.adventurer.interactWithPartner(action, visitor.group, visitor.lift);
  } else {
    const pet = fieldPartner(world);
    if (!pet.group.visible || (pet.hd && !pet.hd.root.visible)) return;
    if (!pet.interactWithPlayer(action, world.adventurer.group)) return;
    world.adventurer.interactWithPartner(action, pet.group, pet.interactionLift(action));
  }
  if (world.scenePartner?.dismiss && !world.scenePartner.guestLabel) world.visitRemaining = PARTNER_ACTION_SECONDS[action] + .28;
  world.pendingGesture = undefined;
}

export interface WorldRefs {
  manager: Scene3DManager;
  cruise: GroundTravelController;
  trailFloor: (x: number, z: number) => number;
  adventurer: PlayerAdventurer;
  modelCompanion: ModelCompanion;
  foundation: FoundationCompanion;
  visitor: VisitingPartner;
  fieldAssist?: BaseCompanion;
  shownCompanion?: BaseCompanion;
  pendingGesture?: PartnerAction;
  returnGesture?: { id:string; action:PartnerAction };
  scenePartner?: PartnerVisit;
  incomingGuest?: number;
  visitRemaining?: number;
  assistUntil?: number;
  foundationEquipped: boolean;
  fieldSites: CompanionFieldSites;
  hallSignals: HallSignals;
  skyBeacons: SkyTrailBeacons;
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
  lakeLanding: LakeLanding;
  settlements: Settlements;
  frontier: FrontierLandmarks;
  farRanges: FarRanges;
  roamingPets: RoamingPets;
  wanderingFriends: WanderingFriends;
  forage: ForageWorld;
  secrets: SecretWorld;
  festival: SecretCelebration;
  shops: MerchantStalls;
  partnerScene: PartnerScene;
  gestureCamera: GestureCamera;
  wildHud: WildMeetHud;
  treasure: TreasureWorld;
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
  islands: Map<string, LandmarkNode>;
  npcs: Map<string, NpcNode>;
  enemies: Map<string, EnemyUnit>;
  pickTargets: THREE.Object3D[];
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

function placeRider(world: WorldRefs, reduced=false): void {
  const rider = world.adventurer.hd;
  if (world.cruise.companionFlying && !world.foundationEquipped && world.modelCompanion.group.visible) {
    const seat=world.modelCompanion.seatForFlight(reduced);
    const carrier=world.modelCompanion.hd;
    if (rider && carrier && alignHdSockets(rider,carrier)) return;
    world.adventurer.alignRider(seat);
    return;
  }
  const mount = world.foundation.hd;
  if (rider && mount && alignHdSockets(rider, mount)) return;
  world.adventurer.alignRider(world.foundation.saddleHeight);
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

function placeAtCamp(cruise: GroundTravelController, camp: (typeof ADVENTURE_CAMPS)[string]): void {
  cruise.placeAt(camp.x + 1.65, camp.z + camp.arrivalOffsetZ, camp.arrivalOffsetZ < 0 ? Math.PI : 0);
}

// Chart actions, log shortcuts and deep links must obey the same travel
// permissions. Tracking a destination on foot is always available.
function regionOpen(gates: Pick<WorldRefs, 'gate1Unlocked' | 'gate2Unlocked'>, sectorId: string) {
  const area = WORLD_SECTORS.find(s => s.id === sectorId);
  return !!area && (playtest || ((area.stage < 2 || gates.gate1Unlocked) &&
    (area.stage < 3 || gates.gate2Unlocked)));
}

function allowArrival(world: WorldRefs, sectorId: string) {
  if (regionOpen(world, sectorId)) return true;
  toast('先解开通往目标区域的渡门。', 'warning');
  return false;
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
  | { kind: 'treasure'; target: TreasureSite }
  | { kind: 'forage'; target: ForageSite }
  | { kind: 'secret'; target: SecretSite }
  | { kind: 'skyLamp'; target: SkyTrailVisit }
  | { kind: 'wayside'; target: TrailVisit }
  | { kind: 'citizen'; target: Citizen }
  | { kind:'merchant'; target: MerchantStall }
  | { kind: 'wildling'; target: RoamingSpot }
  | { kind: 'wanderer'; target: WanderingFriend }
  | { kind: 'lodge'; target: LodgeSite }
  | { kind: 'hall'; target: HallStop }
  | { kind: 'wind'; target: WindAction }
  | { kind:'lift'; target:SkyPort }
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

function prepareSanctuary(world: WorldRefs, def: SanctuaryDef, reduceMotion: boolean, drip: () => void) {
  // Touch and smaller memory budgets only change preparation cadence.
  // Every sanctuary keeps the complete geometry, lighting and bloom.
  const stage = new SanctuaryStage(def.id, reduceMotion, false, false, drip);
  // A walk starts preheating well outside the prompt. A direct landing
  // lets the passage handle linking if the player chooses to go inside.
  const position = world.cruise.getPlayerPosition(new THREE.Vector3());
  const atDoor = nearestSanctuaryPortal(position.x, position.z)?.id === def.id;
  const renderer = world.manager.renderer;
  return new PortalPreparation(stage, renderer, function* () {
    yield;
    patchPainterlyAir(stage.group, true);
    const post = world.postProcessor;
    if (!post || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
    // Keep the actual light set in every batch. Three includes its counts
    // in the program key. Children keep their parents and world transforms.
    const shared = [world.adventurer.group, world.combat.group];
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
function stationLanding(world: WorldRefs, station: WorldIslandDef, approachTurn = 0) {
  const [x,,z] = station.position;
  const eye = world.stationViews.get(station.id)!.position;
  const yaw = Math.atan2(eye.x - x, eye.z - z) + approachTurn;
  const reach = stationExclusionRadius(station) + 6;
  const matches = (px: number, pz: number) => nearestStation(px, pz) === station;
  return world.cruise.outdoorApproach(x, z, reach, yaw, (px,pz) =>
    matches(px,pz) && !nearestFieldPlace(px,pz) && !nearestSanctuaryPortal(px,pz)
    && nearbyGateIndex(px,pz) < 0 && !deskAt(px,pz)
    && !WILD_HABITATS.some(site => Math.hypot(site.x-px,site.z-pz) <= HABITAT_TRAIL_REACH)
    && !WORLD_NPCS.some(npc => Math.hypot(npc.position[0]-px,npc.position[2]-pz) <= NPC_PROMPT_RELEASE_REACH))
    ?? world.cruise.outdoorApproach(x, z, reach, yaw, matches);
}

function canMeetOnFoot(cruise: GroundTravelController) {
  return !cruise.flying && !cruise.companionFlying && !cruise.gliding && !cruise.jumping && !cruise.climbing;
}

function resolveNearbyInteraction(
  world: WorldRefs,
  feet: THREE.Vector3,
  quest: NonNullable<ReturnType<typeof activeMainQuest>>['target'] | undefined,
  tracked: TrackedPlace | null,
  selectedId: string | null,
  station: WorldIslandDef | null,
  previous: NearbyInteraction | null,
  speaker?: Citizen | null,
): NearbyInteraction | null {
  if (world.lockedEnemyId || world.trial.id || world.cruise.companionFlying || world.inspectingRegion) return null;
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
  if (!world.townTrail.run && canMeetOnFoot(world.cruise)) {
    const port=skyPort(feet,world.cruise.inSkyCapital);
    if (port) return {kind:'lift',target:port};
    if (!world.lockedEnemyId && !world.trial.id && !world.cruise.skyTransit && !speaker) {
      const secret = world.secrets?.nearby(feet);
      if (secret) return {kind:'secret', target:secret};
      if (world.cruise.inSkyCapital) {
        const lamp = nearbySkyTrailVisit(feet);
        if (lamp) return { kind: 'skyLamp', target: lamp };
        const lookout = nearbySkyLookout(feet);
        if (lookout) return { kind: 'wayside', target: lookout };
      }
    }
  }
  // Never offer a chest or merchant several hundred metres below the player.
  if (world.cruise.inSkyCapital || world.cruise.skyTransit) return null;
  if (canMeetOnFoot(world.cruise) && !world.townTrail.run) {
    const treasure = world.treasure.nearby(feet);
    if (treasure) return { kind: 'treasure', target: treasure };
    const herb = world.forage?.nearby(feet);
    if (herb) return { kind: 'forage', target: herb };
  }
  const animal = !world.cruise.gliding && world.roamingPets.nearby(feet);
  if (animal) return { kind:'wildling', target:animal };
  if (canMeetOnFoot(world.cruise) && !world.cruise.riding && !world.lockedEnemyId && !world.trial.id && !world.townTrail.run) {
    const friend = world.wanderingFriends?.nearby(feet);
    if (friend) return { kind: 'wanderer', target: friend };
  }
  const citizen = canMeetOnFoot(world.cruise) && citizenAt(x, z, speaker);
  if (canMeetOnFoot(world.cruise) && !world.townTrail.run && !speaker) {
    const stall=world.shops?.nearby(feet);
    if (stall) return {kind:'merchant',target:stall};
  }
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
  if (station && station.id !== selectedId) return { kind: 'station', target: station };
  if (!speaker && !world.townTrail.run && canMeetOnFoot(world.cruise) && world.cruise.immersion < .005) {
    const focus = world.roamingPets.observe(feet, world.manager.camera);
    const visit = nearbyTrailVisit(feet, world.trailFloor, focus, world.roamingPets.group.children);
    if (visit) return { kind: 'wayside', target: visit };
  }
  return null;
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


type WorldPageProps = {
  onProgress: (percent: number) => void;
  onOpeningChange: (visible: boolean) => void;
  onAssetFailure: (error: Error, id: string) => void;
};

export async function prepareWorld(signal?: AbortSignal) {
  if (signal?.aborted) return;
  signal?.addEventListener('abort', cancelTerrainGeometry, { once: true });
  signal?.addEventListener('abort', cancelEscarpment, { once: true });
  primeEscarpment();
  const snap = getGameSnapshot();
  await Promise.all([
    primeTerrainGeometry(handheldSurface()),
    prepareAppearance(activeAppearance(snap.travellerId), 'world', signal),
    snap.activeCompanion ? prepareHd(snap.activeCompanion, 'world', signal).catch(() => {}) : Promise.resolve(),
  ]);
}

function applyMotionPreference(world: WorldRefs, reduceMotion: boolean) {
  world.terrain.setReduceMotion(reduceMotion);
  world.treasure.setReduceMotion(reduceMotion);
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
  setPainterlyReducedMotion(reduceMotion);
  world.cruise.setReduceMotion(reduceMotion);
  world.adventurer.setReduceMotion(reduceMotion);
  world.motes.setReduceMotion(reduceMotion);
  world.starfield.setReduceMotion(reduceMotion);
  world.weatherSystem.setReduceMotion(reduceMotion);
  world.sanctuaryPortals.setReduceMotion(reduceMotion);
  world.sanctuary?.setReduceMotion(reduceMotion);
  for (const node of world.islands.values()) node.setReduceMotion(reduceMotion);
  for (const npc of world.npcs.values()) npc.setReduceMotion(reduceMotion);
  for (const e of world.enemies.values()) e.setReduceMotion(reduceMotion);
}

export function WorldPage(props: WorldPageProps) {
  return <LandscapePlay><WorldSession {...props} /></LandscapePlay>;
}

function WorldSession({ onOpeningChange, onProgress, onAssetFailure }: WorldPageProps) {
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
  const pink=useRef<import('./festival/pinkSession').PinkSession|null>(null);
  const pinkHostRef=useRef<import('./festival/season').PinkHost|null>(null);
  const stopSeason=useRef<(()=>void)|null>(null);
  const [pinkHud,setPinkHud]=useState<import('react').ReactElement|null>(null);
  const otherView=useRef(false);
  const hudRef = useRef<HTMLElement>(null);
  const pinElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const playerMapElRef = useRef<SVGGElement>(null);
  const speedElRef = useRef<HTMLSpanElement>(null);
  const boostBadgeRef = useRef<HTMLSpanElement>(null);
  const shieldFillRef = useRef<HTMLSpanElement>(null);
  const shieldTextRef = useRef<HTMLSpanElement>(null);
  const reticleRef = useRef<HTMLDivElement>(null);
  const handHeld = useFieldLayout();
  // Preserve decoded icons when a phone rotates between orientations.
  const [touchSurface] = useState(handheldSurface);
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

  const [machine, dispatch] = useReducer(worldReducer, INITIAL_WORLD_STATE);
  const [ready, setReady] = useState(false);
  const [hudCanvasReady, setHudCanvasReady] = useState(false);
  const [display, setDisplay] = useState<'lost' | 'restoring' | 'ready'>('ready');
  const [timingQuery,setTimingQuery]=useState(()=>new URLSearchParams(location.search).get('fps')==='1');
  const showTiming = prefs.showFps || timingQuery;
  const setShowTiming = (enabled:boolean) => {
    setTimingQuery(false);
    updateWorldPreferences({showFps:enabled});
  };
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
    readClock(readSaveRecord('weather')),
    route.name==='world'&&isWeatherPreset(route.weather)?route.weather:null));
  const [timeOfDay,setTimeOfDay]=useState(climate.time);
  const [weather, setWeather] = useState<WeatherPreset>(climate.weather);
  const [district,setDistrict]=useState(climate.current.name);
  const [onWindDeck, setOnWindDeck] = useState(false);
  const [cloudDistrict, setCloudDistrict] = useState('');
  const [skyHigh, setSkyHigh] = useState(false);
  const skyAltimeter = useRef<HTMLSpanElement>(null);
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
    worldRef.current?.cruise.setLookSensitivity(prefs.sensitivity,prefs.touchSensitivity,prefs.invertY);
    worldRef.current?.cruise.setBindings(prefs.keys);
  }, [prefs.sensitivity, prefs.touchSensitivity, prefs.invertY, prefs.keys, ready]);
  useEffect(() => {
    worldRef.current?.postProcessor?.setVibrance(prefs.vibrance);
  }, [prefs.vibrance, ready]);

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

  // Mutually exclusive field interactions share a single input lock.
  const [activeNpc, setActiveNpc] = useState<WorldNpcDef | null>(null);
  const talkingGuide = useRef<string | undefined>();
  talkingGuide.current = activeNpc?.id;
  const [riding, setRiding] = useState(false);
  const ridingRef = useRef(false);
  ridingRef.current = riding;
  const [duel,setDuel]=useState<ActionArena|null>(null);
  const [battlePaused,setBattlePaused]=useState(false);
  const worldBattle=duel?.state.match.mode==='wild';
  const duelView = useRef<ActionArena|null>(null);
  const [photoMode, setPhotoMode] = useState(false);
  const [photoStatus, setPhotoStatus] = useState('');
  const photoBusy = useRef(false);
  const [trainingId, setTrainingId] = useState<string | null>(null);
  const [gestures, setGestures] = useState(false);
  const gesturesRef = useRef(false);
  gesturesRef.current = gestures;
  const [resting, setResting] = useState(false);
  const [guestVisit, setVisit] = useState<PartnerVisit>();
  const [previewUid,setPreviewUid]=useState<string>();
  const [deskOpen,setDeskOpen]=useState(false);
  const requestedAction=useRef<DeskAction|{kind:'companion'|'wild'; id:string}>();
  const [forgeOpen, setForgeOpen] = useState(false);
  const rosterRef = useRef<CompanionRosterControls>(null);
  const rosterOpen = useRef(false);
  // T03 · 伙伴中心（野外精灵九面板 + 灵契伙伴互动的统一入口）。
  const [partnerCenter, setPartnerCenter] = useState(false);
  const [campOpen, setCampOpen] = useState(false);
  // undefined closes the journal. null opens the overview without a physical site.
  const [activeTreasure, setActiveTreasure] = useState<TreasureSite | null>();
  const [discovery,setDiscovery] = useState<SecretSite>();
  const [skyLamp, setSkyLamp] = useState<SkyTrailVisit>();
  // The wind trail is replayable. Never write its lights into the save or stamp book.
  const skyLamps = useRef(0);
  const activeLamp = useRef<SkyTrailVisit>();
  const closeSkyLamp = useCallback(() => {
    activeLamp.current = undefined;
    setSkyLamp(undefined);
  }, []);
  const lightSkyLamp = useCallback((site: SkyTrailVisit) => {
    if (activeLamp.current !== site) return;
    if (skyLamps.current & site.bit) worldRef.current?.skyBeacons.light(site.id);
    skyLamps.current |= site.bit;
    audio.cue('ui');
  }, []);
  type FieldReceipt = Pick<DiscoveryReceipt, 'text' | 'first' | 'regionComplete'> & { flight?: boolean };
  const [discoveryReward, setDiscoveryReward] = useState<FieldReceipt>();
  const [trailNote, setTrailNote] = useState<{ site: TrailVisit; text: string; key: number }>();
  useEffect(() => {
    if (!trailNote) return;
    const timer = window.setTimeout(() => setTrailNote(undefined), 6200);
    return () => window.clearTimeout(timer);
  }, [trailNote]);
  useEffect(() => {
    if (!discoveryReward) return;
    const id = window.setTimeout(() => setDiscoveryReward(undefined), 4700);
    return () => window.clearTimeout(id);
  }, [discoveryReward]);
  const [journalOrigin,setJournalOrigin] = useState<THREE.Vector3>();
  const ritualRef = useRef<{site:SecretSite; progress:number} | null>(null);
  const endRitual = useCallback((won:boolean) => {
    const site = ritualRef.current?.site;
    ritualRef.current = null;
    setDiscovery(undefined);
    const world = worldRef.current;
    if (!world || !site) return;
    if (won && world.secrets.nearby(world.cruise.getPlayerPosition())?.id === site.id) {
      const receipt = finishDiscovery(site.id);
      if (trackedFieldRef.current?.id === site.id) {
        trackedFieldRef.current = null;
        setTrackedField(null);
      }
      const floor = site.y ?? world.cruise.sampleVisualGround(site.x,site.z);
      world.festival.play(site,floor,motionRef.current);
      world.adventurer.interact();
      if (!motionRef.current && !world.cruise.riding && !world.scenePartner
          && fieldPartner(world).group.visible) world.pendingGesture = 'cheer';
      world.saveCheckpoint();
      setDiscoveryReward(receipt);
      toast(receipt.text, receipt.first ? 'success' : undefined);
    }
    containerRef.current?.focus({preventScroll:true});
  }, []);
  const [campPage, setCampPage] = useState<CampPage>();
  const [partnerTab, setPartnerTab] = useState<TabId>();
  const [initialShopId, setInitialShopId] = useState<string>();
  const [cityPage, setCityPage] = useState<TownPage>();
  const [courier, setCourier] = useState<RunStatus>();
  const [choosingTraveller, setChoosingTraveller] = useState(false);
  const [dreamOpen, setDreamOpen] = useState(false);
  const [dreamCode, setDreamCode] = useState('');
  const [dreamError, setDreamError] = useState('');
  const traveller = activeAppearance(game.travellerId);
  const stamps = game.ridgeStamps ?? 0;
  const hikeTarget = RIDGE_HIKE[stamps];
  const fieldRoster = useMemo(() => readRoster(game.roster), [game.roster]);
  const rosterPetCount = fieldRoster.instances.length;
  const { trail, daycare: { egg } } = fieldRoster;
  const trailLeft = trail ? trailLength(trail.speciesId) - trail.steps : Infinity;
  const trailGoal = useRef(trail?.speciesId);
  trailGoal.current = trail?.speciesId;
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
  // The weakened encounter remains catchable until the traveller leaves.
  const [battleWeaken, setBattleWeaken] = useState<{ hp: number; maxHp: number } | null>(null);

  useEffect(() => { setBattleWeaken(null); }, [wildMeet]);

  const [trainerPanel, setTrainerPanel] = useState(false);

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
  const localHost = cityPage?.nearby ? CITY_STOPS[cityPage.nearby].npc : null;
  const speaker = activeNpc ? null : localHost ?? speaking;
  const speakerRef = useRef<Citizen | null>(null);
  speakerRef.current = speaker;
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    world.settlements.setSpeaker(speaker);
    if (!speaker) return;
    const eye = new THREE.Vector3();
    if (!world.settlements.citizenEye(speaker, eye)) {
      const here = citizenFeet(speaker);
      eye.set(here.x, here.y + 1.61, here.z);
    }
    world.cruise.setConversationTarget(eye.x, eye.z, eye.y);
    world.adventurer.greet();
    return () => {
      world.cruise.setConversationTarget();
      world.settlements.setSpeaker(null);
      world.adventurer.lookAt();
    };
  }, [speaker, ready]);
  useEffect(() => { worldRef.current?.treasure.sync(game.treasure); }, [game.treasure, ready]);
  const submitTreasure = useCallback((action: TreasureAction): TreasureResult => {
    const world = worldRef.current;
    if (action.kind === 'site' && (!world || world.sanctuary || world.lockedEnemyId || world.trial.id ||
        !canMeetOnFoot(world.cruise) ||
        world.treasure.nearby(world.cruise.getPlayerPosition())?.id !== action.id)) {
      return { ok: false, progress: readTreasure(getGameSnapshot().treasure), reward: { cores: 0, xp: 0 },
        message: '走近这里再试试吧。' };
    }
    const result = claimTreasure(action);
    if (result.ok) {
      world?.treasure.sync(result.progress);
      if (action.kind === 'site') {
        world?.adventurer.interact();
        if (trackedFieldRef.current?.id === action.id) {
          trackedFieldRef.current = null;
          setTrackedField(null);
          world?.saveCheckpoint();
        }
      }
      audio.cue(action.kind === 'region' ? 'evolve' : 'ability');
    }
    return result;
  }, [audio]);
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
  const flightMode = useSyncExternalStore(companionFeedback.subscribe,companionFeedback.getFlightMode);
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
  const fieldPanelOpen = Boolean(discovery || skyLamp || journalOrigin || gestures || activeTreasure !== undefined || activeNpc || trainingId || cityPage || choosingTraveller || dreamOpen || deskOpen || campOpen || partnerCenter || regionPick || wildMeet || worldBattle || trainerPanel);
  otherOverlayOpen.current = Boolean(crossing || duel || activeNpc || trainingId || forgeOpen || logOpen || wildEncounter || fieldPanelOpen);

  const selectedIsland = machine.islandId ? islandById(machine.islandId) : null;
  const currentQuest = activeMainQuest(game);
  // The room may lend an ability from the player's team. This selection
  // belongs to the passage, not to the saved outdoor party or its order.
  const [roomPartner, setRoomPartner] = useState<string | null>(null);
  const travelingId = roomPartner ?? game.activeCompanion;
  const activeCompanion = useMemo(() => fieldCompanion(travelingId, game.evolutionStages), [travelingId, game.evolutionStages]);
  const trainingPet = companionById(trainingId);
  const trainingCost = trainingPet ? companionTrainCost(game.companions[trainingPet.id], trainingPet.id) : 0;
  const captureOptions = MODEL_COMPANIONS.filter((pet) => game.defeatedEnemies[pet.source] && !game.capturedCompanions[pet.id]);
  const capturePet = captureOptions.find((pet) => pet.id === captureId);
  const engagedEnemy = Boolean(lockedTarget?.engaged && worldRef.current?.lockedEnemyId === lockedTarget.id);
  const engagedBoss = engagedEnemy && Boolean(lockedTarget?.isBoss);
  const captureVisible = Boolean(capturePet && !logOpen && !engagedEnemy && !selectedIsland
    && !activeNpc && !forgeOpen);
  const loan = playtest && previewUid ? fieldRoster.instances.find(p=>p.uid===previewUid) : undefined;
  const following = useMemo<PartnerVisit|undefined>(()=>{
    const species=loan && expandedSpeciesById(loan.speciesId);
    if(!loan || !species) return;
    return {preview:true, id:species.id, uid:loan.uid, ability:inferRole(species.stats), shiny:!!loan.shiny,
      guestLabel:(loan.shiny?'异色 · ':'')+(loan.nickname || species.name)};
  },[loan?.uid,loan?.speciesId,loan?.shiny,loan?.nickname]);
  const visit = guestVisit ?? (!riding && !duel && !captureVisible && (!sanctuaryHud || (playtest && !roomPartner)) && !trialActive &&
    !engagedEnemy && flightMode==='ground' ? following : undefined);
  const showCampaignEnding = !currentQuest && !endingDismissed && !trackedField && !wildEncounter
    && !captureVisible && !logOpen && !selectedIsland && !activeNpc && !forgeOpen && !engagedEnemy;
  otherOverlayOpen.current ||= captureVisible;
  modalOpenRef.current = otherOverlayOpen.current || rosterOpen.current;
  otherInputLock.current = Boolean(crossing || duel || logOpen || forgeOpen || wildEncounter || captureVisible || trainingId || fieldPanelOpen);
  otherView.current=photoMode || display!=='ready' || showCampaignEnding;
  const roster = useMemo(() => MODEL_COMPANIONS.flatMap((base) => {
    const pet = fieldCompanion(base.id, game.evolutionStages)!;
    const rank = game.companions[pet.id];
    if (!rank) return [];
    const stage = game.evolutionStages?.[pet.id] ?? 0;
    const power = fieldCompanionPower(pet, rank, stage, game.litRuins);
    const ability = COMPANION_ABILITY_LABELS[pet.ability];
    const effect = pet.ability === 'assist' ? `${power.damage} 护势伤害`
      : pet.ability === 'flight' ? `满体力约 ${Math.round(glideSeconds(power.flightDistance))} 秒` : `持续 ${power.guardMs / 1000} 秒`;
    return [{ ...pet, rank, fighter:prepareFighter(game,pet.id), rankCap: COMPANION_MAX_RANK, nextCost: companionTrainCost(rank, pet.id),
      stage, bond: game.bond?.[pet.id] ?? 0,
      abilityLabel: `${ability} · ${effect}`,
      nextUnlock: rank >= COMPANION_MAX_RANK ? null : pet.ability === 'assist' ? '提高伤害并缩短冷却'
        : pet.ability === 'flight' ? '延长飞行时间，缩短冷却' : '延长护罩并缩短冷却' }];
  }), [game.companions, game.bond, game.maxShield, game.cannonDamage, game.level,
    // prepareFighter 现在会读 petPark（亲密度）/ petStatus（生活状态）→ 依赖必须跟上，
    // 否则摸一次伙伴后 roster 里的 fighter.power 会显示陈旧值。仅低频用户操作触发重算。
    game.petPark, game.petStatus, game.evolutionStages, game.litRuins]);
  const adventureFlow = useMemo(
    () => computeAdventureFlow(game.completed, {
      sanctuaries: game.sanctuaries,
      legacyGateAccess: game.legacyGateAccess,
    }),
    [game.completed, game.sanctuaries, game.legacyGateAccess],
  );
  const questArea = questSector(currentQuest?.target);
  const sector = WORLD_SECTORS.find((entry) => entry.id === sectorId) ?? WORLD_SECTORS[0];
  const forwardGateIndex = WORLD_SECTORS.findIndex((region) => region.id === questArea) >= sector.stage ? sector.stage - 1 : -1;
  const forwardGate = GATE_PLACES[forwardGateIndex];
  const gateData = ADVENTURE_GATES[forwardGateIndex];
  const gateOpen = forwardGateIndex === 0 ? adventureFlow.gate1Unlocked : adventureFlow.gate2Unlocked;
  const gateProgress = gateData
    ? WORLD_ISLANDS.filter((item) => item.sectorId === gateData.from && game.completed[item.chapterId]).length : 0;
  const gateRuin = forwardGate && gateData && !gateOpen && gateProgress < gateData.required
    ? WORLD_ISLANDS.find(site => site.sectorId === gateData.from && !game.completed[site.chapterId]) : undefined;
  const missingGateSanctuary = forwardGateIndex === 0 && !adventureFlow.gate1SanctuaryCleared ? 'dawn-cavern'
    : forwardGateIndex === 1 && !adventureFlow.gate2SanctuaryCleared ? 'waterfall-grotto' : undefined;
  const gateSanctuary = !gateOpen && !gateRuin && missingGateSanctuary
    ? SANCTUARY_PLACES.find((place) => place.sanctuaryId === missingGateSanctuary) : undefined;
  const navigationQuest = gateRuin ? { type: 'station' as const, id: gateRuin.id, label: gateRuin.stationName }
    : currentQuest?.target;
  const questTargetRef = useRef(navigationQuest);
  questTargetRef.current = navigationQuest;
  const mainWaypointRef = useRef<GatePlace | SanctuaryPlace | undefined>(undefined);
  mainWaypointRef.current = gateSanctuary ?? (gateOpen ? forwardGate : undefined);
  /* ------------------------------------------------------------- actions */

  // The menu, a portal dialog and the roster can close/open in one event.
  // Releasing one owner must not restart WebGL under another panel.
  const panelPauses = useRef(new Set<'menu' | 'dialog' | 'roster' | 'replay'>());
  const pausePanel = useCallback((panel: 'menu' | 'dialog' | 'roster' | 'replay', open: boolean) => {
    const pauses = panelPauses.current;
    if (open) pauses.add(panel);
    else pauses.delete(panel);
    const world = worldRef.current;
    if (open && world) {
      world.wildHud.update(world.cruise.getPlayerPosition(), false);
      audio.travel(0, world.cruise.telemetry, true);
      setGroundMotion(0, 0, 0, 0);
    }
    world?.manager.setPaused(pauses.size > 0 || !scenePrepared.current);
  }, [audio]);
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
    if (open || pink.current?.locked || otherInputLock.current) world.cruise.lockInput({pauseFlight: true});
    else world.cruise.unlockInput();
    rosterRef.current.setOpen(open);
  }, [pausePanel]);
  const closeRoster = useCallback(() => setRosterOpen(false), [setRosterOpen]);

  // Keep the backdrop live for greetings, pet care and physical treasure sites.
  // All panels own input. Pure menu transitions can retain the last world frame.
  const liveInteraction = !!(discovery || skyLamp || duel || localHost || gestures || guestVisit || activeNpc || activeTreasure || (trainingId && trainingId === game.activeCompanion));
  useLayoutEffect(() => {
    if (!ready) return;
    if (fieldPanelOpen) {
      travelToggle.current?.close(true);
      pedometer.interrupt();
      saveFieldSteps();
    }
    const hold = (fieldPanelOpen && !liveInteraction) || forgeOpen;
    const world = worldRef.current;
    if (hold && !visit && world?.scenePartner && scenePrepared.current) {
      // Clearing the visitor and restoring the travelling companion happen
      // in different phases. Retain the first frame with the companion back,
      // even if the reward or care dialog still owns the controls.
      let current = true;
      const retain = () => {
        if (!current || worldRef.current !== world || world.scenePartner) return;
        const pet = fieldPartner(world);
        if (world.shownCompanion && pet.hd && !pet.hd.root.visible) {
          world.manager.onNextFrameSubmitted(retain);
          return;
        }
        pausePanel('dialog', true);
      };
      world.manager.onNextFrameSubmitted(retain);
      pausePanel('dialog', false);
      return () => { current = false; };
    }
    pausePanel('dialog', hold);
  }, [ready, fieldPanelOpen, liveInteraction, forgeOpen, pausePanel, pedometer, saveFieldSteps, visit]);
  // React portals sit outside the world. Remove its duplicate keyboard and
  // touch targets from the focus order while a dialog is on top.
  useLayoutEffect(() => {
    const world = containerRef.current?.parentElement;
    if (!world || !fieldPanelOpen || duel) return;
    const trigger = document.activeElement;
    // A roaming target can disappear on the very next simulation tick.
    // Its prompt cannot safely receive focus after a catch or a retreat.
    const returnToField = !!wildMeet;
    world.inert = true;
    return () => {
      world.inert = rosterOpen.current;
      // A portal is mounted after inert has already cleared the browser focus.
      // Defer the fallback so another dialog or the original trigger gets priority.
      requestAnimationFrame(() => {
        if (!world.isConnected || world.inert || document.activeElement !== document.body ||
            document.querySelector('[role="dialog"][aria-modal="true"]:not([aria-hidden])')?.getClientRects().length) return;
        if (!returnToField && trigger instanceof HTMLElement && world.contains(trigger) &&
            !trigger.matches(':disabled') && trigger.getClientRects().length) {
          trigger.focus({ preventScroll: true });
        }
        if (document.activeElement === document.body) containerRef.current?.focus({ preventScroll: true });
      });
    };
  }, [fieldPanelOpen, duel, !!wildMeet]);
  const openCamp = useCallback(() => {
    setCampPage(undefined);
    setPartnerCenter(false);
    setCampOpen(true);
  }, []);
  useLayoutEffect(() => {
    const world = worldRef.current;
    if (world && world.adventurer.setTraveller(traveller.id)) {
      world.adventurer.hd?.setGroundSampler((x, z) => world.cruise.sampleVisualGround(x, z));
      patchPainterlyAir(world.adventurer.group, true);
      world.manager.renderer.shadowMap.needsUpdate = true;
    }
  }, [traveller.id, traveller.entityId, ready]);
  useEffect(() => {
    const world = worldRef.current;
    const npc = activeNpc && world?.npcs.get(activeNpc.id);
    if (!world || !npc) return;
    const eye = npc.eyePosition(new THREE.Vector3());
    world.cruise.setConversationTarget(eye.x, eye.z, eye.y);
    world.adventurer.lookAt(eye);
    world.adventurer.greet();
    return () => {
      world.cruise.setConversationTarget();
      world.adventurer.lookAt();
    };
  }, [activeNpc, ready]);
  const openPartnerCenter = useCallback(() => {
    setPartnerTab(undefined);
    setInitialShopId(undefined);
    setPartnerCenter(true);
  }, []);
  const closePartnerCenter = useCallback(() => {
    setPartnerCenter(false);
    refreshGameState();
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  // 任务16 · 旅人切磋开关：沿用伙伴中心的暂停/输入锁模式；
  // 解锁由 otherInputLock 的 layout effect 统一收口（trainerPanel 在其依赖中）。
  const openTrainerPanel = useCallback(() => {
    setTrainerPanel(true);
  }, []);
  const closeTrainerPanel = useCallback(() => {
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
    cancelFieldGesture(world);
    world.cruise.cancelInteractionReturn();
    setTrailNote(undefined);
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
    world.fieldAssist = undefined;
    world.companionGuardUntil = 0;
    setLockedTarget(null);
    setNearbyInteraction(null);
    setRegionalObservation(world, false);
    setActiveNpc(null);
    setActiveTreasure(undefined);
    ritualRef.current = null;
    setDiscovery(undefined);
    closeSkyLamp();
    setDiscoveryReward(undefined);
    setJournalOrigin(undefined);
    setForgeOpen(false);
    setRosterOpen(false);
    setCaptureId(null);
    setLogOpen(false);
  }, [leaveField, setRosterOpen]);

  // Keep the seasonal room outside the public map, discovery tables and
  // playtest catalogue. Its optional chunk cannot block starting the game.
  useEffect(()=>{
    if(!ready)return;
    const world=worldRef.current;
    if(!world)return;
    let live=true;
    void import('./festival/season').then(({watchSeason})=>{
      if(!live||worldRef.current!==world)return;
      const host: import('./festival/season').PinkHost = {
        world,audio,preview:playtest,
        reduced:()=>motionRef.current,
        available:()=>!modalOpenRef.current&&!otherInputLock.current&&!transfer.current&&!photoBusy.current&&
          !otherView.current&&!duelView.current&&phaseRef.current==='cruising'&&worldRef.current===world,
        focus:()=>containerRef.current?.focus({preventScroll:true}),
        reset:()=>{
          if(world.cruise.riding){world.cruise.setRiding(false);setRiding(false);}
          resetEncounter(world);
        },
        outdoor:visible=>{
          setOutdoorVisibility(world,visible);
          world.combat.group.visible=visible;
        },
        display:(inside,locked)=>{
          if(locked && world.cruise.riding){world.cruise.setRiding(false);setRiding(false);}
          const page=containerRef.current?.parentElement;
          if(!page)return;
          if(inside)page.dataset.newYear=locked?'show':'walk';
          else delete page.dataset.newYear;
        },
        install:(session,hud)=>{
          pink.current=session;
          if(live)setPinkHud(hud);
        },
      };
      pinkHostRef.current=host;
      stopSeason.current=watchSeason(host);
    }).catch(()=>{ /* a seasonal download must not block ordinary travel */ });
    return ()=>{
      live=false;
      stopSeason.current?.();
      stopSeason.current=null;
      pinkHostRef.current=null;
      pink.current=null;
    };
  },[ready,audio,resetEncounter]);

  const equipFromRoster = useCallback((id: string) => {
    const world = worldRef.current;
    if (world && (travelingId !== id || world.scenePartner?.preview)) {
      if (world.cruise.companionFlying) {
        toast('落地后再换伙伴。', 'warning');
        return;
      }
      cancelFieldGesture(world);
      world.fieldAssist = undefined;
      world.companionGuardUntil = 0;
      if (world.trial.id) leaveField();
    }
    setPreviewUid(undefined);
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

  const findMaterial = useCallback((itemId: ItemId) => {
    const world = worldRef.current;
    if (!world) return;
    if (world.sanctuary || world.trial.id || world.lockedEnemyId) {
      toast('先回到野外，再追踪材料。','warning');
      return;
    }
    const feet = world.cruise.getPlayerPosition();
    const harvested = readTradeLedger(getGameSnapshot().trade).gathered;
    const remaining = FORAGE_STOPS.filter(site => site.itemId === itemId && !harvested.includes(site.id));
    const distance = (site: ForageSite) => (feet.x-site.x)**2 + (feet.z-site.z)**2;
    const target = remaining.sort((a,b) => distance(a)-distance(b))[0];
    if (!target) {
      toast(FORAGE_STOPS.some(site => site.itemId === itemId) ? '今天已经采完这些材料，明天再来。' : '野外找不到这种材料。');
      return;
    }
    closePartnerCenter();
    trackField(target);
    toast(target.place + ' · 跟随罗盘寻找' + target.name);
  }, [closePartnerCenter, trackField]);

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
    if (!world || (!forceBypass && !allowArrival(world, def.sectorId))) return;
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
    if (pink.current?.inside) pink.current.exitForWarp();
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
    arrive(world.manager, '听风原野');
    const ret = world.sanctuaryReturn ?? sanctuaryApproach(stage.def);
    world.manager.scene.remove(stage.group);
    stage.dispose();
    world.sanctuary = null;
    world.lastExit = stage.def.id;
    world.sanctuaryReturn = null;
    world.lockedEnemyId = null;
    world.fieldAssist = undefined;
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
    world.fieldAssist = undefined;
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
    if (!world || !allowArrival(world, place.sectorId)) return;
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
    if (!world || !allowArrival(world, ADVENTURE_GATES[gate.gateIndex].from)) return;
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
    if (!world || !allowArrival(world, def.sectorId)) return;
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
    const encounter = animal ? world.roamingPets.encounterFor(animal, level)
      : rollEncounter(regionId, seed, { playerLevel: level, timeSlot: climate.time, weather: climate.weather });
    if (!encounter || (animal && animal.speciesId !== encounter.speciesId)) {
      toast('这片区域现在没有野生伙伴出没。', 'warning');
      return;
    }
    roamingSource.current = animal ?? null;
    bumpEncounterSeq(); // roster.encounterSeq += 1，落盘
    recordWildSighting(encounter.speciesId, !!animal, encounter.level);
    setRegionPick(false);
    setWildMeet(encounter);
  }, [fieldRoster.encounterSeq, climate]);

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
  }, []);

  // ── T08 · 世界战斗动作（遭遇 → 战斗 → 捕捉闭环） ────────────────────────
  // 出战队伍：roster.party 优先，缺省按仓库顺序取前 ROSTER_PARTY_MAX 只；
  // 技能配置经 getPetSkills 取 loadout / book / upgrades（prepareRosterFighter 的输入；
  // T23 技能养成线：upgrades 让槽位技能在战斗中取升级后版本）。
  // Battle and care panels borrow a partner without changing the travel save.
  // Only a visible interaction keeps the scenery moving behind a menu.
  const showPartner = useCallback((id: string | null, action: PartnerAction = 'cheer',
    shiny = false, transient = false, uid?: string) => {
    const world = worldRef.current;
    if (!world) return;
    // A win sends the last active fighter off with a high five. Keep the
    // individual, including its colour variant, until the return step ends.
    if (!id && action === 'highFive' && world.scenePartner && !world.scenePartner.dismiss) {
      const partner = world.scenePartner;
      id = partner.id;
      uid = partner.uid;
      shiny = !!partner.shiny;
      transient = true;
    }
    const travel = uid ? undefined : fieldCompanion(id, getGameSnapshot().evolutionStages);
    const animal = !travel && id ? expandedSpeciesById(id) : undefined;
    const ability = travel?.ability ?? (animal && inferRole(animal.stats));
    if (!id || !ability || world.cruise.companionFlying || contactRequiresLanding(world.cruise, action)) {
      setVisit(undefined);
      return;
    }
    if (animal && !world.visitor.visitSpaceCheck(id)) {
      cancelFieldGesture(world);
      setVisit(undefined);
      toast('这里转不开身，带伙伴去开阔的地方再试吧。', 'warning');
      return;
    }
    if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    world.fieldAssist = undefined;
    world.companionGuardUntil = 0;
    const request: PartnerVisit = {id, ability, shiny, action, uid};
    if (transient) request.dismiss = () => setVisit(current => current === request ? undefined : current);
    setVisit(request);
  }, []);

  const checkCare = useCallback((id: string, action: PartnerAction, uid?: string): string | undefined => {
    const world = worldRef.current;
    if (!world || world.lockedEnemyId || world.trial.id || !canMeetOnFoot(world.cruise) ||
        world.cruise.immersion >= .54 || contactRequiresLanding(world.cruise,action))
      return '先在草地或岸边站稳，再和伙伴互动。';
    if (uid) {
      const pet = readRoster(getGameSnapshot().roster).instances.find(p => p.uid===uid);
      if (!pet || pet.speciesId!==id) return '这位伙伴已离开队伍和仓库。';
      if (!world.visitor.visitSpaceCheck(id)) return '这里转不开身，带伙伴去开阔处吧。';
    }
  }, []);

  const inviteGuest = useCallback((uid: string): string | undefined => {
    const world = worldRef.current;
    const individual = readRoster(getGameSnapshot().roster).instances.find(p => p.uid===uid);
    const animal = individual && expandedSpeciesById(individual.speciesId);
    if (!world || !individual || !animal) return '没有找到这位伙伴。';
    if (world.sanctuary) return '回到户外再邀请伙伴吧。';
    const reason = checkCare(individual.speciesId,'pet',uid);
    if (reason) return reason;
    world.cruise.cancelInteractionReturn();
    cancelFieldGesture(world);
    if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    world.cruise.resumeFollow();
    const request: PartnerVisit = {
      uid, id: individual.speciesId, ability: inferRole(animal.stats), shiny: !!individual.shiny,
      guestLabel: (individual.shiny ? '异色 · ' : '') + (individual.nickname || animal.name),
      dismiss: () => setVisit(current => current===request ? undefined : current),
    };
    setVisit(request);
    setPartnerCenter(false);
    setGestures(true);
  }, [checkCare]);

  const careForPartner = useCallback((id: string, action: PartnerAction, uid?: string) => {
    const individual = uid ? readRoster(getGameSnapshot().roster).instances.find(pet => pet.uid === uid) : undefined;
    if (uid && individual?.speciesId !== id) return;
    showPartner(id, action, individual?.shiny, true, uid);
  }, [showPartner]);

  const startAction = useCallback<ActionStart>((match, finish) => {
    const world=worldRef.current;
    if(!world || duelView.current || transfer.current || !scenePrepared.current || !match.team.length || !match.foes.length) return false;
    const {manager,cruise}=world;
    if(cruise.companionFlying || cruise.flying || cruise.jumping || cruise.climbing || cruise.skyTransit || cruise.skyRescuing) {
      toast('请先降落，在站稳后发起挑战。','warning');
      return false;
    }
    const surface=new FieldSurface(cruise.getPlayerPosition(),cruise);
    const id=match.foes[match.enemy ?? 0]?.id;
    const elite=world.sanctuary?.eliteUnit;
    const unit=match.mode==='field' ? (elite?.def.id===id ? elite : world.enemies.get(id)) : undefined;
    const animal=match.mode==='wild' ? roamingSource.current : null;
    const original=unit?.group ?? (animal ? world.roamingPets.group.getObjectByName(animal.id) : undefined);
    const current=original?.getWorldPosition(new THREE.Vector3()) ?? animal;
    const dx=current ? current.x-surface.origin.x : -Math.sin(cruise.headingYaw);
    const dz=current ? current.z-surface.origin.z : -Math.cos(cruise.headingYaw);
    // Keep a visible wild opponent in its approach direction. A shop,
    // trainer or court challenge instead uses the direction of the camera.
    const boss=match.foes[match.enemy ?? 0]?.boss;
    const gap=boss ? 13 : 8;
    const distance=current ? THREE.MathUtils.clamp(Math.hypot(dx,dz),boss ? 10 : gap*.58,gap+2) : gap;
    const spawn=surface.spawn(dx,dz,distance);
    if(!surface.supported(0,0) || Math.hypot(spawn.x,spawn.z)<(boss ? 7 : .9)) {
      toast('这里太狭窄，请到旁边的空地再发起挑战。','warning');
      return false;
    }
    cancelFieldGesture(world);
    cruise.cancelInteractionReturn();
    if(cruise.riding) {
      cruise.setRiding(false);
      setRiding(false);
    }
    const view=new ActionArena(manager.camera,manager.scene,surface,
      match,getGameSnapshot(),handheldSurface(),name=>audio.cue(name),finish,world.adventurer,spawn,original);
    duelView.current=view;
    world.wildHud.update(cruise.getPlayerPosition(),false);
    cruise.lockInput({pauseFlight:true});
    manager.setPaused(false);
    manager.setIdleRendering(false);
    manager.prioritizeRendering(true);
    setBattlePaused(false);
    setDuel(view);
    audio.cue('ability');
    return true;
  },[audio]);
  const pauseAction=useCallback((paused:boolean)=>{
    if (!duelView.current) return;
    duelView.current.pause(paused);
    setBattlePaused(paused);
    worldRef.current?.manager.prioritizeRendering(true);
  },[]);
  const finishAction=useCallback(()=>{
    const view=duelView.current;
    if(!view) return;
    const settle=view.takeResult();
    if(!settle)return;
    duelView.current=null;
    view.dispose();
    const {match,result}=view.state;
    if ((match.mode==='field'||match.mode==='wild') && (result==='won'||result==='fled')) {
      worldRef.current?.cruise.resumeAfterBattle(view.position,view.forward);
    }
    setDuel(null);
    setBattlePaused(false);
    settle();
    worldRef.current?.manager.prioritizeRendering(true);
  },[]);
  useLayoutEffect(()=>{
    if(!duel)return;
    document.body.dataset.skyAction='active';
    return ()=>{delete document.body.dataset.skyAction;};
  },[duel]);
  const startWorldBattle = useCallback(() => {
    if (!wildMeet || battleWeaken || duelView.current) return;
    const pets = fieldParty(fieldRoster);
    if (!pets.length) {
      toast('还没有野外伙伴，先去收服或孵化一只吧。', 'warning');
      return;
    }
    const team = pets.map(pet => {
      const slot = getPetSkills(pet.uid, fieldRoster);
      return prepareRosterFighter(pet, slot.loadout, slot.book, slot.upgrades);
    });
    const initial=beginWorldBattle(team,spawnWildFoe(wildMeet));
    startAction(wildMatch(initial),result=>{
      if(result.outcome!=='won'){
        if(result.outcome==='lost')recordBattleLoss();
        return;
      }
      const uid=result.team[result.active].id;
      const winner=readRoster(getGameSnapshot().roster).instances.find(p=>p.uid===uid);
      if(!winner) {toast('出战伙伴已离开队伍，无法写入战绩。','warning');return;}
      const reward=applyWorldRewards(winner,initial.foe);
      const saved = updateRosterPet(reward.pet);
      if (!saved.ok) { toast(saved.reason ?? '伙伴的战斗记录未能保存。', 'warning'); return; }
      reportQuestProgress('battle', 1);
      const name = expandedSpeciesById(reward.pet.speciesId)?.name ?? '伙伴';
      toast(`${name} 获得 ${reward.expGained} 经验${reward.levelsGained > 0 ? `，升级到 Lv.${reward.pet.level}` : ''} · 野生精灵已虚弱，收服机会提高`, 'success');
      setBattleWeaken({hp:1,maxHp:initial.foe.max});
    });
  }, [wildMeet, battleWeaken, fieldRoster, startAction]);

  const approachIsland = useCallback(
    (def: WorldIslandDef, preserveFeet = false) => {
      const world = worldRef.current;
      if (!world || (!preserveFeet && !allowArrival(world, def.sectorId))) return;
      const node = world.islands.get(def.id);
      if (!node) return;
      const landing = preserveFeet ? null : stationLanding(world, def);
      if (!preserveFeet && !landing) {
        toast('遗迹附近没有安全落点。', 'warning');
        return;
      }
      if (world.sanctuary) exitSanctuary();
      resetEncounter(world);
      const view = world.stationViews.get(def.id)!;
      dispatch({ type: 'APPROACH', islandId: def.id });
      if (!preserveFeet) arrive(world.manager, def.stationName);
      world.cruise.flyTo(view.position, view.lookAt, reduceMotion ? 0 : 0.65, !preserveFeet, landing ?? undefined);
      if (landing) world.saveCheckpoint();
      if (reduceMotion) dispatch({ type: 'ARRIVED' });
      recordDiscovery(def.chapterId);
    },
    [arrive, exitSanctuary, reduceMotion, resetEncounter],
  );

  const approachNpc = useCallback(
    (def: WorldNpcDef) => {
      const world = worldRef.current;
      if (!world || !allowArrival(world, def.sectorId)) return;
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
      node.emphasize();
      setActiveNpc(def);
    },
    [arrive, resetEncounter],
  );

  const handleCombatVictory = useCallback((def: WorldEnemyDef) => {
    const target = worldRef.current?.enemies.get(def.id);
    if (!target || target.state === 'defeated') return;
    const before = getGameSnapshot();
    const recruit = MODEL_COMPANIONS.find((pet) => pet.source === def.id && !before.capturedCompanions[pet.id]);
    recordEnemyDefeated(def.id, def.chapterId, def.rewardXp, def.rewardCores);
    // ── 先结算（上面的 recordEnemyDefeated）后上报：任务进度 + 亲密事件 ──
    // 出战伙伴取结算后的快照，避免 recordEnemyDefeated 的 writeGame 覆盖上报结果。
    const winnerId = getGameSnapshot().activeCompanion;
    reportQuestProgress('battle', 1);
    if (winnerId) triggerBondEvent(winnerId, 'victory-parade');
    setLockedTarget(null);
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
  }, []);

  const challenge = useCallback((world:WorldRefs, unit:EnemyUnit, approach=activeFieldAssist(world)?.ability) => {
    if (duelView.current || world.cruise.companionFlying || world.trial.id) return;
    if (unit.state === 'broken') {
      if (world.sanctuary) purifySanctuaryElite(world);
      else handleCombatVictory(unit.def);
      return;
    }
    if (world.cruise.riding) {
      world.cruise.setRiding(false);
      setRiding(false);
    }
    const snap = getGameSnapshot();
    cancelFieldGesture(world);
    world.fieldAssist = undefined;
    world.companionGuardUntil = 0;
    syncAssist(world);
    companionFeedback.updateAssist();
    const initial = beginBattle(snap, unit.def, Boolean(world.sanctuary?.mechanismReady), approach);
    const started=startAction(fieldMatch(initial,unit.def),result=>{
      setLockedTarget(null);
      if(result.outcome==='won') {
        unit.showDuelHealth(0);
        if(world.sanctuary?.eliteUnit===unit)purifySanctuaryElite(world);
        else handleCombatVictory(unit.def);
      } else {
        unit.resetAttack();
        unit.hp=unit.maxHp;
        world.lockedEnemyId=null;
        if(result.outcome==='lost')recordBattleLoss();
        containerRef.current?.focus({preventScroll:true});
      }
    });
    if(!started)return;
    unit.startChallenge();
    unit.group.visible=false;
    world.lockedEnemyId=unit.def.id;
  }, [startAction, companionFeedback, purifySanctuaryElite, handleCombatVictory]);

  const engageEnemy = useCallback(
    (def: WorldEnemyDef) => {
      const world = worldRef.current;
      if (!world || !allowArrival(world, def.sectorId)) return;
      const unit = world.enemies.get(def.id);
      if (!unit) return;
      const { x, z } = unit.group.position;
      if (!world.cruise.placeNear(x, z, unit.strikeReach + getGameSnapshot().upgrades.radar * 0.65)) {
        toast('附近没有落脚点，请沿陆地靠近。', 'warning');
        return;
      }
      const approach=activeFieldAssist(world)?.ability;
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
      toast('靠近异象后，和伙伴并肩迎战。', 'warning');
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
    const nextLook = climate.look(world.currentLook.theme, moodOfSector(world.sectorId));
    world.targetLook = nextLook;
    // Keep fractional weather on district borders even when a clock key is reselected.
    world.weatherSystem.applyLook(nextLook, immediate);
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
      if (!world.cruise.inSanctuary) world.manager.setExpFog(nextLook.fogColor, nextLook.fogDensity);
      world.postProcessor?.setSun(nextLook.sunDir, nextLook.cloudLayers, nextLook.moonlight);
    }
  }, [climate]);
  const changeClock=(time:TimeOfDay)=>{
    climate.time=time;
    climate.reference=null;
    const p=worldRef.current?.cruise.getPlayerPosition();
    if(p)climate.move(p.x,p.z);
    setTimeOfDay(time);
    writeSaveRecord('weather',time==='day'?'clear':time);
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
    if (!playtest && sec.stage > 1 && !world.gate1Unlocked) {
      toast('先完成萤晶洞窟和听风渡门条件，再前往银叶营地。', 'warning');
      return;
    }
    if (!playtest && sec.stage > 2 && !world.gate2Unlocked) {
      toast('先通关月镜水廊或飞瀑花庭，并点亮渡门，再前往星落营地。', 'warning');
      return;
    }
    if (pink.current?.inside) pink.current.exitForWarp();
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
      + sancKey + (snap.legacyGateAccess ?? 0);
    if (world.visualProgress === visualProgress) return;
    world.visualProgress = visualProgress;
    const flow = computeAdventureFlow(completed, {
      sanctuaries: snap.sanctuaries,
      legacyGateAccess: snap.legacyGateAccess,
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

  const scenePrepared = useRef(false);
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
          if (state==='lost') pauseAction(true);
          if (state === 'restoring') worldRef.current?.settlements.restoreResidentTextures();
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
    const unregisterView = configureHdRenderer(manager.renderer, manager.scene, manager.camera, () => postProcessor);
    const clearFailure = setHdFailureHandler(onAssetFailure);
    const devicePerf=beginDevicePerf(manager);
    function closeAssets() {
      devicePerf.dispose();
      setGroundMotion(0, 0, 0, 0);
      scenePrepared.current = false;
      clearFailure();
      unregisterView();
      disposeHdPool();
    }
    lowCapacity ||= softwareRendering;
    // Distant hero landmarks still mark the skyline. Keep full station models near the player.
    const stationRenderRange = 340;
    const worldElement = container.parentElement;
    // The world is graded once, after the full scene has been blended in linear light.
    manager.renderer.toneMapping = THREE.NoToneMapping;
    const missionControl = (event: Event) => event.target instanceof Element && event.target.closest(
      '.world__mission-switch,.world__mission-bearing,.route-fold,.world__travel-toggle,#world-travel-actions,.field-bearing,.field-party,#travel-log,.rpg-dialog'
    );
    // One thumb can fold a HUD card while the other is steering. Track where
    // each press began, even if implicit capture retargets the release.
    const hudPresses = new Set<number>();
    const activeTouches = new Set<number>();
    let lastActiveWorldAt = performance.now();
    const lastCameraMatrix = new THREE.Matrix4();
    const onPointerPress = (event: PointerEvent) => {
      if (missionControl(event)) {
        hudPresses.add(event.pointerId);
        manager.prioritizeOverlay();
        return;
      }
      if (event.pointerType !== 'mouse') activeTouches.add(event.pointerId);
      lastActiveWorldAt = performance.now();
      manager.prioritizeRendering();
    };
    const wakeForAction = (event: Event) => {
      if (event instanceof PointerEvent) {
        activeTouches.delete(event.pointerId);
        if (hudPresses.delete(event.pointerId)) {
          manager.prioritizeOverlay();
          return;
        }
      } else if (event instanceof KeyboardEvent && (event.key === 'Enter' || event.key === ' ') && missionControl(event)) {
        manager.prioritizeOverlay();
        return;
      }
      lastActiveWorldAt = performance.now();
      manager.prioritizeRendering(true);
    };
    const cancelTouch = (event: PointerEvent) => {
      hudPresses.delete(event.pointerId);
      activeTouches.delete(event.pointerId);
    };
    const clearTouchHold = () => {
      hudPresses.clear();
      activeTouches.clear();
    };
    const wakeWhileDragging = (event: PointerEvent) => {
      if ((event.pointerType === 'mouse' && !event.buttons) || hudPresses.has(event.pointerId)) return;
      lastActiveWorldAt = performance.now();
      if (event.pointerType === 'touch' && event.target === manager.renderer.domElement) manager.steerCamera();
      else manager.prioritizeRendering();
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

    setPainterlyReducedMotion(motionRef.current);
    const sky = new SciFiSkyDome(initialLook, reduceMotion);

    const compact = handheldSurface();
    const lights = new SciFiLightingRig(initialLook, Math.min(manager.renderer.capabilities.maxTextureSize, compact ? 2048 : 4096));
    if (compact) prepareHandheldShadow(lights.sun);
    const bridgeLight = GrandWorldLandmarks.bridgeLamp(compact);
    // The device profile controls streaming and residency. Snow layers,
    // storm lighting, mist and lantern reach are part of the weather itself.
    const weatherSystem = new WeatherSystem(initialLook, reduceMotion, false, false);
    weatherSystem.applyLook(initialLook, true);
    const postProcessor = createPainterlyOutput(manager.renderer, manager.scene, manager.camera, initialLook.sunDir, sky.mesh);
    postProcessor.setVibrance(prefs.vibrance);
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
    terrain.reflection.installSun(lights.sun, lights.group);
    bindTerrainHorizon(manager.camera, terrain.group);
    postProcessor.setOutdoorPass((renderer, scene, camera) =>
      terrain.reflection.renderWorld(renderer, scene, camera, manager.canReuseWaterFrame), terrain.reflection);
    const visualHeightAt = renderedGround(terrain.group);
    const meadow = preparePainterlyGrass(painterlyAir(), terrain.group, visualHeightAt, manager);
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
    // A cold 2D canvas can start the GPU process synchronously inside
    // React's first layout. Let the loading view paint and WebGL acquire
    // its context first. The party still mounts under the inert cover.
    setHudCanvasReady(true);
    devicePerf.progress(58);
    onProgress(58);
    const assembling = new StartupResources();
    const releaseTerrain = assembling.cancellationHandler(() => {
      disposed = true;
      assembling.dispose();
      meadow.cancel();
      cancelTravelChart();
      framing.disconnect();
      bridgeLight?.dispose();
      terrain.dispose();
      sky.dispose();
      weatherSystem.dispose();
      resetPainterlyScene();
      closeAssets();
      manager.dispose();
    });
    yield releaseTerrain;
    // Ask the system for its native device while only the opening materials
    // are linking. A late request can sit behind the whole world warmup.
    if (overlapCompilation) audio.prepareOutput();
    // The terrain buffer is now final. Paint the independent chart while the
    // town and foliage are being assembled, before movement owns the frame.
    // A worker can prepare the pixel bands even without OffscreenCanvas.
    if (typeof Worker !== 'undefined') void prepareTravelChart();
    const grandLandmarks = yield* GrandWorldLandmarks.assemble(reduceMotion, compact, bridgeLight);
    yield assembling.keep(grandLandmarks);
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
    devicePerf.progress(67);
    onProgress(67);
    if (meadow.pending()) {
      devicePerf.progress(69);
    onProgress(69);
      yield releaseTerrain;
    }
    const escarpment = yield* assembleSunlitEscarpment();
    yield assembling.keep(escarpment);
    const city = new WindCity();
    yield assembling.keep(city);
    const skyCapital = yield* SkyCapital.assemble(compact);
    yield assembling.keep(skyCapital);
    const skyBeacons = new SkyTrailBeacons(compact);
    yield assembling.keep(skyBeacons);
    let skyStatus='', highLayer=false, lastStamp=0;
    const horizon = new CrownHorizon(compact);
    yield assembling.keep(horizon);
    let onSkyWalk = false;
    let lastTown: string | undefined;
    city.setSignals(snap.windSignals);
    const expedition = new ExpeditionVistas(EXPEDITION_PLACES, visualHeightAt);
    yield assembling.keep(expedition);
    const gorgeRock = yield* GorgeRockRims.assemble(visualHeightAt, compact);
    yield assembling.keep(gorgeRock);
    const lakeFalls = yield* LakeFalls.assemble(visualHeightAt);
    yield assembling.keep(lakeFalls);
    const lakeHabitat = new LakeHabitat(visualHeightAt, compact);
    yield assembling.keep(lakeHabitat);
    lakeFalls.group.add(lakeHabitat.group);
    devicePerf.progress(72);
    onProgress(72);
    const outdoorObstacles = [...expedition.obstacles, ...gorgeRock.obstacles, ...lakeFalls.obstacles];
    // 画家口径的草：围着相机重复铺设的实例草，替换原来的稀疏卡片草
    const riparian = new RiparianDetails(terrain.group);
    yield assembling.keep(riparian);
    const cascades = new RiverCascades(reduceMotion, terrain.group);
    cascades.applyLook(initialLook);
    yield assembling.keep(cascades);
    const gorgeWater = new GorgeWater(visualHeightAt, reduceMotion, compact, terrain.riverbed);
    gorgeWater.applyLook(initialLook);
    yield assembling.keep(gorgeWater);
    const ridgeWaterfalls = new RidgeWaterfalls(reduceMotion);
    yield assembling.keep(ridgeWaterfalls);
    const dragon = new CelestialNeuralDragon(reduceMotion);
    yield assembling.keep(dragon);
    const roads = new GoldenKnowledgeRoads(reduceMotion);
    roads.applyLook(initialLook);
    yield assembling.keep(roads);
    const gates = new SectorWarpGates(reduceMotion);
    yield assembling.keep(gates);
    const frustum = new FrustumScheduler();
    const arenas = new BossCombatArenas(reduceMotion);
    yield assembling.keep(arenas);
    const islands = new Map<string, LandmarkNode>();
    for (const def of WORLD_ISLANDS) {
      const node = createLandmark({ def, reduceMotion });
      node.applyTheme(theme);
      node.setCompleted(Boolean(snap.completed[def.chapterId]));
      islands.set(def.id, node);
      yield assembling.keep(node);
    }

    linkOutdoor(escarpment.mesh, expedition.group, city.group, skyCapital.group, skyBeacons.group, horizon.group, riparian.group, cascades.group,
      gorgeWater.group, gorgeRock.group, lakeFalls.group, ridgeWaterfalls.group, dragon.group, roads.group,
      gates.group, arenas.group, ...Array.from(islands.values(), node => node.group));
    devicePerf.progress(76);
    onProgress(76);
    yield;
    const barriers = [...arenas.paving,...gorgeRock.outcrops];
    const stationViews = new Map(WORLD_ISLANDS.map(def => [def.id,
      stationApproachView(def, islands.get(def.id)!.approachView(), barriers)]));
    const groves = yield* PineAndCrystalGroves.assemble(compact, [...stationViews.values()], visualHeightAt, SANCTUARIES, crowdsLodge);
    groves.applyLook(initialLook);
    yield assembling.keep(groves);
    if (overlapCompilation && lights.sun.castShadow && manager.renderer.shadowMap.enabled) {
      postProcessor.prepareShadows(outdoorLights, groves.crownDepth);
    }
    const heroLandmarks = new MacroHeroLandmarks(visualHeightAt);
    yield assembling.keep(heroLandmarks);
    const commons = yield* AdventureCommons.assemble(visualHeightAt, compact);
    yield assembling.keep(commons);
    const lakeLanding = yield* LakeLanding.assemble(visualHeightAt, compact);
    yield assembling.keep(lakeLanding);
    devicePerf.progress(80);
    onProgress(80);
    const settlements = new Settlements(compact, postProcessor.stageVertices, manager.stream,
      postProcessor.prepareDistrict, undefined, texture => manager.renderer.initTexture(texture));
    yield assembling.keep(settlements);
    const frontier = yield* FrontierLandmarks.assemble(visualHeightAt, compact);
    yield assembling.keep(frontier);
    const farRanges = new FarRanges(visualHeightAt, compact);
    yield assembling.keep(farRanges);
    const replaySeed = (window as Window & { __worldFieldSeed?: () => number }).__worldFieldSeed?.();
    const roamingPets = new RoamingPets(visualHeightAt, compact, replaySeed, meadow.wildFoot,
      () => !manager.deferRoomPreparation && !manager.stream.preparing && !modalOpenRef.current &&
        !transfer.current && !photoBusy.current);
    yield assembling.keep(roamingPets);
    const townTrail = new TownTrail(visualHeightAt);
    yield assembling.keep(townTrail);
    const motes = new CosmicDustMotes(initialLook, reduceMotion);
    yield assembling.keep(motes);

    const adventurer = new PlayerAdventurer(reduceMotion, snap.travellerId);
    yield assembling.keep(adventurer);
    const modelCompanion = new ModelCompanion();
    const initialPartner = snap.activeCompanion && snap.activeCompanion !== FOUNDATION_ID
      ? fieldCompanion(snap.activeCompanion, snap.evolutionStages) : undefined;
    if (initialPartner) modelCompanion.setSpecies(initialPartner, snap.evolutionStages?.[initialPartner.id] ?? 0);
    yield assembling.keep(modelCompanion);
    const foundation = new FoundationCompanion(false);
    foundation.sync(snap.completed);
    yield assembling.keep(foundation);
    const fieldSites = new CompanionFieldSites(visualHeightAt);
    yield assembling.keep(fieldSites);
    const habitatTrails = new HabitatTrails();
    yield assembling.keep(habitatTrails);
    const trial = new FieldTrialRun();
    fieldSites.setRun(trial);
    adventurer.group.add(modelCompanion.group, foundation.group);
    adventurer.applyTheme(theme);
    const combat = new CombatEngine();
    yield assembling.keep(combat);

    const starfield = new DataStarfield();
    starfield.applyLook(initialLook);
    starfield.setReduceMotion(reduceMotion);
    yield assembling.keep(starfield);
    const aurora = new BackpropAurora();
    yield assembling.keep(aurora);
    const storm = new NanStorm(reduceMotion);
    yield assembling.keep(storm);
    const sanctuaryPortals = new SanctuaryPortals(reduceMotion, compact);
    yield assembling.keep(sanctuaryPortals);
    linkOutdoor(groves.group, heroLandmarks.group, frontier.group, commons.group, lakeLanding.group, adventurer.group,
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
        assembling.keep(skinMat);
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
      lakeFalls.group,
      ridgeWaterfalls.group,
      arenas.group,
      groves.group,
      heroLandmarks.group,
      horizon.group,
      frontier.group,
      commons.group,
      lakeLanding.group,
      roads.group,
      habitatTrails.group,
    ]) {
      freezeStaticSubtree(staticObj);
      yield;
    }

    const outdoorGroups: THREE.Object3D[] = [
      city.group,
      skyCapital.group,
      skyBeacons.group,
      horizon.group,
      lights.group,
      sky.mesh,
      terrain.group,
      escarpment.mesh,
      expedition.group,
      riparian.group,
      cascades.group,
      gorgeWater.group,
      gorgeRock.group,
      lakeFalls.group,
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
      lakeLanding.group,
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

    // The same surface sampler drives feet, collision, and labels.
    const npcs = new Map<string, NpcNode>();
    for (const def of WORLD_NPCS) {
      const node = new NpcNode(def, reduceMotion, compact, visualHeightAt);
      node.setTalked(Boolean(snap.talkedNpcs[def.id]));
      npcs.set(def.id, node);
      pickTargets.push(node.group);
      manager.scene.add(node.group);
      yield assembling.keep(node);
    }

    // 3. All 12 Patrolling Monsters + 3 Colossal Sector Bosses
    const enemies = new Map<string, EnemyUnit>();
    for (const [idx, def] of WORLD_ENEMIES.entries()) {
      const unit = new EnemyUnit(def, reduceMotion, idx);
      if (snap.defeatedEnemies[def.id]) unit.shatter();
      enemies.set(def.id, unit);
      pickTargets.push(unit.group);
      manager.scene.add(unit.group);
      yield assembling.keep(unit);
    }

    // A loading screen does not own travel input. Attach these only once
    // all interruptible geometry and actor work has completed.
    if (paceIdle) {
      worldElement?.addEventListener('pointerdown', onPointerPress, true);
      worldElement?.addEventListener('pointerup', wakeForAction, true);
      worldElement?.addEventListener('pointercancel', cancelTouch, true);
      worldElement?.addEventListener('pointermove', wakeWhileDragging, true);
      window.addEventListener('blur', clearTouchHold);
      window.addEventListener('keydown', wakeForAction, true);
    }
    const cruise = new GroundTravelController({
      camera: manager.camera,
      domElement: manager.renderer.domElement,
      reduceMotion,
      portalFloor: (x, z, h) => lakeLanding.heightAt(x, z,
        sanctuaryPortals.floor.standingHeight(x, z, heroLandmarks.surface.standingHeight(x, z, h))),
      visibleGround: (x,z) => commons.lane.heightAt(x,z,arenas.standingHeight(x,z,visualHeightAt(x,z))),
      groveTop: (x,z,pad) => groves.obstacleTop(x,z,pad),
      trunkLimit: (eye,boom) => groves.trunkLimit(eye,boom),
      rockSurface: (x,z) => Math.max(gorgeRock.surface.heightAt(x,z),lakeFalls.surface.heightAt(x,z),
        grandLandmarks.ridgeHeightAt(x,z)),
    });
    const sampleFeet = (x: number, z: number) => cruise.sampleVisualGround(x, z);
    const partnerScene = new PartnerScene(manager.camera, { sampleVisualGround: sampleFeet, waterHeight: waterSurfaceAt },
      (eye, subject, radius) => cruise.clearBattleView(eye,subject,radius), setResting);
    const gestureCamera = new GestureCamera(manager.camera, (eye,subject,radius) => cruise.clearBattleView(eye,subject,radius));
    yield assembling.keep(partnerScene);
    const wanderingFriends = new WanderingFriends(sampleFeet, compact);
    yield assembling.keep(wanderingFriends);
    const forage = new ForageWorld(sampleFeet, compact);
    const shops = new MerchantStalls(sampleFeet,compact);
    yield assembling.keep(shops);
    const streetMargins = yield* StreetMargins.assemble(compact);
    yield assembling.keep(streetMargins);
    yield assembling.keep(forage);
    const secrets = new SecretWorld(sampleFeet,compact);
    yield assembling.keep(secrets);
    while (!secrets.step()) yield;
    const festival = new SecretCelebration(compact,sampleFeet);
    yield assembling.keep(festival);
    const cliffFlocks = new CliffFlocks(visualHeightAt, compact);
    yield assembling.keep(cliffFlocks);
    // Announce each flock type only on the first shared flight per journey.
    const sharedFlights = new Set<'polar' | 'coast'>();
    let forageDay = todayKey(), forageTimer = 1;
    let forageLedger = getGameSnapshot().trade;
    let harvested = readTradeLedger(forageLedger, forageDay).gathered;
    outdoorGroups.push(wanderingFriends.group, forage.group, secrets.group, festival.group, cliffFlocks.group, shops.group, streetMargins.group, partnerScene.group);
    manager.scene.add(wanderingFriends.group, forage.group, secrets.group, festival.group, cliffFlocks.group, shops.group, streetMargins.group, partnerScene.group);
    linkOutdoor(wanderingFriends.group, forage.group, secrets.group, festival.group, cliffFlocks.group, shops.group, streetMargins.group, partnerScene.group);
    const visitor = new VisitingPartner(cruise, compact);
    adventurer.group.add(visitor.group);
    const treasure = new TreasureWorld(sampleFeet, reduceMotion);
    treasure.sync(snap.treasure);
    outdoorGroups.push(treasure.group);
    manager.scene.add(treasure.group);
    linkOutdoor(treasure.group);
    const wildHud = new WildMeetHud(roamingPets, manager.camera, manager.renderer.domElement,
      active => cruise.setSpeedMultiplier(getGameSnapshot().speedMultiplier * (active ? 0.5 : 1)));
    adventurer.hd?.setGroundSampler(sampleFeet);
    modelCompanion.hd?.setGroundSampler(sampleFeet);
    foundation.hd?.setGroundSampler(sampleFeet);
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
    useToasts.setState({ recording: true });
    const neighbors = WORLD_NPCS.map(({ position }) => ({ x: position[0], z: position[2], radius: 0.62 }));
    cruise.setExclusions([...exclusions, ...commons.obstacles, ...lakeLanding.obstacles, ...frontier.obstacles, ...farRanges.obstacles,
      ...citizenObstacles, ...springObstacles, ...treasure.obstacles, ...neighbors, ...outdoorObstacles,
      ...sanctuaryPortals.obstacles, ...arenas.obstacles, ...gates.obstacles]);
    cruise.setFreeTravel(playtest);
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
    if (saved?.skyCapital && !legacyStart && cruise.restoreSkyPosition(saved.x,saved.z,saved.yaw)) {
      cruise.frameHallEntrance(.15,9,true);
    } else if (cruise.restoreGroundPosition(landing.x, landing.z, landing.yaw)) {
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

    // These dynamic batches start empty. Populate the real saved view before
    // the vertex and pipeline queues inspect it, including its reflection.
    // A zero-time placement cannot advance a ritual or award a flight ring.
    const openingFeet = cruise.getPlayerPosition(new THREE.Vector3());
    forage.update(0,openingFeet,reduceMotion,harvested);
    secrets.update(0,openingFeet,reduceMotion,snap.secrets ?? UNDISCOVERED,undefined,0);
    yield;
    cliffFlocks.update(0,openingFeet,false,reduceMotion);
    treasure.update(0,openingFeet);
    yield;
    const resumeTrack = saved
      ? resumeHike(saved.trackId, snap.ridgeStamps)
        ?? TREASURE_SITES.filter(site => !snap.treasure?.sites[site.id] && site.id === saved.trackId).map(treasureStop)[0]
        ?? FORAGE_STOPS.find(site => site.id === saved.trackId && !snap.trade?.gathered.includes(site.id))
        ?? SECRET_STOPS.find(site => site.id === saved.trackId)
        ?? SKY_STOPS.find(site => site.id === saved.trackId)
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
      } else if (!cruise.companionFlying || cruise.skyTransit || cruise.inSkyCapital) {
        cruise.getCheckpointPosition(checkpointPosition);
        writeCheckpoint({
          x: checkpointPosition.x, z: checkpointPosition.z, yaw: cruise.groundYaw,
          trackId: trackedFieldRef.current?.id,
          skyCapital: cruise.inSkyCapital || undefined,
        });
      }
    };
    const onPageHidden = () => { if (document.hidden) saveCheckpoint(); };
    const checkpointTimer = window.setInterval(saveCheckpoint, 2500);
    window.addEventListener('pagehide', saveCheckpoint);
    document.addEventListener('visibilitychange', onPageHidden);

    const initFlow = computeAdventureFlow(snap.completed, {
      sanctuaries: snap.sanctuaries,
      legacyGateAccess: snap.legacyGateAccess,
    });
    sanctuaryPortals.syncState(
      Object.fromEntries(SANCTUARIES.map((s) => [s.id, getSanctuaryUnlockState(s, snap).unlocked])) as Record<SanctuaryId, boolean>,
      snap.sanctuaries,
    );

    // Inert DOM does not suppress global keyboard events. Release this in
    // the same layout effect that exposes the first submitted world frame.
    cruise.lockInput({ pauseFlight: true });
    worldRef.current = {
      manager,
      cruise,
      trailFloor: (x, z) => cruise.sampleVisualGround(x, z),
      adventurer,
      modelCompanion,
      foundation,
      visitor,
      foundationEquipped: snap.activeCompanion === FOUNDATION_ID,
      fieldSites,
      hallSignals,
      skyBeacons,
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
      lakeLanding,
      settlements,
      frontier,
      farRanges,
      roamingPets,
      wanderingFriends,
      forage,
      secrets, festival,
      shops,
      partnerScene,
      gestureCamera,
      treasure,
      wildHud,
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
    // The asynchronous build can span a preference change. Sync before the
    // first outdoor frame, even if the effect already ran with an empty ref.
    applyMotionPreference(worldRef.current, motionRef.current);
    cruise.getPlayerPosition(checkpointPosition);
    switchSector(worldRef.current, nearestSector(checkpointPosition.x, checkpointPosition.z).id);
    if(climate.move(checkpointPosition.x,checkpointPosition.z))applyWorldWeatherRef.current(null,true);
    // The initial players and roaming animals share the HD readiness barrier.
    // Resolve the actual saved sector first. This tick consumes no play time
    // and does not advance an encounter sequence or grant a sighting.
    roamingPets.update(0, checkpointPosition, motionRef.current, climate.time, climate.weather, snap.level,trailGoal.current);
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
    const releasePlayInput = () => {
      downPt = null;
      clearTouchHold();
      cruise.releaseControls();
    };
    let portraitView = false;
    const stopOrientation = watchLandscapePause(portrait, paused => {
      portraitView = !paused && portrait.matches;
      if (paused) releasePlayInput();
      manager.setOrientationPaused(paused);
    });
    const stopPlayReset = watchPlayInput(releasePlayInput, id => {
      // Runs before a new press reaches the world and after a normal release.
      // Discard only this contact so the other thumb keeps steering.
      if (downPt?.id === id) downPt = null;
      hudPresses.delete(id);
      activeTouches.delete(id);
      cruise.syncPointerCapture(id);
    });
    let lastHoverTime = 0;

    type PickHit =
      | { kind: 'station' | 'npc' | 'enemy'; id: string }
      | null;

    const pickCenter = new THREE.Vector3();
    const pickToCenter = new THREE.Vector3();

    const aimPointer = (clientX: number, clientY: number) => {
      const rect = manager.renderer.domElement.getBoundingClientRect();
      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, manager.camera);
    };
    const pick3D = (clientX: number, clientY: number): PickHit => {
      const world = worldRef.current;
      if (!world || pink.current?.inside || pink.current?.locked || phaseRef.current === 'cockpit' || modalOpenRef.current) return null;
      aimPointer(clientX, clientY);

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
    // CSS owns scrolling in the sheets. Never cancel a menu finger merely
    // because a different finger is steering the camera or the stick.
    const unbindMenuTaps=worldElement ? bindMenuTaps(worldElement) : undefined;
    const ownWorldGesture = (event:TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    dom.addEventListener('touchmove',ownWorldGesture,{passive:false});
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
      if (!world || pink.current?.inside || pink.current?.locked || phaseRef.current === 'cockpit' || modalOpenRef.current) return;
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      const hit = pick3D(e.clientX, e.clientY);
      const hitId = hit?.id ?? null;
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
      if (!world || pink.current?.inside || pink.current?.locked || press.dragged || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6 || phaseRef.current === 'cockpit') return;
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
      if (hit.kind === 'station') {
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
            handleCombatVictory(def);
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
    let lastThunder = 0;
    let pinTimer = 0;
    let lookSyncTimer = 0;
    let pinsClearedForInspect = false;
    const playerPosScratch = new THREE.Vector3();
    const gazeScratch = new THREE.Vector3();
    const playerGroundScratch = new THREE.Vector3();
    const previousGlide = new THREE.Vector3();
    let previousGlideValid = false;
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
    const presentPartner = () => {
      const world = worldRef.current;
      if (duelView.current) return duelView.current.partner;
      if (!world) return;
      return world.scenePartner ?? world.fieldAssist ?? (fieldPartner(world).partnerAction ? world.shownCompanion : undefined);
    };
    const perfTelemetry = {
      get actionState(){return duelView.current?.state ?? null;},
      get actionReady(){return duelView.current?.ready ?? false;},
      get actionFrame(){
        const view=duelView.current;
        if(!view)return null;
        const {forward,right,locked,bearing,companionOffset,position}=view;
        return {locked,bearing,forward:{x:forward.x,z:forward.z},right:{x:right.x,z:right.z},
          ally:{x:companionOffset.x,z:companionOffset.z},feet:position.toArray(),
          traveller:adventurer.group.getWorldPosition(sampledFeet).toArray(),originalVisible:view.originalVisible,
          camera:manager.camera.position.toArray(),origin:cruise.getPlayerPosition(sampledFeet).toArray()};
      },
      get skyHigh(){return cruise.inSkyCapital;},
      get skyLamps(){return skyLamps.current;},
      get activeLamp(){return activeLamp.current?.id ?? null;},
      get skyTransit(){return cruise.skyTransit;},
      get skyTransitPhase(){return cruise.skyTransitPhase;},
      get skyRescuing(){return cruise.skyRescuing;},
      get stamina() { return cruise.stamina; },
      get climbing() { return cruise.climbing; },
      get jumping() { return cruise.jumping; },
      get heading() { return cruise.headingYaw; },
      get immersion() { return cruise.immersion; },
      get travellerName() { return adventurer.displayName; },
      get riding() { return cruise.riding; },
      get followerName() {
        const world=worldRef.current;
        return world?.scenePartner?.guestLabel ?? world?.shownCompanion?.name ?? null;
      },
      get partnerId() { return presentPartner()?.id ?? null; },
      get partnerAbility() { return presentPartner()?.ability ?? null; },
      get partnerUid() { return worldRef.current?.scenePartner?.uid ?? null; },
      get partnerShiny() { return !!worldRef.current?.scenePartner?.shiny; },
      get wanderingFriend() { return wanderingFriends.nearby(cruise.getPlayerPosition(sampledFeet))?.petId ?? null; },
      get partnerScene() { return partnerScene.progress; },
      get partnerAction() { return visitor.partnerAction ?? foundation.partnerAction ?? modelCompanion.partnerAction ?? null; },
      get partnerPhase() { return visitor.partnerPhase ?? foundation.partnerPhase ?? modelCompanion.partnerPhase; },
      get travellerVisible() { return duelView.current ? duelView.current.travellerVisible : adventurer.group.visible && adventurer.ready; },
      get companionVisible() {
        if (duelView.current) return duelView.current.ready;
        return adventurer.group.visible && (visitor.ready ||
          (modelCompanion.group.visible && (!modelCompanion.hd || modelCompanion.hd.root.visible)) ||
          (foundation.group.visible && (!foundation.hd || foundation.hd.root.visible)));
      },
      get petActivity() { return (foundation.group.visible ? foundation : modelCompanion).roam.activity; },
      get petRadius() {
        const p=(visitor.present ? visitor : foundation.group.visible ? foundation : modelCompanion).group.position;
        return Math.hypot(p.x,p.z);
      },
      get gliding() { return cruise.gliding; },
      get landing() { return cruise.landing; },
      get flightPose() { return cruise.telemetry.flightPose; },
      get skyRingPass() { return cruise.skyRingPass; },
      get diving() { return cruise.diving; },
      get aspect() { return manager.camera.aspect; },
      get fov() { return manager.camera.fov; },
      active: 0, scheduledActive: 0, dormant: 0, companionStage: initFlow.companion.stage,
      gate1: initFlow.gate1Unlocked, gate2: initFlow.gate2Unlocked,
      get x() { return duelView.current?.position.x ?? cruise.getPlayerPosition(sampledFeet).x; },
      get y() { return duelView.current?.position.y ?? cruise.getPlayerPosition(sampledFeet).y; },
      get z() { return duelView.current?.position.z ?? cruise.getPlayerPosition(sampledFeet).z; },
      get speed() { return cruise.telemetry.speed; },
      get boosting() { return cruise.telemetry.boosting; },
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
    (window as unknown as Record<string, unknown>).__worldPlacePlayer = (x: number, z: number, yaw = 0, tilt?: number, zoom?: number, sky = false) => {
      if (sky) {
        if (!worldRef.current?.cruise.restoreSkyPosition(x,z,yaw)) return;
      } else worldRef.current?.cruise.placeAt(x,z,yaw);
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
      world.partnerScene.cancel();
      world.foundationEquipped = pet.id === FOUNDATION_ID;
      world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : pet);
      world.modelCompanion.hd?.setGroundSampler(sampleFeet);
      world.foundation.update(0, world.foundationEquipped, false, false, 0, true);
      world.modelCompanion.update(0, false, true,compact,undefined,0,world.cruise);
      const subject = world.foundationEquipped ? world.foundation : world.modelCompanion;
      const box = new THREE.Box3().setFromObject(subject.group);
      if (box.isEmpty()) return null;
      return box.getCenter(new THREE.Vector3()).toArray();
    };

    // A battle can carry the camera around a corner or across a bridge.
    // Reuse the field's visibility and weather pass while quest input is held.
    const updateLandscape=(world:WorldRefs,dt:number,lightningFlash:number)=>{
      const camera=world.manager.camera;
      world.frustum.beginFrame(camera);
      const charged = world.weatherSystem.strikeSerial;
      if (charged !== lastThunder) {
        const distance = manager.camera.position.distanceTo(world.weatherSystem.lightningSource);
        audio.thunder(distance);
        if (!motionRef.current && !duelView.current) world.cruise.shakeThunder(distance);
      }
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
    };

    manager.setFrameHandler((dt, movementDt) => {
      if (disposed) return;
      const world = worldRef.current;
      if (!world) return;
      world.gestureCamera.restore();
      world.partnerScene.restore();
      if ((world.partnerScene.active || world.partnerScene.resting) &&
          (world.pendingGesture || world.sanctuary || world.cruise.riding || world.cruise.companionFlying ||
           (world.scenePartner && !world.scenePartner.guestLabel) || world.lockedEnemyId || duelView.current)) world.partnerScene.cancel();

      const episode=pink.current;
      if(episode?.inside){
        world.wildHud.update(world.cruise.getPlayerPosition(groundScratch),false);
        setGroundMotion(0,0,0,0);
        previousGlideValid=false;
        if(paceIdle)manager.setIdleRendering(false);
        episode.update(dt,movementDt,portraitView || phoneView.matches,advancePartner);
        if(ridingRef.current && !world.cruise.riding)setRiding(false);
        return;
      }
      episode?.outside(dt);

      const action=duelView.current;
      if (action) {
        const step=action.paused?0:dt;
        audio.travel(0, world.cruise.telemetry, true);
        setGroundMotion(0, 0, 0, 0);
        previousGlideValid = false;
        if (paceIdle) manager.setIdleRendering(!action.playing);
        action.update(dt,motionRef.current);
        const feet=action.position;
        world.wildHud.update(feet,false);
        if(!world.sanctuary) {
          const camera=manager.camera;
          const lightning=world.weatherSystem.update(step,camera.position);
          updateLandscape(world,step,lightning);
          const shadow=manager.renderer.shadowMap;
          if(shadow.enabled && world.lights.sun.castShadow && camera.position.distanceToSquared(lastShadowCamPos)>144){
            lastShadowCamPos.copy(camera.position);
            world.lights.updateShadowFocus(camera);
            shadow.needsUpdate=true;
          }
          world.settlements.update(feet,step,motionRef.current,climate.time==='night',step);
          world.frontier.update(motionRef.current?0:step,feet);
          world.farRanges.update(motionRef.current?0:step,feet);
          world.heroLandmarks.update(world.frustum,false);
          world.grandLandmarks.update(step,world.frustum,false,feet,camera.position);
          world.groves.update(step,world.frustum,false);
          world.sky.update(step);
          world.aurora.update(step);
          world.starfield.update(step);
          world.storm.update(step);
          world.motes.update(step);
          city.update(step,motionRef.current);
          skyCapital.update(step,feet,motionRef.current);
        }
        patchPainterlyAir(manager.scene);
        return;
      }
      const paused = modalOpenRef.current || Boolean(episode?.locked);
      if (!world.lockedEnemyId) world.cruise.releaseBattleView();
      if (paused) world.cruise.updateConversationCamera(dt);
      if (!paused || (world.observingHabitat && world.cruise.flying)) {
        const transit = world.cruise.skyTransit;
        world.cruise.update(movementDt);
        if (transit && !world.cruise.skyTransit) {
          const up = transit==='up';
          const destination=trackedFieldRef.current;
          const keepAbove = destination && ('high' in destination || ('secret' in destination && destination.deck));
          if (up && !keepAbove) {
            const crown=SKY_STOPS.find(s=>s.island==='capital')!;
            trackedFieldRef.current=crown;
            setTrackedField(crown);
          } else if (!up && keepAbove) {
            trackedFieldRef.current=null;
            setTrackedField(null);
          }
          world.saveCheckpoint();
          toast(up?'抵达乘云渡 · 向东北过桥，沿翡翠屿和悬泉花园前往天空之城。':'回到云帆驿 · 沿西侧风桥返回山谷。');
        }
      }
      audio.travel(dt, world.cruise.telemetry, paused);
      const route = trackedFieldRef.current;
      const hiking = route && 'hike' in route && !world.lockedEnemyId && !world.trial.id;
      if ((untilMilestone.current !== Infinity || hiking) && !paused && !world.sanctuary &&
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
      syncAssist(world);
      companionFeedback.updateAssist(world.fieldAssist?.ability);
      if (world.sanctuary) {
        world.wildHud.update(world.cruise.getPlayerPosition(), false);
        setGroundMotion(0, 0, 0, 0);
        previousGlideValid = false;
        const stage = world.sanctuary;
        patchPainterlyAir(stage.group);
        const flying = world.cruise.companionFlying;
        const mounted = flying || world.cruise.riding;
        const onFox = mounted && (!flying || world.foundationEquipped || !world.modelCompanion.group.visible);
        world.cruise.getPlayerPosition(groundScratch);
        const guardActive = world.companionGuardUntil > performance.now();
        world.adventurer.updateGround(movementDt, world.cruise.getVisualPlayerPosition(playerGroundScratch), world.cruise.playerYaw + Math.PI,
          world.cruise.telemetry, flying, guardActive, mounted);
        world.modelCompanion.update(movementDt, flying, motionRef.current, phoneView.matches,
          undefined, world.cruise.telemetry.speed, world.cruise);
        world.foundation.update(movementDt, world.foundationEquipped || onFox, onFox,
          flying, world.cruise.telemetry.speed, motionRef.current, world.cruise);
        if (mounted) placeRider(world,motionRef.current);
        advancePartner(world, movementDt, motionRef.current);
        world.adventurer.getWorldPosition(playerPosScratch);

        const sEvents = stage.update(dt, groundScratch, guardActive);
        if (sEvents.thornBlocked) {
          world.adventurer.triggerHit();
          (world.foundationEquipped ? world.foundation : world.modelCompanion).playAction('startle');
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
        if (!paused && elite?.state === 'defeated') elite.updatePurification(dt);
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
          const activeNow = !!(world.scenePartner || fieldPartner(world).partnerAction) || activeTouches.size > 0 || camMoving || world.cruise.telemetry.speed >= 0.05
            || Math.abs(world.cruise.telemetry.yawRate) > 0.005 || world.cruise.jumping || world.cruise.climbing
            || world.cruise.companionFlying || Boolean(world.lockedEnemyId)
            || world.companionGuardUntil > performance.now();
          if (activeNow) lastActiveWorldAt = performance.now();
          manager.setIdleRendering(!activeNow && performance.now() - lastActiveWorldAt >= 4500, activeNow);
        }
        return;
      }

      // Cloth and grass read the same wind vector as the weather in this frame.
      const lightningFlash = world.weatherSystem.update(dt, camera.position);
      world.fieldSites.group.visible = !world.inspectingRegion;
      world.habitatTrails.group.visible = !world.inspectingRegion && !world.observingHabitat && !world.trial.id;
      {
        const flying = world.cruise.companionFlying;
        companionFeedback.updateFlight(world.cruise.gliding, world.cruise.landing, world.cruise.stamina);
        const mounted = flying || world.cruise.riding;
        const onFox = mounted && (!flying || world.foundationEquipped || !world.modelCompanion.group.visible);
        world.cruise.getPlayerPosition(groundScratch);
        const conversation = speakerRef.current;
        if (conversation) {
          const here = citizenFeet(conversation);
          if (!world.settlements.citizenEye(conversation, gazeScratch)) {
            gazeScratch.set(here.x, here.y + 1.61, here.z);
          }
          world.adventurer.lookAt(gazeScratch);
        }
        world.adventurer.updateGround(movementDt, world.cruise.getVisualPlayerPosition(playerGroundScratch), world.cruise.playerYaw + Math.PI,
          world.cruise.telemetry, flying || world.cruise.jumping, world.companionGuardUntil > performance.now(), mounted,
          world.cruise.immersion);
        const field = painterlyAir().field;
        // Only a continuous, low flight disturbs the grass. Discard camera
        // cuts, pauses and landings instead of turning them into wind gusts.
        const glide = flying && !paused && !motionRef.current && world.adventurer.group.visible;
        if (glide && previousGlideValid && movementDt > 0) {
          const vx = (playerGroundScratch.x - previousGlide.x) / movementDt;
          const vz = (playerGroundScratch.z - previousGlide.z) / movementDt;
          const pace = Math.hypot(vx, vz);
          const { x, y, z } = playerGroundScratch;
          const height = Math.max(0, y - world.cruise.sampleVisualGround(x, z));
          const weight = pace > 60 ? 0 : THREE.MathUtils.smoothstep(pace, 1, 12)
            * (1 - THREE.MathUtils.smoothstep(height, 1, 5));
          setGroundMotion(vx, vz, height, weight, x, z);
        } else setGroundMotion(0, 0, 0, 0);
        previousGlideValid = glide;
        if (glide) previousGlide.copy(playerGroundScratch);
        if (flying || world.cruise.jumping || !world.adventurer.group.visible) field.clear();
        else if (!paused) field.step(playerGroundScratch, world.cruise.telemetry.speed, world.cruise.immersion, dt, motionRef.current);
        const roaming = !paused && !world.lockedEnemyId && world.companionGuardUntil <= performance.now() && !world.trial.id
          ? world.cruise : undefined;
        world.modelCompanion.update(movementDt, flying, motionRef.current, phoneView.matches,
          roaming, world.cruise.telemetry.speed, world.cruise, world.cruise.immersion, world.partnerScene.slotFor(world.modelCompanion));
        world.foundation.update(movementDt, world.foundationEquipped || onFox, onFox,
          flying, world.cruise.telemetry.speed, motionRef.current, world.cruise, world.cruise.immersion, roaming, world.partnerScene.slotFor(world.foundation));
        if (mounted) placeRider(world,motionRef.current);
        advancePartner(world, movementDt, motionRef.current);
        const guest = world.scenePartner?.guestLabel ? world.visitor.sceneActor : undefined;
        if (guest && world.incomingGuest !== undefined) {
          world.incomingGuest += movementDt;
          if (world.visitor.ready && world.adventurer.ready) {
            if (!world.partnerScene.begin('call', guest, world.adventurer, true)) world.partnerScene.restore();
            world.incomingGuest = undefined;
          } else if (world.incomingGuest > 15) {
            cancelFieldGesture(world);
            setGestures(false);
            toast('伙伴没能赶到，请稍后重新邀请。', 'warning');
          }
        }
        const wasSceneActive = world.partnerScene.active;
        world.partnerScene.update(world.adventurer, guest ?? fieldPartner(world), movementDt, motionRef.current);
        const companionAction = guest ? world.visitor : fieldPartner(world);
        if (gesturesRef.current && !wasSceneActive && !world.partnerScene.active && !world.partnerScene.resting &&
            !motionRef.current && !world.lockedEnemyId && !world.cruise.riding) {
          world.gestureCamera.update(world.adventurer, guest ?? fieldPartner(world), companionAction.partnerAction ?? undefined,
            companionAction.partnerPhase ?? 1, movementDt);
        } else world.gestureCamera.reset();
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
      if (shadowMap.enabled && world.lights.sun.castShadow &&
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

      updateLandscape(world,dt,lightningFlash);
      // Only the local cast stays live over a commission. World motion and
      // quest timers keep their usual panel pause.
      world.settlements.update(groundScratch, paused ? 0 : dt, motionRef.current, climate.time === 'night',
        !paused || speakerRef.current ? dt : 0);
      world.frontier.update(motionRef.current ? 0 : dt, groundScratch);
      world.farRanges.update(motionRef.current ? 0 : dt, groundScratch);
      const fieldState = getGameSnapshot();
      forageTimer -= dt;
      if (forageTimer <= 0 || forageLedger !== fieldState.trade) {
        forageTimer = 1;
        const today = todayKey();
        if (forageLedger !== fieldState.trade || today !== forageDay) {
          forageLedger = fieldState.trade;
          forageDay = today;
          harvested = readTradeLedger(forageLedger, forageDay).gathered;
        }
      }
      world.forage.update(paused ? 0 : dt, groundScratch, motionRef.current, harvested);
      const ritual = ritualRef.current;
      world.secrets.update(paused && !ritual ? 0 : dt,groundScratch,motionRef.current,
        fieldState.secrets ?? UNDISCOVERED,ritual?.site.id,ritual?.progress ?? 0);
      world.festival.update(paused ? 0 : dt);
      const freeToMeet = !paused && !world.cruise.inSkyCapital && !world.lockedEnemyId && !world.trial.id && !world.townTrail.run &&
        !world.cruise.companionFlying && !world.cruise.gliding && !world.cruise.riding && !world.cruise.flying && !world.inspectingRegion;
      world.roamingPets.update(paused ? 0 : dt, groundScratch, motionRef.current, climate.time, climate.weather,
        fieldState.level, trailGoal.current);
      world.wanderingFriends.update(paused || photoBusy.current ? 0 : dt, groundScratch, motionRef.current,
        world.shownCompanion?.id ?? fieldState.activeCompanion ?? undefined, fieldState.capturedCompanions,
        freeToMeet && !world.cruise.jumping && !world.cruise.climbing && !world.observingHabitat);
      world.wildHud.update(groundScratch, freeToMeet && !world.wanderingFriends.nearby(groundScratch));
      if (!paused) {
        const notice = world.treasure.update(dt, groundScratch, world.cruise.consumeSkyRingPass() ?? world.cruise.skyRingPass);
        if (notice?.action) {
          const result = submitTreasure(notice.action);
          toast(result.message, result.ok ? 'success' : 'warning');
        } else if (notice?.message) toast(notice.message);
      }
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
      skyCapital.update(dt,groundScratch,motionRef.current);
      skyBeacons.update(paused && !activeLamp.current ? 0 : dt, groundScratch, motionRef.current,
        skyLamps.current, activeLamp.current?.id, camera.position);
      const formation = cliffFlocks.update(paused ? 0 : dt, groundScratch,
        !paused && (world.cruise.flying || world.cruise.gliding || world.cruise.companionFlying),
        motionRef.current);
      if (formation && !sharedFlights.has(formation) && !photoBusy.current) {
        sharedFlights.add(formation);
        const text = formation === 'polar' ? '云鲸峡 · 雪鸢与你并肩飞行' : '归帆集北崖 · 潮鸥随你飞向海湾';
        setDiscoveryReward({ text, flight:true, first:true, regionComplete:false });
      }
      world.sanctuaryPortals.update(dt, world.frustum, false);
      world.sky.update(dt);
      world.aurora.update(dt);
      {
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
          if (q.animateDt > 0) {
            const talking = talkingGuide.current === npc.def.id;
            npc.update(q.animateDt, playerPosScratch, talking, talking ? world.adventurer.eyePosition(gazeScratch) : undefined);
          }
        }
      }

      const camp = ADVENTURE_CAMPS[world.sectorId];
      const inCamp = camp && !world.cruise.inSkyCapital && !world.lockedEnemyId
        && Math.hypot(playerPosScratch.x - camp.x, playerPosScratch.z - camp.z) < 21;
      world.sheltered = Boolean(inCamp);
      if (inCamp && !paused && !world.inspectingRegion && phaseRef.current !== 'cockpit') {
        // Keep distant enemies strictly culled even while sheltered in camp so exiting a sanctuary never causes an FPS drop!
        const campEnemyDist = 220;
        for (const unit of world.enemies.values()) {
          if (unit.state === 'defeated') {
            unit.updatePurification(dt);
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
            unit.updatePurification(dt);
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
      world.combat.update(dt, playerPosScratch, []);
      if (!paused && (inCamp || (!world.lockedEnemyId && performance.now() - world.lastHitTime > 3800))) {
        world.shieldHp = Math.min(getGameSnapshot().maxShield, world.shieldHp + dt * (inCamp ? 55 : 16));
      }

      {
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
      }

      // Zero-GC HUD telemetry updates (~12Hz)
      hudTimer += dt;
      if (hudTimer >= 0.08) {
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
        if (!transfer.current && !paused && !world.cruise.flying && !softwareRendering && !world.sanctuary && !world.cruise.inSkyCapital &&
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
              if (disposed || world.cruise.inSanctuary || world.preparedRoom || modalOpenRef.current ||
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
        const upperTarget = field && 'high' in field ? field : field && 'secret' in field ? field.deck : undefined;
        const wind = upperTarget ? (field && 'secret' in field && skyDistrict(p) === upperTarget
          ? field : skyBearing(p,world.cruise.inSkyCapital,upperTarget,world.cruise,nearLodge(p.x,p.z)))
          : world.cruise.inSkyCapital ? skyBearing(p,true,SKY_STOPS[0])
          : field && 'sky' in field ? windBearing(p.x,p.z,getGameSnapshot().windSignals) : undefined;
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
          const treasureTarget = !townTrail.run && field && 'treasure' in field ? field : null;
          const plantTarget = !townTrail.run && field && 'forage' in field ? field : null;
          const clue = !townTrail.run && field && 'secret' in field ? field : null;
          const reach = clue ? 3.1 : plantTarget ? FORAGE_REACH : treasureTarget ? TREASURE_REACH : townTrail.run || (field && 'street' in field) ? 2.5
            : field ? ('gateIndex' in field ? 10 : 'hall' in field ? HALL_REACH : 'hike' in field ? HIKE_REACH : FIELD_REACH)
            : waypoint ? ('gateIndex' in waypoint ? 10 : 8)
            : targetStation ? stationExclusionRadius(targetStation) + 9 : targetEnemy ? targetEnemy.strikeReach + 4 : 8;
          const waymark = field && 'trailStart' in field ? expeditionWaypoint(field, p.z) : marker;
          const footPath = compassRoute(field?.id ?? waypoint?.id ?? targetStation?.chapterId ?? quest?.id ?? '', p.x);
          const detour = townTrail.run || (field && 'street' in field) ? townTrail.waypoint : world.trial.id || wind || world.cruise.skyTransit || world.cruise.gliding || (field && 'yaw' in field) ? null :
            windExitBearing(p,waymark) ?? world.cruise.walkingWaypoint(waymark, reach, id, footPath);
          const point = detour ?? waymark;
          const dx = point.x - p.x;
          const dz = point.z - p.z;
          const distance = Math.hypot(marker.x - p.x, marker.z - p.z);
          const port = world.cruise.inSkyCapital ? SKY_PORTS.down : SKY_PORTS.up;
          const guidingToPort = wind && wind.x===port.x && wind.z===port.z && marker===wind;
          const inReach = guidingToPort ? canMeetOnFoot(world.cruise) && !!skyPort(p,world.cruise.inSkyCapital) :
            distance <= (world.trial.id ? 2.75 : reach) &&
            (!clue || (canMeetOnFoot(world.cruise) && world.secrets.nearby(p)?.id === clue.id)) &&
            (!plantTarget || (canMeetOnFoot(world.cruise) && world.forage.nearby(p)?.id === plantTarget.id)) &&
            (!treasureTarget || (canMeetOnFoot(world.cruise) && world.treasure.nearby(p)?.id === treasureTarget.id));
          const text = guidingToPort && world.cruise.gliding && distance<=port.r ? '收翼降落' :
            guidingToPort && inReach ? (world.cruise.inSkyCapital ? '返回地表' : '乘风上行') :
            inReach ? '就在附近' : `${guidingToPort ? distance.toFixed(1) : Math.round(distance)} m`;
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
        const high = world.cruise.inSkyCapital;
        const moving = world.cruise.skyTransit;
        const here = high && !moving ? skyDistrict(p) : undefined;
        const status = moving ? (moving==='up'?'穿云而上':'乘风下行')
          : high ? here?.name ?? (world.cruise.skyRescuing ? '回到云桥' : '云海长桥') : '';
        if (status!==skyStatus || high!==highLayer) {
          skyStatus=status; highLayer=high;
          setCloudDistrict(status); setSkyHigh(high);
        }
        if (skyAltimeter.current) skyAltimeter.current.textContent=Math.round(p.y)+' m';
        if(here && canMeetOnFoot(world.cruise) && Math.hypot(here.x-p.x,here.z-p.z) <= Math.min(here.r*.6,12)) {
          if(lastStamp!==here.stamp) {
            lastStamp=here.stamp;
            const earned=discoverSkyIsland(here.stamp);
            if (earned) {
              toast((earned.complete?'七岛巡游完成':'发现'+here.name)+' · 经验 +'+earned.xp+' · 晶核 +'+earned.cores,'success');
              world.saveCheckpoint();
            }
          }
        } else lastStamp=0;
        if (climate.move(p.x,p.z)) applyWorldWeatherRef.current(null);
        if (phaseRef.current !== 'cockpit') {
          world.habitatTrails.update(p.x, p.z, getGameSnapshot().capturedCompanions);
          // Natural lantern spirit discovery cues when wandering near a Sanctuary entrance!
          if (!high && !moving) for (const s of SANCTUARIES) {
            if (Math.hypot(p.x - s.entryX, p.z - s.entryZ) <= 32) {
              triggerSparkCommsRef.current(sparkSanctuaryWhisper(s.id));
              break;
            }
          }
          const district=high || moving ? undefined : settlementAt(p.x,p.z)?.name;
          if (district !== lastTown) {
            lastTown=district;
            setTownName(district);
          }
          const onDeck = !high && !moving && windDeck(p.x,p.z) !== undefined;
          if (onDeck !== onSkyWalk) {
            onSkyWalk = onDeck;
            setOnWindDeck(onDeck);
          }
          const station = high || moving ? null : nearestStation(p.x, p.z);
          if (station && !getGameSnapshot().discovered[station.chapterId]) recordDiscovery(station.chapterId);
          const interaction = resolveNearbyInteraction(world, p, questTargetRef.current, trackedFieldRef.current, selectedIdRef.current,
            station, nearbyInteractionRef.current, speakerRef.current);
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
          if (!high && !moving && !activeUnit && !world.inspectingRegion && !inCamp) {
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
        switchSector(world, high || moving ? 'sector-arch' : nearestSector(p.x, p.z).id);
      }
      if (paceIdle) {
        const camMoving = !camera.matrixWorld.equals(lastCameraMatrix);
        if (camMoving) lastCameraMatrix.copy(camera.matrixWorld);
        const activeNow = !!speakerRef.current || world.partnerScene.active || !!(world.scenePartner || fieldPartner(world).partnerAction) || activeTouches.size > 0 || camMoving || world.cruise.telemetry.speed >= 0.05
          || Math.abs(world.cruise.telemetry.yawRate) > 0.005 || world.cruise.jumping || world.cruise.climbing
          || world.cruise.flying || world.cruise.companionFlying
          || Boolean(world.trial.id && world.trial.stage !== 'ready') || Boolean(world.lockedEnemyId)
          || world.inspectingRegion || world.observingHabitat
          || world.companionGuardUntil > performance.now();
        if (activeNow) lastActiveWorldAt = performance.now();
        manager.setIdleRendering(!activeNow && performance.now() - lastActiveWorldAt >= 4500, activeNow);
      }
      // 画家内核：之后才进入场景的材质（例如秘境）也要接上统一的空气，每秒最多遍历一次
      patchPainterlyAir(manager.scene);
      // The flag, the meadow and the clouds must sample the same wind phase.
      world.lakeLanding.update(motionRef.current ? 0 : dt, groundScratch);
    });

    const releaseWorld = () => {
      disposed = true;
      stopOrientation();
      stopSeason.current?.();
      stopSeason.current=null;
      meadow.cancel();
      cancelTravelChart();
      duelView.current?.dispose();
      duelView.current = null;
      hudObserver?.disconnect();
      if (paceIdle) {
        worldElement?.removeEventListener('pointerdown', onPointerPress, true);
        worldElement?.removeEventListener('pointerup', wakeForAction, true);
        worldElement?.removeEventListener('pointercancel', cancelTouch, true);
        worldElement?.removeEventListener('pointermove', wakeWhileDragging, true);
        window.removeEventListener('blur', clearTouchHold);
        window.removeEventListener('keydown', wakeForAction, true);
      }
      stopPlayReset();
      saveCheckpoint();
      window.clearInterval(checkpointTimer);
      window.removeEventListener('pagehide', saveCheckpoint);
      document.removeEventListener('visibilitychange', onPageHidden);
      dom.removeEventListener('touchmove',ownWorldGesture);
      unbindMenuTaps?.();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerCancel);
      dom.removeEventListener('pointerleave', onPointerLeave);
      gestureCamera.reset();
      partnerScene.dispose();
      cruise.dispose();
      fieldSites.dispose();
      habitatTrails.dispose();
      skinProgramOwner?.dispose();
      visitor.dispose();
      modelCompanion.dispose();
      foundation.dispose();
      adventurer.dispose();
      combat.dispose();
      for (const node of islands.values()) node.dispose();
      for (const npc of npcs.values()) npc.dispose();
      for (const unit of enemies.values()) unit.dispose();
      if (pendingRoom !== undefined) {
        if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(pendingRoom);
        else window.clearTimeout(pendingRoom);
      }
      transfer.current = null;
      worldRef.current?.preparedRoom?.cancel();
      worldRef.current?.sanctuary?.dispose();
      sanctuaryPortals.dispose();
      terrain.dispose();
      expedition.dispose();
      cliffFlocks.dispose();
      skyCapital.dispose();
      skyBeacons.dispose();
      city.dispose();
      horizon.dispose();
      cascades.dispose();
      gorgeWater.dispose();
      gorgeRock.dispose();
      lakeHabitat.dispose();
      lakeFalls.dispose();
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
      wildHud.dispose();
      treasure.dispose();
      roamingPets.dispose();
      wanderingFriends.dispose();
      festival.dispose();
      secrets.dispose();
      forage.dispose();
      streetMargins.dispose();
      shops.dispose();
      townTrail.dispose();
      settlements.dispose();
      commons.dispose();
      lakeLanding.dispose();
      motes.dispose();
      starfield.dispose();
      aurora.dispose();
      storm.dispose();
      weatherSystem.dispose();
      resetPainterlyScene();
      manager.setFrameHandler(null);
      phoneView.removeEventListener('change', fitPlayer);
      framing.disconnect();
      useToasts.setState({ recording: false });
      closeAssets();
      manager.dispose();
      worldRef.current = null;
    };
    // From this point the normal teardown owns every resource.
    assembling.transfer(releaseWorld);

    // A slow worker may miss the first paint. Give its queued message a
    // turn before deciding on the synchronous fallback, with teardown armed.
    if (meadow.pending()) {
      devicePerf.progress(84);
      onProgress(84);
      yield releaseWorld;
    }
    if (manager.renderer.extensions.has('WEBGL_multi_draw')) {
      yield* grandLandmarks.prepareHarbor(manager.camera);
    }
    meadow.bake({
      heightAt: visualHeightAt,
      canopies: groves.meadowCanopies,
      paving: [...grandLandmarks.paving, ...sanctuaryPortals.paving, ...arenas.paving, ...frontier.obstacles,
        ...farRanges.obstacles, ...commons.paving, ...lakeLanding.paving, ...HERO_PAVING, ...springObstacles, ...treasure.obstacles],
      exclusions: [...exclusions, ...lakeLanding.obstacles, ...outdoorObstacles, ...springObstacles, ...treasure.obstacles],
    });
    // Leave the loading passage up while all initially visible actors pose,
    // decode and compile. An incomplete or rejected model must never appear.
    const reveal = () => {
      if (disposed) return;
      scenePrepared.current = true;
      manager.setPaused(panelPauses.current.size > 0);
    };
    if (ASSET_TIER === 'oss') reveal();
    else void waitForHdActors().then(reveal, () => {
      // The pool reports the failed entity through setHdFailureHandler.
      if (!disposed) manager.setPaused(true);
    });

    // Queue shader links together while the first camp is loading. Linking on
    // first draw serializes driver waits when a new district comes into view,
    // especially if the renderer changes from the HDR buffer to the canvas.
    // The manager schedules both asynchronous and synchronous drivers. All
    // contexts need the same air shader before their first program is linked.
    queueMicrotask(() => {
      if (disposed) return;
      // Compile the exact outdoor materials that will be drawn.
      patchPainterlyAir(manager.scene, true);
      void manager.warmupShaders();
    });
    devicePerf.progress(92);
    onProgress(92);
    manager.onNextFrameSubmitted(() => {
      if (disposed) return;
      devicePerf.ready();
      setReady(true);
    });

    return releaseWorld;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, error => onAssetFailure(error, 'world')), [webgl]);

  /* Deep-link warp /world?node=island-2-3, /world?sanctuary=dawn-cavern, /world?weather=snow */
  useEffect(() => {
    if (!ready) return;
    if ((route.name !== 'world' || !isWeatherPreset(route.weather)) && climate.reference !== null) {
      climate.reference = null;
      const p = worldRef.current?.sanctuaryReturn ?? worldRef.current?.cruise.getPlayerPosition();
      if (p) climate.move(p.x, p.z);
      applyWorldWeatherRef.current(null, true);
    }
    if (route.name !== 'world') return;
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
  }, [ready, route, climate, cancelCrossing]);

  /* Sync upgrades (speed & shield max) + mastery visuals & Spark-Ω evolution milestones */
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    world.cruise.setSpeedMultiplier(game.speedMultiplier * (world.roamingPets.sneaking ? 0.5 : 1));
    if (world.shieldHp > game.maxShield) world.shieldHp = game.maxShield;
    syncMasteryVisuals(game.completed, game.talkedNpcs);

    const stage = adventureFlow.companion.stage;
    if (prevStageRef.current !== null && stage > prevStageRef.current) {
      triggerSparkComms(sparkEvolutionBeat(stage), true);
      world.adventurer.triggerShieldFlash('#f2a63b', 1.0);
      world.aurora.trigger();
    }
    prevStageRef.current = stage;
  }, [game.completed, game.talkedNpcs, game.sanctuaries, game.defeatedEnemies, game.speedMultiplier, game.maxShield, ready, syncMasteryVisuals, adventureFlow.companion.stage, triggerSparkComms]);

  /* Opening Spark-Ω awakening beat on initial cruise entry */
  useEffect(() => {
    if (!ready || (route.name === 'world' && route.node)) return;
    const timer = window.setTimeout(() => {
      triggerSparkComms(sparkEvolutionBeat(adventureFlow.companion.stage));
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
    if (!world.cruise.inSanctuary) world.manager.setExpFog(nextLook.fogColor, nextLook.fogDensity);
    world.postProcessor?.setSun(nextLook.sunDir, nextLook.cloudLayers, nextLook.moonlight);
    world.manager.renderer.shadowMap.needsUpdate = true;
    for (const node of world.islands.values()) node.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const world = worldRef.current;
    if (world) applyMotionPreference(world, reduceMotion);
  }, [reduceMotion]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    const node = selectedIsland && world.islands.get(selectedIsland.id);
    if (!node || !selectedIsland || !machine.arrived || machine.phase !== 'approaching'
      || activeNpc || forgeOpen) {
      setRegionalObservation(world, false);
      return;
    }
    setRegionalObservation(world, true);
    setLockedTarget(null);
    triggerSparkComms(sparkStationWhisper(selectedIsland.chapterId));
  }, [selectedIsland, machine.phase, machine.arrived, ready, activeNpc, forgeOpen, triggerSparkComms]);

  useEffect(() => {
    const refresh = () => refreshGameState();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    if (pink.current?.inside) return;
    if (world.sanctuary) {
      if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn && !world.sanctuary.disableBloom;
      return;
    }
    const showForeground = !activeNpc;
    world.starfield.setVisible(cosmosOn && showForeground);
    world.aurora.setVisible(cosmosOn);
    world.roads.group.visible = cosmosOn;
    world.dragon.group.visible = cosmosOn && showForeground && engagedBoss;
    world.motes.points.visible = showForeground;
    world.groves.group.visible = true;
    world.groves.setFirefliesVisible(showForeground);
    world.combat.group.visible = showForeground && !world.inspectingRegion;
    if (world.postProcessor) world.postProcessor.glowEnabled = cosmosOn;
    if (!cosmosOn) world.storm.setIntensity(0);
  }, [cosmosOn, ready, activeNpc, engagedBoss]);

  useEffect(() => {
    if (machine.phase !== 'approaching' || reduceMotion) return;
    const timer = window.setInterval(() => {
      const world = worldRef.current;
      if (world && !world.cruise.flying) dispatch({ type: 'ARRIVED' });
    }, 150);
    return () => window.clearInterval(timer);
  }, [machine.phase, reduceMotion]);

  /* --------------------------------------------------- RPG Combat & Modal Handlers */

  const handleGuideVisit = useCallback((npc: WorldNpcDef) => {
    recordNpcLesson(npc.id, npc.chapters, npc.rewardXp, npc.rewardCores);
    worldRef.current?.aurora.trigger();
    worldRef.current?.adventurer.triggerShieldFlash('#34d399', 1.0);
  }, []);

  useLayoutEffect(() => {
    const world = worldRef.current;
    const shown = visit ? (visit.uid ? undefined : fieldCompanion(visit.id, game.evolutionStages))
      : captureVisible ? capturePet : activeCompanion;
    if (!world) return;
    if (world.fieldAssist && world.fieldAssist.id !== shown?.id) {
      world.fieldAssist = undefined;
      world.companionGuardUntil = 0;
    }
    if (world.shownCompanion?.id !== shown?.id || world.scenePartner?.uid !== visit?.uid ||
        world.scenePartner?.guestLabel !== visit?.guestLabel ||
        (world.scenePartner && !visit)) cancelFieldGesture(world, false);
    world.scenePartner = visit;
    world.shownCompanion = shown ?? undefined;
    world.visitor.select(visit && !shown ? visit.id : undefined, visit?.shiny, visit?.uid);
    world.foundationEquipped = shown?.id === FOUNDATION_ID;
    world.modelCompanion.setSpecies(world.foundationEquipped ? undefined : shown,
      shown ? game.evolutionStages?.[shown.id] : undefined);
    // A recalled visitor can leave while the field encounter owns the
    // traveller. Reapply the current selection on return, even if its ID
    // stayed the same while the original follower was hidden.
    if (duel) world.modelCompanion.group.visible = false;
    world.modelCompanion.hd?.setGroundSampler((x, z) => world.cruise.sampleVisualGround(x, z));
    world.foundation.setQuality(game.evolutionStages?.[FOUNDATION_ID]);
    world.manager.renderer.shadowMap.needsUpdate = true;
  }, [activeCompanion, capturePet, captureVisible, ready, game.evolutionStages, visit, duel]);
  useLayoutEffect(() => {
    const world = worldRef.current;
    if (world) {
      const queued = world.returnGesture;
      world.pendingGesture = visit?.action ?? (queued && !visit && queued.id === world.shownCompanion?.id
        ? queued.action : undefined);
      world.returnGesture = undefined;
      world.visitRemaining = undefined;
      world.incomingGuest = visit?.guestLabel && !visit.preview ? 0 : undefined;
    }
  }, [visit, ready]);

  useEffect(() => { worldRef.current?.foundation.sync(game.completed); }, [game.completed, ready]);

  useEffect(() => {
    worldRef.current?.hallSignals.sync(game.hallSeals);
    worldRef.current?.city.setSignals(game.windSignals);
    worldRef.current?.fieldSites.sync(game.fieldTrials, game.capturedCompanions);
  }, [ready, game.fieldTrials, game.capturedCompanions, game.hallSeals, game.windSignals]);

  const openTraining = useCallback((id: string) => {
    const world = worldRef.current;
    if (!world || world.sanctuary || world.lockedEnemyId || world.trial.id ||
        !canMeetOnFoot(world.cruise) || world.cruise.immersion >= .54) {
      toast('回到安全地面再和伙伴研习。', 'warning');
      return;
    }
    const pet = companionById(id);
    if (!pet || !getGameSnapshot().companions[id]) return;
    closeRoster();
    setLogOpen(false);
    world.cruise.setRiding(false);
    setRiding(false);
    world.cruise.resumeFollow();
    dispatch({ type: 'CANCEL' });
    // A returning guest still owns this frame until the visit effect runs.
    // Do not route the opening pat to a different individual.
    if (world.scenePartner?.dismiss) {
      cancelFieldGesture(world);
    } else if (!world.scenePartner && id === getGameSnapshot().activeCompanion && world.shownCompanion?.id === id) {
      world.pendingGesture = 'pet';
    }
    setTrainingId(id);
  }, [closeRoster]);

  const closeTraining = useCallback(() => {
    setTrainingId(null);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const pauseForReplay = useCallback((open: boolean) => pausePanel('replay', open), [pausePanel]);

  const capturePhoto = useCallback(async () => {
    const world = worldRef.current;
    if (!world || photoBusy.current) return;
    photoBusy.current = true;
    const name = BRAND.en.toLowerCase() + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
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

  const openGestures = useCallback(() => {
    const world = worldRef.current;
    if (!world || (!world.shownCompanion && !world.scenePartner?.dismiss && !world.scenePartner?.preview) || !canMeetOnFoot(world.cruise) ||
        world.lockedEnemyId || world.trial.id || world.cruise.immersion >= .54) {
      toast('在安全的岸边或草地上和伙伴互动吧。', 'warning');
      return;
    }
    if (world.scenePartner?.dismiss) cancelFieldGesture(world);
    closeRoster();
    world.cruise.cancelInteractionReturn();
    if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    world.cruise.resumeFollow();
    setGestures(true);
  }, [closeRoster]);
  const playScene = useCallback((action: PartnerSceneAction) => {
    const world = worldRef.current;
    if (!world || (!world.shownCompanion && !world.scenePartner?.guestLabel) ||
        (world.scenePartner && !world.scenePartner.guestLabel) || world.sanctuary || world.cruise.riding ||
        !canMeetOnFoot(world.cruise) || world.cruise.immersion >= .54 || world.trial.id || world.lockedEnemyId)
      return '回到户外，站稳后再和伙伴互动。';
    const guest = world.scenePartner?.guestLabel ? world.visitor.sceneActor : undefined;
    if (world.scenePartner?.guestLabel && (!guest || !world.visitor.ready || world.incomingGuest !== undefined))
      return '伙伴正在赶来。';
    const pet = guest ?? fieldPartner(world);
    if (world.pendingGesture || (guest ? world.visitor.partnerAction : fieldPartner(world).partnerAction))
      return '等伙伴完成动作再发出指令。';
    const reason = world.partnerScene.begin(action, pet, world.adventurer);
    if (!reason) {
      world.manager.setIdleRendering(false);
      world.manager.renderer.shadowMap.needsUpdate = true;
    }
    return reason;
  }, []);
  const playGesture = useCallback((action: PartnerAction) => {
    const world = worldRef.current;
    if (world) {
      world.partnerScene?.cancel();
      world.incomingGuest = undefined;
      world.pendingGesture = action;
    }
  }, []);
  const closeGestures = useCallback(() => {
    const world = worldRef.current;
    if (world) {
      world.cruise.returnFromInteraction(() => {
        world.gestureCamera.reset();
        world.pendingGesture = undefined;
        if (world.partnerScene?.active) world.partnerScene.cancel();
        if (world.scenePartner?.guestLabel) cancelFieldGesture(world, true, true);
        else if (!world.scenePartner && !world.partnerScene?.resting) releaseFieldTouch(fieldPartner(world).group);
      });
    }
    setGestures(false);
  }, []);

  const toggleRiding = useCallback(() => {
    const world = worldRef.current;
    if (!world || world.trial.id || world.lockedEnemyId || modalOpenRef.current || phaseRef.current !== 'cruising') return;
    const mount = !world.cruise.riding;
    if (!world.cruise.setRiding(mount)) return;
    if (mount) {
      cancelFieldGesture(world);
      world.fieldAssist = undefined;
      world.companionGuardUntil = 0;
    }
    setRiding(mount);
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  const climb = useCallback((active:boolean)=>worldRef.current?.cruise.setClimbing(active), []);
  const dive = useCallback((active:boolean)=>worldRef.current?.cruise.setDiving(active), []);
  const useCompanionAbility = useCallback((restoreFocus = true) => {
    const world = worldRef.current;
    const snap = getGameSnapshot();
    const pet = fieldCompanion(roomPartner ?? snap.activeCompanion, snap.evolutionStages);
    if (!world || !pet || modalOpenRef.current || phaseRef.current !== 'cruising') return;
    if (world.cruise.gliding) { world.cruise.landGlide(); return; }
    if (world.cruise.companionFlying) return;
    const now = performance.now();
    if (world.companionReadyAt > now) return;
    const power = fieldCompanionPower(pet, snap.companions[pet.id], snap.evolutionStages?.[pet.id], snap.litRuins);
    const feet = world.cruise.getPlayerPosition();
    const trial = FIELD_TRIALS.find((site) => site.id === world.trial.id);
    if (trial && (world.trial.stage !== 'ready' || pet.ability !== trial.ability)) return;
    if (trial && Math.hypot(feet.x - trial.x, feet.z - trial.z) > FIELD_REACH) {
      toast('回到起点光环，再发动伙伴能力。', 'warning');
      return;
    }
    if (pet.ability === 'flight') {
      if (pink.current?.inside) {
        toast('绯愿王城内暂不支持展翼飞行，可乘骑伙伴或切换其他伙伴技能。', 'warning');
        return;
      }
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
            toast('靠近晶壁屏障或异象再让伙伴协击。', 'warning');
            return;
          }
          toast(pet.name + ' · 并肩疾行，地面加速 42% 持续 4 秒，期间迎战异象可获得 1 点共鸣。');
        } else {
          challenge(world,target,'assist');
          return;
        }
      }
      world.assistUntil = now + 4000;
    } else {
      world.companionGuardUntil = now + power.guardMs;
      world.adventurer.triggerShieldFlash(pet.accent, 1);
      if (trial) world.trial.activate('guard', feet);
      else toast(world.sanctuary ? '护罩已展开，可穿过棘光幕或抵御冲击。' : '伙伴护罩已展开，期间迎战异象可抵挡首次攻击。');
    }
    if (pet.ability==='flight') {
      // Take-off owns the carrier immediately. A pending greeting or
      // transient visitor must not take control of the flight rig.
      cancelFieldGesture(world);
    } else if (world.scenePartner?.dismiss) {
      // A guest can still be walking off after closing the care panel.
      // Wait for the equipped partner to reclaim the rig before cueing it.
      cancelFieldGesture(world);
      world.returnGesture = {id:pet.id,action:pet.ability};
    } else world.pendingGesture = pet.ability;
    world.partnerScene?.cancel();
    world.fieldAssist = pet;
    if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
    audio.cue('ability');
    const scaledCooldown = world.cruise.gliding ? 0 : Math.round(power.cooldownMs * snap.companionCooldownScale);
    world.companionReadyAt = now + scaledCooldown;
    world.lastShownCooldown = Math.ceil(scaledCooldown / 1000);
    companionFeedback.update(world.lastShownCooldown, trial ? world.trial.stage : undefined);
    const surface = containerRef.current;
    if (restoreFocus && surface && document.activeElement !== surface) surface.focus({ preventScroll: true });
  }, [audio, companionFeedback, challenge, roomPartner]);

  const handleFollowQuest = useCallback(() => {
    if (!currentQuest) return;
    if (gateRuin) {
      approachIsland(gateRuin);
      return;
    }
    if (gateSanctuary) {
      const def = sanctuaryById(gateSanctuary.sanctuaryId);
      if (def) visitSanctuary(def);
      return;
    }
    if (forwardGate) {
      if (gateOpen) visitGate(forwardGate);
      else toast('点亮本区遗迹并通过对应秘境，即可开启渡门。', 'warning');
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
  }, [currentQuest, gateRuin, gateSanctuary, forwardGate, gateOpen, visitGate, visitSanctuary, approachNpc, engageEnemy, approachIsland]);

  const backToCruise = useCallback(() => {
    dispatch({ type: 'CANCEL' });
    worldRef.current?.cruise.resumeFollow();
  }, []);

  const submitDreamWarp = useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (dreamCode.trim() !== '520996') {
      setDreamError('密码不正确，请重新输入');
      return;
    }
    const world = worldRef.current;
    if (!world) return;
    if (world.lockedEnemyId || world.trial.id || world.sanctuary || world.cruise.skyTransit) {
      setDreamError('请先离开当前战斗、试炼或风道，再使用梦幻传送。');
      return;
    }
    setDreamOpen(false);
    setDreamCode('');
    setDreamError('');
    if (world.cruise.riding) {
      world.cruise.setRiding(false);
      setRiding(false);
    }
    backToCruise();
    setLogOpen(false);
    let session = pink.current;
    if (!session && pinkHostRef.current) {
      try {
        stopSeason.current?.();
        stopSeason.current = null;
        const { openDreamSeason } = await import('./festival/season');
        session = await openDreamSeason(pinkHostRef.current);
      } catch {
        toast('梦幻通道暂时未能开启，请稍后重试。', 'warning');
        return;
      }
    }
    if (!session) {
      toast('梦幻通道正在准备中，请稍候再试。', 'warning');
      return;
    }
    await session.dreamWarp();
  }, [dreamCode, backToCruise, toast]);

  const openLocalStation = useCallback(() => {
    if (pink.current?.inside) return;
    if (selectedIsland) {
      document.querySelector<HTMLElement>('.station-console button:enabled')?.focus({ preventScroll: true });
      return;
    }
    if (gateRuin) return approachIsland(gateRuin);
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
    if (closest) approachIsland(closest);
  }, [selectedIsland, gateRuin, approachIsland]);

  const lightRuin = useCallback((station: WorldIslandDef) => {
    if (getGameSnapshot().completed[station.chapterId]) return;
    recordChapterMastered(station.chapterId, 120, 35);
    worldRef.current?.aurora.trigger();
    worldRef.current?.adventurer.triggerShieldFlash(station.accent, .85);
    audio.cue('learn');
    toast(station.stationName + '已点亮 · 获得 35 枚回响碎片', 'success');
  }, [audio]);

  const openCity=useCallback((host?:CityStop)=>{
    const world=worldRef.current;
    if(!world)return;
    if(world.sanctuary || world.trial.id || world.lockedEnemyId || world.townTrail.run || world.cruise.companionFlying) {
      toast('先返回安全地面，结束当前活动再翻开城镇手册。');
      return;
    }
    const {x,z}=world.cruise.getPlayerPosition();
    const person=canMeetOnFoot(world.cruise) ? citizenAt(x,z,host?.npc) : undefined;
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
      setInitialShopId(service !== 'shop' ? undefined : speaker?.street === 'bell-market' && speaker.slot === 8
        ? 'shop-herbs' : speaker?.street === 'cloud-crown' ? 'shop-relic' : 'shop-camp');
      setPartnerTab(service);
      setPartnerCenter(true);
    }
  };
  const startDelivery=(job:RunId)=>{
    const world=worldRef.current;
    closeCity();
    if(!world)return;
    const feet=world.cruise.getPlayerPosition();
    if(!canMeetOnFoot(world.cruise) || citizenAt(feet.x,feet.z,CITY_STOPS[job].npc)!==CITY_STOPS[job].npc) {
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
      if (def) handleCombatVictory(def);
      return;
    }
    const action = resolveNearbyInteraction(world, feet, questTargetRef.current, trackedField, selectedIsland?.id ?? null,
      world.sanctuary ? null : nearestStation(feet.x, feet.z), displayed?.kind === 'npc' ? displayed : nearbyInteractionRef.current, speakerRef.current);
    if (displayed && !sameInteraction(displayed, action)) {
      setNearbyInteraction(action);
      return;
    }
    if (!action) return;
    if (action.kind === 'skyLamp') {
      if (activeLamp.current) return;
      const site = action.target;
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      world.cruise.facePoint(site.anchorX, site.anchorZ);
      world.adventurer.interact();
      world.saveCheckpoint();
      setDiscoveryReward(undefined);
      activeLamp.current = site;
      setSkyLamp(site);
      return;
    }
    if (action.kind === 'wayside') {
      const site = action.target;
      const next = site.nextId && SECRET_STOPS.find(stop => stop.id === site.nextId);
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      if (site.kind === 'rest') {
        world.cruise.restAtTrail();
        if (!motionRef.current && !world.scenePartner && fieldPartner(world).group.visible) {
          world.pendingGesture = 'pet';
        } else world.adventurer.interact();
      } else if (site.kind === 'lookout' || site.kind === 'tracks') {
        const focus = next || INSTRUMENTS.find(point => point.id === site.nextId) || site;
        if (world.cruise.inSkyCapital) world.cruise.facePoint(focus.x, focus.z);
        else world.cruise.sightTrail(focus.x, focus.z);
        world.adventurer.greet();
      } else {
        world.adventurer.interact();
      }
      // Let a first-time visitor follow a bearing without replacing an
      // active destination or an existing player-selected quest marker.
      if (next && !trackedFieldRef.current && !getGameSnapshot().secrets?.includes(next.id)) trackField(next);
      const text = site.kind === 'rest' ? '飞行体力已恢复 · ' + site.text : site.text;
      const key = toast(text);
      if (useToasts.getState().recording) setTrailNote({ site, text, key });
      audio.cue('ui');
      return;
    }
    if (action.kind === 'secret') {
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      const site = action.target;
      const focus = site.kind === 'pond' ? SECRET_POND_WATER[site.region] : site;
      if (Math.hypot(focus.x-feet.x,focus.z-feet.z)>.15) world.cruise.facePoint(focus.x,focus.z);
      ritualRef.current = {site, progress:0};
      world.adventurer.interact();
      world.saveCheckpoint();
      setDiscoveryReward(undefined);
      setDiscovery(site);
      return;
    }
    if (action.kind === 'forage') {
      const gathered = gatherHerb(action.target.id);
      if (!gathered.ok) { toast(gathered.message, 'warning'); return; }
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      world.adventurer.interact();
      world.forage.update(0, feet, motionRef.current, readTradeLedger(getGameSnapshot().trade).gathered);
      if (trackedFieldRef.current?.id === action.target.id) {
        trackedFieldRef.current = null;
        setTrackedField(null);
      }
      nearbyInteractionRef.current = null;
      setNearbyInteraction(null);
      world.saveCheckpoint();
      toast(gathered.message);
      return;
    }
    if (action.kind === 'treasure') {
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      world.adventurer.interact();
      world.saveCheckpoint();
      setActiveTreasure(action.target);
      return;
    }
    if (action.kind === 'wildling') {
      exploreRegion(action.target.regionId, action.target);
      return;
    }
    if (action.kind === 'wanderer') {
      const greeting = world.wanderingFriends.greet(action.target, feet);
      if (greeting) {
        world.adventurer.greet();
        toast(greeting);
      }
      return;
    }
    if (action.kind === 'merchant') {
      if (world.cruise.riding) { world.cruise.setRiding(false); setRiding(false); }
      world.adventurer.interact();
      world.saveCheckpoint();
      setInitialShopId(action.target.shopId);
      setPartnerTab('shop');
      setPartnerCenter(true);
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
    if (action.kind==='lift') {
      cancelFieldGesture(world);
      if (!world.cruise.startSkyTransit(action.target.direction)) {
        toast('请在风环中心站稳后再乘风。','warning');
        return;
      }
      setRiding(false);
      setNearbyInteraction(null);
      nearbyInteractionRef.current=null;
      world.saveCheckpoint();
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
          ? (!adventureFlow.gate1SanctuaryCleared ? '并通关「萤晶洞窟」秘境' : '')
          : (!adventureFlow.gate2SanctuaryCleared ? '并通关月镜水廊或飞瀑花庭' : '');
        toast(`点亮${source?.name ?? '本地区'}的 ${gate.required} 座遗迹${sancNote}即可开启渡门。`);
      }
      return;
    }
    if (action.kind === 'field') startField(action.target);
    if (action.kind === 'enemy') engageEnemy(action.target);
    if (action.kind === 'npc') approachNpc(action.target);
    if (action.kind === 'trail') trackField(action.target);
    if (action.kind === 'station') approachIsland(action.target, true);
  }, [openCity, exploreRegion, lockedTarget, selectedIsland, approachNpc, approachIsland, engageEnemy, travelToCamp, startField, trackedField, trackField, enterSanctuary, exitSanctuary, purifySanctuaryElite, adventureFlow.gate1SanctuaryCleared, adventureFlow.gate2SanctuaryCleared]);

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
    if (!ready || pink.current?.locked || rosterOpen.current || otherInputLock.current) world.cruise.lockInput({pauseFlight: true});
    else world.cruise.unlockInput();
  }, [crossing, duel, logOpen, forgeOpen, wildEncounter, captureVisible, trainingId, fieldPanelOpen, ready]);
  // The desk owns input until its portal unmounts. Queue movement and
  // swaps so the controller sees the released input lock, even on iOS.
  function runDeskAction(request: NonNullable<typeof requestedAction.current>) {
    requestedAction.current=request;
    setDeskOpen(false);
  }
  useEffect(()=>{
    const world=worldRef.current, request=requestedAction.current;
    if (!playtest || !world || !request || deskOpen || fieldPanelOpen || modalOpenRef.current) return;
    const {cruise}=world;
    if (request!=='map' && request!=='fly' && cruise.gliding) {
      // Never take a mount out from under the rider. Finish the descent
      // first and use the real landing transition to resume this selection.
      if(!cruise.landing)cruise.landGlide();
      return;
    }
    // Free movement uses the outdoor camera and mount. The room buttons
    // explicitly say they leave the room. Resume after the outdoor party is
    // restored, so a borrowed ability cannot override the selected mount.
    if (world.sanctuary && typeof request==='string' && request!=='map') {
      if (transfer.current) { requestedAction.current=undefined; return; }
      exitSanctuary();
      return;
    }
    requestedAction.current=undefined;
    if(request==='map'){
      setLedger(null);
      setLogOpen(true);
      return;
    }
    if(cruise.companionFlying && !cruise.gliding){
      toast('穿越结束后就能换伙伴了。','warning');
      return;
    }
    if(request==='interact') return openGestures();
    if(request==='ride') {
      const before=cruise.riding;
      toggleRiding();
      if(before===cruise.riding)toast('请在开阔地面站稳后骑行。','warning');
      return;
    }
    if(request==='fly'){
      if(cruise.gliding) {cruise.landGlide();return;}
      const mount=activeCompanion?.ability==='flight' ? activeCompanion :
        MODEL_COMPANIONS.find(p=>fieldAbility(p,game.evolutionStages)==='flight');
      if(!mount) {toast('暂时没有可飞行的坐骑。','warning');return;}
      if(mount.id!==travelingId) equipCompanion(mount.id);
      world.companionReadyAt=0;
      useCompanionAbility(false);
      if(cruise.gliding) companionFeedback.updateFlight(true,false,cruise.stamina);
      return;
    }
    if(world.trial.id) leaveField();
    if (cruise.riding) {cruise.setRiding(false);setRiding(false);}
    cancelFieldGesture(world);
    setVisit(undefined);
    world.companionGuardUntil=0;
    world.companionReadyAt=0;
    world.fieldAssist=undefined;
    if (request.kind==='companion') {
      equipFromRoster(request.id);
      toast((companionById(request.id)?.name ?? '伙伴')+'已加入旅程','success');
      return;
    }
    const result=previewWildPet(request.id);
    if(!result.ok) {toast(result.reason,'warning');return;}
    setRoomPartner(null);
    setPreviewUid(result.pet.uid);
    toast((result.pet.nickname || expandedSpeciesById(request.id)?.name || '伙伴')+'已同行并首发','success');
  },[deskOpen,fieldPanelOpen,flightMode,openGestures,toggleRiding,activeCompanion,game.evolutionStages,sanctuaryHud?.id,exitSanctuary,
    travelingId,useCompanionAbility,companionFeedback,leaveField,equipFromRoster]);

  // Resolve against terrain before changing sector, checkpoint, or camera.
  function warpToSite(site: Pick<ChartSite, 'id'|'kind'|'name'|'sectorId'|'x'|'z'|'arrival'>, hike?: HikeStop) {
    const world = worldRef.current;
    if (!world || transfer.current || duelView.current || !canUseChart(phaseRef.current) ||
        (!playtest && (world.sanctuary || world.lockedEnemyId || world.trial.id ||
          (world.cruise.companionFlying && !world.cruise.gliding) || world.observingHabitat))) {
      toast('先返回地面并结束当前活动，再使用传送。', 'warning');
      return;
    }
    const highSite=SKY_STOPS.find(stop=>stop.id===site.id);
    if (!playtest && highSite && !((getGameSnapshot().skyStamps??0)&highSite.stamp)) {
      toast('初次到访请从云帆驿东塔的升云风道上行。','warning');
      return;
    }
    if (!allowArrival(world, site.sectorId)) return;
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
    const view = arrivalView(site.id, world.cruise.usesPhoneCamera);
    const landing = highSite ? highSite : station ? stationLanding(world, station, view?.approachTurn)
      : entry ? world.cruise.outdoorLanding(entry.x, entry.z, 0)
      : world.cruise.outdoorApproach(site.x, site.z, reach, heading);
    if (!landing || (entry && Math.hypot(landing.x-entry.x, landing.z-entry.z) > reach + .001)) {
      toast('落点被占用，请沿路线靠近。', 'warning');
      return;
    }
    if (pink.current?.inside) pink.current.exitForWarp();
    if (world.sanctuary) exitSanctuary();
    resetEncounter(world);
    const focusX = street ? street.npc.x : hall?.hall === 'summit' ? landing.x : site.x;
    const focusZ = street ? street.npc.z : site.kind === 'sky' ? CITY_WARP.z - 24 : site.z;
    if (highSite) {
      const { yaw, tilt, zoom } = skyArrival(highSite.island);
      if(!world.cruise.restoreSkyPosition(highSite.x,highSite.z,yaw)) {
        toast('云桥正在修复，请选择另一处落脚地。','warning');
        return;
      }
      world.cruise.frameHallEntrance(tilt, zoom, true);
    } else world.cruise.placeAt(landing.x, landing.z, meadow?.yaw ?? Math.atan2(landing.x-focusX, landing.z-focusZ) + (view?.turn ?? 0));
    setRiding(false);
    if (meadow) world.cruise.frameHallEntrance(meadow.tilt, meadow.zoom, true);
    if (street || animal) world.cruise.frameHallEntrance(.075, 6, false, street?.npc ?? animal);
    if (hall && !view) world.cruise.frameHallEntrance();
    if (town) world.cruise.frameHallEntrance(town.id==='cloud-crown' ? -.18 : -.08, town.id==='cloud-crown' ? 18 : 11);
    const vistaView = FAR_SITES.find(place => place.id === site.id);
    if (vistaView) world.cruise.frameHallEntrance(vistaView.tilt, vistaView.zoom);
    if (site.id === 'tide-pools') world.cruise.frameHallEntrance(.37, 8);
    if (view) world.cruise.frameHallEntrance(view.tilt, view.zoom, 'chart');
    const route = highSite ?? hike ?? street ?? hall ?? (site.kind === 'sky' ? CITY_WARP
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
    switchSector(world, site.sectorId);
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

  function warpAtPoint({x,z}:{x:number;z:number}) {
    if (!playtest) return;
    const landing=worldRef.current?.cruise.surveyLanding(x,z);
    if (!landing) {
      toast('附近找不到能站立的地面，请重新选点。','warning');
      return;
    }
    const distance=Math.round(Math.hypot(landing.x-x,landing.z-z));
    const name=distance>0 ? '安全落点 · 距选点 '+distance+' 米' : '地图选点';
    warpToSite({id:'free-pin',kind:'view',name,x,z,sectorId:nearestSector(landing.x,landing.z).id,arrival:landing});
  }

  function chartSites(): ChartSite[] {
    const sites: ChartSite[] = [];
    for (const region of WORLD_SECTORS) {
      const { x, z } = ADVENTURE_CAMPS[region.id];
      const locked = playtest ? '' : region.stage > 1 && !adventureFlow.gate1Unlocked ? '听风' :
        region.stage > 2 && !adventureFlow.gate2Unlocked ? '银叶' : '';
      sites.push({
        id: region.id, sectorId: region.id, x, z, layer: 'routes', kind: 'camp', name: ['听风', '银叶', '星落'][region.stage - 1] + '营地',
        hint: locked ? '先通过' + locked + '渡门，解锁此处的营地。' : region.name + ' · 在营地落脚并保存进度。',
        action: '返回营地', disabled: !!locked, select: () => { travelToggle.current?.close(); setLogOpen(false); travelToCamp(region); },
      });
    }
    for (const place of GATE_PLACES) {
      const gate = ADVENTURE_GATES[place.gateIndex];
      const mastered = WORLD_ISLANDS.filter(i => i.sectorId === gate.from && game.completed[i.chapterId]).length;
      const first = place.gateIndex === 0;
      const open = first ? adventureFlow.gate1Unlocked : adventureFlow.gate2Unlocked;
      const cleared = first ? adventureFlow.gate1SanctuaryCleared : adventureFlow.gate2SanctuaryCleared;
      const need = first ? '萤晶洞窟' : '月镜水廊或飞瀑花庭';
      sites.push({
        ...place, sectorId: gate.from, layer: 'routes', kind: 'gate', name: first ? '听风渡门' : '银叶渡门',
        hint: open ? place.name + ' · 已开启' : `点亮遗迹 ${Math.min(mastered, gate.required)}/${gate.required} · ${need}${cleared ? '已通关' : '未通关'}`,
        action: '追踪渡门', select: () => trackField(place),
      });
    }
    sites.push({...CITY_WARP, arrival: CITY_WARP.landing,
      layer:'routes',kind:'sky',action:'追踪风桥',
      hint:windObjective(game.windSignals)+'。'+CITY_WARP.hint, select:()=>trackField(CITY_WARP)});
    for (const stop of SKY_STOPS) {
      const visited=!!((game.skyStamps??0)&stop.stamp);
      sites.push({...stop,layer:'routes',kind:'sky', action:'追踪云桥',
        arrival: {x:stop.x,z:stop.z,name:stop.name}, warpLocked:!playtest && !visited,
        hint:skyHint(stop,skyHigh)+(visited?' 已点亮传送。':playtest?' 试玩可直接传送。':' 首次抵达岛心即可点亮传送。'),select:()=>trackField(stop)});
    }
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
      hint: (game.completed[island.chapterId] ? '已点亮 · ' : '待探索 · ') + island.blurb,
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
      // The dedicated return action already warps and records a safe camp.
      if (site.kind === 'camp') continue;
      site.warpLocked = !playtest && (!!site.warpLocked || !regionOpen(adventureFlow, site.sectorId));
      if (site.warpLocked && (site.kind === 'ruin' || site.kind === 'grotto' || site.kind === 'trial')) {
        site.disabled = true;
        site.hint = '先解开通往目标区域的渡门。' + site.hint;
      }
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
        warp: playtest || visited ? () => warpToSite({ ...stop, kind: 'view' }, hikeTarget) : undefined,
      });
    }
    return sites;
  }
  const mapPanel = useRef<HTMLElement>(null);
  const openPreferences = useRef(false);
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
    let focusWatch:ResizeObserver | undefined;
    const settings = openPreferences.current && panel?.querySelector<HTMLDetailsElement>('.world__preferences');
    openPreferences.current = false;
    if (settings) {
      settings.open = true;
      settings.querySelector('summary')?.focus({preventScroll:true});
      settings.scrollIntoView({block:'start', behavior:'instant'});
    } else {
      const close = panel?.querySelector<HTMLButtonElement>('.rpg-close');
      if (close && touchSurface && typeof ResizeObserver !== 'undefined') {
        // Focus after layout, before the first paint. Focusing a just-mounted
        // map inside the tap forces the entire HUD through a second layout.
        focusWatch = new ResizeObserver(() => {
          focusWatch?.disconnect();
          if (close.isConnected && (document.activeElement === document.body || document.activeElement === opener)) {
            close.focus({preventScroll:true});
          }
        });
        focusWatch.observe(close);
      } else close?.focus({preventScroll:true});
    }
    return () => {
      focusWatch?.disconnect();
      for (const element of covered) element.inert = false;
      if (opener instanceof HTMLElement && (panel?.contains(document.activeElement) || document.activeElement === document.body)) {
        requestAnimationFrame(() => {
          if (mapPanel.current || document.activeElement !== document.body) return;
          // A touch activation may leave focus on the page body. Return to
          // the visible shortcut, unless another sheet already owns input.
          const fallback = hudRef.current?.querySelector<HTMLElement>('.chart-shortcut') ?? containerRef.current;
          const previous = opener !== document.body && opener !== document.documentElement &&
            opener.isConnected && !opener.closest('[inert]') && opener.getClientRects().length;
          (previous ? opener : fallback)?.focus({preventScroll:true});
        });
      }
    };
  }, [logOpen, touchSurface]);
  const touchMove = useCallback((x: number, z: number) => worldRef.current?.cruise.setMoveInput(x, z), []);
  const touchSprint = useCallback((active: boolean) => worldRef.current?.cruise.setSprintInput(active), []);
  const jump = useCallback(() => {
    if (!modalOpenRef.current) worldRef.current?.cruise.jump();
  }, []);
  const dodge = useCallback(() => {
    if (!modalOpenRef.current && worldRef.current?.cruise.dodge()) audio.cue('dodge');
  }, [audio]);

  useEffect(() => {
    if (!ready) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || rosterOpen.current || duelView.current) return;
      if ((event.key === ' ' || event.key === 'Enter') && target?.closest?.('button')) return;
      if (pink.current?.handleKey(event,prefs.keys.interact,prefs.keys.jump,prefs.keys.dodge)) return;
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
      if (event.key === 'Escape' && wildEncounter) {
        closeWildEncounter();
        return;
      }
      if (event.key === 'Escape' && capturePet) {
        setCaptureId(null);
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
        if (activeNpc) {
          setActiveNpc(null);
          return;
        }
        if (forgeOpen) {
          setForgeOpen(false);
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
      if ((event.key === ' ' || event.code === 'Space' || event.key.toLowerCase() === prefs.keys.dodge) && worldRef.current?.cruise.gliding) return;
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
    ready,
    machine.phase,
    fieldPanelOpen,
    cancelCrossing,
    backToCruise,
    openLocalStation,
    trainingId,
    closeTraining,
    activeNpc,
    forgeOpen,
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
      <FlightClimb feedback={companionFeedback} climb={climb} dive={dive} />
      <FlightReadout feedback={companionFeedback}
        caption={activeCompanion.name+' · 灵契 '+game.companions[activeCompanion.id]+' 阶'} />
      <CompanionAbilityButton ability={activeCompanion.ability} feedback={companionFeedback} label={COMPANION_ABILITY_LABELS[activeCompanion.ability]}
        activate={useCompanionAbility} />
    </div>
  );
  const questRegion = questArea !== sector.id ? WORLD_SECTORS.find((region) => region.id === questArea) : undefined;
  const trialHint = (site: Trial) => {
    const pet = activeCompanion?.ability === site.ability ? activeCompanion
      : MODEL_COMPANIONS.find((entry) => fieldAbility(entry,game.evolutionStages) === site.ability && game.companions[entry.id]);
    return pet ? `与${pet.name}${game.fieldTrials[site.id] ? '复练' : '试炼'}` : '寻找当地伙伴';
  };
  let prompt: { label: string; name: string } | undefined;
  if (nearbyInteraction) {
    switch (nearbyInteraction.kind) {
      case 'skyLamp':
      case 'wayside': {
        const { name, action } = nearbyInteraction.target;
        prompt = { name, label: action };
        break;
      }
      case 'secret': {
        const { id, kind, name } = nearbyInteraction.target;
        prompt = {name, label:(game.secrets?.includes(id)?'重游 · ':'')+SECRET_ACTIONS[kind]};
        break;
      }
      case 'forage': {
        const { itemId, count } = nearbyInteraction.target;
        prompt = { name: ITEMS[itemId].name + ' ×' + count, label: '采集' };
        break;
      }
      case 'treasure': {
        const { name, kind } = nearbyInteraction.target;
        prompt = { name, label: kind === 'rune' ? '解谜' : kind === 'vista' ? '眺望' : '打开宝箱' };
        break;
      }
      case 'lodge': {
        const {use,name}=nearbyInteraction.target;
        prompt={name,label:use==='companions'?'照看伙伴':use==='forge'?'打开工坊':'查看旅图'};
        break;
      }
      case 'lift': {
        const up=nearbyInteraction.target.direction==='up';
        prompt={name:up?'天空之城 · 780 米':'云帆驿 · 东塔',label:up?'乘风上行':'返回地表'};
        break;
      }
      case 'wind': {
        const item=nearbyInteraction.target;
        prompt={name:item.name,label:windActionLabel(item,game.windSignals)};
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
        const open = index === 0 ? adventureFlow.gate1Unlocked : adventureFlow.gate2Unlocked;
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
      case 'wanderer': prompt = { label: nearbyInteraction.target.known ? '打招呼' : '认识一下', name: nearbyInteraction.target.name }; break;
      case 'wildling': {
        const spot=nearbyInteraction.target;
        const level=regionById(spot.regionId)?.requiredLevel ?? 1;
        prompt={label:level>game.level ? 'Lv.'+level+' 可接近' : '接近',name:expandedSpeciesById(spot.speciesId)?.name ?? '野生精灵'};
        break;
      }
      case 'merchant': prompt = { label:'进店', name:nearbyInteraction.target.name }; break;
      case 'citizen': prompt = { label: speaking ? '道别' : hostsByPerson.has(nearbyInteraction.target) ? '委托' : '交谈', name: nearbyInteraction.target.name }; break;
      case 'npc': prompt = { label: '交谈', name: nearbyInteraction.target.name }; break;
      case 'trail':
        prompt = { label: '跟随足迹', name: `${companionById(nearbyInteraction.target.petId)?.name}出没` }; break;
      case 'station': {
        const site = nearbyInteraction.target;
        prompt = { label: game.completed[site.chapterId] ? '回访遗迹' : '解开风印', name: site.stationName };
        break;
      }
    }
  }
  const showNearbyPrompt = !courier && !activeHall && !trialActive && !wildEncounter && !captureVisible &&
    !activeNpc && !forgeOpen && !logOpen && !worldRef.current?.lockedEnemyId && !skyLamp;
  useSkyTrailButton(showNearbyPrompt && ready && !photoMode && !fieldPanelOpen && !crossing &&
    nearbyInteraction?.kind === 'skyLamp' && !!prompt, () => {
    if (nearbyInteraction?.kind === 'skyLamp') interact(nearbyInteraction);
  });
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
    return <FlatAtlas requested={route.name === 'world' ? route.node : undefined} completed={game.completed} next={adventureFlow.nextStation?.chapterId}
      software={softwareOnly.current} retry={() => { tryThree.current = true; setWebgl(true); }} />;
  }

  const weatherStrip = !sanctuaryHud && (
    <div className="world__weather-strip sky-clock" role="group" aria-label="切换昼夜">
      {CLOCKS.map(w=><button key={w.key} type="button"
        className={'world__weather-pill'+(timeOfDay===w.key?' is-active':'')}
        data-clock={w.key} aria-pressed={timeOfDay===w.key} title={'切换至'+w.name} onClick={()=>changeClock(w.key)}>
        <MenuIcon name={w.icon}/><span>{w.name}</span>
      </button>)}
      <span className="sky-clock__district" title="天气随所在地变化">
        <MenuIcon name={weather}/>{district}
      </span>
    </div>
  );

  const pocketRoute = minimal && !trialActive;
  const fieldRoute = !sanctuaryHud && trackedField && !wildEncounter && !captureVisible && !logOpen && !forgeOpen && !engagedEnemy && !activeNpc && !selectedIsland && (
    <section key={trackedField.id} data-wind-signals={'sky' in trackedField?game.windSignals:undefined} className={pocketRoute ? "field-guide" : "world__main-objective world__field-route"} aria-label="野外探索目标">
      {pocketRoute && <FoldButton className="field-guide__handle" label={trackedField.name+"路线"} controls="field-directions field-actions">
        <span>{'hike' in trackedField && `风信 ${stamps}/${RIDGE_HIKE.length} · 步行到`}{trackedField.name}</span>
      </FoldButton>}
      <span className="world__objective-arrow" aria-hidden="true" ref={questArrowRef}>↑</span>
      <div id="field-directions"><strong>{trackedField.name} · <span ref={questDistanceRef} /></strong>
        <small>{'sanctuaryId' in trackedField ? '顺着入口光印靠近秘境，互动进入'
          : 'hike' in trackedField ? `风信远足 ${stamps}/${RIDGE_HIKE.length} · 步行到路标自动集章`
          : 'secret' in trackedField ? (trackedField.deck && !skyHigh ? '从云帆驿东塔乘风上行，再沿金边云桥寻找。' : trackedField.hint)
          : 'high' in trackedField ? skyHint(trackedField,skyHigh)
          : 'sky' in trackedField ? windObjective(game.windSignals)
          : 'street' in trackedField ? '进城沿蓝色箭头找'+trackedField.npc.name+'，靠近后互动'
          : 'forage' in trackedField || 'treasure' in trackedField || 'hall' in trackedField || 'halfX' in trackedField ? trackedField.hint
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
        {!trialActive && !('secret' in trackedField) && !('high' in trackedField) && !('forage' in trackedField) && !('treasure' in trackedField) && !('hike' in trackedField) && !('yaw' in trackedField) && !('trailStart' in trackedField) && !('halfX' in trackedField) && !('hall' in trackedField) && !('sky' in trackedField) && <Button size="sm" variant="ghost" onClick={() => {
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
    <div className="world world--adventure" data-action-arena={duel?.state.match.mode} data-asset-tier={ASSET_TIER} data-game-mode="adventure" data-land={sectorId} data-clock={timeOfDay} data-weather={weather} data-field-ui={handHeld || undefined} data-playtest={playtest || undefined} data-panels={minimal ? 'folded' : 'expanded'} data-colors={prefs.colors} style={{ "--world-captions": prefs.captions } as CSSProperties} data-photo={photoMode ? "active" : undefined} data-phase={machine.phase} data-wild={wildEncounter ? 'active' : undefined}>
      <div ref={containerRef} className="world__canvas" tabIndex={-1} aria-label="群岛探索场景" />
      {pinkHud}
      <AtlasSettings mobile={touchSurface && hudCanvasReady} preview={playtest}/>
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
            recruitmentNotice.current = toast(`${companionById(wildEncounter.petId)?.name}与你同行 · 附近有御风试炼`, 'success');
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
        <RegionPicker time={timeOfDay} weather={weather} level={game.level} onPick={exploreRegion} onClose={() => setRegionPick(false)} />
      )}
      {wildMeet && !worldBattle && (
        <Dialog open bodyScroll onClose={closeWildMeet} title="野外遭遇" closeOnBackdrop={false} returnFocusRef={containerRef}>
          <WildMeetPanel
            key={wildMeet.seed}
            encounter={wildMeet}
            inventory={game.inventory}
            boxFull={rosterBoxCount(fieldRoster) >= ROSTER_BOX_CAP}
            onBattle={rosterPetCount && !battleWeaken ? startWorldBattle : undefined}
            currentHp={battleWeaken?.hp}
            maxHp={battleWeaken?.maxHp}
            onOutcome={(outcome) => {
              const animal = roamingSource.current;
              if (animal && outcome.result === 'fled') worldRef.current?.roamingPets.retire(animal.id);
              if (outcome.result !== 'caught') return;
              const result = captureWildPet(wildMeet, outcome.itemId, { alreadySeen: true });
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
      {trainerPanel && <TrainerPanel onAction={startAction} onClose={closeTrainerPanel} />}
      <div ref={trialNoticeRef} className="world__trial-notice" role="status" aria-live="polite" aria-atomic="true" />

      {duel && createPortal(<ActionHud loop={duel} paused={battlePaused} onPause={pauseAction} onFinish={finishAction} />,document.body)}
      <div className="world__chrome" hidden={Boolean(crossing || duel || worldBattle || activeNpc || trainingId)}>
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
              <span className="world__pin-id">{stationNumber(island)}</span>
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
        !duel && !wildEncounter && !activeNpc && !activeHall &&
        !forgeOpen && !logOpen && !trainingId && !captureVisible && !selectedIsland &&
        <FrameMeter manager={worldRef.current.manager} close={()=>setShowTiming(false)}/>}
      {/* Compose the party and bearing beneath the inert passage. */}
      {!activeHall && !crossing && !duel && !wildEncounter && !activeNpc && !forgeOpen && !logOpen && !trainingId && !captureVisible && !selectedIsland && !engagedEnemy &&
        !trialActive && !photoMode && !showCampaignEnding && <>
        {hudCanvasReady && (!handHeld || minimal || sanctuaryHud) && <FieldParty active={travelingId} visitor={visit?.preview ? visit : undefined} interact={openGestures} order={game.battleOrder} ranks={game.companions}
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
      {!activeHall && !forgeOpen && !photoMode && !duel && !activeNpc && travelAbility}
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
              <strong>{cloudDistrict || (onWindDeck ? CITY_WARP.name : nearbyInteraction?.kind==='hall' ? nearbyInteraction.target.name :
                townName ? <button className="city-open" type="button" onClick={()=>openCity()} aria-label={townName+'城镇手册'}>{townName} ▾</button>
                : sector.name)}</strong>
              {cloudDistrict && <span className="world__sky-altitude"><span ref={skyAltimeter} /> · 云印 {SKY_STOPS.filter(s=>((game.skyStamps??0)&s.stamp)!==0).length}/7</span>}
              <span className="world__phase">
                <span>{playtest ? '自由试玩' : BRAND.zh}</span>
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
          {!sanctuaryHud && currentQuest && !trackedField && !wildEncounter && !captureVisible && !logOpen && !selectedIsland && !activeNpc && !forgeOpen && !engagedEnemy && (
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
                  <span className="route-target">{gateRuin && gateData ? `渡门 ${gateProgress}/${gateData.required} · 点亮 ${gateRuin.stationName}`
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
                {gateRuin && <small>点亮本区任意遗迹，风印亮起即计入渡门进度。</small>}
                {gateSanctuary?.sanctuaryId === 'dawn-cavern'
                  && !MODEL_COMPANIONS.some((companion) => fieldAbility(companion,game.evolutionStages) === 'assist' && game.companions[companion.id]) && (
                  <small>可先在青芽坡结伴，带会协击的伙伴破开晶壁。</small>
                )}
              </div>
              <div className="world__objective-actions" id="mission-actions">
                <Button size="sm" variant="ghost" onClick={handleFollowQuest}>
                  {currentQuest.target.type === 'upgrade' ? '打开工坊' : gateRuin ? '抵达遗迹'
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
                <strong>主线完成 · {BRAND.zh}</strong>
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


          {sparkComms && !showCampaignEnding && !wildEncounter && !captureVisible && !trackedField && !currentQuest && !lockedTarget && (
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
                      if (def) handleCombatVictory(def);
                    }}
                  >
                    {sanctuaryHud ? '✦ 原位净化异象 [F]' : '✦ 释放共鸣终结技 [F]'}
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
              </div>
            </div>
          )}
        </div>

        {/* Top-Right Action Bar */}
        <div id="world-travel-actions" className="world__hud-actions" role="group" aria-label="旅行操作"
          onClick={event => {
            if ((event.target as Element).closest('.btn, .voyage-mail')) travelToggle.current?.close(true);
          }}>
          {playtest && sanctuaryHud && <Button className="play-desk-open" size="sm" variant="ghost"
            aria-haspopup="dialog" aria-label="自由试玩，选择角色、伙伴或传送" onClick={()=>setDeskOpen(true)}>
            <MenuIcon name="traveller"/>自由试玩
          </Button>}
          {!sanctuaryHud && (
            <>
              {playtest && <button type="button" className="explore-tool play-desk-open" aria-haspopup="dialog"
                aria-label="自由试玩，选择角色、伙伴或传送" onClick={()=>setDeskOpen(true)}>
                <MenuIcon name="traveller"/>试玩
              </button>}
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
          {playtest && <Button className="device-probe-toggle" variant="ghost" size="sm" onClick={()=>{
            const manager=worldRef.current?.manager;
            if (manager) toggleDevicePerf(manager);
          }}><MenuIcon name="map"/>性能诊断</Button>}
          {!sanctuaryHud && <Button variant="ghost" className="traveller-open" size="sm"
            title={'当前角色 · ' + traveller.name} onClick={() => setChoosingTraveller(true)}>
            <MenuIcon name="traveller"/>角色选择
          </Button>}
          {!sanctuaryHud && <Button className="explore-mode" size="sm" variant="ghost"
            title={playtest ? '试玩档 · 切回冒险存档' : '冒险档 · 切换到独立的全开放试玩档'}
            onClick={switchPlayMode}><MenuIcon name="swap"/>{playtest ? '切回冒险' : '自由试玩'}</Button>}
          {!sanctuaryHud && <Button className="dream-warp-open" size="sm" variant="ghost"
            title="输入密码快速传送至绯愿王城" onClick={() => {
              travelToggle.current?.close(true);
              setDreamCode('');
              setDreamError('');
              setDreamOpen(true);
            }}><MenuIcon name="moon"/>梦幻</Button>}

          <Button
            variant="ghost"
            size="sm"
            onClick={openLocalStation}
            data-ruin-opener
          >
            <MenuIcon name="ruins"/>遗迹<span className="world__key-hint"> [{formatWorldKey(prefs.keys.stations)}]</span>
          </Button>
          {!sanctuaryHud && (
            <Button variant="ghost" size="sm" aria-pressed={riding} onClick={toggleRiding}>
              <MenuIcon name="hoof"/>{riding ? '下坐骑' : '伙伴骑行'} <span className="world__key-hint">[{formatWorldKey(prefs.keys.ride)}]</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setForgeOpen(true)} title={`打开行装工坊 [${formatWorldKey(prefs.keys.workshop)}]`}>
            <MenuIcon name="workshop"/>行装工坊
          </Button>
          <Button className="world__log-toggle" variant="ghost" size="sm" aria-label={`旅图 (${game.completedCount}/${WORLD_ISLANDS.length}) · 群岛地图`} aria-expanded={logOpen} aria-controls={logOpen ? "travel-log" : undefined} onClick={() => setLogOpen((v) => !v)}>
            <MenuIcon name="map"/>群岛地图<span className="field-total"> ({game.completedCount}/{WORLD_ISLANDS.length})</span>
          </Button>
          {!sanctuaryHud && <Button className="city-shortcut" variant="ghost" size="sm" title="归帆集与云冠王城街道地图" onClick={() => openCity()}>
            <MenuIcon name="shop"/>城镇地图
          </Button>}
          {/* T02 · 野外探索入口：打开区域选择浮层（rollEncounter 只在选定区域后调用一次）。
              刻意放在「伙伴」按钮之前：5027 行附近是 T03 伙伴中心的改动区间，避免锚点冲突。 */}
          <Button variant="ghost" size="sm" aria-label="野外探索" onClick={() => setRegionPick(true)}>
            <MenuIcon name="explore"/>野外探索
          </Button>
          {!sanctuaryHud && <Button variant="ghost" size="sm" onClick={() => setActiveTreasure(null)}>
            <MenuIcon name="map"/>寻宝手记
          </Button>}
          {!sanctuaryHud && <Button variant="ghost" size="sm" aria-label="奇遇集章册" onClick={() => {
            const feet = worldRef.current?.cruise.getPlayerPosition();
            if (feet) setJournalOrigin(feet.clone());
          }}>
            <MenuIcon name="explore"/>奇遇集章册<span className="field-total"> {game.secrets?.length ?? 0}/{SECRET_SITES.length}</span>
          </Button>}
          {!sanctuaryHud && <Button variant="ghost" size="sm" onClick={openCamp} title="寻迹、孵化与编队">
            <MenuIcon name="camp"/>巡野营地
          </Button>}
          {/* 任务16 · 旅人切磋入口：独立按钮挂载 TrainerPanel（训练师列表 + 即时战斗 + 奖励落盘）。 */}
          <Button variant="ghost" size="sm" aria-label="旅人切磋" title="挑战各地旅人与试炼庭主"
            onClick={openTrainerPanel}>
            <MenuIcon name="trainer"/>旅人切磋
          </Button>
          <Button variant="ghost" size="sm"
            aria-label={`伙伴 (${roster.length})`} className="field-crew" onClick={() => setRosterOpen(true)}><MenuIcon name="call"/>伙伴<span className="field-total"> ({roster.length})</span></Button>
          <Button variant="ghost" size="sm" aria-label={`伙伴中心 (野外精灵 ${rosterPetCount})`} title="查看伙伴、研习技能与参加竞技"
            onClick={openPartnerCenter}>
            <MenuIcon name="companion"/>伙伴中心<span className="field-total"> ({rosterPetCount})</span>
          </Button>
          {captureOptions.length > 0 && !capturePet && (
            <Button variant="ghost" size="sm" className="field-capture" onClick={() => {
              if (worldRef.current?.lockedEnemyId) {
                toast('先脱离战斗，再缔结灵契。', 'warning');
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
            setShowTiming(!showTiming);
            travelToggle.current?.close();
          }}><MenuIcon name="timing"/>{showTiming?'关闭帧率':'帧率'}</Button>
          {handHeld && <FullscreenAction pause={pauseForReplay} />}
          <Button variant="ghost" size="sm" onClick={() => {
            openPreferences.current = true;
            setLedger(true);
            setLogOpen(true);
          }}><MenuIcon name="settings"/>游戏设置</Button>
          {weatherStrip && <div id="world-weather-actions">{weatherStrip}</div>}
        </div>
      </header>

      {/* The route card also explains temporary pauses at a sealed passage. */}
      {!sanctuaryHud && machine.phase !== 'cockpit' && !showCampaignEnding && !logOpen && !captureVisible && !wildEncounter && (
        <aside className="world__quest-box" aria-label="灯灵与遗迹航路">
          <FoldButton className="world__quest-head" controls="learning-path" label="遗迹航路">
            <span>{adventureFlow.currentAct.name}</span>
            <b className="world__spark-tag" title={adventureFlow.companion.summary}>
              灯灵 · {adventureFlow.companion.title}
            </b>
          </FoldButton>
          <div id="learning-path">
          <div className="world__flow-chain" aria-label="探索顺序">
            {adventureFlow.prevStation && (
              <>
                <button
                  type="button"
                  className="world__flow-node is-done"
                  onClick={() => approachIsland(adventureFlow.prevStation!)}
                  title={`重温 ${stationNumber(adventureFlow.prevStation)} ${adventureFlow.prevStation.stationName}`}
                >
                  {stationNumber(adventureFlow.prevStation)} ✓
                </button>
                <span className="world__flow-arrow" aria-hidden="true">→</span>
              </>
            )}
            {adventureFlow.nextStation ? (
              <button
                type="button"
                className="world__flow-node is-next"
                onClick={() => approachIsland(adventureFlow.nextStation!)}
                title={`前往下一站 ${stationNumber(adventureFlow.nextStation)} ${adventureFlow.nextStation.stationName}`}
              >
                {stationNumber(adventureFlow.nextStation)} 推荐
              </button>
            ) : (
              <span className="world__flow-node is-done">{game.completedCount}/{WORLD_ISLANDS.length} 已点亮</span>
            )}
            {adventureFlow.afterNextStation && (
              <>
                <span className="world__flow-arrow" aria-hidden="true">→</span>
                <button
                  type="button"
                  className="world__flow-node"
                  onClick={() => approachIsland(adventureFlow.afterNextStation!)}
                  title={`预览后续 ${stationNumber(adventureFlow.afterNextStation)} ${adventureFlow.afterNextStation.stationName}`}
                >
                  {stationNumber(adventureFlow.afterNextStation)}
                </button>
              </>
            )}
          </div>

          <p className="world__flow-reason">{adventureFlow.bridgeReason}</p>

          <div className="world__quest-actions">
            {adventureFlow.nextStation && (
              <button
                type="button"
                className="world__quest-btn"
                onClick={() => approachIsland(adventureFlow.nextStation!)}
              >
                ⚡ 顺流前往 {stationNumber(adventureFlow.nextStation)} {adventureFlow.nextStation.stationName} →
              </button>
            )}
          </div>
          </div>
        </aside>
      )}

      {activeHall && nearbyInteraction?.kind==='hall' && activeHall===nearbyInteraction.target &&
        !logOpen && !forgeOpen && !photoMode && !crossing && !engagedEnemy && !duel && !trainingId &&
        !activeNpc && !captureVisible && !wildEncounter && !selectedIsland && (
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
      {showNearbyPrompt && nearbyInteraction && prompt && (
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
            <div id="travel-feedback" ref={useToasts.getState().setOutlet} />
            <TravelSheetSwitch journal={ledger === true} onChange={setLedger} onCities={()=>openCity()} />
            <button type="button" className="rpg-close" aria-label="关闭旅图" onClick={() => {
              // Release focus while its layout is still valid. Removing a
              // focused map in the middle of a HUD remount otherwise forces
              // an extra style pass. The effect restores the original opener.
              const active = document.activeElement;
              if (active instanceof HTMLElement && mapPanel.current?.contains(active)) active.blur();
              setLogOpen(false);
            }}>
              <Icon name="close" size={17} />
            </button>
          </div>

          <TravelChart sites={chartSites()} warpAt={playtest ? warpAtPoint : undefined} current={sector.id} stamps={stamps} yaw={worldRef.current?.cruise.playerYaw}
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
              const open = place.gateIndex === 0 ? adventureFlow.gate1Unlocked : adventureFlow.gate2Unlocked;
              const sancOk = place.gateIndex === 0 ? adventureFlow.gate1SanctuaryCleared : adventureFlow.gate2SanctuaryCleared;
              const source = WORLD_SECTORS.find((region) => region.id === gate.from)?.name;
              const sancNeed = place.gateIndex === 0 ? '萤晶洞窟' : '月镜水廊或飞瀑花庭';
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
                          toast('先脱离战斗，再缔结灵契。', 'warning');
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
                        <small>净化奖励 · 碎片 +{boss.rewardCores}</small>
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
                          <b>{stationNumber(island)}</b> {island.stationName}
                          <small>{island.blurb}</small>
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
            <h3>群岛纪行</h3>
            <ul>{MAIN_QUESTS.map(quest => (
              <li key={quest.id}>
                <span>{quest.title}</span>
                <span className="world__quest-stars">{quest.isDone(game) ? '已完成' : quest.id === currentQuest?.id ? '进行中' : '未完成'}</span>
              </li>
            ))}</ul>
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
                  风印遗迹 · {sector.name}
                </span>
                <strong title={selectedIsland.title}>{selectedIsland.stationName}</strong>
              </div>
              <span className={`world__badge ${isSelectedDone ? 'is-done' : ''}`}>
                {isSelectedDone ? '已点亮 ✓' : '待点亮'}
              </span>
            </div>
            <div className="station-console__body">
              <p className="ruin-story">{selectedIsland.blurb}</p>
              {!isSelectedDone && machine.arrived &&
                <WindSeal key={selectedIsland.id} site={selectedIsland} onOpen={lightRuin} />}
            </div>
            <div className="world__island-actions">
              {isSelectedDone && adventureFlow.nextStation && adventureFlow.nextStation.id !== selectedIsland.id &&
                <Button variant="primary" onClick={() => approachIsland(adventureFlow.nextStation!)}>
                  前往{adventureFlow.nextStation.stationName}
                </Button>}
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
                    <title>{`遗迹 ${stationNumber(def)} ${def.stationName}`}</title>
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
                  <title>{`向导 ${def.name}`}</title>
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

      {/* Adventure encounters */}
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
      <CompanionRoster ref={rosterRef} owned={roster} order={game.battleOrder} onArrange={arrangeParty} activeId={travelingId} cores={game.cores}
        onGestures={openGestures} onEquip={equipFromRoster} onTrain={openTraining} onClose={closeRoster} />
      {partnerCenter && (
        <PartnerCenterModal initialTab={partnerTab} initialShopId={initialShopId} onFindMaterial={findMaterial} onAction={startAction} onCareAction={careForPartner}
          onVisitPet={inviteGuest} onCareCheck={checkCare}
          game={game} onClose={closePartnerCenter} onOpenCamp={openCamp} time={timeOfDay}
          readEvolutionSite={() => {
            const world = worldRef.current;
            if (!world || world.sanctuary || !canMeetOnFoot(world.cruise) || world.cruise.immersion >= .5) return;
            const {x,z} = world.cruise.getPlayerPosition();
            return {x,z,sectorId:world.sectorId,nearDyer:citizenAt(x,z) === CITY_STOPS.loom.npc};
          }} />
      )}
      {cityPage && <TownBook initial={cityPage} game={game} gate1={adventureFlow.gate1Unlocked} gate2={adventureFlow.gate2Unlocked}
        onClose={closeCity} onStart={startDelivery} onService={offerService}
        onVisit={site=>{closeCity();warpToSite({...site,kind:'view'});}}
        onGo={(spot,walk)=>{closeCity();if(walk)trackField(spot);else warpToSite({...spot,kind:'hall'});}}/>}
      {courier && !fieldPanelOpen && !photoMode && !logOpen && <div className="city-run">
        <strong>{CITY_STOPS[courier.job].title}</strong>
        <span aria-live="polite">金环 {courier.next} / {COURSES[courier.job].length}</span>
        <b>{courier.seconds} 秒</b>
        <button type="button" onClick={cancelDelivery}>结束</button>
      </div>}
      {trailNote && !fieldPanelOpen && !logOpen && !photoMode && !discoveryReward && !duel && !courier && (
        <aside className="world__trail-receipt" role="status" aria-live="polite" key={trailNote.key}
          data-kind={trailNote.site.kind} data-motion={!reduceMotion}>
          <svg className="world__trail-compass" aria-hidden="true" viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="15.5" fill="none" stroke="currentColor" strokeOpacity=".65"/>
            <path fill="none" stroke="currentColor" strokeWidth="1.7" d="M20 1v6m0 26v6M1 20h6m26 0h6"/>
            <path fill="currentColor" d="M28 9 22.8 23.2 17 17.8Z"/>
            <path fill="#8ae4d2" d="m12 31 5-13.2 5.8 5.4Z"/>
            <circle cx="20" cy="20" r="1.9" stroke="currentColor" fill="#17374b"/>
          </svg>
          <div>
            <strong className="world__trail-title">{trailNote.site.name}</strong>
            <span className="world__trail-clue">{trailNote.text}</span>
          </div>
        </aside>
      )}
      {discoveryReward && (
        <div className="world__secret-receipt" role="status" aria-live="polite"
          data-motion={!reduceMotion} data-complete={discoveryReward.regionComplete}>
          <span aria-hidden="true">{discoveryReward.flight ? '✧' : discoveryReward.first ? '✦' : '✓'}</span>
          <strong>{discoveryReward.text}</strong>
        </div>
      )}
      {journalOrigin && <SecretJournal origin={journalOrigin} found={game.secrets ?? UNDISCOVERED}
        onClose={() => setJournalOrigin(undefined)} onTrack={site => {
          const stop = SECRET_STOPS.find(item=>item.id===site.id);
          setJournalOrigin(undefined);
          if (stop) trackField(stop);
        }} />}
      {skyLamp && createPortal(<SkyTrailGame site={skyLamp} reducedMotion={reduceMotion}
        onLit={lightSkyLamp} onClose={closeSkyLamp} />, document.body)}
      {discovery && createPortal(<SecretEncounter site={discovery} partner={activeCompanion?.name ?? '同行伙伴'}
        cleared={!!game.secrets?.includes(discovery.id)}
        onPulse={value => {if (ritualRef.current) ritualRef.current.progress=value;}}
        onComplete={() => endRitual(true)} onClose={() => endRitual(false)} />, document.body)}
      {activeTreasure !== undefined && <TreasureJournal site={activeTreasure} progress={game.treasure ?? readTreasure()}
        onAction={submitTreasure} onTrack={site => trackField(treasureStop(site))}
        onClose={() => setActiveTreasure(undefined)} />}
      {campOpen && <FieldCamp time={timeOfDay} weather={weather} initialPage={campPage} game={game} roster={fieldRoster} onMeet={meetTrail} onClose={() => setCampOpen(false)} />}
      {playtest && deskOpen && <PlaytestDesk active={traveller} activePet={travelingId} activeWild={roomPartner ? undefined : following?.id}
        inRoom={!!sanctuaryHud}
        flying={flightMode!=='ground'} riding={riding} onClose={()=>setDeskOpen(false)}
        onTraveller={entry=>{
          chooseTraveller(entry.id);
          setDeskOpen(false);
          toast(entry.name+'已加入旅程','success');
        }}
        onPet={id=>runDeskAction({kind:'companion',id})} onWild={id=>runDeskAction({kind:'wild',id})}
        onAction={runDeskAction}/>}
      {choosingTraveller && <TravellerPicker active={traveller.id} reduceMotion={reduceMotion}
        onClose={() => setChoosingTraveller(false)} onChoose={id => {
          chooseTraveller(id);
          setChoosingTraveller(false);
          toast(activeAppearance(id).name + '已加入旅程', 'success');
        }}/>}
      <Dialog open={dreamOpen} onClose={() => { setDreamOpen(false); setDreamError(''); }}
        title="梦幻" returnFocusRef={containerRef}>
        <form className="dream-warp-form" onSubmit={(e) => { void submitDreamWarp(e); }}>
          <p className="dream-warp-hint">输入密码即可直接传送至绯愿王城。</p>
          <label className="dream-warp-field">
            <span>传送密码</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={12}
              placeholder="请输入密码"
              value={dreamCode}
              onChange={(e) => { setDreamCode(e.target.value); if (dreamError) setDreamError(''); }}
            />
          </label>
          {dreamError && <p className="dream-warp-error" role="alert">{dreamError}</p>}
          <div className="dream-warp-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setDreamOpen(false); setDreamError(''); }}>取消</Button>
            <Button type="submit" size="sm">确认传送</Button>
          </div>
        </form>
      </Dialog>
      </div>

      {!crossing && !duel && !worldBattle && !activeNpc && !trainingId && !activeHall && !wildEncounter && !captureVisible && !forgeOpen && !logOpen && (
        <AdventureControls feedback={companionFeedback} move={touchMove} sprint={touchSprint} interact={interact} dodge={dodge} strike={sendPet}
          jump={!sanctuaryHud && !riding ? jump : undefined} strikeDisabled={trialActive}
          showStrike={Boolean(lockedTarget || (sanctuaryHud && worldRef.current?.sanctuary?.eliteUnit))}
          showInteract={false} />
      )}

      {activeNpc && <GuideVisit key={activeNpc.id} guide={activeNpc} visited={!!game.talkedNpcs[activeNpc.id]}
        onLeave={() => setActiveNpc(null)}
        onAccept={() => { handleGuideVisit(activeNpc); setActiveNpc(null); }} />}
      {gestures && <PartnerGestures name={visit?.guestLabel ?? activeCompanion?.name ?? '同行伙伴'} play={playGesture} close={closeGestures}
        resting={resting} scene={worldRef.current?.sanctuary ? undefined : playScene} />}
      {trainingPet && <SpiritPractice onCareAction={careForPartner} key={trainingPet.id} pet={trainingPet} rank={game.companions[trainingPet.id]}
        cost={trainingCost} cores={game.cores} bond={game.bond?.[trainingPet.id] ?? 0}
        onSuccess={() => { audio.cue('evolve'); worldRef.current?.adventurer.triggerShieldFlash(trainingPet.accent, .9); }}
        onClose={closeTraining} />}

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
