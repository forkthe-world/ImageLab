// Native Export <dialog>
// ----------------------
// Description: Exports flattened PNG/JPEG/WebP, .imagelab v1 ZIP archive, layered SVG, or all layers+maps ZIP.

import { strToU8, zipSync } from 'fflate'
import { Download, FileArchive, Layers, Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getEffectiveKey } from '../../lib/aiClient'
import { buildAovPackZip } from '../../lib/aovExport'
import { dataUrlToBytes } from '../../lib/container'
import { saveProjectContainerAsync } from '../../lib/containerClient'
import {
	computeScaledExportDims,
	formatByteSize,
	resampleBlobToScale,
	type ExportScale
} from '../../lib/exportUtils'
import { useT } from '../../lib/i18n'
import { saveBytesWithPicker } from '../../lib/localFiles'
import { estimateRequestCost, formatUsd } from '../../lib/pricing'
import { getActiveDocument, useStudioStore } from '../../store/studioStore'
import { useNativeDialog } from './useNativeDialog'
import { StudioSlider } from './StudioSlider'
import { getActiveCompositor } from './Viewport'

export function ExportDialog() {
	const t = useT()
	const open = useStudioStore((s) => s.exportOpen)
	const activeDoc = useStudioStore((s) => getActiveDocument(s))
	const settings = useStudioStore((s) => s.settings)
	const setExportOpen = useStudioStore((s) => s.setExportOpen)
	const setSettingsOpen = useStudioStore((s) => s.setSettingsOpen)
	const executeAiAction = useStudioStore((s) => s.executeAiAction)
	const setStatusMessage = useStudioStore((s) => s.setStatusMessage)
	const hasKey = Boolean(getEffectiveKey(settings.provider, settings))

	const dialogRef = useRef<HTMLDialogElement>(null)
	useNativeDialog(dialogRef, open, () => setExportOpen(false))

	const [format, setFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png')
	const [quality, setQuality] = useState(0.92)
	const [scale, setScale] = useState<ExportScale>(1)
	const [transparentBg, setTransparentBg] = useState(true)
	const [busy, setBusy] = useState(false)
	const [previewUrl, setPreviewUrl] = useState<string | null>(null)
	const [previewBytes, setPreviewBytes] = useState<number | null>(null)
	const [previewLoading, setPreviewLoading] = useState(false)

	const baseName =
		activeDoc.name.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase() || 'imagelab_export'
	const outDims = computeScaledExportDims(activeDoc.width, activeDoc.height, scale)

	const renderExportBlob = async (targetScale: ExportScale): Promise<Blob | null> => {
		const comp = getActiveCompositor()
		if (!comp) return null
		const blob = await comp.exportCompositedBlob(activeDoc, format, quality, transparentBg)
		if (targetScale === 1) return blob
		const dims = computeScaledExportDims(activeDoc.width, activeDoc.height, targetScale)
		return resampleBlobToScale(blob, dims.width, dims.height, format, quality)
	}

	useEffect(() => {
		if (!open) {
			setPreviewUrl((prev) => {
				if (prev) URL.revokeObjectURL(prev)
				return null
			})
			setPreviewBytes(null)
			return
		}
		let cancelled = false
		setPreviewLoading(true)
		const timer = window.setTimeout(() => {
			void (async () => {
				try {
					const blob = await renderExportBlob(scale)
					if (cancelled || !blob) return
					const nextUrl = URL.createObjectURL(blob)
					setPreviewUrl((prev) => {
						if (prev) URL.revokeObjectURL(prev)
						return nextUrl
					})
					setPreviewBytes(blob.size)
				} finally {
					if (!cancelled) setPreviewLoading(false)
				}
			})()
		}, 180)
		return () => {
			cancelled = true
			window.clearTimeout(timer)
		}
	}, [open, format, quality, transparentBg, scale, activeDoc.id, activeDoc.modifiedAt])

	const handleExportRaster = async () => {
		setBusy(true)
		try {
			const blob = await renderExportBlob(scale)
			if (!blob) return
			const bytes = new Uint8Array(await blob.arrayBuffer())
			const ext = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg'
			const scaleSuffix = scale === 1 ? '' : `@${scale}x`
			await saveBytesWithPicker(`${baseName}${scaleSuffix}.${ext}`, bytes, 'Image Export', format, [
				`.${ext}`
			])
			setStatusMessage(`Exported ${baseName}${scaleSuffix}.${ext}`)
			dialogRef.current?.close()
		} finally {
			setBusy(false)
		}
	}

	const handleExportContainer = async () => {
		setBusy(true)
		try {
			const bytes = await saveProjectContainerAsync(activeDoc)
			await saveBytesWithPicker(
				`${baseName}.imagelab`,
				bytes,
				'ImageLab Project Archive',
				'application/vnd.imagelab+zip',
				['.imagelab']
			)
			setStatusMessage(`Saved ${baseName}.imagelab`)
			dialogRef.current?.close()
		} finally {
			setBusy(false)
		}
	}

	const handleExportSvg = async () => {
		const parts: string[] = [
			`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${activeDoc.width} ${activeDoc.height}" width="${activeDoc.width}" height="${activeDoc.height}">`
		]
		if (activeDoc.backgroundColor !== 'transparent') {
			parts.push(
				`\t<rect width="${activeDoc.width}" height="${activeDoc.height}" fill="${activeDoc.backgroundColor}" />`
			)
		}
		for (const layer of activeDoc.layers) {
			if (!layer.visible) continue
			if (layer.kind === 'text' && layer.textStyle) {
				const ts = layer.textStyle
				const anchor = ts.align === 'center' ? 'middle' : ts.align === 'right' ? 'end' : 'start'
				const tx =
					ts.align === 'center'
						? layer.x + layer.width * 0.5
						: ts.align === 'right'
							? layer.x + layer.width
							: layer.x
				const safeText = ts.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
				parts.push(
					`\t<text x="${tx}" y="${layer.y + ts.fontSize}" font-family="${ts.fontFamily}" font-size="${ts.fontSize}" font-weight="${ts.fontWeight}" fill="${ts.color}" text-anchor="${anchor}" opacity="${layer.opacity}">${safeText}</text>`
				)
			} else if (layer.srcDataUrl) {
				parts.push(
					`\t<image href="${layer.srcDataUrl}" x="${layer.x}" y="${layer.y}" width="${layer.width * layer.scaleX}" height="${layer.height * layer.scaleY}" opacity="${layer.opacity}" />`
				)
			}
		}
		parts.push('</svg>')
		const bytes = strToU8(parts.join('\n'))
		await saveBytesWithPicker(`${baseName}.svg`, bytes, 'Layered SVG', 'image/svg+xml', ['.svg'])
		setStatusMessage(`Exported ${baseName}.svg`)
		dialogRef.current?.close()
	}

	const handleExportLayersZip = async () => {
		setBusy(true)
		try {
			const files: Record<string, Uint8Array> = {}
			activeDoc.layers.forEach((layer, idx) => {
				const prefix = `${String(idx + 1).padStart(2, '0')}_${layer.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}`
				if (layer.srcDataUrl) {
					const p = dataUrlToBytes(layer.srcDataUrl)
					files[`${prefix}.${p.ext}`] = p.bytes
				}
				if (layer.perception.normalDataUrl) {
					const p = dataUrlToBytes(layer.perception.normalDataUrl)
					files[`${prefix}_normals.${p.ext}`] = p.bytes
				}
				if (layer.perception.depthDataUrl) {
					const p = dataUrlToBytes(layer.perception.depthDataUrl)
					files[`${prefix}_depth.${p.ext}`] = p.bytes
				}
				if (layer.maskDataUrl) {
					const p = dataUrlToBytes(layer.maskDataUrl)
					files[`${prefix}_mask.${p.ext}`] = p.bytes
				}
			})
			const zipBytes = zipSync(files, { level: 6 })
			await saveBytesWithPicker(
				`${baseName}_layers.zip`,
				zipBytes,
				'ZIP Archive',
				'application/zip',
				['.zip']
			)
			setStatusMessage(`Exported ${baseName}_layers.zip`)
			dialogRef.current?.close()
		} finally {
			setBusy(false)
		}
	}

	const handleExportAovPack = async () => {
		const comp = getActiveCompositor()
		if (!comp) return
		setBusy(true)
		try {
			const beautyBlob = await comp.exportCompositedBlob(activeDoc, 'image/png', 1, transparentBg)
			const unlitDoc = { ...activeDoc, relight: { ...activeDoc.relight, enabled: false } }
			const unlitBlob = await comp.exportCompositedBlob(unlitDoc, 'image/png', 1, transparentBg)
			const beautyBytes = new Uint8Array(await beautyBlob.arrayBuffer())
			const unlitBytes = new Uint8Array(await unlitBlob.arrayBuffer())
			const zipBytes = buildAovPackZip(activeDoc, beautyBytes, unlitBytes)
			await saveBytesWithPicker(
				`${baseName}-aov-pack.zip`,
				zipBytes,
				'AOV Render-Pass Pack',
				'application/zip',
				['.zip']
			)
			setStatusMessage(`Exported ${baseName}-aov-pack.zip`)
			dialogRef.current?.close()
		} finally {
			setBusy(false)
		}
	}

	return (
		<dialog
			ref={dialogRef}
			closedby="any"
			aria-labelledby="export-dialog-title"
			className="w-[460px]"
		>
			<div className="border-border-subtle flex items-center justify-between border-b px-4 py-3">
				<h1 id="export-dialog-title" className="font-heading text-base">
					{t('exportTitle')}
				</h1>
				<button
					type="button"
					aria-label={t('close')}
					onClick={() => dialogRef.current?.close()}
					className="hover:bg-hover rounded p-1"
				>
					<X className="h-4 w-4" aria-hidden="true" />
				</button>
			</div>

			<div className="space-y-4 p-4 text-xs">
				<div className="bg-panel border-border-subtle space-y-3 rounded border p-3">
					{/* Live Preview + File Size Readout */}
					<div className="bg-surface border-border-subtle flex items-center gap-3 rounded border p-2">
						<div className="checker-bg border-border-subtle flex h-24 w-28 shrink-0 items-center justify-center overflow-hidden rounded border">
							{previewUrl ? (
								<img
									src={previewUrl}
									alt={t('exportPreview')}
									className="h-full w-full object-contain"
								/>
							) : (
								<span className="text-ink-faint text-[10px]">
									{previewLoading ? 'Rendering…' : t('exportPreview')}
								</span>
							)}
						</div>
						<div className="min-w-0 flex-1 space-y-1">
							<div className="text-ink-muted text-[10px] font-semibold uppercase">
								{t('exportPreview')}
							</div>
							<div className="font-mono-num text-xs font-semibold">
								{outDims.width} × {outDims.height} px
							</div>
							<div className="font-mono-num text-ink-muted flex items-center gap-2 text-[11px]">
								<span className="uppercase">{format.split('/')[1]}</span>
								<span>·</span>
								<span className="text-accent font-semibold">
									{previewLoading
										? 'Calculating…'
										: previewBytes !== null
											? formatByteSize(previewBytes)
											: '—'}
								</span>
							</div>
						</div>
					</div>

					<div className="grid grid-cols-2 gap-3">
						<label className="space-y-1">
							<span className="text-ink-muted block font-medium">{t('exportFormat')}</span>
							<select
								value={format}
								onChange={(e) =>
									setFormat(e.target.value as 'image/png' | 'image/jpeg' | 'image/webp')
								}
								className="bg-surface border-border-strong w-full rounded border px-2 py-1.5"
							>
								<option value="image/png">PNG (Lossless)</option>
								<option value="image/webp">WebP</option>
								<option value="image/jpeg">JPEG</option>
							</select>
						</label>
						<div className="space-y-1">
							<span className="text-ink-muted block font-medium">{t('exportQuality')}</span>
							<StudioSlider
								ariaLabel={t('exportQuality')}
								value={quality}
								defaultValue={0.92}
								min={0.5}
								max={1}
								step={0.02}
								displayScale={100}
								decimals={0}
								unit="%"
								disabled={format === 'image/png'}
								onChange={(v) => setQuality(v)}
								className="mt-1 flex items-center gap-2 text-[11px]"
								readoutClassName="font-mono-num w-9 text-right"
							/>
						</div>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2">
						<div className="flex items-center gap-2">
							<span className="text-ink-muted font-medium">{t('exportScale')}</span>
							<div role="group" aria-label={t('exportScale')} className="ds-segmented">
								{([0.5, 1, 2] as const).map((sc) => (
									<button
										key={sc}
										type="button"
										aria-pressed={scale === sc}
										onClick={() => setScale(sc)}
										className="ds-segmented-btn px-2 text-[10.5px]"
									>
										{sc}×
									</button>
								))}
							</div>
						</div>
						{format !== 'image/jpeg' && (
							<label className="flex items-center gap-2">
								<input
									type="checkbox"
									checked={transparentBg}
									onChange={(e) => setTransparentBg(e.target.checked)}
								/>
								<span>{t('transparentRgba')}</span>
							</label>
						)}
					</div>

					<button
						type="button"
						disabled={busy}
						onClick={() => void handleExportRaster()}
						className="bg-accent text-on-accent flex w-full items-center justify-center gap-2 rounded py-2 font-medium"
					>
						<Download className="h-3.5 w-3.5" aria-hidden="true" />
						<span>
							{t('exportDownload')} ({outDims.width}×{outDims.height})
						</span>
					</button>
				</div>

				<div className="space-y-2">
					<button
						type="button"
						disabled={busy}
						onClick={() => void handleExportContainer()}
						className="bg-panel border-border-strong hover:bg-hover flex w-full items-center gap-2 rounded border px-3 py-2 text-left"
					>
						<FileArchive className="text-amber h-4 w-4 shrink-0" aria-hidden="true" />
						<span>{t('exportContainer')}</span>
					</button>
					<button
						type="button"
						disabled={busy}
						onClick={() => void handleExportSvg()}
						className="bg-panel border-border-strong hover:bg-hover flex w-full items-center gap-2 rounded border px-3 py-2 text-left"
					>
						<Layers className="text-accent h-4 w-4 shrink-0" aria-hidden="true" />
						<span>{t('exportSvg')}</span>
					</button>
					<button
						type="button"
						disabled={busy}
						onClick={() => void handleExportLayersZip()}
						className="bg-panel border-border-strong hover:bg-hover flex w-full items-center gap-2 rounded border px-3 py-2 text-left"
					>
						<FileArchive className="text-emerald h-4 w-4 shrink-0" aria-hidden="true" />
						<span>{t('exportLayersZip')}</span>
					</button>
					<button
						type="button"
						disabled={busy}
						onClick={() => void handleExportAovPack()}
						className="bg-panel border-border-strong hover:bg-hover flex w-full items-center gap-2 rounded border px-3 py-2 text-left"
					>
						<FileArchive className="text-accent h-4 w-4 shrink-0" aria-hidden="true" />
						<div>
							<div>{t('aovPackZip')}</div>
							<div className="text-ink-muted text-[10px]">{t('aovPackDesc')}</div>
						</div>
					</button>
				</div>

				{/* Optional AI Upscale before Export */}
				<div className="bg-panel border-border-subtle space-y-2 rounded border p-3">
					<div className="flex items-center gap-1.5 font-medium">
						<Sparkles className="text-amber h-3.5 w-3.5" aria-hidden="true" />
						<span>{t('aiUpscaleTitle')}</span>
					</div>
					{hasKey ? (
						<div className="grid grid-cols-3 gap-2">
							{(['2K', '4K', '8K'] as const).map((tier) => {
								const cost = estimateRequestCost({
									resolution: tier,
									layerCount: 1,
									effort: 'minimal',
									webSearch: false
								})
								return (
									<button
										key={tier}
										type="button"
										disabled={busy}
										onClick={() => {
											dialogRef.current?.close()
											void executeAiAction({
												action: 'upscale',
												prompt: '',
												resolution: tier,
												aspectRatio: activeDoc.aspectRatio,
												transparent: false,
												effort: 'minimal',
												webSearch: false,
												continueConversation: false,
												bytePreserveMask: false
											})
										}}
										className="bg-surface border-border-strong hover:bg-hover rounded border py-1.5 text-center"
									>
										<div className="font-semibold">{tier}</div>
										<div className="font-mono-num text-amber text-[10px]">~{formatUsd(cost)}</div>
									</button>
								)
							})}
						</div>
					) : (
						<button
							type="button"
							onClick={() => {
								dialogRef.current?.close()
								setSettingsOpen(true)
							}}
							className="text-amber underline"
						>
							{t('openSettingsForKeys')}
						</button>
					)}
				</div>
			</div>
		</dialog>
	)
}
