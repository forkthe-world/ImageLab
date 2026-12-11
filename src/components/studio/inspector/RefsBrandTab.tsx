// References & Brand Kit Inspector Tab
// ------------------------------------
// Description: Manages up to 14 Nano Banana 3 visual reference slots (subject/style/texture/layout)
// and pinned Brand Kit color swatches & typography.

import { Palette, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useT } from '../../../lib/i18n'
import { fileToDataUrl } from '../../../lib/localFiles'
import type { ReferenceSlot } from '../../../lib/types'
import { getActiveDocument, useStudioStore } from '../../../store/studioStore'

export function RefsBrandTab() {
	const t = useT()
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const eyedropperHex = useStudioStore((s) => s.eyedropperHex)
	const addReference = useStudioStore((s) => s.addReference)
	const removeReference = useStudioStore((s) => s.removeReference)
	const toggleReference = useStudioStore((s) => s.toggleReference)
	const updateReferenceRole = useStudioStore((s) => s.updateReferenceRole)
	const addSwatch = useStudioStore((s) => s.addSwatch)
	const removeSwatch = useStudioStore((s) => s.removeSwatch)
	const addBrandFont = useStudioStore((s) => s.addBrandFont)

	const [newSwatchHex, setNewSwatchHex] = useState('#c4681e')
	const [newSwatchName, setNewSwatchName] = useState('Accent')
	const [newFontName, setNewFontName] = useState('')
	const refUploadRef = useRef<HTMLInputElement>(null)

	const selectedLayer = activeDoc.layers.find((l) => l.id === activeDoc.selectedLayerId)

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

	return (
		<div className="space-y-3">
			<div className="flex items-center justify-between">
				<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
					{t('referencesTitle')} ({activeDoc.references.length}/14)
				</h3>
				<div className="flex gap-1">
					{selectedLayer?.srcDataUrl && (
						<button
							type="button"
							onClick={() =>
								addReference({
									label: selectedLayer.name,
									role: 'subject',
									dataUrl: selectedLayer.srcDataUrl!,
									enabled: true
								})
							}
							className="bg-surface border-border-subtle hover:bg-hover rounded border px-1.5 py-0.5 text-[10px]"
						>
							{t('captureLayerRef')}
						</button>
					)}
					<button
						type="button"
						onClick={() => refUploadRef.current?.click()}
						className="bg-accent text-on-accent flex items-center gap-1 rounded px-2 py-0.5 text-[10px]"
					>
						<Upload className="h-3 w-3" aria-hidden="true" />
						<span>{t('addReference')}</span>
					</button>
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

			<div className="space-y-1.5">
				{activeDoc.references.map((refSlot) => (
					<div
						key={refSlot.id}
						className="bg-surface border-border-subtle flex items-center gap-2 rounded border p-1.5"
					>
						<input
							type="checkbox"
							checked={refSlot.enabled}
							onChange={() => toggleReference(refSlot.id)}
						/>
						<img src={refSlot.dataUrl} alt="" className="h-8 w-8 rounded object-cover" />
						<div className="min-w-0 flex-1">
							<div className="truncate text-[11px] font-medium">{refSlot.label}</div>
							<select
								value={refSlot.role}
								onChange={(e) =>
									updateReferenceRole(refSlot.id, e.target.value as ReferenceSlot['role'])
								}
								className="bg-panel border-border-subtle mt-0.5 rounded border px-1 py-0 text-[10px]"
							>
								<option value="subject">subject</option>
								<option value="style">style</option>
								<option value="texture">texture</option>
								<option value="layout">layout</option>
							</select>
						</div>
						<button
							type="button"
							onClick={() => removeReference(refSlot.id)}
							className="text-danger p-1"
						>
							<Trash2 className="h-3 w-3" aria-hidden="true" />
						</button>
					</div>
				))}
			</div>

			<div className="border-border-subtle space-y-2 border-t pt-2">
				<div className="flex items-center gap-1.5">
					<Palette className="text-ink-muted h-3.5 w-3.5" aria-hidden="true" />
					<h3 className="text-ink-muted text-[10px] font-semibold uppercase">
						{t('brandKitTitle')}
					</h3>
				</div>

				<div className="flex flex-wrap gap-1.5">
					{activeDoc.brandKit.swatches.map((sw) => (
						<div
							key={sw.id}
							className="bg-surface border-border-subtle flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
						>
							<span
								className="inline-block h-3 w-3 rounded-full"
								style={{ backgroundColor: sw.hex }}
							/>
							<span>{sw.name}</span>
							<span className="text-ink-muted font-mono text-[10px]">{sw.hex}</span>
							<button
								type="button"
								onClick={() => removeSwatch(sw.id)}
								className="text-ink-faint hover:text-danger ml-0.5"
							>
								×
							</button>
						</div>
					))}
				</div>

				<div className="flex items-center gap-1">
					<input
						type="color"
						value={eyedropperHex || newSwatchHex}
						onChange={(e) => setNewSwatchHex(e.target.value)}
						className="h-6 w-7 border-0 bg-transparent"
					/>
					<input
						type="text"
						value={newSwatchName}
						onChange={(e) => setNewSwatchName(e.target.value)}
						className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
					/>
					<button
						type="button"
						onClick={() => addSwatch(newSwatchName || 'Swatch', eyedropperHex || newSwatchHex)}
						className="bg-elevated hover:bg-hover rounded px-2 py-0.5 text-[11px]"
					>
						{t('addSwatch')}
					</button>
				</div>

				<div className="flex gap-1">
					<input
						type="text"
						placeholder="Font name…"
						value={newFontName}
						onChange={(e) => setNewFontName(e.target.value)}
						className="bg-surface border-border-subtle flex-1 rounded border px-1.5 py-0.5 text-[11px]"
					/>
					<button
						type="button"
						onClick={() => {
							if (newFontName.trim()) {
								addBrandFont(newFontName.trim())
								setNewFontName('')
							}
						}}
						className="bg-elevated hover:bg-hover rounded px-2 py-0.5 text-[11px]"
					>
						{t('addFont')}
					</button>
				</div>
			</div>
		</div>
	)
}

