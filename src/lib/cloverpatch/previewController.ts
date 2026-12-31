import { loadSpriteBank, type SpriteBank } from './assets'
import { CROPS, TILE_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from './catalog'
import { HomesteadRenderer, type PackTheme, type RenderState } from './renderer'
import type {
	AnimalEntity,
	Facing,
	NpcEntity,
	PlayerAction,
	PlotState,
	UpgradeId,
	WorldProp,
	ZoneId
} from './types'
import {
	createVillageBorderTrees,
	createVillageNpcEntities,
	NPC_BY_ID,
	VILLAGE_HEIGHT,
	VILLAGE_WIDTH
} from './village'
import {
	createAnimal,
	createBorderTrees,
	GARDEN_BOUNDS,
	getAnimalWanderBounds,
	INITIAL_HARVESTABLE_PROPS,
	tileKey
} from './world'

export interface PreviewOptions {
	zone: ZoneId
	dayProgress: number // 0.15 matin, 0.72 doré, 0.94 crépuscule
	zoom: number
	allUpgrades: boolean
	forcedAction: PlayerAction | null
	forcedFacing: Facing | null
}

const ALL_UPGRADES: UpgradeId[] = ['hen-clover', 'sheep-mochi', 'cow-maple', 'red-barn']

function buildShowcasePlots(): Map<string, PlotState> {
	const map = new Map<string, PlotState>()
	// Affiche les 6 cultures sur les 4 stades de croissance (0, 35%, 70%, 100%)
	const stages = [0.05, 0.38, 0.72, 1.0]
	CROPS.forEach((crop, ci) => {
		const col = GARDEN_BOUNDS.minX + ci
		if (col > GARDEN_BOUNDS.maxX) return
		stages.forEach((ratio, si) => {
			const row = GARDEN_BOUNDS.minY + si
			map.set(tileKey(col, row), {
				x: col,
				y: row,
				cropId: crop.id,
				growth: crop.growSeconds * ratio,
				dewed: (ci + si) % 2 === 0
			})
		})
	})
	return map
}

function buildProps(): WorldProp[] {
	const base = INITIAL_HARVESTABLE_PROPS.map((p) => ({
		...p,
		hp: p.maxHp,
		shakeTimer: 0,
		flashTimer: 0
	}))
	// Ajoute une souche visible pour contrôler props/stump dans la ferme
	base.push({
		id: 'stump-qc',
		kind: 'stump',
		tx: 4,
		ty: 14,
		hp: 1,
		maxHp: 1,
		shakeTimer: 0,
		flashTimer: 0
	})
	return base
}

function buildAnimals(allUpgrades: boolean): AnimalEntity[] {
	const list: AnimalEntity[] = [
		createAnimal('hen-1', 'Pip', 'chicken', 0, 5.2, 22.8, false),
		createAnimal('cow-1', 'Clover', 'cow', 0, 7.0, 23.2, false)
	]
	if (allUpgrades) {
		list.push(
			createAnimal('hen-2', 'Dot', 'chicken', 0, 3.8, 23.6, true),
			createAnimal('sheep-1', 'Mochi', 'sheep', 0, 6.2, 21.8, false),
			createAnimal('cow-2', 'Maple', 'cow', 1, 7.8, 22.0, false)
		)
	}
	return list
}

export class PreviewController {
	private renderer: HomesteadRenderer | null = null
	private rafId = 0
	private lastTs = 0
	private destroyed = false
	private time = 0
	private keys = new Set<string>()
	private dragging = false
	private dragStart = { x: 0, y: 0, camX: 0, camY: 0 }
	private freeCamera = false

	private options: PreviewOptions
	private camX = 9.0 * TILE_SIZE
	private camY = 12.2 * TILE_SIZE
	private player = {
		x: 9.0 * TILE_SIZE,
		y: 12.5 * TILE_SIZE,
		facing: 'down' as Facing,
		flipX: false,
		action: 'idle' as PlayerAction,
		animTime: 0,
		actionDuration: 0.65
	}
	private plots = buildShowcasePlots()
	private borderProps = createBorderTrees()
	private props = buildProps()
	private animals: AnimalEntity[]
	private villageBorderProps = createVillageBorderTrees()
	private villageNpcs: NpcEntity[] = createVillageNpcEntities()

	constructor(
		private canvas: HTMLCanvasElement,
		initial: PreviewOptions
	) {
		this.options = { ...initial }
		this.animals = buildAnimals(initial.allUpgrades)
		this.bindEvents()
		this.lastTs = performance.now()
		this.rafId = requestAnimationFrame(this.tick)
	}

	async loadPack(
		baseUrl: string,
		query: string,
		theme?: Partial<PackTheme>,
		overrides?: Readonly<Record<string, string>>
	): Promise<void> {
		const bank: SpriteBank = await loadSpriteBank(baseUrl, query, overrides)
		if (this.destroyed) return
		this.renderer = new HomesteadRenderer(bank, theme)
	}

	updateOptions(next: Partial<PreviewOptions>): void {
		const prevZone = this.options.zone
		const prevUpgrades = this.options.allUpgrades
		this.options = { ...this.options, ...next }
		if (next.zone && next.zone !== prevZone) {
			this.freeCamera = false
			if (next.zone === 'village') {
				this.player.x = 12.0 * TILE_SIZE
				this.player.y = 17.2 * TILE_SIZE
			} else {
				this.player.x = 9.0 * TILE_SIZE
				this.player.y = 12.5 * TILE_SIZE
			}
			this.camX = this.player.x
			this.camY = this.player.y
		}
		if (next.allUpgrades !== undefined && next.allUpgrades !== prevUpgrades) {
			this.animals = buildAnimals(next.allUpgrades)
		}
		if (next.forcedFacing) {
			this.player.facing = next.forcedFacing
			this.player.flipX = false
		}
	}

	centerOnPlayer(): void {
		this.freeCamera = false
		this.camX = this.player.x
		this.camY = this.player.y
	}

	destroy(): void {
		this.destroyed = true
		cancelAnimationFrame(this.rafId)
		window.removeEventListener('keydown', this.onKeyDown)
		window.removeEventListener('keyup', this.onKeyUp)
		window.removeEventListener('pointerup', this.onPointerUp)
		window.removeEventListener('pointermove', this.onPointerMove)
		this.canvas.removeEventListener('pointerdown', this.onPointerDown)
	}

	private bindEvents(): void {
		window.addEventListener('keydown', this.onKeyDown)
		window.addEventListener('keyup', this.onKeyUp)
		window.addEventListener('pointerup', this.onPointerUp)
		window.addEventListener('pointermove', this.onPointerMove)
		this.canvas.addEventListener('pointerdown', this.onPointerDown)
	}

	private onKeyDown = (e: KeyboardEvent) => {
		const tag = (e.target as HTMLElement | null)?.tagName
		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
		if (
			[
				'ArrowUp',
				'ArrowDown',
				'ArrowLeft',
				'ArrowRight',
				'KeyW',
				'KeyA',
				'KeyS',
				'KeyD',
				'ShiftLeft'
			].includes(e.code)
		) {
			this.keys.add(e.code)
			e.preventDefault()
		}
	}

	private onKeyUp = (e: KeyboardEvent) => {
		this.keys.delete(e.code)
	}

	private onPointerDown = (e: PointerEvent) => {
		this.dragging = true
		this.dragStart = { x: e.clientX, y: e.clientY, camX: this.camX, camY: this.camY }
	}

	private onPointerMove = (e: PointerEvent) => {
		if (!this.dragging) return
		const dx = (e.clientX - this.dragStart.x) / this.options.zoom
		const dy = (e.clientY - this.dragStart.y) / this.options.zoom
		if (Math.hypot(dx, dy) > 2) this.freeCamera = true
		this.camX = this.dragStart.camX - dx
		this.camY = this.dragStart.camY - dy
	}

	private onPointerUp = () => {
		this.dragging = false
	}

	private tick = (now: number) => {
		if (this.destroyed) return
		const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000))
		this.lastTs = now
		this.time += dt
		this.updateEntities(dt)
		this.draw()
		this.rafId = requestAnimationFrame(this.tick)
	}

	private updateEntities(dt: number): void {
		let mx = 0
		let my = 0
		if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1
		if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1
		if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1
		if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1

		const maxW = this.options.zone === 'village' ? VILLAGE_WIDTH : WORLD_WIDTH
		const maxH = this.options.zone === 'village' ? VILLAGE_HEIGHT : WORLD_HEIGHT

		if (mx !== 0 || my !== 0) {
			const len = Math.hypot(mx, my)
			const running = this.keys.has('ShiftLeft')
			const speed = running ? 76 : 48
			this.player.x = Math.max(24, Math.min(maxW - 24, this.player.x + (mx / len) * speed * dt))
			this.player.y = Math.max(72, Math.min(maxH - 28, this.player.y + (my / len) * speed * dt))
			if (Math.abs(mx) > Math.abs(my)) {
				this.player.facing = 'side'
				this.player.flipX = mx < 0
			} else {
				this.player.facing = my < 0 ? 'up' : 'down'
				this.player.flipX = false
			}
			this.player.action = running ? 'run' : 'walk'
			this.player.animTime += dt
			this.freeCamera = false
		} else if (this.options.forcedAction) {
			this.player.action = this.options.forcedAction
			this.player.animTime = (this.player.animTime + dt) % this.player.actionDuration
		} else {
			this.player.action = 'idle'
			this.player.animTime += dt
		}

		if (!this.freeCamera) {
			this.camX += (this.player.x - this.camX) * Math.min(1, dt * 8)
			this.camY += (this.player.y - this.camY) * Math.min(1, dt * 8)
		}

		const bounds = getAnimalWanderBounds(this.options.allUpgrades)
		const behaviors: AnimalEntity['behavior'][] = ['idle', 'walk', 'eat', 'sit']
		for (const a of this.animals) {
			a.animTime += dt
			a.behaviorTimer -= dt
			if (a.behaviorTimer <= 0) {
				const nextIdx = (behaviors.indexOf(a.behavior) + 1) % behaviors.length
				a.behavior = behaviors[nextIdx]
				a.behaviorTimer = 2.0 + Math.random() * 2.4
				if (a.behavior === 'walk') {
					a.targetX = bounds.minX + Math.random() * Math.max(8, bounds.maxX - bounds.minX)
					a.targetY = bounds.minY + Math.random() * Math.max(8, bounds.maxY - bounds.minY)
				}
			}
			if (a.behavior === 'walk') {
				const dx = a.targetX - a.x
				const dy = a.targetY - a.y
				const d = Math.hypot(dx, dy)
				if (d > 1.5) {
					const sp = 18 * dt
					a.x += (dx / d) * Math.min(sp, d)
					a.y += (dy / d) * Math.min(sp, d)
					if (Math.abs(dx) > Math.abs(dy)) {
						a.facing = 'side'
						a.flipX = dx < 0
					} else {
						a.facing = dy < 0 ? 'up' : 'down'
						a.flipX = false
					}
				} else {
					a.behavior = 'idle'
				}
			}
		}

		for (const npc of this.villageNpcs) {
			npc.animTime += dt
			npc.behaviorTimer -= dt
			const def = NPC_BY_ID[npc.id]
			if (npc.behaviorTimer <= 0) {
				npc.behavior = npc.behavior === 'walk' ? 'idle' : 'walk'
				npc.behaviorTimer = 1.8 + Math.random() * 2.2
				if (npc.behavior === 'walk') {
					const homeX = def.spawnTx * TILE_SIZE
					const homeY = def.spawnTy * TILE_SIZE
					npc.targetX = homeX + (Math.random() - 0.5) * 36
					npc.targetY = homeY + (Math.random() - 0.5) * 28
				}
			}
			if (npc.behavior === 'walk') {
				const dx = npc.targetX - npc.x
				const dy = npc.targetY - npc.y
				const d = Math.hypot(dx, dy)
				if (d > 1.5) {
					const sp = 20 * dt
					npc.x += (dx / d) * Math.min(sp, d)
					npc.y += (dy / d) * Math.min(sp, d)
					if (Math.abs(dx) > Math.abs(dy)) {
						npc.facing = 'side'
						npc.flipX = dx < 0
					} else {
						npc.facing = dy < 0 ? 'up' : 'down'
						npc.flipX = false
					}
				} else {
					npc.behavior = 'idle'
				}
			}
		}
	}

	private draw(): void {
		const rect = this.canvas.getBoundingClientRect()
		const viewW = Math.max(1, Math.floor(rect.width))
		const viewH = Math.max(1, Math.floor(rect.height))
		const dpr = Math.min(window.devicePixelRatio || 1, 2)
		if (this.canvas.width !== viewW * dpr || this.canvas.height !== viewH * dpr) {
			this.canvas.width = viewW * dpr
			this.canvas.height = viewH * dpr
		}
		const ctx = this.canvas.getContext('2d')
		if (!ctx || !this.renderer) return

		const state: RenderState = {
			zone: this.options.zone,
			time: this.time,
			dayProgress: this.options.dayProgress,
			camX: this.camX,
			camY: this.camY,
			zoom: this.options.zoom,
			viewW,
			viewH,
			plots: this.plots,
			borderProps: this.borderProps,
			props: this.props,
			animals: this.animals,
			villageBorderProps: this.villageBorderProps,
			villageNpcs: this.villageNpcs,
			npcTalkedToday: new Set(),
			upgrades: this.options.allUpgrades ? ALL_UPGRADES : [],
			player: this.player,
			particles: [],
			labels: [],
			tapMarkers: [],
			highlightTile: null,
			wellUsedToday: false,
			screenFade: 0
		}
		this.renderer.render(ctx, dpr, state)
	}
}
