// Non-Blocking Floating Symbols Library Panel (Phase 5)
// -----------------------------------------------------
// Description: Draggable Atelier Symbols palette displaying live SVG previews for starter & custom
// document symbols, 1-click capture from selected vector layer, live master recoloring syncing
// all linked instances across the document, placement, and Break Link detachment.

import { GripHorizontal, Plus, Sparkles, Trash2, Unlink, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import {
	getEffectiveSymbols,
	serializeVectorSceneToSvg,
	type VectorSymbolDef
} from '../../lib/vector'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'

function getSymbolPreviewUrl(sym: VectorSymbolDef): string {
	const svg = serializeVectorSceneToSvg(sym.scene)
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export function SymbolsPanel() {
	const open = useStudioStore((s) => s.symbolsPanelOpen)
	const setOpen = useStudioStore((s) => s.setSymbolsPanelOpen)
	const activeSymbolId = useStudioStore((s) => s.activeSymbolId)
	const setActiveSymbolId = useStudioStore((s) => s.setActiveSymbolId)
	const setActiveTool = useStudioStore((s) => s.setActiveTool)
	const saveLayerAsSymbol = useStudioStore((s) => s.saveLayerAsSymbol)
	const deleteVectorSymbol = useStudioStore((s) => s.deleteVectorSymbol)
	const recolorVectorSymbolMaster = useStudioStore((s) => s.recolorVectorSymbolMaster)
	const placeSymbolInstance = useStudioStore((s) => s.placeSymbolInstance)
	const breakSymbolLayerLink = useStudioStore((s) => s.breakSymbolLayerLink)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))

	const [pos, setPos] = useState({ dx: 0, dy: 0 })
	const [masterColor, setMasterColor] = useState('#c4681e')
	const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

	const symbols = useMemo(
		() => getEffectiveSymbols(activeDoc.vectorSymbols),
		[activeDoc.vectorSymbols]
	)
	const customIds = useMemo(
		() => new Set((activeDoc.vectorSymbols ?? []).map((s) => s.id)),
		[activeDoc.vectorSymbols]
	)
	const previews = useMemo(
		() => symbols.map((sym) => ({ sym, url: getSymbolPreviewUrl(sym) })),
		[symbols]
	)
	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const isSymbolSetSelected = Boolean(selectedLayer?.vectorScene?.root.symbolSet)
	const activeSym = symbols.find((s) => s.id === activeSymbolId) ?? symbols[0]

	if (!open) return null

	return (
		<div
			role="region"
			aria-label="Symbols Library"
			style={{ transform: `translate(${pos.dx}px, ${pos.dy}px)` }}
			className="floating-panel border-border-strong fixed top-24 right-[304px] z-40 flex w-[276px] flex-col overflow-hidden rounded-lg border text-[11px] shadow-xl select-none"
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
				className="bg-toolbar border-border-subtle flex cursor-grab items-center justify-between border-b px-2.5 py-1.5 active:cursor-grabbing"
			>
				<div className="flex items-center gap-1.5">
					<GripHorizontal className="text-ink-faint h-3.5 w-3.5" aria-hidden="true" />
					<span className="text-ink font-semibold">Symbols</span>
					<span className="text-ink-faint font-mono text-[10px]">{symbols.length}</span>
				</div>
				<div className="flex items-center gap-1">
					<button
						type="button"
						title="Save selected vector layer as a new Symbol"
						onClick={() => saveLayerAsSymbol()}
						className="border-border-subtle hover:bg-hover flex h-5 items-center gap-0.5 rounded border px-1.5 text-[10px] font-medium"
					>
						<Plus className="h-3 w-3" aria-hidden="true" />
						<span>New</span>
					</button>
					<button
						type="button"
						aria-label="Close Symbols"
						onClick={() => setOpen(false)}
						className="text-ink-muted hover:bg-hover hover:text-ink rounded p-0.5"
					>
						<X className="h-3.5 w-3.5" aria-hidden="true" />
					</button>
				</div>
			</div>

			<div className="space-y-2 p-2.5">
				{/* Live SVG Symbol Grid */}
				<div
					className="grid max-h-[196px] grid-cols-3 gap-1.5 overflow-y-auto pr-0.5"
					role="listbox"
					aria-label="Available vector symbols"
				>
					{previews.map(({ sym, url }) => {
						const isActive = activeSym?.id === sym.id
						const isCustom = customIds.has(sym.id)
						return (
							<div
								key={sym.id}
								role="option"
								aria-selected={isActive}
								className={`group relative flex flex-col items-center gap-1 rounded border p-1.5 transition-colors ${
									isActive
										? 'bg-accent-soft border-accent/50 text-accent-ink'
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
										className="h-10 w-10 object-contain"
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
					})}
				</div>

				{/* Live Master Color Sync */}
				{activeSym && (
					<div className="border-border-subtle flex items-center justify-between gap-2 border-t pt-2">
						<label className="flex items-center gap-1.5">
							<span className="text-ink-muted text-[10.5px]">Master Fill</span>
							<input
								type="color"
								aria-label="Symbol master fill color"
								value={masterColor}
								onChange={(e) => setMasterColor(e.target.value)}
								className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
							/>
						</label>
						<button
							type="button"
							title="Apply color to Symbol master — updates all linked instances live"
							onClick={() => recolorVectorSymbolMaster(activeSym.id, masterColor)}
							className="border-border-subtle hover:bg-hover h-6 rounded border px-2 text-[10px] font-medium"
						>
							Update Master
						</button>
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
						Place
					</button>
					{isSymbolSetSelected && (
						<button
							type="button"
							title="Detach linked instances into editable vectors"
							onClick={() => breakSymbolLayerLink()}
							className="border-border-subtle hover:bg-hover flex h-6 items-center gap-1 rounded border px-2 text-[10.5px]"
						>
							<Unlink className="h-3 w-3" aria-hidden="true" />
							<span>Break Link</span>
						</button>
					)}
					<button
						type="button"
						onClick={() => setActiveTool('symbol-sprayer')}
						className="ds-btn ds-btn-primary ml-auto flex h-6 items-center gap-1 px-2.5 text-[10.5px]"
					>
						<Sparkles className="h-3 w-3" aria-hidden="true" />
						<span>Spray</span>
					</button>
				</div>
			</div>
		</div>
	)
}

