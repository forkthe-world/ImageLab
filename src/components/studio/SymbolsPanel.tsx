// Non-Blocking Floating Symbols Library Panel (blob-creator Atelier Edition)
// --------------------------------------------------------------------------
// Description: Draggable Atelier Symbols palette displaying live 48×48 SVG previews for 12 curated
// blob-creator starter symbols + custom document symbols, category filter pills, 1-click Remix,
// 1-click capture from selected vector layer, luminance-preserving Master Recolor, Brand Kit Sync,
// placement, and Break Link detachment.

import { Dices, GripHorizontal, Palette, Plus, Sparkles, Trash2, Unlink, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
	getEffectiveSymbols,
	serializeVectorSceneToSvg,
	type VectorSymbolCategory,
	type VectorSymbolDef
} from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useTr } from '../../lib/i18n'

type SymbolFilterTab = 'all' | VectorSymbolCategory

const CATEGORY_TABS: ReadonlyArray<{ id: SymbolFilterTab; label: string }> = [
	{ id: 'all', label: 'All' },
	{ id: 'botanical', label: 'Botanical' },
	{ id: 'geometric', label: 'Seals' },
	{ id: 'space', label: 'Space' },
	{ id: 'custom', label: 'Custom' }
]

function getSymbolPreviewUrl(sym: VectorSymbolDef): string {
	const svg = serializeVectorSceneToSvg(sym.scene)
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function SymbolsPanel() {
	const tr = useTr()
	const open = useStudioStore((s) => s.symbolsPanelOpen)
	const setOpen = useStudioStore((s) => s.setSymbolsPanelOpen)
	const activeSymbolId = useStudioStore((s) => s.activeSymbolId)
	const setActiveSymbolId = useStudioStore((s) => s.setActiveSymbolId)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const saveLayerAsSymbol = useStudioStore((s) => s.saveLayerAsSymbol)
	const createRemixBlobSymbol = useStudioStore((s) => s.createRemixBlobSymbol)
	const deleteVectorSymbol = useStudioStore((s) => s.deleteVectorSymbol)
	const recolorVectorSymbolMaster = useStudioStore((s) => s.recolorVectorSymbolMaster)
	const syncVectorSymbolToBrandKit = useStudioStore((s) => s.syncVectorSymbolToBrandKit)
	const placeSymbolInstance = useStudioStore((s) => s.placeSymbolInstance)
	const breakSymbolLayerLink = useStudioStore((s) => s.breakSymbolLayerLink)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const [masterColor, setMasterColor] = useState('#c4681e')
	const [categoryFilter, setCategoryFilter] = useState<SymbolFilterTab>('all')
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	const symbols = useMemo(
		() => getEffectiveSymbols(activeDoc.vectorSymbols),
		[activeDoc.vectorSymbols]
	)
	const customIds = useMemo(
		() => new Set((activeDoc.vectorSymbols ?? []).map((s) => s.id)),
		[activeDoc.vectorSymbols]
	)
	const filteredSymbols = useMemo(() => {
		if (categoryFilter === 'all') return symbols
		if (categoryFilter === 'custom') return symbols.filter((s) => customIds.has(s.id))
		return symbols.filter((s) => s.category === categoryFilter)
	}, [symbols, categoryFilter, customIds])
	const previews = useMemo(
		() => filteredSymbols.map((sym) => ({ sym, url: getSymbolPreviewUrl(sym) })),
		[filteredSymbols]
	)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isSymbolSetSelected = Boolean(selectedLayer?.vectorScene?.root.symbolSet)
	const activeSym = symbols.find((s) => s.id === activeSymbolId) ?? symbols[0]

	if (!open) return null

	const remixCategory =
		categoryFilter === 'botanical' || categoryFilter === 'geometric' || categoryFilter === 'space'
			? categoryFilter
			: undefined

	return (
		<div
			role="region"
			aria-label={tr('Symbols Library')}
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel fixed top-24 right-[304px] z-40 flex w-[332px] flex-col overflow-hidden rounded-lg text-[11px] shadow-xl select-none"
		>
			<div
				onPointerDown={(e) => {
					if ((e.target as HTMLElement).closest('button')) return
					e.currentTarget.setPointerCapture(e.pointerId)
					dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.dx, oy: pos.dy }
				}}
				onPointerMove={(e) => {
					if (!dragRef.current) return
					setPos({
						dx: dragRef.current.ox + (e.clientX - dragRef.current.sx),
						dy: dragRef.current.oy + (e.clientY - dragRef.current.sy)
					})
				}}
				onPointerUp={() => {
					dragRef.current = null
				}}
				className="ds-glass-header border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">{tr('Symbols')}</span>
					<span className="text-ink-faint font-mono text-[10px]">{symbols.length}</span>
				</div>
				<div className="flex items-center gap-1">
					<button
						type="button"
						title={tr('Forge a fresh procedural Atelier symbol via blob-creator')}
						onClick={() => {
							createRemixBlobSymbol(remixCategory)
							if (categoryFilter === 'custom') setCategoryFilter('custom')
						}}
						className="border-border-subtle hover:bg-hover flex h-5 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
					>
						<Dices className="text-accent h-3 w-3" aria-hidden="true" />
						<span>{tr('Remix')}</span>
					</button>
					<button
						type="button"
						title={tr('Save selected vector layer as a new Symbol')}
						onClick={() => saveLayerAsSymbol()}
						className="border-border-subtle hover:bg-hover flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px] font-medium"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>{tr('New')}</span>
					</button>
					<button
						type="button"
						aria-label={tr('Close Symbols')}
						onClick={() => setOpen(false)}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			<div className="space-y-2 p-2.5">
				{/* Category Filter Pills */}
				<div
					className="ds-segmented flex w-full"
					role="tablist"
					aria-label={tr('Symbol categories')}
				>
					{CATEGORY_TABS.map((tab) => (
						<button
							key={tab.id}
							type="button"
							role="tab"
							aria-selected={categoryFilter === tab.id}
							onClick={() => setCategoryFilter(tab.id)}
							className="ds-segmented-btn h-5 flex-1 justify-center px-1.5 text-[10px] whitespace-nowrap"
						>
							<span>{tab.label}</span>
						</button>
					))}
				</div>

				{/* Live 48×48 SVG Symbol Grid */}
				<div
					className="grid max-h-[244px] grid-cols-3 gap-1.5 overflow-y-auto pr-0.5"
					role="listbox"
					aria-label={tr('Available vector symbols')}
				>
					{previews.length === 0 ? (
						<div className="text-ink-faint col-span-3 py-6 text-center text-[10px]">
							{tr('No symbols in this category — click Remix or New.')}
						</div>
					) : (
						previews.map(({ sym, url }) => {
							const isActive = activeSym?.id === sym.id
							const isCustom = customIds.has(sym.id)
							return (
								<div
									key={sym.id}
									role="option"
									aria-selected={isActive}
									className={`group relative flex flex-col items-center gap-1 rounded border p-1.5 transition-colors ${
										isActive
											? 'bg-accent-soft border-border-strong text-accent-ink'
											: 'border-border-subtle bg-well hover:bg-hover text-ink'
									}`}
								>
									<button
										type="button"
										onClick={() => setActiveSymbolId(sym.id)}
										onDoubleClick={() => placeSymbolInstance(sym.id)}
										title={`${sym.name} · Click select · Double-click place`}
										className="flex w-full flex-col items-center gap-1"
									>
										<img
											src={url}
											alt={sym.name}
											className="h-12 w-12 object-contain"
											draggable={false}
										/>
										<span className="w-full truncate text-center text-[9.5px] font-medium">
											{sym.name}
										</span>
									</button>
									{isCustom && (
										<button
											type="button"
											aria-label={`Delete ${sym.name}`}
											onClick={() => deleteVectorSymbol(sym.id)}
											className="bg-surface/90 text-ink-muted hover:text-danger absolute top-1 right-1 hidden rounded p-0.5 group-hover:block"
										>
											<Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
										</button>
									)}
								</div>
							)
						})
					)}
				</div>

				{/* Live Master Color Sync + Brand Kit Sync */}
				{activeSym && (
					<div className="border-border-subtle flex items-center justify-between gap-1.5 border-t pt-2">
						<label className="flex items-center gap-1">
							<span className="text-ink-muted text-[10px]">{tr('Master')}</span>
							<input
								type="color"
								aria-label={tr('Symbol master fill color')}
								value={masterColor}
								onChange={(e) => setMasterColor(e.target.value)}
								className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
							/>
						</label>
						<div className="flex items-center gap-1">
							<button
								type="button"
								title={tr(
									'Apply color harmonically to Symbol master — updates all linked instances live'
								)}
								onClick={() => recolorVectorSymbolMaster(activeSym.id, masterColor)}
								className="border-border-subtle hover:bg-hover h-6 rounded border px-1.5 text-[10px] font-medium"
							>
								{tr('Update Master')}
							</button>
							<button
								type="button"
								title={tr('Sync Symbol master palette to Document Brand Kit swatches')}
								onClick={() => syncVectorSymbolToBrandKit(activeSym.id)}
								className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-1.5 text-[10px] font-medium"
							>
								<Palette className="text-accent h-3 w-3" aria-hidden="true" />
								<span>{tr('Brand')}</span>
							</button>
						</div>
					</div>
				)}

				{/* Actions */}
				<div className="border-border-subtle flex items-center justify-between gap-1.5 border-t pt-2">
					<button
						type="button"
						disabled={!activeSym}
						onClick={() => {
							if (!activeSym) return
							placeSymbolInstance(activeSym.id)
						}}
						className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[10.5px] disabled:opacity-45"
					>
						{tr('Place')}
					</button>
					{isSymbolSetSelected && (
						<button
							type="button"
							title={tr('Detach linked instances into editable vectors')}
							onClick={() => breakSymbolLayerLink()}
							className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-2 text-[10.5px]"
						>
							<Unlink className="h-3 w-3" aria-hidden="true" />
							<span>{tr('Break Link')}</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => setActiveTool('symbol-sprayer')}
						className="ds-btn ds-btn-primary ml-auto flex h-6 items-center gap-1 px-2.5 text-[10.5px]"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>{tr('Spray')}</span>
					</button>
				</div>
			</div>
		</div>
	)
}
