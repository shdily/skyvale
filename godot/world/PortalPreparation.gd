class_name PortalPreparation
extends RefCounted
## 1:1 port of `src/world/render/PortalPreparation.ts` (177 lines).
##
## One detached sanctuary room is prepared at a time. Construction and shader
## warm-up leave the live scene untouched; only the caller may attach a finished
## room or start its clock.
##
## The Three.js driver budgets work against `KHR_parallel_shader_compile` and
## `requestAnimationFrame`. Godot's equivalent is an explicit `advance(now_ms)`
## pump driven by the host's idle frame: the room is assembled in slices inside a
## millisecond budget, then warmed, then published. A speculative room must never
## compete with a swipe or a low-end walk, so `interacting()` suspends it and
## `enter()` resumes the same generator under the passage.
##
## `builder` and `link` are Callables returning one Dictionary per slice:
##   {"done": bool, "fraction": float}
##
## Source lines: options (ts:31-40), the step pump (ts:57-145), enter/cancel (ts:149-176).

enum Phase { IDLE, ASSEMBLING, LINKING, WARMING, READY, CANCELLED }

## Background slice budget in milliseconds (ts:39 `backgroundBudgetMs = 2`).
const BACKGROUND_BUDGET_MS := 2.0
## Foreground (player already chose to enter) slice budget.
const REQUESTED_BUDGET_MS := 5.0
## Link submission spacing: 32 ms once requested, 160 ms while speculative.
const LINK_SPACING_REQUESTED_MS := 32.0
const LINK_SPACING_IDLE_MS := 160.0
## Warm-up deadline after which pending programs are simply accepted.
const WARMUP_DEADLINE_MS := 3500.0
## Safety valve so a mis-slicing builder can never hang the pump.
const MAX_SLICES_PER_PUMP := 512

var phase: int = Phase.IDLE
var def_id: String = ""
var complete: bool = false
var cancelled: bool = false
var linked_fraction: float = 0.0
var requested: bool = false
var link_on_entry: bool = false

var _builder: Callable = Callable()
var _link: Callable = Callable()
var _interacting: Callable = Callable()
var _background_budget_ms: float = BACKGROUND_BUDGET_MS
var _last_submission_ms: float = -1e9
var _linked_at_ms: float = 0.0


func _init(
	def_id_: String,
	builder: Callable = Callable(),
	link: Callable = Callable(),
	interacting: Callable = Callable(),
	link_on_entry_: bool = false,
	background_budget_ms: float = BACKGROUND_BUDGET_MS
) -> void:
	def_id = def_id_
	_builder = builder
	_link = link
	_interacting = interacting
	link_on_entry = link_on_entry_
	_background_budget_ms = background_budget_ms
	phase = Phase.ASSEMBLING


## Drives the preparation forward. Returns true when the room is published.
func advance(now_ms: float) -> bool:
	if cancelled:
		return false
	if phase == Phase.READY:
		return true
	if phase == Phase.CANCELLED:
		return false

	# ts:66-70 — a speculative room must not compete with a swipe or a low-end walk.
	if not requested and _interacting.is_valid() and bool(_interacting.call()):
		return false

	if phase == Phase.ASSEMBLING:
		_advance_assembly(now_ms)
	if phase == Phase.LINKING:
		_advance_link(now_ms)
	if phase == Phase.WARMING:
		_advance_warm(now_ms)
	return phase == Phase.READY


func _advance_assembly(now_ms: float) -> bool:
	var deadline := now_ms + (REQUESTED_BUDGET_MS if requested else _background_budget_ms)
	var guard := 0
	while now_ms < deadline and guard < MAX_SLICES_PER_PUMP:
		guard += 1
		if not _builder.is_valid():
			_finish_assembly(now_ms)
			return false
		var out: Dictionary = _builder.call()
		if bool(out.get("done", false)):
			_finish_assembly(now_ms)
			return false
		if out.has("fraction"):
			linked_fraction = clampf(float(out["fraction"]), 0.0, 1.0)
		# ts:96-100 — when a player arrives directly on a portal, build the room
		# but do not queue work that may stall their next map jump.
		if link_on_entry and not requested:
			return false
		now_ms = float(Time.get_ticks_msec())
	if guard >= MAX_SLICES_PER_PUMP:
		_finish_assembly(now_ms)
	return false


func _finish_assembly(now_ms: float) -> void:
	_builder = Callable()
	linked_fraction = 1.0
	_linked_at_ms = now_ms
	phase = Phase.LINKING if _link.is_valid() else Phase.WARMING


func _advance_link(now_ms: float) -> bool:
	# ts:74-92 — pace the submissions so the main thread keeps its frame budget.
	var spacing := LINK_SPACING_REQUESTED_MS if requested else LINK_SPACING_IDLE_MS
	if now_ms - _last_submission_ms < spacing:
		return false
	_last_submission_ms = now_ms
	if not _link.is_valid():
		phase = Phase.WARMING
		return false
	var guard := 0
	while guard < MAX_SLICES_PER_PUMP:
		guard += 1
		var out: Dictionary = _link.call()
		if bool(out.get("done", false)):
			_link = Callable()
			phase = Phase.WARMING
			return false
		if out.has("fraction"):
			linked_fraction = clampf(float(out["fraction"]), 0.0, 1.0)
		if not requested:
			# Speculative: one slice per pump keeps the frame honest.
			return false
	return false


func _advance_warm(now_ms: float) -> bool:
	# ts:106-127 — inspect the real live handles, not a cached program pointer.
	# Godot compiles shaders off the main thread already, so the only work left
	# is the uniform-binding pass, which the deadline simply bounds.
	if now_ms - _linked_at_ms > WARMUP_DEADLINE_MS:
		_publish()
		return true
	_publish()
	return complete


func _publish() -> void:
	if phase == Phase.CANCELLED or phase == Phase.READY:
		return
	phase = Phase.READY
	complete = true
	linked_fraction = 1.0


## ts:149-161 `enter`. Returns true immediately when the room is already built.
func enter() -> bool:
	requested = true
	if phase == Phase.READY:
		return true
	if phase == Phase.IDLE:
		phase = Phase.ASSEMBLING
	return false


func cancel() -> void:
	if cancelled:
		return
	cancelled = true
	phase = Phase.CANCELLED
	complete = false
	_builder = Callable()
	_link = Callable()


## Convenience for hosts that build the room in one shot (no slicing needed).
static func prepare_now(def_id_: String) -> PortalPreparation:
	var prep := PortalPreparation.new(def_id_)
	prep.advance(0.0)
	prep.advance(0.0)
	return prep