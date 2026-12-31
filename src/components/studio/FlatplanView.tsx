// Full-Stage Chemin de Fer (Flatplan) Wall & Interactive Blueprint Editor (M1.5)
// ------------------------------------------------------------------------------
// Description: Full-viewport double-page spread wall up to 128 pages with Blueprint / Live /
// Hybrid view modes, signature/cahier (4/8/16) parity & 1-click padding, Zero-Purple section
// pacing bar, spread drag-reordering, 11 curated page/spread wireframe stamps, interactive
// drag-move & drag-resize schematic block editor, live canvas Ghost Overlay controls, and
// standalone SVG/PNG flatplan sheet export.

import {
	ArrowLeft,
	ArrowRight,
	ChevronDown,
	ChevronUp,
	Columns2,
	Download,
	ExternalLink,
	FilePlus2,
	GripVertical,
	Layers,
	Plus,
	Sparkles,
	Trash2
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { getEffectiveArtboards, isLayerInsideArtboard } from '../../lib/artboards'
import {
	buildFlatplanSpreads,
	computeFlatplanMetrics,
	exportFlatplanSheetSvg,
	FLATPLAN_ARCHETYPES,
	FLATPLAN_BLOCK_STYLE,
	FLATPLAN_STATUS_META,
	getEffectiveFlatplanSections,
	getEffectivePrintSettings,
	type FlatplanArchetypeId,
	type FlatplanBlock,
	type FlatplanBlockKind,
	type FlatplanPageStatus,
	type FlatplanSpreadSlot
} from '../../lib/editorial'
import { saveBinaryFile } from '../../lib/platform'
import type { ArtboardSpec, Layer, StudioDocument } from '../../lib/types'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTr } from '../../lib/i18n'

type FlatplanViewMode = 'blueprint' | 'live' | 'hybrid'

const BLOCK_KINDS: ReadonlyArray<{ kind: FlatplanBlockKind; short: string }> = [
	{ kind: 'image', short: 'Image' },
	{ kind: 'heading', short: 'Title' },
	{ kind: 'text', short: 'Text' },
	{ kind: 'pullquote', short: 'Quote' },
	{ kind: 'ad', short: 'Ad' },
	{ kind: 'table', short: 'Table' },
	{ kind: 'graph', short: 'Graph' }
]

const STATUS_ORDER: readonly FlatplanPageStatus[] = ['planned', 'draft', 'review', 'ready']
const SIG_SIZES: ReadonlyArray<4 | 8 | 16> = [4, 8, 16]
const GRID_COLS: ReadonlyArray<3 | 4 | 6 | 8> = [3, 4, 6, 8]

function clamp(v: number, lo: number, hi: number): number {
	return Math.max(lo, Math.min(hi, v))
}

function snap02(v: number): number {
	return Math.round(v * 50) / 50
}

function sanitizeFileSlug(name: string): string {
	const cleaned = name
		.toLowerCase()
		.replace(/[^a-z0-9-_]+/g, '-')
		.replace(/^-+|-+$/g, '')
	return cleaned || 'publication'
}

/** Renders scaled lightweight live artwork previews of layers residing on `page` (zero extra WebGL contexts). */
function LivePageLayerPreview({
	doc,
	page,
	layers
}: {
	doc: StudioDocument
	page: ArtboardSpec
	layers: Layer[]
}) {
	const pageW = Math.max(1, page.width)
	const pageH = Math.max(1, page.height)
	return (
		<div
			className="pointer-events-none absolute inset-0 overflow-hidden"
			style={{
				backgroundColor: doc.backgroundColor === 'transparent' ? '#ffffff' : doc.backgroundColor
			}}
		>
			{layers.map((layer) => {
				const absSx = Math.max(0.01, Math.abs(layer.scaleX || 1))
				const absSy = Math.max(0.01, Math.abs(layer.scaleY || 1))
				const w = layer.width * absSx
				const h = layer.height * absSy
				const leftPct = ((layer.x - page.x) / pageW) * 100
				const topPct = ((layer.y - page.y) / pageH) * 100
				const wPct = (w / pageW) * 100
				const hPct = (h / pageH) * 100
				const rot = layer.rotation ? `rotate(${layer.rotation}deg)` : undefined

				if (layer.srcDataUrl) {
					return (
						<img
							key={layer.id}
							src={layer.srcDataUrl}
							alt=""
							draggable={false}
							style={{
								position: 'absolute',
								left: `${leftPct}%`,
								top: `${topPct}%`,
								width: `${wPct}%`,
								height: `${hPct}%`,
								opacity: layer.opacity,
								transform: rot,
								objectFit: 'fill'
							}}
						/>
					)
				}
				if (layer.kind === 'text' && layer.textStyle) {
					return (
						<div
							key={layer.id}
							style={{
								position: 'absolute',
								left: `${leftPct}%`,
								top: `${topPct}%`,
								width: `${wPct}%`,
								height: `${hPct}%`,
								opacity: layer.opacity,
								transform: rot,
								color: layer.textStyle.color,
								fontWeight: layer.textStyle.fontWeight,
								fontSize: '7px',
								lineHeight: 1.15,
								overflow: 'hidden',
								whiteSpace: 'pre-wrap'
							}}
						>
							{layer.textStyle.text}
						</div>
					)
				}
				return null
			})}
		</div>
	)
}

/** Renders schematic wireframe blocks (supports single-page or unified facing-spread coordinates). */
function BlueprintBlocksLayer({
	blocks,
	opacity = 1,
	interactive = false,
	selectedBlockId = null,
	spreadMode = false,
	onBlockPointerDown,
	onResizePointerDown
}: {
	blocks: Array<FlatplanBlock & { _pageHalf?: 'left' | 'right' }>
	opacity?: number
	interactive?: boolean
	selectedBlockId?: string | null
	spreadMode?: boolean
	onBlockPointerDown?: (e: React.PointerEvent, block: FlatplanBlock) => void
	onResizePointerDown?: (e: React.PointerEvent, block: FlatplanBlock) => void
}) {
	const tr = useTr()
	return (
		<div
			className={`absolute inset-0 ${interactive ? '' : 'pointer-events-none'}`}
			style={{ opacity }}
		>
			{blocks.map((blk, idx) => {
				const sty = FLATPLAN_BLOCK_STYLE[blk.kind]
				const isSel = interactive && selectedBlockId === blk.id
				const isBgKind = blk.kind === 'image' || blk.kind === 'ad'
				const baseZ = isBgKind ? 2 : 8
				const leftPct = spreadMode
					? ((blk._pageHalf === 'right' ? 1 : 0) + blk.x) * 50
					: blk.x * 100
				const widthPct = spreadMode ? blk.w * 50 : blk.w * 100
				return (
					<div
						key={`${blk._pageHalf ?? 's'}-${blk.id}`}
						onPointerDown={interactive ? (e) => onBlockPointerDown?.(e, blk) : undefined}
						style={{
							position: 'absolute',
							left: `${leftPct}%`,
							top: `${blk.y * 100}%`,
							width: `${widthPct}%`,
							height: `${blk.h * 100}%`,
							backgroundColor: sty.fill,
							borderColor: isSel ? '#c4681e' : sty.stroke,
							zIndex: isSel ? 20 : baseZ + (idx % 5)
						}}
						className={`box-border flex items-center justify-center overflow-hidden border transition-shadow select-none ${
							interactive ? 'cursor-move' : ''
						} ${isSel ? 'ring-accent/60 shadow-sm ring-2' : ''}`}
					>
						{(blk.kind === 'image' || blk.kind === 'ad') && (
							<svg
								viewBox="0 0 100 100"
								preserveAspectRatio="none"
								className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
								aria-hidden="true"
							>
								<line x1="0" y1="0" x2="100" y2="100" stroke={sty.stroke} strokeWidth="1.2" />
								<line x1="100" y1="0" x2="0" y2="100" stroke={sty.stroke} strokeWidth="1.2" />
							</svg>
						)}
						{blk.kind === 'text' && (
							<div
								aria-hidden="true"
								className="pointer-events-none absolute inset-1.5 flex flex-col justify-evenly opacity-35"
							>
								<span className="h-[1px] w-full bg-[#3a2d24]" />
								<span className="h-[1px] w-11/12 bg-[#3a2d24]" />
								<span className="h-[1px] w-full bg-[#3a2d24]" />
								<span className="h-[1px] w-4/5 bg-[#3a2d24]" />
							</div>
						)}
						<span className="relative z-10 max-w-full truncate px-1 text-center text-[8px] leading-tight font-semibold text-[#1f1813]">
							{blk.label?.trim() || sty.label}
						</span>
						{interactive && isSel && (
							<div
								role="presentation"
								onPointerDown={(e) => {
									e.stopPropagation()
									onResizePointerDown?.(e, blk)
								}}
								title={tr('Drag to resize block')}
								className="bg-accent absolute right-0 bottom-0 z-20 h-2.5 w-2.5 cursor-nwse-resize rounded-tl-[2px] border border-white"
							/>
						)}
					</div>
				)
			})}
		</div>
	)
}

export function FlatplanView() {
	const tr = useTr()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const setFlatplanViewOpen = useStudioStore((s) => s.setFlatplanViewOpen)
	const setActiveArtboardId = useStudioStore((s) => s.setActiveArtboardId)
	const jumpToSpreadOnCanvas = useStudioStore((s) => s.jumpToSpreadOnCanvas)
	const toggleFlatplanOverlay = useStudioStore((s) => s.toggleFlatplanOverlay)
	const setFlatplanOverlayOpacity = useStudioStore((s) => s.setFlatplanOverlayOpacity)
	const updatePrintSettings = useStudioStore((s) => s.updatePrintSettings)
	const insertEditorialPage = useStudioStore((s) => s.insertEditorialPage)
	const deleteEditorialPage = useStudioStore((s) => s.deleteEditorialPage)
	const reorderEditorialPage = useStudioStore((s) => s.reorderEditorialPage)
	const assignMasterPage = useStudioStore((s) => s.assignMasterPage)
	const updatePageFlatplan = useStudioStore((s) => s.updatePageFlatplan)
	const applyFlatplanArchetype = useStudioStore((s) => s.applyFlatplanArchetype)
	const addFlatplanBlock = useStudioStore((s) => s.addFlatplanBlock)
	const updateFlatplanBlock = useStudioStore((s) => s.updateFlatplanBlock)
	const deleteFlatplanBlock = useStudioStore((s) => s.deleteFlatplanBlock)
	const reorderFlatplanSpread = useStudioStore((s) => s.reorderFlatplanSpread)
	const padDocumentToSignature = useStudioStore((s) => s.padDocumentToSignature)
	const materializeFlatplanToLiveFrames = useStudioStore((s) => s.materializeFlatplanToLiveFrames)
	const showToast = useStudioStore((s) => s.showToast)

	const [viewMode, setViewMode] = useState<FlatplanViewMode>('hybrid')
	const [cols, setCols] = useState<3 | 4 | 6 | 8>(4)
	const [sectionFilter, setSectionFilter] = useState<string | null>(null)
	const [statusFilter, setStatusFilter] = useState<FlatplanPageStatus | 'all'>('all')
	const [editorOpen, setEditorOpen] = useState(true)
	const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null)
	const [dragSpreadIdx, setDragSpreadIdx] = useState<number | null>(null)
	const [dropSpreadIdx, setDropSpreadIdx] = useState<number | null>(null)

	const miniPageRef = useRef<HTMLDivElement>(null)

	const pages = useMemo(() => getEffectiveArtboards(activeDoc), [activeDoc])
	const ps = useMemo(() => getEffectivePrintSettings(activeDoc), [activeDoc])
	const spreads = useMemo(() => buildFlatplanSpreads(activeDoc), [activeDoc])
	const metrics = useMemo(() => computeFlatplanMetrics(activeDoc), [activeDoc])
	const sections = useMemo(() => getEffectiveFlatplanSections(activeDoc), [activeDoc])
	const sectionMap = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections])
	const masters = activeDoc.masterPages ?? []
	const masterMap = useMemo(() => new Map(masters.map((m) => [m.id, m])), [masters])

	// Pre-group visible document layers per page once for buttery 60 FPS Live/Hybrid thumbnails
	const layersByPageId = useMemo(() => {
		const map = new Map<string, Layer[]>()
		if (viewMode === 'blueprint') return map
		for (const p of pages) map.set(p.id, [])
		for (const l of activeDoc.layers) {
			if (!l.visible) continue
			for (const p of pages) {
				if (isLayerInsideArtboard(l, p)) {
					map.get(p.id)!.push(l)
					break
				}
			}
		}
		return map
	}, [activeDoc.layers, pages, viewMode])

	const activePageId = activeDoc.activeArtboardId ?? pages[0]?.id ?? null
	const selectedPageIndex = pages.findIndex((p) => p.id === activePageId)
	const selectedPage = selectedPageIndex >= 0 ? pages[selectedPageIndex]! : (pages[0] ?? null)

	// Find the spread containing selectedPage so spread-wide archetypes know the left & right pair
	const selectedSpread = useMemo(
		() =>
			spreads.find(
				(sp) => sp.left?.page.id === selectedPage?.id || sp.right?.page.id === selectedPage?.id
			) ?? null,
		[spreads, selectedPage?.id]
	)
	const canApplySpreadArchetype = Boolean(selectedSpread?.left && selectedSpread?.right)

	const filteredSpreads = useMemo(() => {
		if (!sectionFilter && statusFilter === 'all') return spreads
		const matchesPage = (p: ArtboardSpec | undefined) => {
			if (!p) return false
			const secOk =
				!sectionFilter ||
				(sectionFilter === '__unassigned__'
					? !p.flatplan?.sectionId
					: p.flatplan?.sectionId === sectionFilter)
			const stOk = statusFilter === 'all' || (p.flatplan?.status ?? 'planned') === statusFilter
			return secOk && stOk
		}
		return spreads.filter((sp) => matchesPage(sp.left?.page) || matchesPage(sp.right?.page))
	}, [spreads, sectionFilter, statusFilter])

	const refPage = pages[0]
	const pageAspect = refPage ? clamp(refPage.width / Math.max(1, refPage.height), 0.55, 1.45) : 0.72

	const overlayOn = Boolean(ps.showFlatplanOverlay)
	const overlayOpacityPct = Math.round((ps.flatplanOverlayOpacity ?? 0.28) * 100)

	const selectedBlocks = selectedPage?.flatplan?.blocks ?? []
	const selectedBlock = selectedBlockId
		? (selectedBlocks.find((b) => b.id === selectedBlockId) ?? null)
		: null

	const handleExportSvg = async () => {
		const svg = exportFlatplanSheetSvg(activeDoc, { spreadsPerRow: cols })
		const bytes = new TextEncoder().encode(svg)
		const ok = await saveBinaryFile({
			filename: `${sanitizeFileSlug(activeDoc.name)}-chemin-de-fer.svg`,
			bytes,
			description: 'Flatplan SVG Sheet',
			mime: 'image/svg+xml',
			extensions: ['.svg']
		})
		if (ok) showToast('Exported Chemin de Fer SVG sheet', 'success')
	}

	const handleExportPng = async () => {
		try {
			const svg = exportFlatplanSheetSvg(activeDoc, { spreadsPerRow: cols })
			const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
			const url = URL.createObjectURL(svgBlob)
			const img = await new Promise<HTMLImageElement>((resolve, reject) => {
				const el = new Image()
				el.onload = () => resolve(el)
				el.onerror = () => reject(new Error('SVG rasterization failed'))
				el.src = url
			})
			const scale = 2
			const canvas = document.createElement('canvas')
			canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
			canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
			const ctx = canvas.getContext('2d')
			if (!ctx) {
				URL.revokeObjectURL(url)
				return
			}
			ctx.scale(scale, scale)
			ctx.drawImage(img, 0, 0)
			URL.revokeObjectURL(url)
			const pngBlob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob((b) => resolve(b), 'image/png')
			)
			if (!pngBlob) return
			const bytes = new Uint8Array(await pngBlob.arrayBuffer())
			const ok = await saveBinaryFile({
				filename: `${sanitizeFileSlug(activeDoc.name)}-chemin-de-fer.png`,
				bytes,
				description: 'Flatplan PNG Sheet',
				mime: 'image/png',
				extensions: ['.png']
			})
			if (ok) showToast('Exported Chemin de Fer PNG sheet', 'success')
		} catch (err) {
			showToast(err instanceof Error ? err.message : 'Failed to export Flatplan PNG', 'error')
		}
	}

	const handleAddBlock = (kind: FlatplanBlockKind) => {
		if (!selectedPage) return
		const count = selectedBlocks.length
		const offset = (count % 5) * 0.04
		const defaults: Record<FlatplanBlockKind, { w: number; h: number }> = {
			image: { w: 0.46, h: 0.34 },
			heading: { w: 0.84, h: 0.11 },
			text: { w: 0.42, h: 0.38 },
			pullquote: { w: 0.42, h: 0.18 },
			ad: { w: 0.88, h: 0.88 },
			table: { w: 0.84, h: 0.34 },
			graph: { w: 0.72, h: 0.32 }
		}
		const sz = defaults[kind]
		const id = addFlatplanBlock(selectedPage.id, {
			kind,
			x: clamp(0.08 + offset, 0, 1 - sz.w),
			y: clamp(0.1 + offset, 0, 1 - sz.h),
			w: sz.w,
			h: sz.h,
			label: FLATPLAN_BLOCK_STYLE[kind].label
		})
		setSelectedBlockId(id)
	}

	const startBlockDrag = (e: React.PointerEvent, block: FlatplanBlock, mode: 'move' | 'resize') => {
		if (!selectedPage || !miniPageRef.current) return
		e.preventDefault()
		setSelectedBlockId(block.id)
		const rect = miniPageRef.current.getBoundingClientRect()
		const startX = e.clientX
		const startY = e.clientY
		const orig = { x: block.x, y: block.y, w: block.w, h: block.h }
		const allowSpineSpan = Boolean(
			ps.facingPages && selectedPage.pageSide === 'left' && selectedSpread?.right
		)
		const maxRight = allowSpineSpan ? 2.0 : 1.0

		const onMove = (ev: PointerEvent) => {
			const dx = (ev.clientX - startX) / Math.max(1, rect.width)
			const dy = (ev.clientY - startY) / Math.max(1, rect.height)
			if (mode === 'move') {
				const nx = snap02(clamp(orig.x + dx, 0, Math.max(0, maxRight - orig.w)))
				const ny = snap02(clamp(orig.y + dy, 0, Math.max(0, 1 - orig.h)))
				updateFlatplanBlock(selectedPage.id, block.id, { x: nx, y: ny }, false)
			} else {
				const nw = snap02(clamp(orig.w + dx, 0.08, maxRight - orig.x))
				const nh = snap02(clamp(orig.h + dy, 0.06, 1 - orig.y))
				updateFlatplanBlock(selectedPage.id, block.id, { w: nw, h: nh }, false)
			}
		}
		const onUp = (ev: PointerEvent) => {
			window.removeEventListener('pointermove', onMove)
			window.removeEventListener('pointerup', onUp)
			const dx = (ev.clientX - startX) / Math.max(1, rect.width)
			const dy = (ev.clientY - startY) / Math.max(1, rect.height)
			if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) return
			if (mode === 'move') {
				const nx = snap02(clamp(orig.x + dx, 0, Math.max(0, maxRight - orig.w)))
				const ny = snap02(clamp(orig.y + dy, 0, Math.max(0, 1 - orig.h)))
				updateFlatplanBlock(selectedPage.id, block.id, { x: nx, y: ny }, true)
			} else {
				const nw = snap02(clamp(orig.w + dx, 0.08, maxRight - orig.x))
				const nh = snap02(clamp(orig.h + dy, 0.06, 1 - orig.y))
				updateFlatplanBlock(selectedPage.id, block.id, { w: nw, h: nh }, true)
			}
		}
		window.addEventListener('pointermove', onMove)
		window.addEventListener('pointerup', onUp)
	}

	const renderPageSlot = (entry: FlatplanSpreadSlot['left'], side: 'left' | 'right' | 'single') => {
		if (!entry) {
			return (
				<div
					aria-label={tr('Blank imposition slot')}
					style={{ aspectRatio: String(pageAspect) }}
					className={`border-border-subtle/70 bg-well/65 relative flex-1 border ${
						side === 'left' ? 'rounded-l-[3px] border-r-0' : 'rounded-r-[3px]'
					}`}
				>
					<svg
						viewBox="0 0 100 140"
						preserveAspectRatio="none"
						className="pointer-events-none h-full w-full opacity-30"
						aria-hidden="true"
					>
						<line x1="0" y1="0" x2="100" y2="140" stroke="currentColor" strokeWidth="1" />
						<line x1="100" y1="0" x2="0" y2="140" stroke="currentColor" strokeWidth="1" />
					</svg>
				</div>
			)
		}

		const { page, num } = entry
		const isSelected = activePageId === page.id
		const fp = page.flatplan
		const sec = fp?.sectionId ? (sectionMap.get(fp.sectionId) ?? null) : null
		const statusMeta = FLATPLAN_STATUS_META[fp?.status ?? 'planned']
		const master = page.masterPageId ? (masterMap.get(page.masterPageId) ?? null) : null
		const blocks = fp?.blocks ?? []
		const pageLayers = layersByPageId.get(page.id) ?? []

		return (
			<div
				role="button"
				tabIndex={0}
				aria-label={`Page ${num.padded2} ${fp?.workingTitle || page.name}`}
				aria-pressed={isSelected}
				onClick={() => {
					setActiveArtboardId(page.id)
					setSelectedBlockId(null)
				}}
				onDoubleClick={() => jumpToSpreadOnCanvas(page.id)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') jumpToSpreadOnCanvas(page.id)
					if (e.key === ' ') {
						e.preventDefault()
						setActiveArtboardId(page.id)
					}
				}}
				style={{ aspectRatio: String(pageAspect) }}
				className={`group/page relative flex-1 cursor-pointer border transition-all focus-visible:outline-none ${
					side === 'left'
						? 'overflow-visible rounded-l-[3px] border-r-0'
						: side === 'right'
							? 'overflow-hidden rounded-r-[3px]'
							: 'overflow-hidden rounded-[3px]'
				} ${isSelected ? 'border-accent' : 'border-border-strong/80 hover:border-ink-muted'}`}
			>
				{isSelected && (
					<div
						aria-hidden="true"
						className="ring-accent/85 pointer-events-none absolute inset-0 z-25 ring-2 ring-inset"
					/>
				)}
				{/* Background Paper + Optional Live Artwork */}
				{viewMode === 'blueprint' ? (
					<div className="absolute inset-0 bg-[#f6f1e9]" />
				) : (
					<LivePageLayerPreview doc={activeDoc} page={page} layers={pageLayers} />
				)}

				{/* Blueprint Wireframe Blocks (rendered inline only for single-page mode; facing spreads render unified spread-level overlay) */}
				{side === 'single' && viewMode !== 'live' && blocks.length > 0 && (
					<BlueprintBlocksLayer blocks={blocks} opacity={viewMode === 'hybrid' ? 0.72 : 1} />
				)}

				{/* Empty-page subtle center hint when no blocks and blueprint mode */}
				{viewMode === 'blueprint' && blocks.length === 0 && (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-1.5 text-center">
						<span className="truncate text-[8.5px] font-medium text-[#7b6f64]">
							{fp?.workingTitle || page.name}
						</span>
					</div>
				)}

				{/* Section Top Color Ribbon */}
				{sec && (
					<div
						title={sec.name}
						style={{ backgroundColor: sec.color }}
						className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[3.5px]"
					/>
				)}

				{/* Status Dot */}
				<span
					title={statusMeta.label}
					style={{ backgroundColor: statusMeta.color }}
					className="pointer-events-none absolute top-1.5 right-1 z-20 h-2 w-2 rounded-full ring-1 ring-white/80"
				/>

				{/* Bold Folio & Master Prefix Pill (bottom outer corner — never overlaps top heading blocks) */}
				<span
					className={`font-mono-num pointer-events-none absolute bottom-1 z-20 rounded bg-[#1d1713]/82 px-1 py-[1px] text-[8.5px] font-bold text-[#f9f6f1] ${
						side === 'left' ? 'left-1' : 'right-1'
					}`}
				>
					{num.padded2}
					{master ? ` · ${master.prefix}` : ''}
				</span>
			</div>
		)
	}

	const gridColsClass =
		cols === 3
			? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
			: cols === 4
				? 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
				: cols === 6
					? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
					: 'grid-cols-3 sm:grid-cols-4 lg:grid-cols-8'

	return (
		<section
			aria-label={tr('Chemin de Fer (Flatplan)')}
			className="bg-well/96 absolute inset-0 z-20 flex flex-col overflow-hidden backdrop-blur-md"
		>
			{/* Top Frosted Toolbar */}
			<header className="bg-toolbar/90 border-border-subtle flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-[11px]">
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={() => setFlatplanViewOpen(false)}
						className="ds-btn ds-btn-secondary h-7 gap-1 px-2 text-[11px] font-medium"
					>
						<ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Canvas')}</span>
					</button>

					<div className="flex items-center gap-1.5">
						<span className="font-semibold">{tr('Chemin de Fer')}</span>
						<span className="bg-well border-border-subtle font-mono-num text-ink-muted rounded border px-1.5 py-0.5 text-[10px]">
							{metrics.totalPages}p · {metrics.totalSpreads} sp
						</span>
					</div>

					{/* Blueprint | Live | Hybrid */}
					<div className="ds-segmented" role="group" aria-label={tr('Flatplan view mode')}>
						{(
							[
								['blueprint', 'Blueprint'],
								['hybrid', 'Hybrid'],
								['live', 'Live']
							] as const
						).map(([id, label]) => (
							<button
								key={id}
								type="button"
								aria-pressed={viewMode === id}
								onClick={() => setViewMode(id)}
								className="ds-segmented-btn h-6 px-2 text-[10.5px]"
							>
								{label}
							</button>
						))}
					</div>

					{/* Spreads-Per-Row Density */}
					<div className="ds-segmented" role="group" aria-label={tr('Spreads per row')}>
						{GRID_COLS.map((c) => (
							<button
								key={c}
								type="button"
								aria-pressed={cols === c}
								onClick={() => setCols(c)}
								title={`${c} spreads per row`}
								className="ds-segmented-btn font-mono-num h-6 px-1.5 text-[10px]"
							>
								{c}×
							</button>
						))}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{/* Signature / Cahier Multiple & 1-Click Pad */}
					<div className="flex items-center gap-1">
						<div className="ds-segmented" role="group" aria-label={tr('Signature size')}>
							{SIG_SIZES.map((sz) => (
								<button
									key={sz}
									type="button"
									aria-pressed={metrics.signatureSize === sz}
									onClick={() => updatePrintSettings({ signatureSize: sz }, false)}
									title={`Binding signature / cahier multiple of ${sz} pages`}
									className="ds-segmented-btn font-mono-num h-6 px-1.5 text-[10px]"
								>
									×{sz}
								</button>
							))}
						</div>
						{metrics.pagesNeededForSignature === 0 ? (
							<span
								title={tr('Page count is an exact signature multiple')}
								className="font-mono-num rounded bg-[#4c7c68]/16 px-1.5 py-0.5 text-[10px] font-semibold text-[#3c6956]"
							>
								{metrics.signatureCount}×{metrics.signatureSize} {tr('OK')}
							</span>
						) : (
							<button
								type="button"
								onClick={() => padDocumentToSignature()}
								title={`Add ${metrics.pagesNeededForSignature} blank pages to complete signature ×${metrics.signatureSize}`}
								className="bg-accent-soft text-accent hover:bg-accent/20 font-mono-num rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors"
							>
								+{metrics.pagesNeededForSignature}
								{tr('p pad')}
							</button>
						)}
					</div>

					{/* Live On-Canvas Ghost Overlay Switch + Opacity */}
					<div className="border-border-subtle flex items-center gap-1.5 border-l pl-2">
						<button
							type="button"
							aria-pressed={overlayOn}
							onClick={() => toggleFlatplanOverlay()}
							title={tr(
								'Show translucent Chemin de Fer blueprint directly over real canvas pages while designing'
							)}
							className={`flex h-6 items-center gap-1 rounded border px-2 text-[10.5px] transition-colors ${
								overlayOn
									? 'bg-accent-soft text-accent border-transparent font-medium'
									: 'border-border-subtle text-ink-muted hover:bg-hover hover:text-ink'
							}`}
						>
							<Layers className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Canvas Ghost')}</span>
						</button>
						<input
							type="range"
							aria-label={tr('Canvas Ghost Overlay opacity')}
							min={5}
							max={85}
							step={1}
							value={overlayOpacityPct}
							onChange={(e) => setFlatplanOverlayOpacity(Number(e.target.value) / 100)}
							className="accent-accent h-1 w-16 cursor-pointer"
						/>
						<span className="font-mono-num text-ink-muted w-7 text-[10px]">
							{overlayOpacityPct}%
						</span>
					</div>

					{/* Add Page / Spread */}
					<div className="border-border-subtle flex items-center gap-1 border-l pl-2">
						<button
							type="button"
							onClick={() => insertEditorialPage({ count: 1, afterPageId: activePageId })}
							title={tr('Add Page')}
							className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10.5px]"
						>
							<FilePlus2 className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Page')}</span>
						</button>
						{ps.facingPages && (
							<button
								type="button"
								onClick={() => insertEditorialPage({ count: 2, afterPageId: activePageId })}
								title={tr('Add Facing Spread (2 pages)')}
								className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10.5px]"
							>
								<Columns2 className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Spread')}</span>
							</button>
						)}
					</div>

					{/* Export Flatplan Sheet */}
					<div className="border-border-subtle flex items-center gap-1 border-l pl-2">
						<button
							type="button"
							onClick={() => void handleExportSvg()}
							title={tr('Export Chemin de Fer Blueprint Sheet (SVG)')}
							className="ds-btn ds-btn-secondary h-6 gap-1 px-1.5 text-[10.5px]"
						>
							<Download className="h-3 w-3" aria-hidden="true" />
							<span>SVG</span>
						</button>
						<button
							type="button"
							onClick={() => void handleExportPng()}
							title={tr('Export Chemin de Fer Blueprint Sheet (PNG)')}
							className="ds-btn ds-btn-secondary h-6 px-1.5 text-[10.5px]"
						>
							<span>PNG</span>
						</button>
					</div>
				</div>
			</header>

			{/* Section Pacing Bar + Filter Strip */}
			<div className="bg-panel/65 border-border-subtle shrink-0 space-y-1.5 border-b px-3 py-1.5 text-[10.5px]">
				{/* Proportional Section Ribbon */}
				<div
					aria-label={tr('Editorial section pacing')}
					className="bg-well flex h-1.5 w-full overflow-hidden rounded-full"
				>
					{metrics.bySection.map((seg) => (
						<div
							key={seg.sectionId ?? 'unassigned'}
							style={{
								width: `${(seg.count / Math.max(1, metrics.totalPages)) * 100}%`,
								backgroundColor: seg.color
							}}
							title={`${seg.name}: ${seg.count}p (${seg.pct}%)`}
							className="h-full transition-all"
						/>
					))}
				</div>

				{/* Interactive Filter Chips */}
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex flex-wrap items-center gap-1">
						<button
							type="button"
							aria-pressed={sectionFilter === null}
							onClick={() => setSectionFilter(null)}
							className={`rounded px-1.5 py-0.5 text-[10px] ${
								sectionFilter === null
									? 'bg-accent-soft text-accent font-semibold'
									: 'text-ink-muted hover:bg-hover'
							}`}
						>
							{tr('All (')}
							{metrics.totalPages})
						</button>
						{metrics.bySection.map((seg) => {
							const filterVal = seg.sectionId ?? '__unassigned__'
							const active = sectionFilter === filterVal
							return (
								<button
									key={filterVal}
									type="button"
									aria-pressed={active}
									onClick={() => setSectionFilter(active ? null : filterVal)}
									className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
										active
											? 'bg-accent-soft text-accent font-semibold'
											: 'text-ink-muted hover:bg-hover'
									}`}
								>
									<span style={{ backgroundColor: seg.color }} className="h-2 w-2 rounded-full" />
									<span>{seg.name}</span>
									<span className="font-mono-num opacity-75">{seg.count}</span>
								</button>
							)
						})}
					</div>

					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-pressed={statusFilter === 'all'}
							onClick={() => setStatusFilter('all')}
							className={`rounded px-1.5 py-0.5 text-[10px] ${
								statusFilter === 'all'
									? 'bg-accent-soft text-accent font-semibold'
									: 'text-ink-muted hover:bg-hover'
							}`}
						>
							{tr('All Status')}
						</button>
						{STATUS_ORDER.map((st) => {
							const meta = FLATPLAN_STATUS_META[st]
							const active = statusFilter === st
							return (
								<button
									key={st}
									type="button"
									aria-pressed={active}
									onClick={() => setStatusFilter(active ? 'all' : st)}
									className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
										active
											? 'bg-accent-soft text-accent font-semibold'
											: 'text-ink-muted hover:bg-hover'
									}`}
								>
									<span
										style={{ backgroundColor: meta.color }}
										className="h-1.5 w-1.5 rounded-full"
									/>
									<span>{meta.short}</span>
									<span className="font-mono-num opacity-70">{metrics.byStatus[st]}</span>
								</button>
							)
						})}
					</div>
				</div>
			</div>

			{/* Scrollable Double-Page Spreads Wall */}
			<div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
				<div className={`grid gap-4 ${gridColsClass}`}>
					{filteredSpreads.map((sp) => {
						const titleBits = [
							sp.left?.page.flatplan?.workingTitle,
							sp.right?.page.flatplan?.workingTitle
						].filter(Boolean)
						const spreadTitle =
							titleBits.length > 0
								? Array.from(new Set(titleBits)).join(' / ')
								: sp.left && sp.right
									? `Spread ${sp.left.num.padded2}–${sp.right.num.padded2}`
									: sp.right
										? sp.right.page.name
										: (sp.left?.page.name ?? 'Spread')
						const isDropTarget =
							dropSpreadIdx === sp.spreadIndex && dragSpreadIdx !== sp.spreadIndex
						const isDragging = dragSpreadIdx === sp.spreadIndex

						return (
							<div
								key={sp.spreadId}
								draggable
								onDragStart={(e) => {
									setDragSpreadIdx(sp.spreadIndex)
									e.dataTransfer.effectAllowed = 'move'
									e.dataTransfer.setData('text/plain', String(sp.spreadIndex))
								}}
								onDragOver={(e) => {
									if (dragSpreadIdx === null) return
									e.preventDefault()
									e.dataTransfer.dropEffect = 'move'
									if (dropSpreadIdx !== sp.spreadIndex) setDropSpreadIdx(sp.spreadIndex)
								}}
								onDragLeave={() => {
									if (dropSpreadIdx === sp.spreadIndex) setDropSpreadIdx(null)
								}}
								onDrop={(e) => {
									e.preventDefault()
									if (dragSpreadIdx !== null && dragSpreadIdx !== sp.spreadIndex) {
										reorderFlatplanSpread(dragSpreadIdx, sp.spreadIndex)
									}
									setDragSpreadIdx(null)
									setDropSpreadIdx(null)
								}}
								onDragEnd={() => {
									setDragSpreadIdx(null)
									setDropSpreadIdx(null)
								}}
								className={`bg-panel/80 border-border-subtle relative flex flex-col gap-1.5 rounded-lg border p-2 shadow-xs transition-all ${
									isDragging ? 'opacity-45' : ''
								} ${isDropTarget ? 'ring-accent ring-2' : ''}`}
							>
								{/* Spread Header Strip */}
								<div className="flex items-center justify-between gap-1 text-[10px]">
									<div className="flex min-w-0 items-center gap-1">
										<GripVertical
											className="text-ink-faint h-3 w-3 shrink-0 cursor-grab"
											aria-hidden="true"
										/>
										{sp.isSignatureStart && (
											<span className="bg-well border-border-subtle font-mono-num text-ink-muted shrink-0 rounded border px-1 text-[8.5px] font-semibold">
												{tr('SIG')} {sp.signatureIndex}
											</span>
										)}
										<span className="text-ink-muted truncate font-medium" title={spreadTitle}>
											{spreadTitle}
										</span>
									</div>
									<button
										type="button"
										onClick={() => {
											const targetId = sp.left?.page.id ?? sp.right?.page.id
											if (targetId) jumpToSpreadOnCanvas(targetId)
										}}
										title={tr('Open spread on Canvas')}
										className="text-ink-faint hover:text-accent shrink-0 rounded p-0.5 transition-colors"
									>
										<ExternalLink className="h-3 w-3" aria-hidden="true" />
									</button>
								</div>

								{/* Double-Page Spread Pair (or Single Page) */}
								<div className="relative flex w-full overflow-hidden rounded-[3px] shadow-xs">
									{ps.facingPages ? (
										<>
											{renderPageSlot(sp.left, 'left')}
											{renderPageSlot(sp.right, 'right')}
											{/* Unified Spread-Level Blueprint Blocks Layer (preserves z-order over spine-spanning w=2 heroes!) */}
											{viewMode !== 'live' &&
												((sp.left?.page.flatplan?.blocks?.length ?? 0) > 0 ||
													(sp.right?.page.flatplan?.blocks?.length ?? 0) > 0) && (
													<div className="pointer-events-none absolute inset-0 z-10">
														<BlueprintBlocksLayer
															spreadMode
															opacity={viewMode === 'hybrid' ? 0.72 : 1}
															blocks={[
																...(sp.left?.page.flatplan?.blocks ?? []).map((b) => ({
																	...b,
																	_pageHalf: 'left' as const
																})),
																...(sp.right?.page.flatplan?.blocks ?? []).map((b) => ({
																	...b,
																	_pageHalf: 'right' as const
																}))
															]}
														/>
													</div>
												)}
											{/* Subtle Spine Fold Shadow */}
											<div
												aria-hidden="true"
												className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-[2px] -translate-x-1/2 bg-gradient-to-r from-black/15 via-black/28 to-black/10"
											/>
										</>
									) : (
										renderPageSlot(sp.right, 'single')
									)}
								</div>
							</div>
						)
					})}
				</div>
			</div>

			{/* Bottom Collapsible Interactive Page Blueprint Editor */}
			{selectedPage && (
				<footer className="bg-toolbar/95 border-border-subtle shrink-0 border-t text-[11px]">
					{/* Drawer Toggle Header */}
					<div className="border-border-subtle/70 flex items-center justify-between gap-2 border-b px-3 py-1">
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() => setEditorOpen((v) => !v)}
								className="text-ink-muted hover:text-ink flex items-center gap-1 font-medium"
							>
								{editorOpen ? (
									<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
								) : (
									<ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
								)}
								<span>
									{tr('Page')} {String(selectedPageIndex + 1).padStart(2, '0')} ·{' '}
									{selectedPage.flatplan?.workingTitle || selectedPage.name}
								</span>
							</button>
							<span className="text-ink-faint font-mono-num text-[10px]">
								{selectedBlocks.length === 1 ? tr('1 block') : `${selectedBlocks.length} blocks`}
							</span>
						</div>

						<div className="flex items-center gap-1.5">
							<button
								type="button"
								disabled={selectedPageIndex <= 0}
								onClick={() => reorderEditorialPage(selectedPage.id, selectedPageIndex - 1)}
								title={tr('Move page earlier')}
								className="border-border-subtle hover:bg-hover rounded border p-1 disabled:opacity-35"
							>
								<ArrowLeft className="h-3 w-3" aria-hidden="true" />
							</button>
							<button
								type="button"
								disabled={selectedPageIndex < 0 || selectedPageIndex >= pages.length - 1}
								onClick={() => reorderEditorialPage(selectedPage.id, selectedPageIndex + 1)}
								title={tr('Move page later')}
								className="border-border-subtle hover:bg-hover rounded border p-1 disabled:opacity-35"
							>
								<ArrowRight className="h-3 w-3" aria-hidden="true" />
							</button>
							<button
								type="button"
								disabled={pages.length <= 1}
								onClick={() => deleteEditorialPage(selectedPage.id)}
								title={tr('Delete page')}
								className="border-border-subtle hover:text-danger rounded border p-1 disabled:opacity-35"
							>
								<Trash2 className="h-3 w-3" aria-hidden="true" />
							</button>
							{(() => {
								const spreadPageIds = selectedSpread
									? [selectedSpread.left?.page.id, selectedSpread.right?.page.id].filter(
											(id): id is string => Boolean(id)
										)
									: [selectedPage.id]
								const spreadBlockCount =
									(selectedSpread?.left?.page.flatplan?.blocks?.length ?? 0) +
									(selectedSpread?.right?.page.flatplan?.blocks?.length ?? 0)
								if (spreadBlockCount <= 0) return null
								return (
									<button
										type="button"
										onClick={() => materializeFlatplanToLiveFrames(spreadPageIds)}
										title={tr(
											"Convert this spread's wireframe blocks into live Picture Frames & Threaded Story Frames"
										)}
										className="ds-btn ds-btn-secondary h-6 gap-1 px-2 text-[10.5px]"
									>
										<Sparkles className="h-3 w-3" aria-hidden="true" />
										<span>{tr('Materialize Frames')}</span>
									</button>
								)
							})()}
							<button
								type="button"
								onClick={() => jumpToSpreadOnCanvas(selectedPage.id)}
								className="ds-btn ds-btn-primary h-6 gap-1 px-2 text-[10.5px]"
							>
								<ExternalLink className="h-3 w-3" aria-hidden="true" />
								<span>{tr('Edit Spread on Canvas')}</span>
							</button>
						</div>
					</div>

					{editorOpen && (
						<div className="grid max-h-[214px] grid-cols-1 gap-3 overflow-y-auto px-3 py-2.5 lg:grid-cols-[240px_1fr_1.35fr]">
							{/* Column 1: Interactive Wireframe Block Canvas */}
							<div className="flex items-start gap-2.5">
								<div
									ref={miniPageRef}
									style={{
										width: `${Math.round(140 * pageAspect)}px`,
										height: '140px'
									}}
									className="border-border-strong relative shrink-0 overflow-hidden rounded-[3px] border bg-[#f6f1e9] shadow-xs"
								>
									<BlueprintBlocksLayer
										blocks={selectedBlocks}
										interactive
										selectedBlockId={selectedBlockId}
										onBlockPointerDown={(e, blk) => startBlockDrag(e, blk, 'move')}
										onResizePointerDown={(e, blk) => startBlockDrag(e, blk, 'resize')}
									/>
								</div>

								<div className="flex min-w-0 flex-1 flex-col gap-1.5">
									<div className="flex flex-wrap gap-1">
										{BLOCK_KINDS.map((b) => (
											<button
												key={b.kind}
												type="button"
												onClick={() => handleAddBlock(b.kind)}
												className="border-border-subtle bg-panel hover:bg-hover flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px]"
											>
												<Plus className="h-2.5 w-2.5" aria-hidden="true" />
												<span>{b.short}</span>
											</button>
										))}
									</div>

									{selectedBlock && (
										<div className="bg-well/70 border-border-subtle space-y-1 rounded border p-1.5">
											<div className="flex items-center gap-1">
												<input
													type="text"
													aria-label={tr('Block label')}
													value={selectedBlock.label ?? ''}
													placeholder={tr('Block label')}
													onChange={(e) =>
														updateFlatplanBlock(
															selectedPage.id,
															selectedBlock.id,
															{ label: e.target.value },
															false
														)
													}
													onBlur={(e) =>
														updateFlatplanBlock(
															selectedPage.id,
															selectedBlock.id,
															{ label: e.target.value },
															true
														)
													}
													className="bg-surface border-border-subtle h-5 min-w-0 flex-1 rounded border px-1.5 text-[10px]"
												/>
												<button
													type="button"
													aria-label={tr('Delete selected block')}
													onClick={() => {
														deleteFlatplanBlock(selectedPage.id, selectedBlock.id)
														setSelectedBlockId(null)
													}}
													className="text-ink-muted hover:text-danger p-0.5"
												>
													<Trash2 className="h-3 w-3" aria-hidden="true" />
												</button>
											</div>
										</div>
									)}

									{selectedBlocks.length > 0 && (
										<button
											type="button"
											onClick={() => {
												updatePageFlatplan(selectedPage.id, { blocks: [] }, true)
												setSelectedBlockId(null)
											}}
											className="text-ink-faint hover:text-danger self-start text-[9.5px]"
										>
											{tr('Clear blocks')}
										</button>
									)}
								</div>
							</div>

							{/* Column 2: Working Title, Section, Status, Master & Notes */}
							<div className="space-y-1.5">
								<div className="grid grid-cols-2 gap-1.5">
									<label className="space-y-0.5">
										<span className="text-ink-faint block text-[9.5px]">{tr('Working Title')}</span>
										<input
											type="text"
											value={selectedPage.flatplan?.workingTitle ?? ''}
											placeholder={selectedPage.name}
											onChange={(e) =>
												updatePageFlatplan(selectedPage.id, { workingTitle: e.target.value }, false)
											}
											onBlur={(e) =>
												updatePageFlatplan(selectedPage.id, { workingTitle: e.target.value }, true)
											}
											className="bg-surface border-border-subtle h-6 w-full rounded border px-1.5 text-[10.5px]"
										/>
									</label>

									<label className="space-y-0.5">
										<span className="text-ink-faint block text-[9.5px]">{tr('Section')}</span>
										<select
											aria-label={tr('Page section')}
											value={selectedPage.flatplan?.sectionId ?? ''}
											onChange={(e) =>
												updatePageFlatplan(
													selectedPage.id,
													{ sectionId: e.target.value || null },
													true
												)
											}
											className="bg-surface border-border-subtle h-6 w-full rounded border px-1.5 text-[10.5px]"
										>
											<option value="">{tr('Unassigned')}</option>
											{sections.map((sec) => (
												<option key={sec.id} value={sec.id}>
													{sec.name}
												</option>
											))}
										</select>
									</label>
								</div>

								<div className="grid grid-cols-2 gap-1.5">
									<div className="space-y-0.5">
										<span className="text-ink-faint block text-[9.5px]">{tr('Status')}</span>
										<div
											className="ds-segmented w-full"
											role="group"
											aria-label={tr('Page status')}
										>
											{STATUS_ORDER.map((st) => {
												const active = (selectedPage.flatplan?.status ?? 'planned') === st
												return (
													<button
														key={st}
														type="button"
														aria-pressed={active}
														onClick={() =>
															updatePageFlatplan(selectedPage.id, { status: st }, true)
														}
														className="ds-segmented-btn h-6 flex-1 px-1 text-[9.5px]"
													>
														{FLATPLAN_STATUS_META[st].short}
													</button>
												)
											})}
										</div>
									</div>

									<label className="space-y-0.5">
										<span className="text-ink-faint block text-[9.5px]">{tr('Master Page')}</span>
										<select
											aria-label={tr('Page master')}
											value={selectedPage.masterPageId ?? ''}
											onChange={(e) => assignMasterPage(selectedPage.id, e.target.value || null)}
											className="bg-surface border-border-subtle h-6 w-full rounded border px-1.5 text-[10.5px]"
										>
											<option value="">{tr('No Master')}</option>
											{masters.map((m) => (
												<option key={m.id} value={m.id}>
													{m.prefix} · {m.name}
												</option>
											))}
										</select>
									</label>
								</div>

								<label className="block space-y-0.5">
									<span className="text-ink-faint block text-[9.5px]">{tr('Editorial Notes')}</span>
									<input
										type="text"
										value={selectedPage.flatplan?.notes ?? ''}
										placeholder={tr('Photo credit, deadline, advert specs…')}
										onChange={(e) =>
											updatePageFlatplan(selectedPage.id, { notes: e.target.value }, false)
										}
										onBlur={(e) =>
											updatePageFlatplan(selectedPage.id, { notes: e.target.value }, true)
										}
										className="bg-surface border-border-subtle h-6 w-full rounded border px-1.5 text-[10.5px]"
									/>
								</label>
							</div>

							{/* Column 3: 1-Click Archetype Layout Stamps */}
							<div className="space-y-1.5">
								<span className="text-ink-faint block text-[9.5px]">
									{tr('Layout Stamps (Page & Double-Page Spread)')}
								</span>
								<div className="grid grid-cols-2 gap-1">
									{FLATPLAN_ARCHETYPES.map((arch) => {
										const isSpreadStamp = arch.scope === 'spread'
										const disabled = isSpreadStamp && !canApplySpreadArchetype
										const handleStamp = () => {
											if (isSpreadStamp && selectedSpread?.left && selectedSpread?.right) {
												applyFlatplanArchetype(
													selectedSpread.left.page.id,
													arch.id as FlatplanArchetypeId,
													selectedSpread.right.page.id
												)
											} else {
												applyFlatplanArchetype(selectedPage.id, arch.id as FlatplanArchetypeId)
											}
											setSelectedBlockId(null)
										}
										const secColor = sectionMap.get(arch.defaultSectionId)?.color ?? '#c4681e'
										return (
											<button
												key={arch.id}
												type="button"
												disabled={disabled}
												onClick={handleStamp}
												title={
													isSpreadStamp
														? disabled
															? tr('Select a 2-page facing spread to stamp')
															: `${arch.name} (stamps across both facing pages)`
														: arch.name
												}
												className="border-border-subtle bg-panel hover:bg-hover flex items-center gap-1.5 rounded border px-2 py-1 text-left text-[10px] transition-colors disabled:opacity-35"
											>
												<span
													style={{ backgroundColor: secColor }}
													className="h-2 w-2 shrink-0 rounded-full"
												/>
												<span className="min-w-0 flex-1 truncate">{arch.name}</span>
												{isSpreadStamp && (
													<span className="bg-well text-ink-faint shrink-0 rounded px-1 font-mono text-[8.5px]">
														2P
													</span>
												)}
											</button>
										)
									})}
								</div>
							</div>
						</div>
					)}
				</footer>
			)}
		</section>
	)
}
