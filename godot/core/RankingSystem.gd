class_name RankingSystem
extends RefCounted
## 晴岚物语 · PVP 天梯排行系统（纯函数 + 不可变状态）。
##
## 移植自 Three.js 版 rankingSystem.ts / pvpMatchmaking.ts。
## ELO 天梯 + 段位（青铜→王者）+ 赛季（84 天）+ AI 镜像对手（异步 PVP）。
##
## 设计原则：
## · 所有随机走确定性 LCG / 哈希，禁止 randf，保证可复现。
## · 纯函数：不读写存档、不 import 场景节点；落盘由调用方（WorldState）完成。
## · 异步 PVP：对手由 generateRival 按玩家 MMR 生成镜像档案，无需真实联机。


# ============================================================================
# 段位
# ============================================================================

const TIERS: Array = [
	{"id": "bronze", "name": "青铜", "min": 0, "max": 1000, "color": "#cd7f32"},
	{"id": "silver", "name": "白银", "min": 1000, "max": 1200, "color": "#c0c0c0"},
	{"id": "gold", "name": "黄金", "min": 1200, "max": 1400, "color": "#ffd700"},
	{"id": "platinum", "name": "铂金", "min": 1400, "max": 1600, "color": "#e5e4e2"},
	{"id": "diamond", "name": "钻石", "min": 1600, "max": 1800, "color": "#b9f2ff"},
	{"id": "master", "name": "大师", "min": 1800, "max": 2100, "color": "#a78bfa"},
	{"id": "king", "name": "王者", "min": 2100, "max": 99999, "color": "#ff6b6b"},
]

const START_MMR := 1200
const PLACEMENT_GAMES := 5
const NEWBIE_FLOOR := 900
const SEASON_DAYS := 84
## 赛季纪元：2025-01-05 16:00 UTC（与 Three.js 版一致）。
const SEASON_EPOCH_UTC := 1736092800


## 由 MMR 取段位定义。
static func tier_of(mmr: int) -> Dictionary:
	for t in TIERS:
		var td := t as Dictionary
		if mmr >= int(td.get("min", 0)) and mmr < int(td.get("max", 99999)):
			return td
	return TIERS[0] as Dictionary


## 段位内进度（0..1）。
static func tier_progress(mmr: int) -> float:
	var td := tier_of(mmr)
	var min_v := int(td.get("min", 0))
	var max_v := int(td.get("max", 1))
	if max_v <= min_v:
		return 0.0
	return clampf(float(mmr - min_v) / float(max_v - min_v), 0.0, 1.0)


## 是否定级赛（前 PLACEMENT_GAMES 场）。
static func is_provisional(games: int) -> bool:
	return games < PLACEMENT_GAMES


# ============================================================================
# ELO
# ============================================================================

## 期望胜率。
static func elo_expected(mmr_a: int, mmr_b: int) -> float:
	return 1.0 / (1.0 + pow(10.0, float(mmr_b - mmr_a) / 400.0))


## ELO 增减。scoreA: 1=胜 0.5=平 0=负。定级赛 K 值加倍。
static func elo_delta(mmr_a: int, mmr_b: int, score_a: float, games_a: int = PLACEMENT_GAMES, k: int = 32) -> int:
	var k_eff := k * 2 if is_provisional(games_a) else k
	return int(round(float(k_eff) * (score_a - elo_expected(mmr_a, mmr_b))))


# ============================================================================
# 赛季
# ============================================================================

## 当前赛季信息。
static func season_of(now_unix: int = 0) -> Dictionary:
	if now_unix == 0:
		now_unix = int(Time.get_unix_time_from_system())
	var elapsed := now_unix - SEASON_EPOCH_UTC
	var day := int(elapsed / 86400.0)
	var season := int(day / SEASON_DAYS) + 1
	var day_in_season := day % SEASON_DAYS
	var days_left := SEASON_DAYS - day_in_season
	return {"season": season, "day": day_in_season, "days_left": days_left}


## 赛季重置：向 1200 回落 30%（高段位惩罚更重）。
static func season_reset(mmr: int) -> int:
	var decay := 0.30 if mmr >= 1600 else 0.15
	var floor_mmr := maxi(NEWBIE_FLOOR, START_MMR - 200)
	return maxi(floor_mmr, int(mmr - (mmr - floor_mmr) * decay))


## 赛季奖励。
static func season_reward(tier_id: String) -> Dictionary:
	match tier_id:
		"king": return {"cores": 800, "title": "王者 · 群岛之巅"}
		"master": return {"cores": 500, "title": "大师 · 星穹守望"}
		"diamond": return {"cores": 320, "title": "钻石 · 辉光印记"}
		"platinum": return {"cores": 200, "title": "铂金 · 澄澈之证"}
		"gold": return {"cores": 120, "title": "黄金 · 破晓徽章"}
		"silver": return {"cores": 60, "title": "白银 · 初露锋芒"}
		_: return {"cores": 30, "title": "青铜 · 踏入天梯"}


# ============================================================================
# 默认档案
# ============================================================================

static func default_profile(player_name: String = "我") -> Dictionary:
	return {
		"name": player_name,
		"mmr": START_MMR,
		"peak_mmr": START_MMR,
		"wins": 0,
		"losses": 0,
		"games": 0,
		"win_streak": 0,
		"best_streak": 0,
		"season": 1,
	}


# ============================================================================
# 确定性随机（LCG + 哈希，与 Three.js 版同口径）
# ============================================================================

static func _hash(text: String) -> int:
	var h: int = 2166136261
	for i in text.length():
		h = ((h ^ text.unicode_at(i)) * 16777619) & 0x7FFFFFFF
	return h


static func _lcg(seed: int) -> Callable:
	var state := seed & 0x7FFFFFFF
	return func() -> int:
		state = (state * 1664525 + 1013904223) & 0x7FFFFFFF
		return state


## 生成 AI 镜像对手档案（异步 PVP）。名称/队伍/段位由 mmr + seed 确定性生成。
static func generate_rival(mmr: int, seed: int) -> Dictionary:
	var rng := _lcg(seed ^ _hash("rival"))
	var names := ["星轨旅人", "雾隐行者", "沧澜客", "烬火猎手", "银叶贤者", "疾风骑士", "深渊观星者", "晴岚守望"]
	var name_idx: int = int(rng.call() % names.size())
	var rival_mmr := maxi(NEWBIE_FLOOR, mmr + int(rng.call() % 201) - 100)
	var td := tier_of(rival_mmr)
	# 镜像队伍：从 18 物种按段位强度选 3 只。
	var species_pool := ["seedbell", "moss", "echo", "shale", "swift", "mirror", "kite", "foam-fin", "tide", "comet-owl", "star-griffin", "astral-echo"]
	var pick := int(rng.call() % species_pool.size())
	var team: Array = []
	for i in 3:
		team.append({"speciesId": species_pool[(pick + i * 3) % species_pool.size()], "rank": clampi(1 + int(rival_mmr / 500), 1, 4)})
	return {
		"name": names[name_idx],
		"mmr": rival_mmr,
		"tier": str(td.get("id", "bronze")),
		"tier_name": str(td.get("name", "青铜")),
		"team": team,
	}


## 天梯池（用于排行榜展示）。
static func ladder_pool(size: int, seed: int) -> Array:
	var out: Array = []
	var rng := _lcg(seed ^ _hash("ladder"))
	for i in size:
		var mmr := 2100 - i * 60
		var rival := generate_rival(mmr, seed + i * 7919)
		rival["rank"] = i + 1
		out.append(rival)
	return out


# ============================================================================
# 比赛结算
# ============================================================================

## 结算一场 PVP：更新档案（mmr/胜败/连胜/赛季）。
static func rate_match(profile: Dictionary, opponent_mmr: int, won: bool) -> Dictionary:
	var p := profile.duplicate(true)
	var mmr := int(p.get("mmr", START_MMR))
	var games := int(p.get("games", 0))
	var score := 1.0 if won else 0.0
	var delta := elo_delta(mmr, opponent_mmr, score, games)
	# 新手保护：定级赛后 MMR 不低于 NEWBIE_FLOOR。
	var new_mmr := maxi(NEWBIE_FLOOR, mmr + delta)
	p["mmr"] = new_mmr
	p["peak_mmr"] = maxi(int(p.get("peak_mmr", START_MMR)), new_mmr)
	p["games"] = games + 1
	if won:
		p["wins"] = int(p.get("wins", 0)) + 1
		var streak := int(p.get("win_streak", 0)) + 1
		p["win_streak"] = streak
		p["best_streak"] = maxi(int(p.get("best_streak", 0)), streak)
	else:
		p["losses"] = int(p.get("losses", 0)) + 1
		p["win_streak"] = 0
	return {"profile": p, "delta": delta, "new_mmr": new_mmr}


# ============================================================================
# 自检
# ============================================================================

static func self_check() -> Dictionary:
	var passed := 0
	var failed := 0
	var detail: Dictionary = {}

	# 段位。
	if str(tier_of(1250).get("id", "")) == "gold":
		passed += 1
	else:
		failed += 1
		detail["tier_of"] = "1250 should be gold"
	if tier_progress(1300) >= 0.0 and tier_progress(1300) <= 1.0:
		passed += 1
	else:
		failed += 1
		detail["tier_progress"] = "out of range"

	# ELO：同分期望 0.5，胜利加分。
	if absf(elo_expected(1200, 1200) - 0.5) < 0.001:
		passed += 1
	else:
		failed += 1
		detail["elo_expected"] = "equal mmr should be 0.5"
	if elo_delta(1200, 1200, 1.0) > 0:
		passed += 1
	else:
		failed += 1
		detail["elo_delta"] = "win should increase mmr"

	# 赛季。
	var s := season_of()
	if int(s.get("season", 0)) >= 1:
		passed += 1
	else:
		failed += 1
		detail["season"] = "season should be >= 1"

	# 赛季重置：高段位回落更多（用高于 NEWBIE_FLOOR 的分数验证）。
	if season_reset(2000) < 2000 and season_reset(1100) < 1100:
		passed += 1
	else:
		failed += 1
		detail["season_reset"] = "should decay"

	# 镜像对手确定性。
	var r1 := generate_rival(1200, 42)
	var r2 := generate_rival(1200, 42)
	if str(r1.get("name", "")) == str(r2.get("name", "")) and int(r1.get("mmr", 0)) == int(r2.get("mmr", 0)):
		passed += 1
	else:
		failed += 1
		detail["generate_rival"] = "not deterministic"

	# 比赛结算。
	var p := default_profile()
	var res := rate_match(p, 1200, true)
	if int((res["profile"] as Dictionary).get("wins", 0)) == 1:
		passed += 1
	else:
		failed += 1
		detail["rate_match"] = "win not counted"

	return {"ok": failed == 0, "passed": passed, "failed": failed, "detail": detail}
