import { AiClientError, runNanoBanana } from '../../lib/aiClient'
import { buildDerivedAiFilterLayer, insertAiFilterLayerAbove } from '../../lib/aiLayerStack'
import { DEFAULT_ADJUSTMENTS } from '../../lib/demoProjects'
import { makeId } from '../../lib/id'
import { applyAlphaLockPreserve, applyBytePreservingMask } from '../../lib/maskComposite'
import {
	autoAlignImageToSource,
	autoAlignPerceptionMap,
	convertUvTransformToLayerBox,
	DEFAULT_PERCEPTION_TRANSFORM,
	prepareAlignedSource,
	preparePerceptionSource,
	remapPerceptionTransformBetweenBoxes,
	unpadImageResult,
	unpadPerceptionResult,
	type LayerBox
} from '../../lib/perceptionAlign'
import { computeCanvasDims, estimateRequestCost } from '../../lib/pricing'
import { summarizeRelightLights } from '../../lib/prompts'
import {
	createMaskFromSegmentationClick,
	extractCutoutDataUrlFromMask
} from '../../lib/segmentationMask'
import { extractEditableSvgLayers } from '../../lib/svgParser'
import type {
	BlendMode,
	IntrinsicPbrMapKind,
	Layer,
	PerceptionUvTransform,
	ReferenceSlot,
	UsageLedgerEntry,
	ViewChannel
} from '../../lib/types'
import { getActiveDocument, pushDocHistory, updateActiveDoc } from '../studioHelpers'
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
	| 'applySegmentationPick'
	| 'abortActiveJob'
	| 'executeAiAction'
>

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
				get().updatePerceptionTransform(id, kind, res.transform, true)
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
				updateActiveDoc(s, (curDoc) => {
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
					...updateActiveDoc(cur, (d) => {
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
					...updateActiveDoc(cur, (d) => {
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
					selectedLayerIds: [newId],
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
				...updateActiveDoc(cur, (d) =>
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

	runRelightPolish: async (compositedPngDataUrl, resolution = '1K', unlitReferenceDataUrl) => {
		const st = get()
		if (st.busyJob) return
		const doc = getActiveDocument(st)
		const ac = new AbortController()
		const jobId = makeId('job')
		const startedAt = Date.now()
		const est = estimateRequestCost({
			resolution,
			layerCount: 1,
			effort: 'high',
			webSearch: false,
			promptChars: 540
		})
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
						label: 'Original unlit photo for identity & texture',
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
			const lightsSummary = summarizeRelightLights(doc.relight.lights)
			const res = await runNanoBanana(
				{
					action: 'relight-polish',
					prompt: lightsSummary,
					aspectRatio: prep.aspectRatio,
					resolution,
					transparent: false,
					effort: 'high',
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
				...updateActiveDoc(cur, (d) => {
					const visibleIds = d.layers.filter((l) => l.visible).map((l) => l.id)
					const polishLayer = buildDerivedAiFilterLayer(undefined, {
						id: newId,
						name: 'NB3 Render Polish',
						srcDataUrl: unpaddedPolish.dataUrl,
						width: d.width,
						height: d.height,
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
				selectedLayerIds: [newId],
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
				...updateActiveDoc(cur, (d) =>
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
				selectedLayerIds: [newId],
				segPickAction: null,
				viewChannel: 'composite',
				toast: {
					id: Date.now(),
					message: `${st.settings.locale === 'fr' ? 'Objet extrait' : 'Extracted object'} (${picked.sampledHex}, $0)`,
					tone: 'success'
				}
			}))
			return
		}

		const maskMode = mode === 'opacity-mask' ? 'opacity' : 'ai-edit'
		set((cur) => ({
			...updateActiveDoc(cur, (d) =>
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
				message: `${st.settings.locale === 'fr' ? 'Masque appliqué' : 'Mask applied'} (${picked.sampledHex}, $0)`,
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

			const res = await runNanoBanana(
				{
					action: params.action,
					prompt: params.prompt,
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
							: params.transparent,
					effort: params.effort,
					webSearch: isLockedGeometry ? false : params.webSearch,
					layerCount: params.layerCount,
					seed: params.seed,
					sourceImageDataUrl: needsSource,
					sourcePadded: prep?.padded,
					maskImageDataUrl: params.action === 'edit' ? selectedLayer?.maskDataUrl : undefined,
					doodleImageDataUrl: params.action === 'edit' ? params.doodleDataUrl : undefined,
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
				for (const im of res.images) {
					let layerUrl = im.dataUrl
					try {
						const unpadded = await unpadImageResult(im.dataUrl, prep, true)
						layerUrl = unpadded.dataUrl
					} catch {
						layerUrl = im.dataUrl
					}
					try {
						const aligned = await autoAlignImageToSource(rawSource, layerUrl)
						if (aligned.applied) alignedExplodeCount++
						processedExplode.push({
							dataUrl: layerUrl,
							transform: aligned.transform,
							applied: aligned.applied
						})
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

				const updatedDocs = updateActiveDoc(cur, (d) => {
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
								name: idx === 0 ? 'Layer 0 · Background' : `Layer ${idx} · Subject`,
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
							name: targetLayer ? `${targetLayer.name} · AI Edit` : 'NB3 AI Edit',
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
								? `${targetLayer.name} · AI Upscale ${params.resolution}`
								: `NB3 Upscale ${params.resolution}`,
							srcDataUrl: primaryUrl,
							width: dims.width,
							height: dims.height,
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
										width: d.layers.length === 0 ? dims.width : d.width,
										height: d.layers.length === 0 ? dims.height : d.height,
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
									? 'RGBA Cutout'
									: params.prompt.slice(0, 24) || 'NB3 Layer',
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
							nextDoc.width = dims.width
							nextDoc.height = dims.height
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
					...(newTopLayerId ? { selectedLayerIds: [newTopLayerId] } : {}),
					busyJob: null,
					abortController: null,
					hasDoodleOverlay: false,
					doodleClearSeq: cur.doodleClearSeq + 1,
					...(params.action === 'normals' ||
					params.action === 'depth' ||
					params.action === 'segmentation'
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
	}
})

