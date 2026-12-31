import { AiClientError, analyzeStyleBibleViaAi, runNanoBanana } from '../../lib/aiClient'
import {
	buildDerivedAiFilterLayer,
	collectInheritedArtboardPerception,
	insertAiFilterLayerAbove
} from '../../lib/aiLayerStack'
import { requestStudioConfirm } from '../../lib/confirmDialog'
import { translatePhrase } from '../../lib/i18n/core'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import { buildDomainGuidedPrompt, DOMAIN_PROFILES } from '../../lib/domainProfiles'
import { makeId } from '../../lib/id'
import { nextDerivedLayerName, nextNumberedLayerName } from '../../lib/layerNaming'
import { rasterizeVisibleAiGuides } from '../../lib/layerRasterize'
import { estimateModelImageCostUsd, formatShortModelLabel } from '../../lib/openRouterModels'
import {
	decodeDataUrlToRgba,
	encodeRgbaToDataUrl,
	processCellGridRgba,
	synthesizeIdleBreathingStripRgba
} from '../../lib/pixelPipeline'
import {
	alphaBufferToMaskPngDataUrl,
	buildExpandedSourceDataUrl,
	buildOutpaintExpandPlan,
	computeHighResRoiCrop,
	dilateSelectionMaskForRemoval,
	isCropExpandingCanvas
} from '../../lib/magicOps'
import { applyAlphaLockPreserve, applyBytePreservingMask } from '../../lib/maskComposite'
import {
	autoAlignImageToSource,
	autoAlignPerceptionMap,
	convertUvTransformToLayerBox,
	DEFAULT_PERCEPTION_TRANSFORM,
	pickClosestAspectRatio,
	prepareAlignedSource,
	preparePerceptionSource,
	remapPerceptionTransformBetweenBoxes,
	resolveExplodeBackgroundTransform,
	unpadImageResult,
	unpadPerceptionResult,
	type LayerBox
} from '../../lib/perceptionAlign'
import { computeCanvasDims, estimateRequestCost, formatUsd } from '../../lib/pricing'
import {
	buildGenerativeExpandPrompt,
	buildMagicRemovePrompt,
	summarizeRelightScene
} from '../../lib/prompts'
import { rasterizeSelectionToAlpha } from '../../lib/selectionMask'
import {
	createMaskFromSegmentationClick,
	extractCutoutDataUrlFromMask
} from '../../lib/segmentationMask'
import { extractEditableSvgLayers } from '../../lib/svgParser'
import type {
	ApiSettings,
	BatchCandidate,
	BlendMode,
	IntrinsicPbrMapKind,
	Layer,
	LayerPixelSpec,
	PerceptionUvTransform,
	ReferenceSlot,
	UsageLedgerEntry,
	ViewChannel
} from '../../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc, updateDocById } from '../studioHelpers'
import type { StudioSliceCreator, StudioState } from '../studioTypes'

export type AiSlice = Pick<
	StudioState,
	| 'autoAlignLayerPerception'
	| 'autoAlignLayerToReference'
	| 'copyPerceptionMaps'
	| 'generatePerceptionMapsBatch'
	| 'generatePbrMap'
	| 'generateFullPbrPack'
	| 'runRelightPolish'
	| 'runMagicObjectRemoval'
	| 'runGenerativeExpand'
	| 'applySegmentationPick'
	| 'abortActiveJob'
	| 'executeAiAction'
	| 'analyzeDocumentStyleBible'
	| 'runBatchGeneration'
	| 'promoteBatchCandidateToLayer'
	| 'reprocessLayerPixelSpec'
	| 'synthesizeLayerIdleStrip'
>

async function confirmPaidSpendIfNeeded(
	estimatedCostUsd: number,
	actionLabel: string,
	settings: ApiSettings
): Promise<boolean> {
	const threshold = settings.spendConfirmThresholdUsd ?? 0.25
	if (threshold <= 0 || estimatedCostUsd < threshold) return true
	const loc = settings.locale
	const decision = await requestStudioConfirm({
		title: translatePhrase(loc, 'Confirm API Spend'),
		message: translatePhrase(
			loc,
			'{action} is estimated at ~{cost} (threshold: {threshold}). Continue?',
			{
				action: actionLabel,
				cost: formatUsd(estimatedCostUsd),
				threshold: formatUsd(threshold)
			}
		),
		confirmLabel: translatePhrase(loc, 'Continue'),
		cancelLabel: translatePhrase(loc, 'Cancel')
	})
	return decision === 'confirm'
}

export const createAiSlice: StudioSliceCreator<AiSlice> = (set, get) => ({
	autoAlignLayerPerception: async (id, kind) => {
		const doc = getActiveDocument(get())
		const layer = doc.layers.find((l) => l.id === id)
		const mapUrl =
			kind === 'normals'
				? layer?.perception.normalDataUrl
				: kind === 'depth'
					? layer?.perception.depthDataUrl
					: layer?.perception.segmentationDataUrl
		if (!layer?.srcDataUrl || !mapUrl) return
		try {
			const res = await autoAlignPerceptionMap(layer.srcDataUrl, mapUrl, kind)
			if (res.applied) {
				set((s) =>
					updateDocById(s, doc.id, (curDoc) => {
						const field =
							kind === 'normals'
								? 'normalTransform'
								: kind === 'depth'
									? 'depthTransform'
									: 'segmentationTransform'
						const nextDoc = {
							...curDoc,
							layers: curDoc.layers.map((l) =>
								l.id === id ? { ...l, perception: { ...l.perception, [field]: res.transform } } : l
							),
							modifiedAt: Date.now()
						}
						return pushDocHistory(nextDoc, `Align ${kind}`, 'layer')
					})
				)
				const ox = (res.transform.offsetX * 100).toFixed(1)
				const oy = (res.transform.offsetY * 100).toFixed(1)
				get().showToast(`Aligned ${kind} (X:${ox}% Y:${oy}%)`, 'success')
			} else {
				get().showToast(`${kind} is already aligned`, 'info')
			}
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'Auto-align failed', 'error')
		}
	},

	autoAlignLayerToReference: async (layerId, refLayerId) => {
		if (layerId === refLayerId) return
		const doc = getActiveDocument(get())
		const layer = doc.layers.find((l) => l.id === layerId)
		const refLayer = doc.layers.find((l) => l.id === refLayerId)
		if (!layer?.srcDataUrl || !refLayer?.srcDataUrl) return
		try {
			const res = await autoAlignImageToSource(refLayer.srcDataUrl, layer.srcDataUrl)
			const refBox: LayerBox = {
				x: refLayer.x,
				y: refLayer.y,
				width: refLayer.width,
				height: refLayer.height,
				scaleX: refLayer.scaleX,
				scaleY: refLayer.scaleY,
				rotation: refLayer.rotation
			}
			const nextBox = convertUvTransformToLayerBox(
				refBox,
				res.applied ? res.transform : DEFAULT_PERCEPTION_TRANSFORM
			)
			const boxChanged =
				Math.abs(layer.x - nextBox.x) > 0.5 ||
				Math.abs(layer.y - nextBox.y) > 0.5 ||
				Math.abs(layer.width - nextBox.width) > 0.5 ||
				Math.abs(layer.height - nextBox.height) > 0.5 ||
				Math.abs(layer.scaleX - nextBox.scaleX) > 0.001 ||
				Math.abs(layer.scaleY - nextBox.scaleY) > 0.001 ||
				Math.abs(layer.rotation - nextBox.rotation) > 0.01

			if (!res.applied && !boxChanged) {
				get().showToast(`"${layer.name}" is already aligned to "${refLayer.name}"`, 'info')
				return
			}

			set((s) =>
				updateDocById(s, doc.id, (curDoc) => {
					const nextDoc = {
						...curDoc,
						layers: curDoc.layers.map((l) => (l.id === layerId ? { ...l, ...nextBox } : l)),
						modifiedAt: Date.now()
					}
					return pushDocHistory(nextDoc, 'Auto-Align Layer', 'layer')
				})
			)
			if (res.applied) {
				const ox = (res.transform.offsetX * 100).toFixed(1)
				const oy = (res.transform.offsetY * 100).toFixed(1)
				get().showToast(
					`Aligned "${layer.name}" to "${refLayer.name}" (X:${ox}% Y:${oy}%)`,
					'success'
				)
			} else {
				get().showToast(`Aligned "${layer.name}" to "${refLayer.name}"`, 'success')
			}
		} catch (err) {
			get().showToast(err instanceof Error ? err.message : 'Auto-align failed', 'error')
		}
	},

	copyPerceptionMaps: (fromLayerId, toLayerIds) => {
		const doc = getActiveDocument(get())
		const src = doc.layers.find((l) => l.id === fromLayerId)
		if (!src) return 0
		const hasNorm = Boolean(src.perception.normalDataUrl)
		const hasDepth = Boolean(src.perception.depthDataUrl)
		const hasSeg = Boolean(src.perception.segmentationDataUrl)
		if (!hasNorm && !hasDepth && !hasSeg) {
			get().showToast(`"${src.name}" has no 3D maps to copy`, 'info')
			return 0
		}

		const targetSet = new Set(toLayerIds.filter((tid) => tid !== fromLayerId))
		const validTargets = doc.layers.filter((l) => targetSet.has(l.id) && Boolean(l.srcDataUrl))
		if (validTargets.length === 0) return 0

		const fromBox: LayerBox = {
			x: src.x,
			y: src.y,
			width: src.width,
			height: src.height,
			scaleX: src.scaleX,
			scaleY: src.scaleY,
			rotation: src.rotation
		}
		const validIdSet = new Set(validTargets.map((l) => l.id))

		set((s) =>
			updateActiveDoc(s, (curDoc) => {
				const nextLayers = curDoc.layers.map((l) => {
					if (!validIdSet.has(l.id)) return l
					const toBox: LayerBox = {
						x: l.x,
						y: l.y,
						width: l.width,
						height: l.height,
						scaleX: l.scaleX,
						scaleY: l.scaleY,
						rotation: l.rotation
					}
					return {
						...l,
						perception: {
							...l.perception,
							...(hasNorm
								? {
										normalDataUrl: src.perception.normalDataUrl,
										normalTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.normalTransform
										)
									}
								: {}),
							...(hasDepth
								? {
										depthDataUrl: src.perception.depthDataUrl,
										depthTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.depthTransform
										)
									}
								: {}),
							...(hasSeg
								? {
										segmentationDataUrl: src.perception.segmentationDataUrl,
										segmentationTransform: remapPerceptionTransformBetweenBoxes(
											fromBox,
											toBox,
											src.perception.segmentationTransform
										)
									}
								: {})
						}
					}
				})
				const nextDoc = {
					...curDoc,
					layers: nextLayers,
					relight: hasNorm ? { ...curDoc.relight, enabled: true } : curDoc.relight,
					modifiedAt: Date.now()
				}
				return pushDocHistory(nextDoc, `Copy 3D Maps ×${validTargets.length}`, 'layer')
			})
		)
		get().showToast(
			`Copied 3D maps from "${src.name}" to ${validTargets.length} layer${validTargets.length === 1 ? '' : 's'} ($0)`,
			'success'
		)
		return validTargets.length
	},

	generatePerceptionMapsBatch: async (layerIds, kind, resolution = '1K') => {
		const initialState = get()
		if (initialState.busyJob) return
		const doc = getActiveDocument(initialState)
		const idSet = new Set(layerIds)
		const targets = doc.layers.filter((l) => idSet.has(l.id) && Boolean(l.srcDataUrl))
		if (targets.length === 0) {
			get().showToast('Select at least one raster layer first.', 'info')
			return
		}

		const estimatedTotal =
			estimateRequestCost({
				resolution,
				layerCount: 1,
				effort: 'minimal',
				webSearch: false,
				promptChars: 360
			}) * targets.length

		if (
			!(await confirmPaidSpendIfNeeded(
				estimatedTotal,
				`NB3 ${kind} ×${targets.length}`,
				initialState.settings
			))
		) {
			return
		}

		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		let completed = 0
		let totalCostUsd = 0

		try {
			for (let i = 0; i < targets.length; i++) {
				if (ac.signal.aborted) break
				const target = targets[i]
				const srcUrl = target.srcDataUrl
				if (!srcUrl) continue

				set({
					busyJob: {
						id: jobId,
						label: `NB3 ${kind} (${i + 1}/${targets.length}) · ${target.name}`,
						startedAt,
						estimatedCostUsd: estimatedTotal
					},
					abortController: ac,
					lastError: null
				})

				const prep = await preparePerceptionSource(srcUrl, kind)
				if (ac.signal.aborted) break
				const res = await runNanoBanana(
					{
						action: kind,
						prompt: '',
						aspectRatio: prep.aspectRatio,
						resolution,
						transparent: kind === 'depth' ? false : prep.hasAlpha,
						effort: 'minimal',
						webSearch: false,
						sourceImageDataUrl: prep.preparedDataUrl,
						sourcePadded: prep.padded,
						references: [],
						conversation: [],
						continueConversation: false
					},
					get().settings,
					ac.signal
				)
				const rawOut = res.images[0]?.dataUrl
				if (!rawOut) continue
				const unpadded = await unpadPerceptionResult(rawOut, prep, kind)
				let aligned: Awaited<ReturnType<typeof autoAlignPerceptionMap>> | null = null
				try {
					aligned = await autoAlignPerceptionMap(srcUrl, unpadded.dataUrl, kind)
				} catch {
					aligned = null
				}

				const ledgerEntry: UsageLedgerEntry = {
					id: makeId('use'),
					timestamp: new Date().toISOString(),
					action: kind,
					provider: res.providerUsed,
					model: res.modelUsed,
					resolution,
					imageCount: res.images.length,
					promptTokens: res.promptTokens,
					reasoningTokens: res.reasoningTokens,
					imageTokens: res.imageTokens,
					costUsd: res.costUsd,
					durationMs: res.durationMs,
					reasoningText: res.reasoningText
				}

				set((cur) => ({
					...updateDocById(cur, doc.id, (d) => {
						const nextDoc = {
							...d,
							layers: d.layers.map((l) =>
								l.id === target.id
									? {
											...l,
											perception: {
												...l.perception,
												...(kind === 'normals'
													? {
															normalDataUrl: unpadded.dataUrl,
															normalTransform: aligned?.applied ? aligned.transform : undefined
														}
													: {
															depthDataUrl: unpadded.dataUrl,
															depthTransform: aligned?.applied ? aligned.transform : undefined
														})
											}
										}
									: l
							),
							relight: kind === 'normals' ? { ...d.relight, enabled: true } : d.relight
						}
						return pushDocHistory(
							nextDoc,
							`NB3 ${kind} · ${target.name}`,
							'ai-perception',
							res.costUsd
						)
					}),
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6))
				}))

				completed++
				totalCostUsd += res.costUsd
			}

			const cancelled = ac.signal.aborted
			const msg = cancelled
				? `Cancelled ${kind} batch after ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
				: `Generated ${kind} for ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
			set({
				busyJob: null,
				abortController: null,
				toast: { id: Date.now(), message: msg, tone: cancelled ? 'info' : 'success' },
				statusMessage: msg
			})
		} catch (err) {
			const cancelled = ac.signal.aborted
			const msg = cancelled
				? `Cancelled ${kind} batch after ${completed}/${targets.length} layer(s) ($${totalCostUsd.toFixed(4)})`
				: err instanceof AiClientError
					? `${err.message} (${completed}/${targets.length} saved)`
					: err instanceof Error
						? err.message
						: 'Batch map generation failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: cancelled ? null : msg,
				toast: { id: Date.now(), message: msg, tone: cancelled ? 'info' : 'error' },
				statusMessage: msg
			})
		}
	},

	generatePbrMap: async (layerId, kind, resolution = '1K') => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.srcDataUrl) {
			st.showToast('Select a raster layer first.', 'info')
			return
		}
		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: kind === 'albedo' ? 'high' : 'minimal',
			webSearch: false,
			promptChars: 520
		})
		if (!(await confirmPaidSpendIfNeeded(est, `NB3 ${kind}`, st.settings))) return
		set({
			busyJob: {
				id: jobId,
				label: `NB3 ${kind} · ${target.name}`,
				startedAt,
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})
		try {
			const prep = await preparePerceptionSource(
				target.srcDataUrl,
				kind === 'albedo' ? 'normals' : 'depth'
			)
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}
			const res = await runNanoBanana(
				{
					action: kind,
					prompt: '',
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: kind === 'albedo' ? prep.hasAlpha : false,
					effort: kind === 'albedo' ? 'high' : 'minimal',
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					references: [],
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOut = res.images[0]?.dataUrl
			if (!rawOut) throw new Error(`No ${kind} map returned`)
			const unpadded = await unpadPerceptionResult(
				rawOut,
				prep,
				kind === 'albedo' ? 'normals' : 'depth'
			)
			let albedoTransform: PerceptionUvTransform | undefined
			if (kind === 'albedo') {
				try {
					const aligned = await autoAlignPerceptionMap(
						target.srcDataUrl,
						unpadded.dataUrl,
						'normals'
					)
					albedoTransform = aligned.applied ? aligned.transform : undefined
				} catch {
					albedoTransform = undefined
				}
			}
			const fieldMap: Record<IntrinsicPbrMapKind, keyof Layer['perception']> = {
				albedo: 'albedoDataUrl',
				roughness: 'roughnessDataUrl',
				metallic: 'metallicDataUrl',
				ao: 'aoDataUrl',
				emissive: 'emissiveDataUrl'
			}
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: kind,
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs
			}
			if (kind === 'albedo') {
				const newId = makeId('layer')
				set((cur) => ({
					...updateDocById(cur, doc.id, (d) => {
						const delightLayer = buildDerivedAiFilterLayer(target, {
							id: newId,
							name: `${target.name} · AI De-Light`,
							srcDataUrl: unpadded.dataUrl,
							width: target.width,
							height: target.height,
							preservePerception: true,
							perceptionOverride: {
								albedoDataUrl: unpadded.dataUrl,
								...(albedoTransform ? { albedoTransform } : {})
							}
						})
						const nextDoc = {
							...d,
							layers: insertAiFilterLayerAbove(d.layers, delightLayer, {
								anchorLayerId: target.id,
								hideLayerIds: [target.id]
							}),
							selectedLayerId: newId,
							relight: { ...d.relight, enabled: true }
						}
						return pushDocHistory(
							nextDoc,
							`NB3 AI De-Light · ${target.name}`,
							'ai-perception',
							res.costUsd
						)
					}),
					...(cur.activeDocId === doc.id ? { selectedLayerIds: [newId] } : {}),
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					busyJob: null,
					abortController: null,
					toast: {
						id: Date.now(),
						message: `AI De-Light layer ready · original hidden ($${res.costUsd.toFixed(4)})`,
						tone: 'success'
					}
				}))
				return
			}

			set((cur) => ({
				...updateDocById(cur, doc.id, (d) =>
					pushDocHistory(
						{
							...d,
							layers: d.layers.map((l) =>
								l.id === layerId
									? {
											...l,
											perception: {
												...l.perception,
												[fieldMap[kind]]: unpadded.dataUrl
											}
										}
									: l
							),
							relight: { ...d.relight, enabled: true }
						},
						`NB3 ${kind} · ${target.name}`,
						'ai-perception',
						res.costUsd
					)
				),
				usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
				sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
				busyJob: null,
				abortController: null,
				toast: {
					id: Date.now(),
					message: `Generated ${kind} ($${res.costUsd.toFixed(4)})`,
					tone: 'success'
				}
			}))
		} catch (err) {
			const msg = err instanceof Error ? err.message : `Failed to generate ${kind}`
			set({ busyJob: null, abortController: null, lastError: msg, statusMessage: msg })
		}
	},

	generateFullPbrPack: async (layerId, resolution = '1K') => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.srcDataUrl) return
		const missingIntrinsic: IntrinsicPbrMapKind[] = []
		if (!target.perception.albedoDataUrl) missingIntrinsic.push('albedo')
		if (!target.perception.roughnessDataUrl) missingIntrinsic.push('roughness')
		if (!target.perception.metallicDataUrl) missingIntrinsic.push('metallic')
		if (!target.perception.normalDataUrl) {
			await get().generatePerceptionMapsBatch([layerId], 'normals', resolution)
		}
		if (!target.perception.depthDataUrl) {
			await get().generatePerceptionMapsBatch([layerId], 'depth', resolution)
		}
		for (const k of missingIntrinsic) {
			await get().generatePbrMap(layerId, k, resolution)
		}
	},

	runRelightPolish: async (
		compositedPngDataUrl,
		resolution = '1K',
		unlitReferenceDataUrl,
		options
	) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		const polishEffort = options?.effort ?? 'minimal'
		const userPrompt = options?.userPrompt?.trim() || undefined
		const lockBackground = options?.lockBackground !== false
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: polishEffort,
			webSearch: false,
			promptChars: 560 + (userPrompt?.length ?? 0)
		})
		if (!(await confirmPaidSpendIfNeeded(est, 'NB3 Render Polish', st.settings))) return
		set({
			busyJob: {
				id: jobId,
				label: 'NB3 Render Polish',
				startedAt,
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})
		try {
			const prep = await prepareAlignedSource(compositedPngDataUrl)
			let refs: ReferenceSlot[] = []
			if (unlitReferenceDataUrl) {
				const refPrep = await prepareAlignedSource(unlitReferenceDataUrl)
				refs = [
					{
						id: 'relight-unlit-ref',
						label: 'Original unlit photo for identity, backdrop hue & texture',
						role: 'subject',
						dataUrl: refPrep.preparedDataUrl,
						enabled: true
					}
				]
			}
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}
			const sceneSummary = summarizeRelightScene(doc.relight, doc.depthFx)
			const res = await runNanoBanana(
				{
					action: 'relight-polish',
					prompt: sceneSummary,
					relightUserPrompt: userPrompt,
					relightLockBackground: lockBackground,
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: false,
					effort: polishEffort,
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					references: refs,
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOutUrl = res.images[0]?.dataUrl
			if (!rawOutUrl) throw new Error('Render Polish returned no image')
			const unpaddedPolish = await unpadImageResult(rawOutUrl, prep)
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: 'relight-polish',
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs
			}
			const newId = makeId('layer')
			set((cur) => ({
				...updateDocById(cur, doc.id, (d) => {
					const visibleIds = d.layers.filter((l) => l.visible).map((l) => l.id)
					const inheritedPerception = collectInheritedArtboardPerception(
						d.layers,
						d.selectedLayerId,
						d.width,
						d.height
					)
					const polishLayer = buildDerivedAiFilterLayer(undefined, {
						id: newId,
						name: 'NB3 Render Polish',
						srcDataUrl: unpaddedPolish.dataUrl,
						width: d.width,
						height: d.height,
						perceptionOverride: inheritedPerception,
						relightOverride: { enabled: false }
					})
					return pushDocHistory(
						{
							...d,
							layers: insertAiFilterLayerAbove(d.layers, polishLayer, {
								hideLayerIds: visibleIds
							}),
							selectedLayerId: newId
						},
						'NB3 Render Polish',
						'ai-edit',
						res.costUsd
					)
				}),
				...(cur.activeDocId === doc.id ? { selectedLayerIds: [newId] } : {}),
				usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
				sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
				busyJob: null,
				abortController: null,
				toast: {
					id: Date.now(),
					message: `Render Polish ready · originals hidden ($${res.costUsd.toFixed(4)})`,
					tone: 'success'
				}
			}))
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Render Polish failed'
			set({ busyJob: null, abortController: null, lastError: msg, statusMessage: msg })
		}
	},

	applySegmentationPick: async (layerId, normX, normY, mode) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		const segUrl = target?.perception.segmentationDataUrl
		if (!target || !segUrl) return
		const picked = await createMaskFromSegmentationClick(
			segUrl,
			normX,
			normY,
			28,
			target.perception.segmentationTransform
		)
		if (!picked) {
			st.showToast('No segmented region at that point.', 'info')
			return
		}
		if (mode === 'extract-layer') {
			if (!target.srcDataUrl) return
			const cutoutUrl = await extractCutoutDataUrlFromMask(target.srcDataUrl, picked.maskDataUrl)
			const newId = makeId('layer')
			set((cur) => ({
				...updateDocById(cur, doc.id, (d) =>
					pushDocHistory(
						{
							...d,
							layers: [
								...d.layers,
								{
									...structuredClone(target),
									id: newId,
									name: `${target.name} · Seg`,
									srcDataUrl: cutoutUrl,
									maskDataUrl: undefined,
									zDepth: Math.max(0.05, target.zDepth - 0.1)
								}
							],
							selectedLayerId: newId
						},
						'Extract Seg Cutout',
						'layer'
					)
				),
				...(cur.activeDocId === doc.id ? { selectedLayerIds: [newId] } : {}),
				segPickAction: null,
				viewChannel: 'composite',
				toast: {
					id: Date.now(),
					message: `${translatePhrase(st.settings.locale, 'Extracted object')} (${picked.sampledHex}, $0)`,
					tone: 'success'
				}
			}))
			return
		}

		const maskMode = mode === 'opacity-mask' ? 'opacity' : 'ai-edit'
		set((cur) => ({
			...updateDocById(cur, doc.id, (d) =>
				pushDocHistory(
					{
						...d,
						layers: d.layers.map((l) =>
							l.id === layerId
								? { ...l, maskDataUrl: picked.maskDataUrl, maskMode, maskInverted: false }
								: l
						)
					},
					maskMode === 'opacity' ? 'Seg → Opacity Mask' : 'Seg → AI Mask',
					'mask'
				)
			),
			segPickAction: null,
			viewChannel: 'composite',
			toast: {
				id: Date.now(),
				message: `${translatePhrase(st.settings.locale, 'Mask applied')} (${picked.sampledHex}, $0)`,
				tone: 'success'
			}
		}))
	},

	abortActiveJob: () => {
		const ac = get().abortController
		if (ac) ac.abort()
		set({ busyJob: null, abortController: null, statusMessage: 'AI job cancelled' })
	},

	executeAiAction: async (params) => {
		const state = get()
		if (state.busyJob) return
		const doc = state.documents.find((d) => d.id === state.activeDocId)
		if (!doc) return
		const selectedLayer =
			doc.layers.find((l) => l.id === doc.selectedLayerId) ?? doc.layers[doc.layers.length - 1]

		const estimatedCostUsd = estimateRequestCost({
			resolution: params.resolution,
			layerCount: params.action === 'explode' ? (params.layerCount ?? 3) : 1,
			effort: params.effort,
			webSearch: params.webSearch,
			promptChars: params.prompt.length
		})
		if (
			!(await confirmPaidSpendIfNeeded(
				estimatedCostUsd,
				`Nano Banana 3 · ${params.action}`,
				state.settings
			))
		) {
			return
		}

		const ac = new AbortController()
		set({
			busyJob: {
				id: makeId('job'),
				label: `Nano Banana 3 · ${params.action}`,
				startedAt: Date.now(),
				estimatedCostUsd
			},
			abortController: ac,
			lastError: null
		})

		try {
			const isPerception =
				params.action === 'normals' || params.action === 'depth' || params.action === 'segmentation'

			const rawSource =
				params.action !== 'generate' && params.action !== 'svg_layering'
					? (params.canvasSnapshotDataUrl ?? selectedLayer?.srcDataUrl)
					: undefined
			const isExplodeFromSource = params.action === 'explode' && Boolean(rawSource)
			const isCutoutFromSource = params.action === 'cutout' && Boolean(rawSource)
			const isLockedGeometry = isPerception || isExplodeFromSource || isCutoutFromSource
			const targetLayer = params.canvasSnapshotDataUrl ? undefined : selectedLayer
			const sourceLayerIdsToHide = isExplodeFromSource
				? new Set(
						params.canvasSnapshotDataUrl
							? doc.layers.filter((l) => l.visible).map((l) => l.id)
							: targetLayer
								? [targetLayer.id]
								: []
					)
				: null

			let prep: Awaited<ReturnType<typeof preparePerceptionSource>> | null = null
			if (isPerception) {
				if (!selectedLayer?.srcDataUrl) {
					set({
						busyJob: null,
						abortController: null,
						lastError: 'Select a raster layer with image content first.'
					})
					return
				}
				prep = await preparePerceptionSource(
					selectedLayer.srcDataUrl,
					params.action as 'normals' | 'depth' | 'segmentation'
				)
			} else if ((isExplodeFromSource || isCutoutFromSource) && rawSource) {
				prep = await prepareAlignedSource(rawSource, 'transparent')
			}

			const needsSource = prep ? prep.preparedDataUrl : rawSource
			const autoGuideDataUrl =
				!params.doodleDataUrl && (params.action === 'edit' || params.action === 'generate')
					? await rasterizeVisibleAiGuides(doc)
					: undefined

			const activeDomainId = doc.domainProfile ?? 'freeform'
			const activeDomainDef = DOMAIN_PROFILES[activeDomainId] ?? DOMAIN_PROFILES.freeform
			const usePixelDomain = params.action === 'generate' && activeDomainDef.usesPixelPipeline
			const domainGuided =
				params.action === 'generate'
					? buildDomainGuidedPrompt(
							params.prompt,
							activeDomainId,
							doc.styleBible,
							usePixelDomain ? state.pixelParamsDraft : undefined
						)
					: { prompt: params.prompt }

			const res = await runNanoBanana(
				{
					action: params.action,
					prompt: domainGuided.prompt,
					aspectRatio: prep ? prep.aspectRatio : params.aspectRatio,
					resolution: params.resolution,
					customWidth: prep ? undefined : params.customWidth,
					customHeight: prep ? undefined : params.customHeight,
					transparent: isPerception
						? params.action === 'depth'
							? false
							: prep!.hasAlpha
						: isExplodeFromSource || isCutoutFromSource
							? true
							: usePixelDomain
								? false
								: params.transparent,
					effort: params.effort,
					webSearch: isLockedGeometry ? false : params.webSearch,
					layerCount: params.layerCount,
					seed: params.seed,
					sourceImageDataUrl: needsSource,
					sourcePadded: prep?.padded,
					maskImageDataUrl: params.action === 'edit' ? selectedLayer?.maskDataUrl : undefined,
					doodleImageDataUrl:
						params.action === 'edit' || params.action === 'generate'
							? (params.doodleDataUrl ?? autoGuideDataUrl)
							: undefined,
					references: isLockedGeometry ? [] : doc.references,
					brandKit: isLockedGeometry ? undefined : doc.brandKit,
					conversation: isLockedGeometry ? [] : doc.conversation,
					continueConversation: isLockedGeometry ? false : params.continueConversation
				},
				state.settings,
				ac.signal
			)

			const dims =
				params.customWidth && params.customHeight
					? { width: params.customWidth, height: params.customHeight }
					: computeCanvasDims(params.aspectRatio, params.resolution)

			let primaryUrl = res.images[0]?.dataUrl
			let generatedPixelSpec: LayerPixelSpec | undefined
			let generatedPixelDims: { width: number; height: number } | undefined
			if (usePixelDomain && primaryUrl) {
				try {
					const rawRgba = await decodeDataUrlToRgba(primaryUrl)
					const draftParams = { ...state.pixelParamsDraft }
					const activeBible = doc.styleBible ?? activeDomainDef.defaultStyleBible
					const proc = processCellGridRgba(
						rawRgba,
						draftParams,
						activeBible,
						domainGuided.chromaKeyHex
					)
					const rawHDUrl = primaryUrl
					primaryUrl = encodeRgbaToDataUrl(proc.sheet)
					generatedPixelDims = { width: proc.sheet.width, height: proc.sheet.height }
					generatedPixelSpec = {
						rawSrcDataUrl: rawHDUrl,
						chromaKeyHex: domainGuided.chromaKeyHex,
						frameW: proc.frameW,
						frameH: proc.frameH,
						anchorX: proc.anchorX,
						anchorY: proc.anchorY,
						previewMode: draftParams.seamlessTile
							? 'tile'
							: draftParams.cols > 1
								? 'strip'
								: 'static',
						previewFps: 6,
						params: draftParams
					}
				} catch {
					// Fallback cleanly to raw output if canvas decode unavailable
				}
			}
			let alignedPerception: Awaited<ReturnType<typeof autoAlignPerceptionMap>> | null = null
			let processedExplode: Array<{
				dataUrl: string
				transform: ReturnType<typeof autoAlignImageToSource> extends Promise<infer T>
					? T extends { transform: infer X }
						? X
						: never
					: never
				applied: boolean
			}> | null = null
			let alignedExplodeCount = 0
			let alignedCutout: Awaited<ReturnType<typeof autoAlignImageToSource>> | null = null

			if (isPerception && prep && primaryUrl && selectedLayer?.srcDataUrl) {
				const pKind = params.action as 'normals' | 'depth' | 'segmentation'
				const unpadded = await unpadPerceptionResult(primaryUrl, prep, pKind)
				primaryUrl = unpadded.dataUrl
				try {
					alignedPerception = await autoAlignPerceptionMap(
						selectedLayer.srcDataUrl,
						primaryUrl,
						pKind
					)
				} catch {
					alignedPerception = null
				}
			} else if (isExplodeFromSource && prep && rawSource) {
				processedExplode = []
				for (let idx = 0; idx < res.images.length; idx++) {
					const im = res.images[idx]!
					let layerUrl = im.dataUrl
					let outW = prep.srcW
					let outH = prep.srcH
					try {
						const unpadded = await unpadImageResult(im.dataUrl, prep, true)
						layerUrl = unpadded.dataUrl
						outW = unpadded.outW
						outH = unpadded.outH
					} catch {
						layerUrl = im.dataUrl
					}
					// Layer 0 is the full-frame Background clean plate (foreground removed & inpainted).
					// Never run foreground-edge alignment on it or Sobel correlation will slide/shrink it off-center.
					if (idx === 0) {
						const bgFit = resolveExplodeBackgroundTransform(prep.srcW, prep.srcH, outW, outH)
						if (bgFit.applied) alignedExplodeCount++
						processedExplode.push({
							dataUrl: layerUrl,
							transform: bgFit.transform,
							applied: bgFit.applied
						})
						continue
					}
					try {
						const aligned = await autoAlignImageToSource(rawSource, layerUrl)
						// Guard against full-frame opaque layers drifting off-center when aspect already matches
						if (aligned.opaqueFraction >= 0.95 && !aligned.ratioMismatch) {
							processedExplode.push({
								dataUrl: layerUrl,
								transform: { ...DEFAULT_PERCEPTION_TRANSFORM },
								applied: false
							})
						} else {
							if (aligned.applied) alignedExplodeCount++
							processedExplode.push({
								dataUrl: layerUrl,
								transform: aligned.transform,
								applied: aligned.applied
							})
						}
					} catch {
						processedExplode.push({
							dataUrl: layerUrl,
							transform: { ...DEFAULT_PERCEPTION_TRANSFORM },
							applied: false
						})
					}
				}
			} else if (isCutoutFromSource && prep && primaryUrl && rawSource) {
				try {
					const unpadded = await unpadImageResult(primaryUrl, prep, true)
					primaryUrl = unpadded.dataUrl
				} catch {
					// keep raw cutout url
				}
				try {
					alignedCutout = await autoAlignImageToSource(rawSource, primaryUrl)
				} catch {
					alignedCutout = null
				}
			} else if (params.action === 'edit' && selectedLayer?.srcDataUrl && primaryUrl) {
				if (params.bytePreserveMask && selectedLayer.maskDataUrl) {
					primaryUrl = await applyBytePreservingMask(
						selectedLayer.srcDataUrl,
						primaryUrl,
						selectedLayer.maskDataUrl,
						selectedLayer.width,
						selectedLayer.height,
						{ invert: selectedLayer.maskInverted, featherPx: selectedLayer.maskFeather }
					)
				}
				if (selectedLayer.alphaLock) {
					primaryUrl = await applyAlphaLockPreserve(
						selectedLayer.srcDataUrl,
						primaryUrl,
						selectedLayer.width,
						selectedLayer.height
					)
				}
			}

			let newTopLayerId: string | null = null

			set((cur) => {
				const ledgerEntry: UsageLedgerEntry = {
					id: makeId('use'),
					timestamp: new Date().toISOString(),
					action: params.action,
					provider: res.providerUsed,
					model: res.modelUsed,
					resolution: params.resolution,
					imageCount: res.images.length,
					promptTokens: res.promptTokens,
					reasoningTokens: res.reasoningTokens,
					imageTokens: res.imageTokens,
					costUsd: res.costUsd,
					durationMs: res.durationMs,
					reasoningText: res.reasoningText
				}

				const updatedDocs = updateDocById(cur, doc.id, (d) => {
					let nextDoc = { ...d }
					const conv = [
						...d.conversation,
						{ role: 'user' as const, text: params.prompt, timestamp: new Date().toISOString() },
						{
							role: 'assistant' as const,
							text: res.text ?? 'Generated output.',
							reasoningText: res.reasoningText,
							reasoningDetails: res.reasoningDetails,
							interactionId: res.interactionId,
							timestamp: new Date().toISOString()
						}
					]
					nextDoc.conversation = conv

					if (params.action === 'svg_layering' && res.svgMarkup) {
						const extracted = extractEditableSvgLayers(res.svgMarkup, d.width, d.height)
						nextDoc.layers = [...d.layers, ...extracted]
						newTopLayerId = extracted[extracted.length - 1]?.id ?? null
						nextDoc.selectedLayerId = newTopLayerId ?? d.selectedLayerId
						return pushDocHistory(nextDoc, 'NB3 SVG Layers', 'ai-generate', res.costUsd)
					}

					if (params.action === 'explode') {
						const baseBox: LayerBox =
							isExplodeFromSource && targetLayer
								? {
										x: targetLayer.x,
										y: targetLayer.y,
										width: targetLayer.width,
										height: targetLayer.height,
										scaleX: targetLayer.scaleX,
										scaleY: targetLayer.scaleY,
										rotation: targetLayer.rotation
									}
								: {
										x: 0,
										y: 0,
										width: d.layers.length === 0 ? dims.width : d.width,
										height: d.layers.length === 0 ? dims.height : d.height,
										scaleX: 1,
										scaleY: 1,
										rotation: 0
									}
						if (!isExplodeFromSource && d.layers.length === 0 && res.images.length > 0) {
							nextDoc.width = dims.width
							nextDoc.height = dims.height
						}
						const newLayers: Layer[] = res.images.map((im, idx) => {
							const processed = processedExplode?.[idx]
							const box = processed?.applied
								? convertUvTransformToLayerBox(baseBox, processed.transform)
								: { ...baseBox }
							return {
								id: makeId('layer'),
								name: idx === 0 ? nextNumberedLayerName(d.layers, 'Background') : `Subject ${idx}`,
								kind: 'raster',
								visible: true,
								locked: false,
								opacity: 1,
								blendMode: 'normal' as BlendMode,
								x: box.x,
								y: box.y,
								width: box.width,
								height: box.height,
								scaleX: box.scaleX,
								scaleY: box.scaleY,
								rotation: box.rotation,
								zDepth: Number((0.9 - idx * 0.2).toFixed(2)),
								srcDataUrl: processed ? processed.dataUrl : im.dataUrl,
								maskInverted: false,
								maskFeather: 0,
								adjustments: { ...DEFAULT_ADJUSTMENTS },
								perception: {},
								aiMeta: {
									prompt: params.prompt,
									model: res.modelUsed,
									resolution: params.resolution,
									costUsd: res.costUsd / res.images.length,
									createdAt: new Date().toISOString()
								}
							}
						})
						const baseLayers =
							newLayers.length > 0 && sourceLayerIdsToHide && sourceLayerIdsToHide.size > 0
								? d.layers.map((l) =>
										sourceLayerIdsToHide.has(l.id) ? { ...l, visible: false } : l
									)
								: d.layers
						if (isExplodeFromSource && targetLayer) {
							const targetIdx = baseLayers.findIndex((l) => l.id === targetLayer.id)
							if (targetIdx >= 0) {
								nextDoc.layers = [
									...baseLayers.slice(0, targetIdx + 1),
									...newLayers,
									...baseLayers.slice(targetIdx + 1)
								]
							} else {
								nextDoc.layers = [...baseLayers, ...newLayers]
							}
						} else {
							nextDoc.layers = [...baseLayers, ...newLayers]
						}
						newTopLayerId = newLayers[newLayers.length - 1]?.id ?? null
						nextDoc.selectedLayerId = newTopLayerId ?? d.selectedLayerId
						return pushDocHistory(
							nextDoc,
							`Explode ×${newLayers.length}`,
							'ai-explode',
							res.costUsd
						)
					}

					if (
						(params.action === 'normals' ||
							params.action === 'depth' ||
							params.action === 'segmentation') &&
						selectedLayer &&
						primaryUrl
					) {
						nextDoc.layers = d.layers.map((l) =>
							l.id === selectedLayer.id
								? {
										...l,
										perception: {
											...l.perception,
											...(params.action === 'normals'
												? {
														normalDataUrl: primaryUrl,
														normalTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {}),
											...(params.action === 'depth'
												? {
														depthDataUrl: primaryUrl,
														depthTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {}),
											...(params.action === 'segmentation'
												? {
														segmentationDataUrl: primaryUrl,
														segmentationTransform: alignedPerception?.applied
															? alignedPerception.transform
															: undefined
													}
												: {})
										}
									}
								: l
						)
						if (params.action === 'normals') {
							nextDoc.relight = { ...d.relight, enabled: true }
						}
						return pushDocHistory(nextDoc, `NB3 ${params.action}`, 'ai-perception', res.costUsd)
					}

					if (params.action === 'edit' && primaryUrl) {
						const newId = makeId('layer')
						const editLayer = buildDerivedAiFilterLayer(targetLayer, {
							id: newId,
							name: targetLayer
								? nextDerivedLayerName(targetLayer.name, 'AI Edit', d.layers)
								: nextNumberedLayerName(d.layers, 'AI Edit'),
							srcDataUrl: primaryUrl,
							width: targetLayer ? targetLayer.width : d.width,
							height: targetLayer ? targetLayer.height : d.height,
							preservePerception: Boolean(targetLayer),
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						})
						const hideIds = targetLayer
							? [targetLayer.id]
							: d.layers.filter((l) => l.visible).map((l) => l.id)
						nextDoc.layers = insertAiFilterLayerAbove(d.layers, editLayer, {
							anchorLayerId: targetLayer?.id,
							hideLayerIds: hideIds
						})
						newTopLayerId = newId
						nextDoc.selectedLayerId = newId
						return pushDocHistory(nextDoc, 'NB3 Edit', 'ai-edit', res.costUsd)
					}

					if (params.action === 'upscale' && primaryUrl) {
						const newId = makeId('layer')
						const upscaleLayer = buildDerivedAiFilterLayer(targetLayer, {
							id: newId,
							name: targetLayer
								? nextDerivedLayerName(targetLayer.name, `Upscale ${params.resolution}`, d.layers)
								: nextNumberedLayerName(d.layers, `Upscale ${params.resolution}`),
							srcDataUrl: primaryUrl,
							width: dims.width,
							height: dims.height,
							preservePerception: Boolean(targetLayer),
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						})
						const hideIds = targetLayer
							? [targetLayer.id]
							: d.layers.filter((l) => l.visible).map((l) => l.id)
						nextDoc.layers = insertAiFilterLayerAbove(d.layers, upscaleLayer, {
							anchorLayerId: targetLayer?.id,
							hideLayerIds: hideIds
						})
						nextDoc.width = Math.max(d.width, dims.width)
						nextDoc.height = Math.max(d.height, dims.height)
						newTopLayerId = newId
						nextDoc.selectedLayerId = newId
						return pushDocHistory(
							nextDoc,
							`Upscale ${params.resolution}`,
							'ai-upscale',
							res.costUsd
						)
					}

					if (primaryUrl) {
						const effGenDims = generatedPixelDims ?? dims
						const cutoutBaseBox: LayerBox =
							isCutoutFromSource && targetLayer
								? {
										x: targetLayer.x,
										y: targetLayer.y,
										width: targetLayer.width,
										height: targetLayer.height,
										scaleX: targetLayer.scaleX,
										scaleY: targetLayer.scaleY,
										rotation: targetLayer.rotation
									}
								: {
										x: 0,
										y: 0,
										width:
											generatedPixelDims?.width ??
											(d.layers.length === 0 ? effGenDims.width : d.width),
										height:
											generatedPixelDims?.height ??
											(d.layers.length === 0 ? effGenDims.height : d.height),
										scaleX: 1,
										scaleY: 1,
										rotation: 0
									}
						const box =
							isCutoutFromSource && alignedCutout?.applied
								? convertUvTransformToLayerBox(cutoutBaseBox, alignedCutout.transform)
								: cutoutBaseBox

						const layer: Layer = {
							id: makeId('layer'),
							name:
								params.action === 'cutout'
									? targetLayer
										? nextDerivedLayerName(targetLayer.name, 'Cutout', d.layers)
										: nextNumberedLayerName(d.layers, 'Cutout')
									: params.prompt.trim().slice(0, 24) || nextNumberedLayerName(d.layers, 'Layer'),
							kind: 'raster',
							visible: true,
							locked: false,
							opacity: 1,
							blendMode: 'normal',
							x: box.x,
							y: box.y,
							width: box.width,
							height: box.height,
							scaleX: box.scaleX,
							scaleY: box.scaleY,
							rotation: box.rotation,
							zDepth: 0.3,
							srcDataUrl: primaryUrl,
							...(generatedPixelSpec ? { pixelSpec: generatedPixelSpec } : {}),
							maskInverted: false,
							maskFeather: 0,
							adjustments: { ...DEFAULT_ADJUSTMENTS },
							perception: {},
							aiMeta: {
								prompt: params.prompt,
								model: res.modelUsed,
								resolution: params.resolution,
								costUsd: res.costUsd,
								seed: params.seed,
								createdAt: new Date().toISOString()
							}
						}
						if (!isCutoutFromSource && d.layers.length === 0) {
							nextDoc.width = effGenDims.width
							nextDoc.height = effGenDims.height
							if (generatedPixelSpec) nextDoc.pixelArtMode = true
						}
						if (isCutoutFromSource) {
							const hideIds = params.canvasSnapshotDataUrl
								? d.layers.filter((l) => l.visible).map((l) => l.id)
								: targetLayer
									? [targetLayer.id]
									: []
							nextDoc.layers = insertAiFilterLayerAbove(d.layers, layer, {
								anchorLayerId: targetLayer?.id,
								hideLayerIds: hideIds
							})
						} else {
							nextDoc.layers = [...d.layers, layer]
						}
						newTopLayerId = layer.id
						nextDoc.selectedLayerId = layer.id
						if (autoGuideDataUrl) {
							nextDoc.layers = nextDoc.layers.map((l) =>
								l.isAiGuide && l.visible ? { ...l, visible: false } : l
							)
						}
						return pushDocHistory(
							nextDoc,
							params.action === 'cutout' ? 'NB3 Cutout' : 'NB3 Generate',
							params.action === 'cutout' ? 'ai-cutout' : 'ai-generate',
							res.costUsd
						)
					}
					return nextDoc
				})

				const alignSuffix = alignedPerception?.applied
					? ` · aligned X:${(alignedPerception.transform.offsetX * 100).toFixed(1)}% Y:${(alignedPerception.transform.offsetY * 100).toFixed(1)}%`
					: isExplodeFromSource && res.images.length > 0
						? `${alignedExplodeCount > 0 ? ` · auto-aligned ${alignedExplodeCount} layer${alignedExplodeCount === 1 ? '' : 's'}` : ''} · original hidden`
						: alignedCutout?.applied
							? ` · aligned X:${(alignedCutout.transform.offsetX * 100).toFixed(1)}% Y:${(alignedCutout.transform.offsetY * 100).toFixed(1)}% · original hidden`
							: (params.action === 'edit' || params.action === 'upscale' || isCutoutFromSource) &&
								  primaryUrl
								? ' · original hidden'
								: ''

				return {
					...updatedDocs,
					...(newTopLayerId && cur.activeDocId === doc.id
						? { selectedLayerIds: [newTopLayerId] }
						: {}),
					busyJob: null,
					abortController: null,
					hasDoodleOverlay: false,
					doodleClearSeq: cur.doodleClearSeq + 1,
					...(cur.activeDocId === doc.id &&
					(params.action === 'normals' ||
						params.action === 'depth' ||
						params.action === 'segmentation')
						? { viewChannel: params.action as ViewChannel }
						: {}),
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					toast: {
						id: Date.now(),
						message: `NB3 ${params.action} (${(res.durationMs / 1000).toFixed(1)}s · $${res.costUsd.toFixed(4)})${alignSuffix}`,
						tone: 'success'
					},
					statusMessage: `NB3 ${params.action} completed in ${(res.durationMs / 1000).toFixed(1)}s ($${res.costUsd.toFixed(4)})`
				}
			})
		} catch (err) {
			const msg =
				err instanceof AiClientError
					? err.message
					: err instanceof Error
						? err.message
						: 'Nano Banana 3 call failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: msg,
				toast: { id: Date.now(), message: msg, tone: 'error' },
				statusMessage: msg
			})
		}
	},

	runMagicObjectRemoval: async (compositor, hint) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const sel = st.activeSelection
		if (!sel) {
			st.showToast('Select an object or region first to run Magic Remove.', 'info')
			return
		}
		if (!compositor) {
			st.showToast('Viewport compositor is not ready yet.', 'error')
			return
		}

		const resolution = st.settings.defaultResolution
		const prompt = buildMagicRemovePrompt(hint)
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: st.settings.defaultEffort,
			webSearch: false,
			promptChars: prompt.length
		})
		if (!(await confirmPaidSpendIfNeeded(est, `NB3 Magic Remove (${resolution})`, st.settings))) {
			return
		}
		const ac = new AbortController()
		set({
			busyJob: {
				id: makeId('job'),
				label: `NB3 Magic Remove (${resolution})`,
				startedAt: Date.now(),
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})

		try {
			const compositeDataUrl = await compositor.exportCanvasDataUrl(doc, false)
			const rasterized = await rasterizeSelectionToAlpha(sel, doc.width, doc.height)
			if (!rasterized) {
				set({ busyJob: null, abortController: null })
				st.showToast('Selection is empty.', 'info')
				return
			}
			const dilatedAlpha = dilateSelectionMaskForRemoval(
				rasterized.alpha,
				rasterized.bufW,
				rasterized.bufH,
				6
			)
			const maskDataUrl = alphaBufferToMaskPngDataUrl(
				dilatedAlpha,
				rasterized.bufW,
				rasterized.bufH
			)

			// Native 1:1 High-Res ROI Cropping for 24-45 MP photos: avoids downsampling skin pores & metal grain
			const roiPlan = computeHighResRoiCrop(
				doc.width,
				doc.height,
				dilatedAlpha,
				rasterized.bufW,
				rasterized.bufH,
				1536
			)

			let sourceForModel = compositeDataUrl
			let maskForModel = maskDataUrl
			let fullCompositeImg: HTMLImageElement | null = null
			if (roiPlan) {
				const loadImg = (url: string) =>
					new Promise<HTMLImageElement>((resolve, reject) => {
						const im = new Image()
						im.onload = () => resolve(im)
						im.onerror = () => reject(new Error('Failed to decode composite for ROI crop'))
						im.src = url
					})
				const [compImg, maskImg] = await Promise.all([
					loadImg(compositeDataUrl),
					loadImg(maskDataUrl)
				])
				fullCompositeImg = compImg
				const cropComp = document.createElement('canvas')
				cropComp.width = roiPlan.width
				cropComp.height = roiPlan.height
				cropComp
					.getContext('2d')!
					.drawImage(
						compImg,
						roiPlan.x,
						roiPlan.y,
						roiPlan.width,
						roiPlan.height,
						0,
						0,
						roiPlan.width,
						roiPlan.height
					)
				sourceForModel = cropComp.toDataURL('image/png')

				const cropMask = document.createElement('canvas')
				cropMask.width = roiPlan.width
				cropMask.height = roiPlan.height
				const mxScale = rasterized.bufW / Math.max(1, doc.width)
				const myScale = rasterized.bufH / Math.max(1, doc.height)
				cropMask
					.getContext('2d')!
					.drawImage(
						maskImg,
						roiPlan.x * mxScale,
						roiPlan.y * myScale,
						roiPlan.width * mxScale,
						roiPlan.height * myScale,
						0,
						0,
						roiPlan.width,
						roiPlan.height
					)
				maskForModel = cropMask.toDataURL('image/png')
			}

			const prep = await prepareAlignedSource(sourceForModel, 'auto-black')
			const maskPrep = prep.padded ? await prepareAlignedSource(maskForModel, 'black') : null
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}

			const res = await runNanoBanana(
				{
					action: 'edit',
					prompt,
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: false,
					effort: st.settings.defaultEffort,
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					maskImageDataUrl: maskPrep?.preparedDataUrl ?? maskForModel,
					references: [],
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOut = res.images[0]?.dataUrl
			if (!rawOut) throw new Error('No image returned from Magic Remove')

			const unpadded = await unpadImageResult(rawOut, prep)
			let preserved: string
			if (roiPlan && fullCompositeImg) {
				const roiPreservedUrl = await applyBytePreservingMask(
					sourceForModel,
					unpadded.dataUrl,
					maskForModel,
					roiPlan.width,
					roiPlan.height,
					{ featherPx: 4 }
				)
				const roiImg = await new Promise<HTMLImageElement>((resolve, reject) => {
					const im = new Image()
					im.onload = () => resolve(im)
					im.onerror = () => reject(new Error('Failed to decode ROI composite'))
					im.src = roiPreservedUrl
				})
				const merged = document.createElement('canvas')
				merged.width = doc.width
				merged.height = doc.height
				const mctx = merged.getContext('2d')!
				mctx.drawImage(fullCompositeImg, 0, 0, doc.width, doc.height)
				mctx.drawImage(roiImg, roiPlan.x, roiPlan.y, roiPlan.width, roiPlan.height)
				preserved = merged.toDataURL('image/png')
			} else {
				preserved = await applyBytePreservingMask(
					compositeDataUrl,
					unpadded.dataUrl,
					maskDataUrl,
					doc.width,
					doc.height,
					{ featherPx: 4 }
				)
			}

			const newId = makeId('layer')
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: 'edit',
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs,
				reasoningText: res.reasoningText
			}

			set((cur) => {
				const updated = updateDocById(cur, doc.id, (d) => {
					const topVisible = [...d.layers].reverse().find((l) => l.visible)
					const newLayer: Layer = {
						id: newId,
						name: nextNumberedLayerName(d.layers, 'Clean Plate'),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: d.width,
						height: d.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						srcDataUrl: preserved,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {},
						aiMeta: {
							prompt,
							model: res.modelUsed,
							resolution,
							costUsd: res.costUsd,
							createdAt: new Date().toISOString()
						}
					}
					const hideIds = d.layers.filter((l) => l.visible).map((l) => l.id)
					const nextDoc = {
						...d,
						layers: insertAiFilterLayerAbove(d.layers, newLayer, {
							anchorLayerId: topVisible?.id,
							hideLayerIds: hideIds
						}),
						selectedLayerId: newId
					}
					return pushDocHistory(nextDoc, 'NB3 Magic Remove', 'ai-edit', res.costUsd)
				})
				return {
					...updated,
					...(cur.activeDocId === doc.id
						? { selectedLayerIds: [newId], activeSelection: null }
						: {}),
					busyJob: null,
					abortController: null,
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					toast: {
						id: Date.now(),
						message: `Magic Remove complete ($${res.costUsd.toFixed(4)}) · originals hidden`,
						tone: 'success'
					},
					statusMessage: `Magic Remove complete ($${res.costUsd.toFixed(4)})`
				}
			})
		} catch (err) {
			const msg =
				err instanceof AiClientError
					? err.message
					: err instanceof Error
						? err.message
						: 'Magic Remove failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: msg,
				toast: { id: Date.now(), message: msg, tone: 'error' },
				statusMessage: msg
			})
		}
	},

	runGenerativeExpand: async (compositor, hint) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const cropRect = st.cropRect
		if (!cropRect || !isCropExpandingCanvas(doc.width, doc.height, cropRect)) {
			st.showToast('Drag crop handles outside the canvas border to use Generative Expand.', 'info')
			return
		}
		if (!compositor) {
			st.showToast('Viewport compositor is not ready yet.', 'error')
			return
		}

		const plan = buildOutpaintExpandPlan(doc.width, doc.height, cropRect, { seamOverlapPx: 10 })
		const resolution = st.settings.defaultResolution
		const prompt = buildGenerativeExpandPrompt(hint)
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: st.settings.defaultEffort,
			webSearch: false,
			promptChars: prompt.length
		})
		if (!(await confirmPaidSpendIfNeeded(est, 'NB3 Generative Expand', st.settings))) return
		const ac = new AbortController()
		set({
			busyJob: {
				id: makeId('job'),
				label: `NB3 Generative Expand (${plan.outWidth}×${plan.outHeight})`,
				startedAt: Date.now(),
				estimatedCostUsd: est
			},
			abortController: ac,
			lastError: null
		})

		try {
			const compositeDataUrl = await compositor.exportCanvasDataUrl(doc, false)
			const srcImg = new Image()
			await new Promise<void>((resolve, reject) => {
				srcImg.onload = () => resolve()
				srcImg.onerror = () => reject(new Error('Failed to decode canvas for Generative Expand'))
				srcImg.src = compositeDataUrl
			})
			const srcCanvas = document.createElement('canvas')
			srcCanvas.width = doc.width
			srcCanvas.height = doc.height
			srcCanvas.getContext('2d')!.drawImage(srcImg, 0, 0, doc.width, doc.height)

			const expandedSrcUrl = buildExpandedSourceDataUrl(srcCanvas, plan)
			const maskDataUrl = alphaBufferToMaskPngDataUrl(
				plan.maskAlpha,
				plan.maskWidth,
				plan.maskHeight
			)
			const prep = await prepareAlignedSource(expandedSrcUrl, 'auto-black')
			const maskPrep = prep.padded ? await prepareAlignedSource(maskDataUrl, 'black') : null
			if (ac.signal.aborted) {
				set({ busyJob: null, abortController: null })
				return
			}

			const res = await runNanoBanana(
				{
					action: 'edit',
					prompt,
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: false,
					effort: st.settings.defaultEffort,
					webSearch: false,
					sourceImageDataUrl: prep.preparedDataUrl,
					sourcePadded: prep.padded,
					maskImageDataUrl: maskPrep?.preparedDataUrl ?? maskDataUrl,
					references: [],
					conversation: [],
					continueConversation: false
				},
				get().settings,
				ac.signal
			)
			const rawOut = res.images[0]?.dataUrl
			if (!rawOut) throw new Error('No image returned from Generative Expand')

			const unpadded = await unpadImageResult(rawOut, prep)
			const preserved = await applyBytePreservingMask(
				expandedSrcUrl,
				unpadded.dataUrl,
				maskDataUrl,
				plan.outWidth,
				plan.outHeight,
				{ featherPx: 2 }
			)

			const newId = makeId('layer')
			const nextAspect = pickClosestAspectRatio(plan.outWidth, plan.outHeight).aspectRatio
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: 'edit',
				provider: res.providerUsed,
				model: res.modelUsed,
				resolution,
				imageCount: res.images.length,
				promptTokens: res.promptTokens,
				reasoningTokens: res.reasoningTokens,
				imageTokens: res.imageTokens,
				costUsd: res.costUsd,
				durationMs: res.durationMs,
				reasoningText: res.reasoningText
			}

			set((cur) => {
				const updated = updateDocById(cur, doc.id, (d) => {
					const shiftedLayers = d.layers.map((l) => ({
						...l,
						x: Math.round(l.x + plan.offsetX),
						y: Math.round(l.y + plan.offsetY)
					}))
					const shiftedGuides = d.guides?.map((g) => ({
						...g,
						pos: Math.round(g.pos + (g.axis === 'x' ? plan.offsetX : plan.offsetY))
					}))
					const topVisible = [...shiftedLayers].reverse().find((l) => l.visible)
					const newLayer: Layer = {
						id: newId,
						name: nextNumberedLayerName(shiftedLayers, 'Expanded'),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: plan.outWidth,
						height: plan.outHeight,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: 0.5,
						srcDataUrl: preserved,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {},
						aiMeta: {
							prompt,
							model: res.modelUsed,
							resolution,
							costUsd: res.costUsd,
							createdAt: new Date().toISOString()
						}
					}
					const hideIds = shiftedLayers.filter((l) => l.visible).map((l) => l.id)
					const nextDoc = {
						...d,
						width: plan.outWidth,
						height: plan.outHeight,
						aspectRatio: nextAspect,
						guides: shiftedGuides,
						layers: insertAiFilterLayerAbove(shiftedLayers, newLayer, {
							anchorLayerId: topVisible?.id,
							hideLayerIds: hideIds
						}),
						selectedLayerId: newId
					}
					return pushDocHistory(nextDoc, 'NB3 Generative Expand', 'ai-edit', res.costUsd)
				})
				return {
					...updated,
					...(cur.activeDocId === doc.id
						? {
								selectedLayerIds: [newId],
								cropRect: null,
								activeTool: 'select' as const,
								fitRequestSeq: cur.fitRequestSeq + 1
							}
						: {}),
					busyJob: null,
					abortController: null,
					usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
					sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
					toast: {
						id: Date.now(),
						message: `Expanded canvas to ${plan.outWidth}×${plan.outHeight} ($${res.costUsd.toFixed(4)})`,
						tone: 'success'
					},
					statusMessage: `Generative Expand complete ($${res.costUsd.toFixed(4)})`
				}
			})
		} catch (err) {
			const msg =
				err instanceof AiClientError
					? err.message
					: err instanceof Error
						? err.message
						: 'Generative Expand failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: msg,
				toast: { id: Date.now(), message: msg, tone: 'error' },
				statusMessage: msg
			})
		}
	},

	analyzeDocumentStyleBible: async (loreNotes, visionModel) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const ac = new AbortController()
		set({
			busyJob: {
				id: makeId('job'),
				label: 'Vision Style Bible Analysis',
				startedAt: Date.now(),
				estimatedCostUsd: 0.004
			},
			abortController: ac,
			lastError: null
		})

		try {
			const res = await analyzeStyleBibleViaAi(
				{
					loreNotes,
					domainProfile: doc.domainProfile ?? 'pixel-16-cozy',
					references: doc.references,
					visionModel
				},
				st.settings,
				ac.signal
			)
			const ledgerEntry: UsageLedgerEntry = {
				id: makeId('use'),
				timestamp: new Date().toISOString(),
				action: 'generate',
				provider: 'openrouter',
				model: res.modelUsed,
				resolution: '1K',
				imageCount: 0,
				promptTokens: 0,
				reasoningTokens: 0,
				imageTokens: 0,
				costUsd: res.costUsd,
				durationMs: res.durationMs
			}
			set((cur) => ({
				...updateDocById(cur, doc.id, (d) =>
					pushDocHistory(
						{
							...d,
							styleBible: res.bible,
							modifiedAt: Date.now()
						},
						`Style Bible: ${res.bible.name}`,
						'ai-generate',
						res.costUsd
					)
				),
				busyJob: null,
				abortController: null,
				usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
				sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6)),
				toast: {
					id: Date.now(),
					message: `Built Style Bible "${res.bible.name}" (${res.bible.paletteRamps.length} OKLab ramps · $${res.costUsd.toFixed(4)})`,
					tone: 'success'
				}
			}))
		} catch (err) {
			const msg =
				err instanceof AiClientError
					? err.message
					: err instanceof Error
						? err.message
						: 'Style Bible analysis failed'
			set({
				busyJob: null,
				abortController: null,
				lastError: msg,
				toast: { id: Date.now(), message: msg, tone: 'error' }
			})
		}
	},

	runBatchGeneration: async (params) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const count = st.batchCount
		const baseSeed =
			typeof params.seed === 'number' && Number.isFinite(params.seed)
				? Math.round(params.seed)
				: Math.floor(100000 + Math.random() * 899999)
		const modelsPool =
			st.batchSweepMode === 'models' && st.pinnedShootoutModels.length > 0
				? st.pinnedShootoutModels
				: [st.settings.model]

		const activeDomainId = doc.domainProfile ?? 'freeform'
		const activeDomainDef = DOMAIN_PROFILES[activeDomainId] ?? DOMAIN_PROFILES.freeform
		const usePixel = activeDomainDef.usesPixelPipeline
		const draftParams = { ...st.pixelParamsDraft }
		const guided = buildDomainGuidedPrompt(
			params.prompt,
			activeDomainId,
			doc.styleBible,
			usePixel ? draftParams : undefined
		)

		const initialCandidates: BatchCandidate[] = Array.from({ length: count }, (_, idx) => {
			const modelId =
				st.batchSweepMode === 'models' ? modelsPool[idx % modelsPool.length]! : st.settings.model
			return {
				id: makeId('cand'),
				index: idx,
				prompt: params.prompt,
				modelId,
				seed: st.batchSweepMode === 'models' ? baseSeed : baseSeed + idx,
				status: 'running'
			}
		})

		const estCost = initialCandidates.reduce(
			(acc, c) => acc + estimateModelImageCostUsd(c.modelId, 1),
			0
		)
		if (!(await confirmPaidSpendIfNeeded(estCost, `Batch ×${count}`, st.settings))) return
		const ac = new AbortController()
		set({
			batchCandidates: initialCandidates,
			generateStageMode: 'batch',
			busyJob: {
				id: makeId('job'),
				label: `Batch ×${count} (${st.batchSweepMode === 'models' ? 'Model Shootout' : 'Seed Sweep'})`,
				startedAt: Date.now(),
				estimatedCostUsd: estCost
			},
			abortController: ac,
			lastError: null
		})

		let totalCost = 0
		const activeBible = doc.styleBible ?? activeDomainDef.defaultStyleBible

		await Promise.all(
			initialCandidates.map(async (cand) => {
				try {
					const res = await runNanoBanana(
						{
							action: 'generate',
							prompt: guided.prompt,
							aspectRatio: params.aspectRatio,
							resolution: params.resolution,
							transparent: usePixel ? false : true,
							effort: params.effort,
							webSearch: false,
							seed: cand.seed,
							references: doc.references,
							brandKit: doc.brandKit,
							modelOverride: cand.modelId
						},
						get().settings,
						ac.signal
					)
					const rawUrl = res.images[0]?.dataUrl
					if (!rawUrl) throw new Error('No image returned')

					let processedUrl = rawUrl
					let pixelSpec: LayerPixelSpec | undefined
					if (usePixel) {
						try {
							const rawBuf = await decodeDataUrlToRgba(rawUrl)
							const proc = processCellGridRgba(
								rawBuf,
								draftParams,
								activeBible,
								guided.chromaKeyHex
							)
							processedUrl = encodeRgbaToDataUrl(proc.sheet)
							pixelSpec = {
								rawSrcDataUrl: rawUrl,
								chromaKeyHex: guided.chromaKeyHex,
								frameW: proc.frameW,
								frameH: proc.frameH,
								anchorX: proc.anchorX,
								anchorY: proc.anchorY,
								previewMode: draftParams.seamlessTile
									? 'tile'
									: draftParams.cols > 1
										? 'strip'
										: 'static',
								previewFps: 6,
								params: draftParams
							}
						} catch {
							processedUrl = rawUrl
						}
					}

					totalCost += res.costUsd
					const ledgerEntry: UsageLedgerEntry = {
						id: makeId('use'),
						timestamp: new Date().toISOString(),
						action: 'generate',
						provider: res.providerUsed,
						model: res.modelUsed,
						resolution: params.resolution,
						imageCount: 1,
						promptTokens: res.promptTokens,
						reasoningTokens: res.reasoningTokens,
						imageTokens: res.imageTokens,
						costUsd: res.costUsd,
						durationMs: res.durationMs
					}

					set((cur) => ({
						batchCandidates: cur.batchCandidates.map((item) =>
							item.id === cand.id
								? {
										...item,
										status: 'done',
										rawDataUrl: rawUrl,
										processedDataUrl: processedUrl,
										pixelSpec,
										costUsd: res.costUsd,
										durationMs: res.durationMs
									}
								: item
						),
						usageLedger: [ledgerEntry, ...cur.usageLedger].slice(0, 40),
						sessionSpendUsd: Number((cur.sessionSpendUsd + res.costUsd).toFixed(6))
					}))
				} catch (err) {
					const errMsg =
						err instanceof AiClientError
							? err.message
							: err instanceof Error
								? err.message
								: 'Generation failed'
					set((cur) => ({
						batchCandidates: cur.batchCandidates.map((item) =>
							item.id === cand.id ? { ...item, status: 'error', error: errMsg } : item
						)
					}))
				}
			})
		)

		const succeeded = get().batchCandidates.filter((c) => c.status === 'done').length
		set({
			busyJob: null,
			abortController: null,
			toast: {
				id: Date.now(),
				message:
					succeeded > 0
						? `Batch ready: ${succeeded}/${count} variations ($${totalCost.toFixed(4)})`
						: 'Batch generation failed — check API key or model availability',
				tone: succeeded > 0 ? 'success' : 'error'
			},
			statusMessage: `Batch ${succeeded}/${count} complete ($${totalCost.toFixed(4)})`
		})
	},

	promoteBatchCandidateToLayer: (candidateId) => {
		const st = get()
		const cand = st.batchCandidates.find((c) => c.id === candidateId)
		if (!cand || cand.status !== 'done' || (!cand.processedDataUrl && !cand.rawDataUrl)) return
		const srcUrl = (cand.processedDataUrl ?? cand.rawDataUrl)!
		const pxSpec = cand.pixelSpec ? structuredClone(cand.pixelSpec) : undefined
		const newId = makeId('layer')
		const shortModel = formatShortModelLabel(cand.modelId)

		set((cur) => {
			const doc = getActiveDocument(cur)
			const lw = pxSpec ? pxSpec.params.targetW : doc.width
			const lh = pxSpec ? pxSpec.params.targetH : doc.height
			const resizeCanvas = Boolean(pxSpec && doc.layers.length === 0)
			const nextW = resizeCanvas ? lw : doc.width
			const nextH = resizeCanvas ? lh : doc.height
			const layer: Layer = {
				id: newId,
				name: `${cand.prompt.slice(0, 18) || 'Variation'} · ${shortModel} #${cand.index + 1}`,
				kind: 'raster',
				visible: true,
				locked: false,
				opacity: 1,
				blendMode: 'normal',
				x: resizeCanvas ? 0 : Math.round((nextW - lw) * 0.5),
				y: resizeCanvas ? 0 : Math.round((nextH - lh) * 0.5),
				width: lw,
				height: lh,
				scaleX: 1,
				scaleY: 1,
				rotation: 0,
				zDepth: 0.3,
				srcDataUrl: srcUrl,
				...(pxSpec ? { pixelSpec: pxSpec } : {}),
				maskInverted: false,
				maskFeather: 0,
				adjustments: { ...DEFAULT_ADJUSTMENTS },
				perception: {},
				aiMeta: {
					prompt: cand.prompt,
					model: cand.modelId,
					resolution: cur.settings.defaultResolution,
					costUsd: cand.costUsd ?? 0,
					seed: cand.seed,
					createdAt: new Date().toISOString()
				}
			}

			return {
				...updateActiveDoc(cur, (d) =>
					pushDocHistory(
						{
							...d,
							width: nextW,
							height: nextH,
							...(pxSpec ? { pixelArtMode: true } : {}),
							layers: [...d.layers, layer],
							selectedLayerId: newId,
							modifiedAt: Date.now()
						},
						`Promote Batch #${cand.index + 1}`,
						'ai-generate'
					)
				),
				selectedLayerIds: [newId],
				generateStageMode: pxSpec ? 'pixel' : 'canvas',
				fitRequestSeq: cur.fitRequestSeq + 1,
				toast: {
					id: Date.now(),
					message: `Promoted #${cand.index + 1} (${shortModel} · seed ${cand.seed}) to layer`,
					tone: 'success'
				}
			}
		})
	},

	reprocessLayerPixelSpec: async (layerId, patch, commit = true) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		const rawUrl = target?.pixelSpec?.rawSrcDataUrl ?? target?.srcDataUrl
		if (!target || !rawUrl) return

		const baseParams = target.pixelSpec?.params ?? st.pixelParamsDraft
		const nextParams = { ...baseParams, ...patch }
		const activeDomainDef = DOMAIN_PROFILES[doc.domainProfile ?? 'pixel-16-cozy']
		const activeBible = doc.styleBible ?? activeDomainDef.defaultStyleBible

		try {
			const rawBuf = await decodeDataUrlToRgba(rawUrl)
			const proc = processCellGridRgba(
				rawBuf,
				nextParams,
				activeBible,
				target.pixelSpec?.chromaKeyHex
			)
			const dataUrl = encodeRgbaToDataUrl(proc.sheet)
			const nextSpec: LayerPixelSpec = {
				rawSrcDataUrl: rawUrl,
				chromaKeyHex: target.pixelSpec?.chromaKeyHex,
				frameW: proc.frameW,
				frameH: proc.frameH,
				anchorX: proc.anchorX,
				anchorY: proc.anchorY,
				previewMode:
					target.pixelSpec?.previewMode ??
					(nextParams.seamlessTile ? 'tile' : nextParams.cols > 1 ? 'strip' : 'static'),
				previewFps: target.pixelSpec?.previewFps ?? 6,
				params: nextParams
			}

			set((cur) => ({
				pixelParamsDraft: nextParams,
				...updateDocById(cur, doc.id, (d) => {
					const soleSprite = d.layers.length === 1 && d.layers[0]?.id === layerId
					const nextDoc = {
						...d,
						width: soleSprite ? proc.sheet.width : d.width,
						height: soleSprite ? proc.sheet.height : d.height,
						pixelArtMode: true,
						layers: d.layers.map((l) =>
							l.id === layerId
								? {
										...l,
										srcDataUrl: dataUrl,
										width: proc.sheet.width,
										height: proc.sheet.height,
										x: soleSprite ? 0 : l.x,
										y: soleSprite ? 0 : l.y,
										pixelSpec: nextSpec
									}
								: l
						),
						modifiedAt: Date.now()
					}
					return commit ? pushDocHistory(nextDoc, 'Pixel Post-Process', 'layer') : nextDoc
				})
			}))
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Pixel reprocess failed', 'error')
		}
	},

	synthesizeLayerIdleStrip: async (layerId) => {
		const st = get()
		const doc = getActiveDocument(st)
		const target = doc.layers.find((l) => l.id === layerId)
		if (!target?.srcDataUrl) {
			st.showToast('Select a sprite layer first.', 'info')
			return
		}
		try {
			const srcBuf = await decodeDataUrlToRgba(target.srcDataUrl)
			// If target is already a multi-column strip, use frame 0 as the breathing anchor
			const baseFrameW =
				target.pixelSpec && target.pixelSpec.frameW > 0 && target.pixelSpec.frameW < srcBuf.width
					? target.pixelSpec.frameW
					: srcBuf.width
			let anchorBuf = srcBuf
			if (baseFrameW < srcBuf.width) {
				const frame0 = new Uint8ClampedArray(baseFrameW * srcBuf.height * 4)
				for (let y = 0; y < srcBuf.height; y++) {
					const sOff = y * srcBuf.width * 4
					frame0.set(srcBuf.data.subarray(sOff, sOff + baseFrameW * 4), y * baseFrameW * 4)
				}
				anchorBuf = { width: baseFrameW, height: srcBuf.height, data: frame0 }
			}

			const { strip } = synthesizeIdleBreathingStripRgba(anchorBuf, 4, 0.62)
			const stripUrl = encodeRgbaToDataUrl(strip)
			const newId = makeId('layer')
			const baseParams = target.pixelSpec?.params ?? st.pixelParamsDraft
			const stripSpec: LayerPixelSpec = {
				rawSrcDataUrl: stripUrl,
				frameW: anchorBuf.width,
				frameH: anchorBuf.height,
				anchorX: Math.floor(anchorBuf.width * 0.5),
				anchorY: Math.max(1, anchorBuf.height - 2),
				previewMode: 'strip',
				previewFps: 5,
				params: {
					...baseParams,
					targetW: strip.width,
					targetH: strip.height,
					cols: 4,
					rows: 1,
					seamlessTile: false
				}
			}

			set((cur) => ({
				...updateDocById(cur, doc.id, (d) => {
					const newW = Math.max(d.width, strip.width)
					const newH = Math.max(d.height, strip.height)
					const stripLayer: Layer = {
						id: newId,
						name: nextDerivedLayerName(target.name, 'Idle 4f', d.layers),
						kind: 'raster',
						visible: true,
						locked: false,
						opacity: 1,
						blendMode: 'normal',
						x: 0,
						y: 0,
						width: strip.width,
						height: strip.height,
						scaleX: 1,
						scaleY: 1,
						rotation: 0,
						zDepth: target.zDepth,
						srcDataUrl: stripUrl,
						pixelSpec: stripSpec,
						maskInverted: false,
						maskFeather: 0,
						adjustments: { ...DEFAULT_ADJUSTMENTS },
						perception: {}
					}
					const nextLayers = d.layers.map((l) =>
						l.id === target.id ? { ...l, visible: false } : l
					)
					nextLayers.push(stripLayer)
					return pushDocHistory(
						{
							...d,
							width: newW,
							height: newH,
							pixelArtMode: true,
							layers: nextLayers,
							selectedLayerId: newId,
							modifiedAt: Date.now()
						},
						'Synthesize 4-Frame Idle Strip ($0)',
						'layer'
					)
				}),
				...(cur.activeDocId === doc.id
					? {
							selectedLayerIds: [newId],
							generateStageMode: 'pixel' as const,
							fitRequestSeq: cur.fitRequestSeq + 1
						}
					: {}),
				toast: {
					id: Date.now(),
					message: `Synthesized 4-frame idle breathing strip (${strip.width}×${strip.height} · $0)`,
					tone: 'success'
				}
			}))
		} catch (err) {
			st.showToast(err instanceof Error ? err.message : 'Idle strip synthesis failed', 'error')
		}
	}
})
