import {
	Eraser,
	Gamepad2,
	Grid3X3,
	Moon,
	Paintbrush,
	RotateCcw,
	Stamp,
	Sun,
	Sunrise
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SpriteForgeCard, SpriteTerrainRole } from '../../../lib/spriteForge'
import { useSpriteForgeStore } from '../../../store/spriteForgeStore'
import { useTr } from '../../../lib/i18n'

type WorldTool =
	| { kind: 'terrain'; terrain: SpriteTerrainRole }
	| { kind: 'stamp'; cardId: string }
	| { kind: 'erase' }

type WorldAtmosphere = 'day' | 'sunset' | 'night'

const TILE_PX = 16

const TERRAIN_META: ReadonlyArray<{
	id: SpriteTerrainRole
	label: string
	swatch: string
	fallbackFill: string
	fallbackEdge: string
}> = [
	{
		id: 'grass',
		label: 'Grass',
		swatch: '#6ea345',
		fallbackFill: '#6d9b44',
		fallbackEdge: '#588235'
	},
	{
		id: 'path',
		label: 'Path',
		swatch: '#b59a74',
		fallbackFill: '#b89e7a',
		fallbackEdge: '#8a7254'
	},
	{
		id: 'soil',
		label: 'Soil',
		swatch: '#7b5336',
		fallbackFill: '#7a5236',
		fallbackEdge: '#593924'
	},
	{
		id: 'pond',
		label: 'Pond',
		swatch: '#468ba8',
		fallbackFill: '#478aa8',
		fallbackEdge: '#31657e'
	}
]

function loadImgElement(src: string): Promise<HTMLImageElement | null> {
	return new Promise((resolve) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = () => resolve(null)
		img.src = src
	})
}

export function SpriteWorldPreviewView() {
	const tr = useTr()
	const cards = useSpriteForgeStore((s) => s.cards)
	const worldMap = useSpriteForgeStore((s) => s.worldMap)
	const paintWorldTile = useSpriteForgeStore((s) => s.paintWorldTile)
	const placeWorldProp = useSpriteForgeStore((s) => s.placeWorldProp)
	const removeWorldProp = useSpriteForgeStore((s) => s.removeWorldProp)
	const resetWorldMap = useSpriteForgeStore((s) => s.resetWorldMap)

	const [tool, setTool] = useState<WorldTool>({ kind: 'terrain', terrain: 'path' })
	const [atmosphere, setAtmosphere] = useState<WorldAtmosphere>('day')
	const [showGrid, setShowGrid] = useState(false)
	const [zoomMult, setZoomMult] = useState<number>(0)

	const readyCards = useMemo(() => cards.filter((c) => Boolean(c.processedDataUrl)), [cards])

	const heroCandidates = useMemo(
		() =>
			readyCards.filter(
				(c) =>
					c.category === 'character' ||
					c.category === 'creature' ||
					c.kind === 'turnaround' ||
					c.kind === 'anim-strip'
			),
		[readyCards]
	)

	const stampCandidates = useMemo(
		() =>
			readyCards.filter(
				(c) =>
					c.category !== 'tile' &&
					c.kind !== 'autotile-terrain' &&
					c.kind !== 'grass-patch-64' &&
					c.kind !== 'turnaround' &&
					c.kind !== 'anim-strip'
			),
		[readyCards]
	)

	const [selectedHeroId, setSelectedHeroId] = useState<string>('')
	const activeHeroCard = useMemo(() => {
		if (selectedHeroId) {
			const exact = heroCandidates.find((c) => c.id === selectedHeroId)
			if (exact) return exact
		}
		return (
			heroCandidates.find((c) => c.kind === 'turnaround') ??
			heroCandidates.find((c) => c.kind === 'anim-strip') ??
			heroCandidates[0] ??
			null
		)
	}, [heroCandidates, selectedHeroId])

	// Resolve terrain assets (prefer 64x64 grass patch & 48x48 autotile-terrain blocks)
	const terrainCards = useMemo(() => {
		const grass =
			readyCards.find((c) => c.kind === 'grass-patch-64') ??
			readyCards.find((c) => c.terrainRole === 'grass') ??
			readyCards.find((c) => c.category === 'tile' && /grass|meadow|turf/i.test(c.name)) ??
			readyCards.find((c) => c.category === 'tile' && c.pinnedAnchor) ??
			null

		const findRole = (role: 'path' | 'soil' | 'pond', nameRe: RegExp): SpriteForgeCard | null =>
			readyCards.find((c) => c.kind === 'autotile-terrain' && c.terrainRole === role) ??
			readyCards.find((c) => c.terrainRole === role) ??
			readyCards.find((c) => c.category === 'tile' && nameRe.test(c.name)) ??
			null

		return {
			grass,
			path: findRole('path', /path|cobble|stone|road/i),
			soil: findRole('soil', /soil|dirt|farm|till/i),
			pond: findRole('pond', /pond|water|river|lake/i)
		}
	}, [readyCards])

	// Image cache keyed by data URL so painting & hero walking stay 60 FPS
	const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const [cacheTick, setCacheTick] = useState(0)

	useEffect(() => {
		const urls = new Set<string>()
		for (const c of readyCards) {
			if (c.processedDataUrl) urls.add(c.processedDataUrl)
			if (c.autotileInnerDataUrl) urls.add(c.autotileInnerDataUrl)
			if (c.autotileStripDataUrl) urls.add(c.autotileStripDataUrl)
		}
		let alive = true
		const missing: string[] = []
		for (const u of urls) {
			if (!imgCacheRef.current.has(u)) missing.push(u)
		}
		if (missing.length === 0) return
		void Promise.all(
			missing.map(async (u) => {
				const img = await loadImgElement(u)
				if (img) imgCacheRef.current.set(u, img)
			})
		).then(() => {
			if (alive) setCacheTick((t) => t + 1)
		})
		return () => {
			alive = false
		}
	}, [readyCards])

	const stageWrapRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const [stageBox, setStageBox] = useState({ w: 680, h: 480 })

	useEffect(() => {
		const el = stageWrapRef.current
		if (!el) return
		const ro = new ResizeObserver((entries) => {
			const rect = entries[0]?.contentRect
			if (rect && rect.width > 40 && rect.height > 40) {
				setStageBox({ w: Math.floor(rect.width), h: Math.floor(rect.height) })
			}
		})
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

	// Mutable refs for 60 FPS game loop (zero React re-renders per frame!)
	const heroRef = useRef({
		x: 9.5 * TILE_PX,
		y: 7.5 * TILE_PX,
		facing: 'down' as 'down' | 'up' | 'left' | 'right',
		moving: false,
		walkTime: 0
	})
	const keysRef = useRef<Set<string>>(new Set())
	const hoverTileRef = useRef<{ tx: number; ty: number } | null>(null)
	const draggingRef = useRef(false)

	const worldMapRef = useRef(worldMap)
	worldMapRef.current = worldMap
	const cardsByIdRef = useRef<Map<string, SpriteForgeCard>>(new Map())
	cardsByIdRef.current = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])
	const terrainCardsRef = useRef(terrainCards)
	terrainCardsRef.current = terrainCards
	const activeHeroRef = useRef(activeHeroCard)
	activeHeroRef.current = activeHeroCard
	const atmosphereRef = useRef(atmosphere)
	atmosphereRef.current = atmosphere
	const showGridRef = useRef(showGrid)
	showGridRef.current = showGrid

	const worldPxW = worldMap.cols * TILE_PX
	const worldPxH = worldMap.rows * TILE_PX
	const displayScale = useMemo(() => {
		if (zoomMult > 0) return zoomMult
		const availW = Math.max(160, stageBox.w - 36)
		const availH = Math.max(160, stageBox.h - 36)
		return Math.max(1, Math.min(6, Math.floor(Math.min(availW / worldPxW, availH / worldPxH))))
	}, [zoomMult, stageBox, worldPxW, worldPxH])

	// Keyboard WASD / Arrow navigation (ignored when typing inside inputs)
	useEffect(() => {
		const isNavKey = (k: string) =>
			k === 'w' ||
			k === 'a' ||
			k === 's' ||
			k === 'd' ||
			k === 'arrowup' ||
			k === 'arrowdown' ||
			k === 'arrowleft' ||
			k === 'arrowright'

		const onKeyDown = (e: KeyboardEvent) => {
			const tag = (e.target as HTMLElement | null)?.tagName
			if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
			const k = e.key.toLowerCase()
			if (isNavKey(k)) {
				e.preventDefault()
				keysRef.current.add(k)
			}
		}
		const onKeyUp = (e: KeyboardEvent) => {
			keysRef.current.delete(e.key.toLowerCase())
		}
		const onBlur = () => keysRef.current.clear()

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('keyup', onKeyUp)
		window.addEventListener('blur', onBlur)
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('keyup', onKeyUp)
			window.removeEventListener('blur', onBlur)
		}
	}, [])

	// 60 FPS Imperative World Render Loop
	useEffect(() => {
		let raf = 0
		let lastTs = performance.now()

		const drawTerrainOverlayTile = (
			ctx: CanvasRenderingContext2D,
			role: 'path' | 'soil' | 'pond',
			tx: number,
			ty: number,
			cols: number,
			rows: number,
			tiles: SpriteTerrainRole[],
			card: SpriteForgeCard | null
		) => {
			const same = (x: number, y: number) =>
				x >= 0 && y >= 0 && x < cols && y < rows && tiles[y * cols + x] === role

			const n = same(tx, ty - 1)
			const s = same(tx, ty + 1)
			const w = same(tx - 1, ty)
			const e = same(tx + 1, ty)
			const nw = same(tx - 1, ty - 1)
			const ne = same(tx + 1, ty - 1)
			const sw = same(tx - 1, ty + 1)
			const se = same(tx + 1, ty + 1)

			const dx = tx * TILE_PX
			const dy = ty * TILE_PX

			const outerImg = card?.processedDataUrl
				? imgCacheRef.current.get(card.processedDataUrl)
				: undefined
			const innerImg = card?.autotileInnerDataUrl
				? imgCacheRef.current.get(card.autotileInnerDataUrl)
				: undefined
			const stripImg = card?.autotileStripDataUrl
				? imgCacheRef.current.get(card.autotileStripDataUrl)
				: undefined

			if (card?.kind === 'autotile-terrain' && outerImg && outerImg.width >= 48) {
				// 1-tile-wide vertical strip uses the synthesized 16x48 strip block
				if (!w && !e && (n || s) && stripImg && stripImg.height >= 48) {
					const sy = !n ? 0 : !s ? 32 : 16
					ctx.drawImage(stripImg, 0, sy, 16, 16, dx, dy, 16, 16)
					return
				}
				const col = w && e ? 1 : !w && e ? 0 : w && !e ? 2 : 1
				const row = n && s ? 1 : !n && s ? 0 : n && !s ? 2 : 1
				ctx.drawImage(outerImg, col * 16, row * 16, 16, 16, dx, dy, 16, 16)

				// Composite concave inner corner quadrants from the centered 32x32 inner block
				// (notch is centered at 15.5,15.5: !NW -> 16,16; !NE -> 8,16; !SW -> 16,8; !SE -> 8,8)
				if (innerImg && innerImg.width >= 32) {
					const drawGrassQuad = (qx: number, qy: number) => {
						const grassImg = terrainCardsRef.current.grass?.processedDataUrl
							? imgCacheRef.current.get(terrainCardsRef.current.grass.processedDataUrl)
							: undefined
						if (grassImg) {
							if (grassImg.width >= 64 && grassImg.height >= 64) {
								ctx.drawImage(
									grassImg,
									(tx % 4) * 16 + qx,
									(ty % 4) * 16 + qy,
									8,
									8,
									dx + qx,
									dy + qy,
									8,
									8
								)
							} else {
								const sx = Math.floor((qx / 16) * grassImg.width)
								const sy = Math.floor((qy / 16) * grassImg.height)
								ctx.drawImage(
									grassImg,
									sx,
									sy,
									Math.max(1, Math.floor(grassImg.width / 2)),
									Math.max(1, Math.floor(grassImg.height / 2)),
									dx + qx,
									dy + qy,
									8,
									8
								)
							}
						} else {
							ctx.fillStyle = ((tx + ty) & 1) === 0 ? '#6e9b45' : '#6a9642'
							ctx.fillRect(dx + qx, dy + qy, 8, 8)
						}
					}
					if (n && w && !nw) {
						drawGrassQuad(0, 0)
						ctx.drawImage(innerImg, 16, 16, 8, 8, dx, dy, 8, 8)
					}
					if (n && e && !ne) {
						drawGrassQuad(8, 0)
						ctx.drawImage(innerImg, 8, 16, 8, 8, dx + 8, dy, 8, 8)
					}
					if (s && w && !sw) {
						drawGrassQuad(0, 8)
						ctx.drawImage(innerImg, 16, 8, 8, 8, dx, dy + 8, 8, 8)
					}
					if (s && e && !se) {
						drawGrassQuad(8, 8)
						ctx.drawImage(innerImg, 8, 8, 8, 8, dx + 8, dy + 8, 8, 8)
					}
				}
				return
			}

			// Fallback: regular 16x16 tile sprite or cohesive flat terrain swatch
			if (outerImg) {
				ctx.drawImage(outerImg, 0, 0, outerImg.width, outerImg.height, dx, dy, 16, 16)
			} else {
				const meta = TERRAIN_META.find((m) => m.id === role)!
				ctx.fillStyle = meta.fallbackFill
				ctx.fillRect(dx, dy, 16, 16)
			}

			// Subtle 1px edge framing when using a flat/16x16 fallback
			const meta = TERRAIN_META.find((m) => m.id === role)!
			ctx.fillStyle = meta.fallbackEdge
			if (!n) ctx.fillRect(dx, dy, 16, 1)
			if (!s) ctx.fillRect(dx, dy + 15, 16, 1)
			if (!w) ctx.fillRect(dx, dy, 1, 16)
			if (!e) ctx.fillRect(dx + 15, dy, 1, 16)
		}

		const renderFrame = (ts: number) => {
			const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000))
			lastTs = ts

			const map = worldMapRef.current
			const hero = heroRef.current
			const keys = keysRef.current

			let vx = 0
			let vy = 0
			if (keys.has('w') || keys.has('arrowup')) vy -= 1
			if (keys.has('s') || keys.has('arrowdown')) vy += 1
			if (keys.has('a') || keys.has('arrowleft')) vx -= 1
			if (keys.has('d') || keys.has('arrowright')) vx += 1

			if (vx !== 0 || vy !== 0) {
				const len = Math.hypot(vx, vy)
				const speed = 48
				hero.x = Math.max(8, Math.min(map.cols * TILE_PX - 8, hero.x + (vx / len) * speed * dt))
				hero.y = Math.max(12, Math.min(map.rows * TILE_PX - 4, hero.y + (vy / len) * speed * dt))
				hero.moving = true
				hero.walkTime += dt
				if (Math.abs(vx) > Math.abs(vy)) {
					hero.facing = vx < 0 ? 'left' : 'right'
				} else {
					hero.facing = vy < 0 ? 'up' : 'down'
				}
			} else {
				hero.moving = false
				hero.walkTime += dt * 0.65
			}

			const canvas = canvasRef.current
			if (canvas) {
				const ctx = canvas.getContext('2d')
				if (ctx) {
					ctx.imageSmoothingEnabled = false
					const tCards = terrainCardsRef.current
					const grassImg = tCards.grass?.processedDataUrl
						? imgCacheRef.current.get(tCards.grass.processedDataUrl)
						: undefined

					// 1. Base Grass Layer (4x4 patch indexed by tx%4, ty%4 when 64x64)
					for (let ty = 0; ty < map.rows; ty++) {
						for (let tx = 0; tx < map.cols; tx++) {
							const dx = tx * TILE_PX
							const dy = ty * TILE_PX
							if (grassImg) {
								if (grassImg.width >= 64 && grassImg.height >= 64) {
									const sx = (tx % 4) * 16
									const sy = (ty % 4) * 16
									ctx.drawImage(grassImg, sx, sy, 16, 16, dx, dy, 16, 16)
								} else {
									ctx.drawImage(grassImg, 0, 0, grassImg.width, grassImg.height, dx, dy, 16, 16)
								}
							} else {
								ctx.fillStyle = ((tx + ty) & 1) === 0 ? '#6e9b45' : '#6a9642'
								ctx.fillRect(dx, dy, 16, 16)
							}
						}
					}

					// 2. Autotile Overlay Terrains (Path, Soil, Pond)
					for (let ty = 0; ty < map.rows; ty++) {
						for (let tx = 0; tx < map.cols; tx++) {
							const role = map.tiles[ty * map.cols + tx]
							if (!role || role === 'grass') continue
							drawTerrainOverlayTile(ctx, role, tx, ty, map.cols, map.rows, map.tiles, tCards[role])
						}
					}

					// 3. Y-Sorted Props & Playable Hero
					type Renderable = { footY: number; draw: () => void }
					const queue: Renderable[] = []

					for (const p of map.props) {
						const c = cardsByIdRef.current.get(p.cardId)
						const img = c?.processedDataUrl
							? imgCacheRef.current.get(c.processedDataUrl)
							: undefined
						if (!c || !img) continue
						const cols = Math.max(1, c.params.cols)
						const rows = Math.max(1, c.params.rows)
						const fw = Math.max(1, Math.floor(img.width / cols))
						const fh = Math.max(1, Math.floor(img.height / rows))
						const footX = Math.round((p.tx + 0.5) * TILE_PX)
						const footY = Math.round((p.ty + 1) * TILE_PX)
						// Deterministic sub-cell selection for 4x4 ground decos
						const cellIdx =
							cols > 1 || rows > 1 ? Math.abs(p.tx * 7 + p.ty * 13) % (cols * rows) : 0
						const fc = cellIdx % cols
						const fr = Math.floor(cellIdx / cols)
						queue.push({
							footY,
							draw: () => {
								ctx.drawImage(
									img,
									fc * fw,
									fr * fh,
									fw,
									fh,
									Math.round(footX - fw * 0.5),
									Math.round(footY - fh),
									fw,
									fh
								)
							}
						})
					}

					const heroCard = activeHeroRef.current
					const heroImg = heroCard?.processedDataUrl
						? imgCacheRef.current.get(heroCard.processedDataUrl)
						: undefined

					queue.push({
						footY: Math.round(hero.y),
						draw: () => {
							const hx = Math.round(hero.x)
							const hy = Math.round(hero.y)
							// Subtle ground shadow
							ctx.fillStyle = 'rgba(20, 14, 10, 0.28)'
							ctx.fillRect(hx - 5, hy - 2, 10, 3)

							if (heroCard && heroImg) {
								const cols = Math.max(1, heroCard.params.cols)
								const rows = Math.max(1, heroCard.params.rows)
								const fw = Math.max(1, Math.floor(heroImg.width / cols))
								const fh = Math.max(1, Math.floor(heroImg.height / rows))
								let frameIdx = 0
								let flipX = false

								if (heroCard.kind === 'turnaround' && cols >= 3) {
									if (hero.facing === 'up') frameIdx = 2
									else if (hero.facing === 'left') {
										frameIdx = 1
										flipX = true
									} else if (hero.facing === 'right') {
										frameIdx = 1
									} else {
										frameIdx = 0
									}
								} else if (cols * rows > 1) {
									const total = cols * rows
									const fps = hero.moving ? 8 : 3
									frameIdx = Math.floor(hero.walkTime * fps) % total
									flipX = hero.facing === 'left'
								} else {
									flipX = hero.facing === 'left'
								}

								const bobY =
									hero.moving && cols * rows === 1 ? Math.floor(hero.walkTime * 8) & 1 : 0
								const fc = frameIdx % cols
								const fr = Math.floor(frameIdx / cols)
								const drawX = Math.round(hx - fw * 0.5)
								const drawY = Math.round(hy - fh - bobY)

								if (flipX) {
									ctx.save()
									ctx.translate(drawX + fw, drawY)
									ctx.scale(-1, 1)
									ctx.drawImage(heroImg, fc * fw, fr * fh, fw, fh, 0, 0, fw, fh)
									ctx.restore()
								} else {
									ctx.drawImage(heroImg, fc * fw, fr * fh, fw, fh, drawX, drawY, fw, fh)
								}
							} else {
								// Clean minimalist fallback pawn if no Hero forged yet
								ctx.fillStyle = '#c4681e'
								ctx.fillRect(hx - 4, hy - 14, 8, 12)
								ctx.fillStyle = '#f3d1b0'
								ctx.fillRect(hx - 3, hy - 18, 6, 5)
							}
						}
					})

					queue.sort((a, b) => a.footY - b.footY)
					for (const item of queue) item.draw()

					// 4. Optional Tile Grid & Hover Tile Highlight
					if (showGridRef.current) {
						ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
						for (let x = 1; x < map.cols; x++) {
							ctx.fillRect(x * TILE_PX, 0, 1, map.rows * TILE_PX)
						}
						for (let y = 1; y < map.rows; y++) {
							ctx.fillRect(0, y * TILE_PX, map.cols * TILE_PX, 1)
						}
					}

					const hov = hoverTileRef.current
					if (hov) {
						ctx.strokeStyle = 'rgba(244, 178, 102, 0.85)'
						ctx.lineWidth = 1
						ctx.strokeRect(hov.tx * TILE_PX + 0.5, hov.ty * TILE_PX + 0.5, TILE_PX - 1, TILE_PX - 1)
					}

					// 5. Day / Sunset / Night Atmosphere Grading
					const atm = atmosphereRef.current
					if (atm === 'sunset') {
						ctx.fillStyle = 'rgba(196, 104, 30, 0.18)'
						ctx.fillRect(0, 0, map.cols * TILE_PX, map.rows * TILE_PX)
					} else if (atm === 'night') {
						ctx.fillStyle = 'rgba(16, 26, 48, 0.44)'
						ctx.fillRect(0, 0, map.cols * TILE_PX, map.rows * TILE_PX)
					}
				}
			}

			raf = requestAnimationFrame(renderFrame)
		}

		raf = requestAnimationFrame(renderFrame)
		return () => cancelAnimationFrame(raf)
	}, [cacheTick])

	const resolveTileFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const rect = e.currentTarget.getBoundingClientRect()
		if (rect.width <= 0 || rect.height <= 0) return null
		const nx = (e.clientX - rect.left) / rect.width
		const ny = (e.clientY - rect.top) / rect.height
		const tx = Math.floor(nx * worldMap.cols)
		const ty = Math.floor(ny * worldMap.rows)
		if (tx < 0 || ty < 0 || tx >= worldMap.cols || ty >= worldMap.rows) return null
		return { tx, ty }
	}

	const eraseNearestProp = (tx: number, ty: number) => {
		const hit = worldMap.props.find((p) => p.tx === tx && p.ty === ty)
		if (hit) {
			removeWorldProp(hit.id)
			return
		}
		// Secondary 1-tile tolerance for taller buildings/trees
		const near = worldMap.props.find((p) => Math.abs(p.tx - tx) <= 1 && Math.abs(p.ty - ty) <= 1)
		if (near) removeWorldProp(near.id)
	}

	const applyActiveTool = (tx: number, ty: number, rightClick: boolean) => {
		if (rightClick || tool.kind === 'erase') {
			eraseNearestProp(tx, ty)
			return
		}
		if (tool.kind === 'terrain') {
			paintWorldTile(tx, ty, tool.terrain)
		} else if (tool.kind === 'stamp') {
			placeWorldProp(tx, ty, tool.cardId)
		}
	}

	return (
		<div className="flex flex-1 overflow-hidden">
			{/* Left Compact World Palette & Controls */}
			<aside className="border-border-subtle bg-panel flex w-[236px] shrink-0 flex-col gap-3 overflow-y-auto border-r p-3">
				{/* Terrain Brush */}
				<div>
					<div className="text-ink-faint mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase">
						<Paintbrush className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Paint Terrain')}</span>
					</div>
					<div className="grid grid-cols-2 gap-1.5">
						{TERRAIN_META.map((t) => {
							const active = tool.kind === 'terrain' && tool.terrain === t.id
							const hasArt = Boolean(terrainCards[t.id])
							return (
								<button
									key={t.id}
									type="button"
									aria-pressed={active}
									onClick={() => setTool({ kind: 'terrain', terrain: t.id })}
									title={
										hasArt
											? `Paint ${t.label} using your forged tileset`
											: `Paint ${t.label} (preview swatch until forged)`
									}
									className={`flex h-7 items-center gap-2 rounded-md border px-2 text-[11px] font-medium transition-colors ${
										active
											? 'bg-accent-soft text-accent-ink border-transparent'
											: 'border-border-subtle bg-surface text-ink-muted hover:text-ink'
									}`}
								>
									<span
										className="h-3 w-3 shrink-0 rounded-xs border border-black/30"
										style={{ backgroundColor: t.swatch }}
									/>
									<span className="truncate">{t.label}</span>
								</button>
							)
						})}
					</div>
				</div>

				{/* Stamp Pack Sprites */}
				<div className="border-border-subtle border-t pt-2.5">
					<div className="mb-1.5 flex items-center justify-between">
						<div className="text-ink-faint flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase">
							<Stamp className="h-3 w-3" aria-hidden="true" />
							<span>
								{tr('Stamp Sprites (')}
								{stampCandidates.length})
							</span>
						</div>
						<button
							type="button"
							aria-pressed={tool.kind === 'erase'}
							onClick={() => setTool({ kind: 'erase' })}
							title={tr('Erase stamped props (or right-click map)')}
							className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors ${
								tool.kind === 'erase'
									? 'bg-accent-soft text-accent-ink font-medium'
									: 'text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							<Eraser className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Erase')}</span>
						</button>
					</div>

					{stampCandidates.length === 0 ? (
						<div className="text-ink-faint bg-well rounded-md px-2.5 py-3 text-center text-[10.5px]">
							{tr('Forge props or buildings in Step 2 to stamp them here.')}
						</div>
					) : (
						<div className="grid max-h-[210px] grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
							{stampCandidates.map((c) => {
								const active = tool.kind === 'stamp' && tool.cardId === c.id
								return (
									<button
										key={c.id}
										type="button"
										aria-pressed={active}
										onClick={() => setTool({ kind: 'stamp', cardId: c.id })}
										title={`Stamp ${c.name} (${c.params.targetW}×${c.params.targetH})`}
										className={`flex flex-col items-center gap-1 rounded-md border p-1.5 transition-colors ${
											active
												? 'bg-accent-soft text-accent-ink border-transparent'
												: 'border-border-subtle bg-surface text-ink-muted hover:border-border-strong'
										}`}
									>
										<img
											src={c.processedDataUrl}
											alt={c.name}
											className="h-8 w-8 object-contain"
											style={{ imageRendering: 'pixelated' }}
										/>
										<span className="w-full truncate text-center text-[9.5px]">{c.name}</span>
									</button>
								)
							})}
						</div>
					)}
				</div>

				{/* Playable Hero Selector */}
				<div className="border-border-subtle border-t pt-2.5">
					<div className="text-ink-faint mb-1.5 flex items-center justify-between text-[10px] font-semibold tracking-wider uppercase">
						<span className="flex items-center gap-1.5">
							<Gamepad2 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Playable Hero')}</span>
						</span>
						<span className="bg-well text-ink-muted font-mono-num rounded px-1.5 py-0.5 text-[9.5px] normal-case">
							{tr('WASD / Arrows')}
						</span>
					</div>
					<select
						id="sf-world-hero-select"
						name="sf-world-hero-select"
						value={activeHeroCard?.id ?? ''}
						onChange={(e) => setSelectedHeroId(e.target.value)}
						aria-label={tr('Playable hero sprite')}
						className="bg-surface border-border-subtle text-ink h-7 w-full rounded border px-2 text-[11px]"
					>
						{heroCandidates.length === 0 ? (
							<option value="">{tr('Fallback Pawn')}</option>
						) : (
							heroCandidates.map((c) => (
								<option key={c.id} value={c.id}>
									{c.name}
								</option>
							))
						)}
					</select>
				</div>

				{/* Atmosphere & Map Controls */}
				<div className="border-border-subtle mt-auto flex flex-col gap-2 border-t pt-2.5">
					<div role="group" aria-label={tr('Lighting atmosphere')} className="ds-segmented w-full">
						{(
							[
								{ id: 'day', label: 'Day', Icon: Sun },
								{ id: 'sunset', label: 'Sunset', Icon: Sunrise },
								{ id: 'night', label: 'Night', Icon: Moon }
							] as const
						).map(({ id, label, Icon }) => (
							<button
								key={id}
								type="button"
								aria-pressed={atmosphere === id}
								onClick={() => setAtmosphere(id)}
								className="ds-segmented-btn flex h-6 flex-1 items-center justify-center gap-1 text-[10.5px]"
							>
								<Icon className="h-3 w-3" aria-hidden="true" />
								<span>{label}</span>
							</button>
						))}
					</div>

					<div className="flex items-center gap-1.5">
						<button
							type="button"
							aria-pressed={showGrid}
							onClick={() => setShowGrid((v) => !v)}
							title={tr('Toggle 16px tile grid')}
							className={`ds-btn h-6 flex-1 justify-center text-[10.5px] ${
								showGrid ? 'bg-accent-soft text-accent-ink border-transparent' : 'ds-btn-ghost'
							}`}
						>
							<Grid3X3 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Grid')}</span>
						</button>
						<select
							id="sf-world-zoom"
							name="sf-world-zoom"
							value={zoomMult}
							onChange={(e) => setZoomMult(Number(e.target.value))}
							aria-label={tr('World map zoom')}
							className="bg-surface border-border-subtle text-ink font-mono-num h-6 rounded border px-1.5 text-[10.5px]"
						>
							<option value={0}>{tr('Auto')}</option>
							<option value={2}>2×</option>
							<option value={3}>3×</option>
							<option value={4}>4×</option>
						</select>
						<button
							type="button"
							onClick={() => resetWorldMap()}
							title={tr('Reset starter village layout')}
							className="ds-btn ds-btn-ghost h-6 px-2 text-[10.5px]"
						>
							<RotateCcw className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				</div>
			</aside>

			{/* Center 60 FPS Integer-Scaled Tilemap Canvas */}
			<div
				ref={stageWrapRef}
				className="bg-well relative flex flex-1 items-center justify-center overflow-auto p-4"
			>
				<canvas
					ref={canvasRef}
					width={worldPxW}
					height={worldPxH}
					onContextMenu={(e) => e.preventDefault()}
					onPointerDown={(e) => {
						const hit = resolveTileFromPointer(e)
						if (!hit) return
						draggingRef.current = true
						e.currentTarget.setPointerCapture(e.pointerId)
						applyActiveTool(hit.tx, hit.ty, e.button === 2)
					}}
					onPointerMove={(e) => {
						const hit = resolveTileFromPointer(e)
						hoverTileRef.current = hit
						if (draggingRef.current && hit && tool.kind === 'terrain') {
							paintWorldTile(hit.tx, hit.ty, tool.terrain)
						}
					}}
					onPointerUp={() => {
						draggingRef.current = false
					}}
					onPointerLeave={() => {
						hoverTileRef.current = null
						draggingRef.current = false
					}}
					className="cursor-crosshair rounded-md border border-black/35 shadow-lg select-none"
					style={{
						width: `${worldPxW * displayScale}px`,
						height: `${worldPxH * displayScale}px`,
						imageRendering: 'pixelated'
					}}
				/>
			</div>
		</div>
	)
}
