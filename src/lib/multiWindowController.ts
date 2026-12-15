// Multi-Window Master / Satellite Runtime Controller
// --------------------------------------------------
// Description: Connects Zustand's useStudioStore to BroadcastChannel + OPFS/IDB binary blobs
// so Main stays the single source of truth (zero overhead when 0 satellites are open) while
// secondary OS/Browser windows stay live, editable, and synchronized at 60fps.

import {
	createSyncChannel,
	FORWARDABLE_STUDIO_ACTIONS,
	packDocumentForSync,
	packValueForSync,
	unpackDocumentFromSync,
	unpackValueFromSync,
	type LiveDraftPatch,
	type MultiWindowMessage,
	type StudioWindowRole,
	type SyncedStudioStatePayload
} from './multiWindowSync'
import { destroyDesktopWindow, getCurrentWindowBounds } from './platform'
import type { StudioDocument } from './types'
import { applyColorSchemeMeta, useStudioStore } from '../store/studioStore'

type LiveDraftListener = (patch: LiveDraftPatch | null) => void
type CameraMatchListener = (
	mode: 'zoom' | 'location' | 'all',
	cam: { panX: number; panY: number; zoom: number }
) => void

const liveDraftListeners = new Set<LiveDraftListener>()
const cameraMatchListeners = new Set<CameraMatchListener>()

let activeChannel: BroadcastChannel | null = null
let activeWindowLabel = 'main'
let satelliteActionsPatched = false
let applyingRemoteState = false
let satelliteTargetDocId: string | undefined

export function subscribeRemoteLiveDraft(cb: LiveDraftListener): () => void {
	liveDraftListeners.add(cb)
	return () => {
		liveDraftListeners.delete(cb)
	}
}

export function subscribeRemoteCameraMatch(cb: CameraMatchListener): () => void {
	cameraMatchListeners.add(cb)
	return () => {
		cameraMatchListeners.delete(cb)
	}
}

export function emitLiveDraftSync(patch: LiveDraftPatch | null): void {
	if (!activeChannel) return
	const msg: MultiWindowMessage = {
		type: 'LIVE_DRAFT',
		fromLabel: activeWindowLabel,
		patch
	}
	try {
		activeChannel.postMessage(msg)
	} catch {
		// Ignore closed channel
	}
}

export function emitCameraMatchSync(
	mode: 'zoom' | 'location' | 'all',
	cam: { panX: number; panY: number; zoom: number }
): void {
	if (!activeChannel) return
	const msg: MultiWindowMessage = {
		type: 'CAMERA_MATCH',
		fromLabel: activeWindowLabel,
		mode,
		cam
	}
	try {
		activeChannel.postMessage(msg)
	} catch {
		// Ignore closed channel
	}
}

export function emitMainWindowClosing(): void {
	if (!activeChannel) return
	const msg: MultiWindowMessage = { type: 'MAIN_CLOSING' }
	try {
		activeChannel.postMessage(msg)
	} catch {
		// Ignore closed channel
	}
}

export async function requestSatelliteDockBack(
	role: Exclude<StudioWindowRole, { kind: 'main' }>
): Promise<void> {
	if (activeChannel) {
		const msg: MultiWindowMessage = {
			type: 'DOCK_BACK',
			label: role.label,
			kind: role.kind,
			...(role.kind === 'view'
				? { docId: role.docId, viewId: role.viewId }
				: { panels: role.panels })
		}
		try {
			activeChannel.postMessage(msg)
		} catch {
			// Ignore
		}
	}
	await destroyDesktopWindow()
}

function buildSyncedStateSkeleton(packedDocs: StudioDocument[]): SyncedStudioStatePayload {
	const s = useStudioStore.getState()
	return {
		documents: packedDocs,
		activeDocId: s.activeDocId,
		selectedLayerIds: s.selectedLayerIds,
		settings: {
			provider: s.settings.provider,
			locale: s.settings.locale,
			colorScheme: s.settings.colorScheme,
			defaultResolution: s.settings.defaultResolution,
			defaultEffort: s.settings.defaultEffort
		},
		workspaceMode: s.workspaceMode,
		activeTool: s.activeTool,
		viewChannel: s.viewChannel,
		inspectSoloSelected: s.inspectSoloSelected,
		depthColormap: s.depthColormap,
		normalDiagOverlay: s.normalDiagOverlay,
		inspectOverlayOpacity: s.inspectOverlayOpacity,
		wipeEnabled: s.wipeEnabled,
		wipeX: s.wipeX,
		wipeMode: s.wipeMode,
		aiAction: s.aiAction,
		aiInputSource: s.aiInputSource,
		inspectorTab: s.inspectorTab,
		focusedLayerModule: s.focusedLayerModule,
		selectedLightId: s.selectedLightId,
		brushSize: s.brushSize,
		brushHardness: s.brushHardness,
		brushOpacity: s.brushOpacity,
		brushFlow: s.brushFlow,
		brushSmoothing: s.brushSmoothing,
		brushSpacing: s.brushSpacing,
		brushColor: s.brushColor,
		brushSecondaryColor: s.brushSecondaryColor,
		maskBrushColor: s.maskBrushColor,
		maskBrushSecondaryColor: s.maskBrushSecondaryColor,
		layerEditTarget: s.layerEditTarget,
		maskRubylithOverlay: s.maskRubylithOverlay,
		brushPreset: s.brushPreset,
		brushTargetMode: s.brushTargetMode,
		eraserMode: s.eraserMode,
		penMode: s.penMode,
		marqueeKind: s.marqueeKind,
		lassoKind: s.lassoKind,
		smartSelectKind: s.smartSelectKind,
		magneticSnapRadius: s.magneticSnapRadius,
		selectedNodeIds: s.selectedNodeIds,
		symmetryMode: s.symmetryMode,
		activeSelection: s.activeSelection,
		marqueeShape: s.marqueeShape,
		selectionBooleanOp: s.selectionBooleanOp,
		lassoSmoothing: s.lassoSmoothing,
		selectionFeather: s.selectionFeather,
		selectionOverlayTint: s.selectionOverlayTint,
		smartTolerance: s.smartTolerance,
		smartContiguous: s.smartContiguous,
		smartSampleAllLayers: s.smartSampleAllLayers,
		smartBrushSize: s.smartBrushSize,
		smartRangeKind: s.smartRangeKind,
		smartRangeMin: s.smartRangeMin,
		smartRangeMax: s.smartRangeMax,
		smartRangeSoftness: s.smartRangeSoftness,
		shapeKind: s.shapeKind,
		shapeDrawMode: s.shapeDrawMode,
		shapeFill: s.shapeFill,
		shapeFill2: s.shapeFill2,
		shapeUseGradient: s.shapeUseGradient,
		shapePatternFill: s.shapePatternFill,
		shapeStroke: s.shapeStroke,
		shapeStrokeWidth: s.shapeStrokeWidth,
		fillToolMode: s.fillToolMode,
		fillDrawMode: s.fillDrawMode,
		fillBucketSource: s.fillBucketSource,
		fillBucketPatternId: s.fillBucketPatternId,
		fillBucketTolerance: s.fillBucketTolerance,
		fillBucketContiguous: s.fillBucketContiguous,
		fillBucketOpacity: s.fillBucketOpacity,
		gradientStops: s.gradientStops,
		gradientReverse: s.gradientReverse,
		gradientDither: s.gradientDither,
		canvasWrapMode: s.canvasWrapMode,
		snapEnabled: s.snapEnabled,
		doodleColor: s.doodleColor,
		recentColors: s.recentColors,
		usageLedger: s.usageLedger,
		sessionSpendUsd: s.sessionSpendUsd,
		busyJob: s.busyJob,
		batchCandidates: s.batchCandidates,
		pixelParamsDraft: s.pixelParamsDraft
	}
}

/**
 * Starts the Master sync host inside Main Studio window.
 * Zero packing overhead while `connectedSatellites.size === 0`.
 */
export function startMainWindowSyncHost(opts?: {
	onDetachedClosed?: (
		label: string,
		kind: 'view' | 'panel',
		bounds?: { x: number; y: number; width: number; height: number }
	) => void
	onDockBack?: (msg: Extract<MultiWindowMessage, { type: 'DOCK_BACK' }>) => void
}): () => void {
	const channel = createSyncChannel()
	if (!channel) return () => {}
	activeChannel = channel
	activeWindowLabel = 'main'

	const connectedSatellites = new Set<string>()
	const packedDocCache = new Map<
		string,
		{ modifiedAt: number; layerSig: string; doc: StudioDocument }
	>()
	let rev = 0
	let broadcastTimer: ReturnType<typeof setTimeout> | null = null
	let sending = false
	let pendingSend = false

	const packDocsCached = async (docs: StudioDocument[]): Promise<StudioDocument[]> => {
		const out: StudioDocument[] = []
		for (const doc of docs) {
			const layerSig = `${doc.layers.length}:${doc.selectedLayerId ?? ''}:${doc.historyIndex}:${doc.name}`
			const hit = packedDocCache.get(doc.id)
			if (hit && hit.modifiedAt === doc.modifiedAt && hit.layerSig === layerSig) {
				out.push(hit.doc)
				continue
			}
			const packed = await packDocumentForSync(doc)
			packedDocCache.set(doc.id, { modifiedAt: doc.modifiedAt, layerSig, doc: packed })
			out.push(packed)
		}
		return out
	}

	const pushSnapshot = async (force = false) => {
		if (!force && connectedSatellites.size === 0) return
		if (sending) {
			pendingSend = true
			return
		}
		sending = true
		pendingSend = false
		try {
			const st = useStudioStore.getState()
			const packedDocs = await packDocsCached(st.documents)
			const state = buildSyncedStateSkeleton(packedDocs)
			rev += 1
			const msg: MultiWindowMessage = { type: 'STATE_SYNC', rev, state }
			channel.postMessage(msg)
		} catch {
			// Ignore transient serialization errors
		} finally {
			sending = false
			if (pendingSend) {
				void pushSnapshot(force)
			}
		}
	}

	const schedulePush = () => {
		if (connectedSatellites.size === 0) return
		if (broadcastTimer) clearTimeout(broadcastTimer)
		broadcastTimer = setTimeout(() => {
			broadcastTimer = null
			void pushSnapshot(false)
		}, 24)
	}

	const unsubStore = useStudioStore.subscribe(() => {
		schedulePush()
	})

	channel.onmessage = (ev: MessageEvent<MultiWindowMessage>) => {
		const msg = ev.data
		if (!msg || typeof msg !== 'object') return

		if (msg.type === 'HELLO') {
			connectedSatellites.add(msg.label)
			void pushSnapshot(true)
			return
		}

		if (msg.type === 'LIVE_DRAFT') {
			for (const cb of liveDraftListeners) cb(msg.patch)
			return
		}

		if (msg.type === 'CAMERA_MATCH') {
			for (const cb of cameraMatchListeners) cb(msg.mode, msg.cam)
			return
		}

		if (msg.type === 'DOCK_BACK') {
			connectedSatellites.delete(msg.label)
			opts?.onDockBack?.(msg)
			return
		}

		if (msg.type === 'GOODBYE') {
			connectedSatellites.delete(msg.label)
			opts?.onDetachedClosed?.(msg.label, msg.kind, msg.bounds)
			return
		}

		if (msg.type === 'DISPATCH_ACTION') {
			if (!FORWARDABLE_STUDIO_ACTIONS.has(msg.action)) return
			connectedSatellites.add(msg.fromLabel)
			void (async () => {
				try {
					const unpackedArgs = (await unpackValueFromSync(msg.args)) as unknown[]
					const st = useStudioStore.getState()
					if (msg.targetDocId && st.activeDocId !== msg.targetDocId) {
						if (st.documents.some((d) => d.id === msg.targetDocId)) {
							st.switchDocument(msg.targetDocId)
						}
					}
					const fn = (useStudioStore.getState() as unknown as Record<string, unknown>)[msg.action]
					if (typeof fn === 'function') {
						await (fn as (...a: unknown[]) => unknown)(...unpackedArgs)
					}
					void pushSnapshot(true)
				} catch {
					// Ignore malformed remote dispatch
				}
			})()
		}
	}

	return () => {
		unsubStore()
		if (broadcastTimer) clearTimeout(broadcastTimer)
		channel.close()
		if (activeChannel === channel) activeChannel = null
	}
}

/**
 * Starts the Satellite sync client inside a Detached Document View or Detached Panel OS window.
 * Wraps forwardable Zustand actions once so edits mirror seamlessly to Main.
 */
export function startSatelliteWindowSync(
	role: Exclude<StudioWindowRole, { kind: 'main' }>,
	opts?: {
		onHydrated?: () => void
	}
): () => void {
	const channel = createSyncChannel()
	if (!channel) return () => {}
	activeChannel = channel
	activeWindowLabel = role.label
	satelliteTargetDocId = role.kind === 'view' ? role.docId : undefined

	// Wrap forwardable actions on the satellite store ONCE so every UI component works natively
	if (!satelliteActionsPatched) {
		satelliteActionsPatched = true
		const rawState = useStudioStore.getState() as unknown as Record<string, unknown>
		const wrappedPatch: Record<string, unknown> = {}

		for (const actionName of FORWARDABLE_STUDIO_ACTIONS) {
			const original = rawState[actionName]
			if (typeof original !== 'function') continue
			wrappedPatch[actionName] = (...args: unknown[]) => {
				const res = (original as (...a: unknown[]) => unknown)(...args)
				if (!applyingRemoteState && activeChannel) {
					const ch = activeChannel
					const fromLabel = activeWindowLabel
					const targetDocId = satelliteTargetDocId
					void packValueForSync(args).then((packedArgs) => {
						const msg: MultiWindowMessage = {
							type: 'DISPATCH_ACTION',
							fromLabel,
							targetDocId,
							action: actionName,
							args: packedArgs as unknown[]
						}
						try {
							ch.postMessage(msg)
						} catch {
							// Ignore closed channel
						}
					})
				}
				return res
			}
		}

		useStudioStore.setState(wrappedPatch as Partial<ReturnType<typeof useStudioStore.getState>>)
	}

	let lastRev = 0
	let hydratedOnce = false
	let unpackSeq = 0

	channel.onmessage = (ev: MessageEvent<MultiWindowMessage>) => {
		const msg = ev.data
		if (!msg || typeof msg !== 'object') return

		if (msg.type === 'MAIN_CLOSING') {
			void destroyDesktopWindow()
			return
		}

		if (msg.type === 'LIVE_DRAFT' && msg.fromLabel !== role.label) {
			for (const cb of liveDraftListeners) cb(msg.patch)
			return
		}

		if (msg.type === 'CAMERA_MATCH' && msg.fromLabel !== role.label) {
			for (const cb of cameraMatchListeners) cb(msg.mode, msg.cam)
			return
		}

		if (msg.type === 'STATE_SYNC') {
			if (msg.rev < lastRev) return
			lastRev = msg.rev
			const mySeq = ++unpackSeq
			void (async () => {
				const docs = await Promise.all(msg.state.documents.map((d) => unpackDocumentFromSync(d)))
				if (mySeq !== unpackSeq) return
				applyingRemoteState = true
				try {
					const cur = useStudioStore.getState()
					const nextSettings = {
						...cur.settings,
						...msg.state.settings
					}
					if (nextSettings.colorScheme !== cur.settings.colorScheme) {
						applyColorSchemeMeta(nextSettings.colorScheme)
					}
					useStudioStore.setState({
						...msg.state,
						documents: docs,
						activeDocId:
							role.kind === 'view' && docs.some((d) => d.id === role.docId)
								? role.docId
								: msg.state.activeDocId,
						settings: nextSettings,
						workspaceHydrated: true
					})
					if (!hydratedOnce) {
						hydratedOnce = true
						opts?.onHydrated?.()
					}
				} finally {
					applyingRemoteState = false
				}
			})()
		}
	}

	const sendHello = () => {
		const msg: MultiWindowMessage = { type: 'HELLO', label: role.label, kind: role.kind }
		try {
			channel.postMessage(msg)
		} catch {
			// Ignore
		}
	}

	sendHello()
	const retryTimer = setTimeout(() => {
		if (!hydratedOnce) sendHello()
	}, 350)

	const sendGoodbye = () => {
		void getCurrentWindowBounds().then((bounds) => {
			const msg: MultiWindowMessage = {
				type: 'GOODBYE',
				label: role.label,
				kind: role.kind,
				bounds
			}
			try {
				channel.postMessage(msg)
			} catch {
				// Ignore
			}
		})
	}
	window.addEventListener('pagehide', sendGoodbye)
	window.addEventListener('beforeunload', sendGoodbye)

	return () => {
		clearTimeout(retryTimer)
		window.removeEventListener('pagehide', sendGoodbye)
		window.removeEventListener('beforeunload', sendGoodbye)
		channel.close()
		if (activeChannel === channel) activeChannel = null
	}
}
