// Visual References Moodboard & Brand Kit Panel
// ---------------------------------------------
// Description: Standalone dockable moodboard (3-column drag-and-drop thumbnail grid with 1-click
// enable/mute and role cycle) plus compact Brand Kit swatches & typography tags.

import { ImagePlus, Layers, Plus, Type, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useT, useTr } from '../../../lib/i18n'
import { fileToDataUrl } from '../../../lib/localFiles'
import type { ReferenceSlot } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'

const ROLE_CYCLE: readonly ReferenceSlot['role'][] = ['subject', 'style', 'texture', 'layout']
const ROLE_LABEL: Record<ReferenceSlot['role'], string> = {
	subject: 'Subj',
	style: 'Styl',
	texture: 'Tex',
	layout: 'Lay'
}

export function RefsBrandTab() {
	const tr = useTr()
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const brushColor = useStudioStore((s) => s.brushColor)
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const addReference = useStudioStore((s) => s.addReference)
	const removeReference = useStudioStore((s) => s.removeReference)
	const toggleReference = useStudioStore((s) => s.toggleReference)
	const updateReferenceRole = useStudioStore((s) => s.updateReferenceRole)
	const addSwatch = useStudioStore((s) => s.addSwatch)
	const removeSwatch = useStudioStore((s) => s.removeSwatch)
	const addBrandFont = useStudioStore((s) => s.addBrandFont)
	const removeBrandFont = useStudioStore((s) => s.removeBrandFont)
	const setBrush = useStudioStore((s) => s.setBrush)

	const [addingSwatch, setAddingSwatch] = useState(false)
	const [newSwatchHex, setNewSwatchHex] = useState(eyedropperHex || brushColor || '#c4681e')
	const [newSwatchName, setNewSwatchName] = useState('')
	const [addingFont, setAddingFont] = useState(false)
	const [newFontName, setNewFontName] = useState('')
	const [dragOver, setDragOver] = useState(false)
	const refUploadRef = useRef<HTMLInputElement>(null)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)
	const enabledRefCount = activeDoc.references.filter((r) => r.enabled).length

	const handleRefFiles = async (files: FileList | null) => {
		if (!files) return
		for (const file of Array.from(files)) {
			if (!file.type.startsWith('image/')) continue
			const dataUrl = await fileToDataUrl(file)
			addReference({
				label: file.name.replace(/\.[^.]+$/, ''),
				role: 'style',
				dataUrl,
				enabled: true
			})
		}
	}

	const commitSwatch = () => {
		const hex = newSwatchHex || '#c4681e'
		addSwatch(newSwatchName.trim() || hex.toUpperCase(), hex)
		setNewSwatchName('')
		setAddingSwatch(false)
	}

	const commitFont = () => {
		if (newFontName.trim()) {
			addBrandFont(newFontName.trim())
			setNewFontName('')
		}
		setAddingFont(false)
	}

	return (
		<div className="space-y-2.5 text-[11px]">
			{/* Visual Moodboard Grid */}
			<div
				onDragOver={(e) => {
					e.preventDefault()
					setDragOver(true)
				}}
				onDragLeave={() => setDragOver(false)}
				onDrop={(e) => {
					e.preventDefault()
					setDragOver(false)
					void handleRefFiles(e.dataTransfer.files)
				}}
				className={`space-y-1.5 rounded-md border p-1.5 transition-colors ${
					dragOver ? 'border-accent bg-accent-soft/50' : 'border-border-subtle bg-well/35'
				}`}
			>
				<div className="flex items-center justify-between gap-1 px-0.5">
					<span className="text-ink-muted text-[9.5px] font-semibold tracking-wide uppercase">
						{t('referencesTitle')} · {enabledRefCount}/14
					</span>
					<div className="flex items-center gap-1">
						{selectedLayer?.srcDataUrl && activeDoc.references.length < 14 && (
							<button
								type="button"
								title={t('captureLayerRef')}
								onClick={() =>
									addReference({
										label: selectedLayer.name,
										role: 'subject',
										dataUrl: selectedLayer.srcDataUrl!,
										enabled: true
									})
								}
								className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-medium"
							>
								<Layers className="h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('+ Layer')}</span>
							</button>
						)}
						{activeDoc.references.length < 14 && (
							<button
								type="button"
								onClick={() => refUploadRef.current?.click()}
								className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-1 rounded px-1.5 text-[9.5px] font-medium"
							>
								<ImagePlus className="h-2.5 w-2.5" aria-hidden="true" />
								<span>{tr('+ Image')}</span>
							</button>
						)}
					</div>
					<input
						ref={refUploadRef}
						type="file"
						accept="image/*"
						multiple
						className="hidden"
						onChange={(e) => {
							void handleRefFiles(e.target.files)
							e.target.value = ''
						}}
					/>
				</div>

				{activeDoc.references.length > 0 ? (
					<div className="grid grid-cols-3 gap-1.5">
						{activeDoc.references.map((refSlot) => {
							const nextRole =
								ROLE_CYCLE[(ROLE_CYCLE.indexOf(refSlot.role) + 1) % ROLE_CYCLE.length]!
							return (
								<div
									key={refSlot.id}
									className={`group bg-surface relative aspect-square overflow-hidden rounded border transition-opacity ${
										refSlot.enabled
											? 'border-border-subtle'
											: 'border-border-subtle/50 opacity-40 grayscale'
									}`}
								>
									<button
										type="button"
										onClick={() => toggleReference(refSlot.id)}
										title={`${refSlot.label} (${refSlot.role}) — click to ${refSlot.enabled ? 'mute' : 'enable'}`}
										className="block h-full w-full"
									>
										<img
											src={refSlot.dataUrl}
											alt={refSlot.label}
											className="h-full w-full object-cover"
										/>
									</button>
									<button
										type="button"
										onClick={() => updateReferenceRole(refSlot.id, nextRole)}
										title={`Role: ${refSlot.role} — click to cycle`}
										className="bg-panel/85 text-ink hover:bg-accent hover:text-on-accent absolute bottom-1 left-1 rounded px-1 py-px text-[8.5px] font-semibold uppercase backdrop-blur-xs transition-colors"
									>
										{ROLE_LABEL[refSlot.role]}
									</button>
									<button
										type="button"
										aria-label={`Remove ${refSlot.label}`}
										title={tr('Remove reference')}
										onClick={() => removeReference(refSlot.id)}
										className="bg-panel/85 text-ink-muted hover:text-danger absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-100"
									>
										<X className="h-2.5 w-2.5" aria-hidden="true" />
									</button>
								</div>
							)
						})}
					</div>
				) : (
					<button
						type="button"
						onClick={() => refUploadRef.current?.click()}
						className="border-border-subtle/80 text-ink-faint hover:text-ink hover:bg-hover/40 flex h-12 w-full items-center justify-center gap-1.5 rounded border border-dashed text-[10px] transition-colors"
					>
						<ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
						<span>{tr('Drop or add reference images')}</span>
					</button>
				)}
			</div>

			{/* Compact Brand Kit: Swatches + Typography */}
			<div className="border-border-subtle space-y-2 border-t pt-2">
				<div className="flex items-center justify-between">
					<span className="text-ink-muted text-[9.5px] font-semibold tracking-wide uppercase">
						{t('brandKitTitle')}
					</span>
					<div className="flex items-center gap-1">
						<button
							type="button"
							title={t('addSwatch')}
							onClick={() => {
								setNewSwatchHex(eyedropperHex || brushColor || '#c4681e')
								setAddingSwatch((v) => !v)
							}}
							className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-0.5 rounded px-1.5 text-[9.5px]"
						>
							<Plus className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Swatch')}</span>
						</button>
						<button
							type="button"
							title={t('addFont')}
							onClick={() => setAddingFont((v) => !v)}
							className="text-ink-muted hover:bg-hover hover:text-ink flex h-5 items-center gap-0.5 rounded px-1.5 text-[9.5px]"
						>
							<Type className="h-2.5 w-2.5" aria-hidden="true" />
							<span>{tr('Font')}</span>
						</button>
					</div>
				</div>

				{activeDoc.brandKit.swatches.length > 0 && (
					<div className="flex flex-wrap gap-1">
						{activeDoc.brandKit.swatches.map((sw) => (
							<div
								key={sw.id}
								className="group bg-surface border-border-subtle flex items-center gap-1 rounded border py-0.5 pr-1 pl-1 text-[10px]"
							>
								<button
									type="button"
									title={`Use ${sw.name} (${sw.hex}) as active brush color`}
									onClick={() => setBrush({ color: sw.hex })}
									className="flex items-center gap-1"
								>
									<span
										className="border-border-strong inline-block h-3 w-3 rounded-[3px] border"
										style={{ backgroundColor: sw.hex }}
									/>
									<span className="font-mono-num text-ink-muted text-[9.5px]">
										{sw.hex.toUpperCase()}
									</span>
								</button>
								<button
									type="button"
									aria-label={`Remove ${sw.name}`}
									onClick={() => removeSwatch(sw.id)}
									className="text-ink-faint hover:text-danger ml-0.5 opacity-60 group-hover:opacity-100"
								>
									<X className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
							</div>
						))}
					</div>
				)}

				{addingSwatch && (
					<div className="flex items-center gap-1">
						<input
							type="color"
							value={newSwatchHex}
							onChange={(e) => setNewSwatchHex(e.target.value)}
							className="h-6 w-7 shrink-0 cursor-pointer border-0 bg-transparent"
						/>
						<input
							type="text"
							placeholder={tr('Name (optional)')}
							value={newSwatchName}
							onChange={(e) => setNewSwatchName(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') commitSwatch()
								if (e.key === 'Escape') setAddingSwatch(false)
							}}
							autoFocus
							className="bg-surface border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						/>
						<button
							type="button"
							onClick={commitSwatch}
							className="ds-btn ds-btn-secondary h-6 px-2 text-[10px]"
						>
							{tr('Add')}
						</button>
					</div>
				)}

				{activeDoc.brandKit.fonts.length > 0 && (
					<div className="flex flex-wrap gap-1">
						{activeDoc.brandKit.fonts.map((font) => (
							<span
								key={font}
								className="bg-surface border-border-subtle inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px]"
							>
								<span>{font}</span>
								<button
									type="button"
									aria-label={`Remove font ${font}`}
									onClick={() => removeBrandFont(font)}
									className="text-ink-faint hover:text-danger"
								>
									<X className="h-2.5 w-2.5" aria-hidden="true" />
								</button>
							</span>
						))}
					</div>
				)}

				{addingFont && (
					<div className="flex items-center gap-1">
						<input
							type="text"
							placeholder={tr('Font family…')}
							value={newFontName}
							onChange={(e) => setNewFontName(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') commitFont()
								if (e.key === 'Escape') setAddingFont(false)
							}}
							autoFocus
							className="bg-surface border-border-subtle h-6 min-w-0 flex-1 rounded border px-1.5 text-[10.5px]"
						/>
						<button
							type="button"
							onClick={commitFont}
							className="ds-btn ds-btn-secondary h-6 px-2 text-[10px]"
						>
							{tr('Add')}
						</button>
					</div>
				)}
			</div>
		</div>
	)
}
