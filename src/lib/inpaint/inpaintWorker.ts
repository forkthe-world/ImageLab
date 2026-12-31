// Guided Multi-Scale PatchMatch + Multigrid Poisson Web Worker
// ------------------------------------------------------------
// Description: Off-main-thread inpainting worker using zero-copy Transferable ArrayBuffers.

import type { RetouchBlendMode } from '../types'
import { runGuidedPatchMatchInpaint } from './patchMatch'
import { solvePoissonPatch } from './poissonSolver'

export type InpaintWorkerRequest =
	| {
			id: number
			op: 'patchmatch'
			width: number
			height: number
			sourceBuffer: ArrayBuffer
			maskBuffer: ArrayBuffer
			targetBuffer?: ArrayBuffer
			referenceBgBuffer?: ArrayBuffer
			diffusion?: number
			structureWeight?: number
			quality?: 'fast' | 'high'
			blendMode?: RetouchBlendMode
			seed?: number
	  }
	| {
			id: number
			op: 'poisson'
			width: number
			height: number
			targetBuffer: ArrayBuffer
			donorBuffer: ArrayBuffer
			maskBuffer: ArrayBuffer
			referenceBgBuffer?: ArrayBuffer
			diffusion?: number
			mixedGradients?: boolean
			blendMode?: RetouchBlendMode
	  }

export type InpaintWorkerMessage =
	| { id: number; type: 'progress'; progress: number; stage: string }
	| {
			id: number
			type: 'result'
			rgbaBuffer: ArrayBuffer
			dirtyRect: { x: number; y: number; w: number; h: number } | null
	  }
	| { id: number; type: 'error'; message: string }

const workerSelf = globalThis as unknown as {
	onmessage: ((ev: MessageEvent<InpaintWorkerRequest>) => void) | null
	postMessage: (msg: InpaintWorkerMessage, transfer?: Transferable[]) => void
}

workerSelf.onmessage = (ev: MessageEvent<InpaintWorkerRequest>) => {
	const req = ev.data
	try {
		if (req.op === 'patchmatch') {
			const res = runGuidedPatchMatchInpaint(
				new Uint8ClampedArray(req.sourceBuffer),
				new Uint8Array(req.maskBuffer),
				req.width,
				req.height,
				{
					targetRgba: req.targetBuffer ? new Uint8ClampedArray(req.targetBuffer) : undefined,
					referenceBgRgba: req.referenceBgBuffer
						? new Uint8ClampedArray(req.referenceBgBuffer)
						: undefined,
					diffusion: req.diffusion,
					structureWeight: req.structureWeight,
					quality: req.quality,
					blendMode: req.blendMode,
					seed: req.seed,
					onProgress: (progress, stage) => {
						workerSelf.postMessage({ id: req.id, type: 'progress', progress, stage })
					}
				}
			)
			const buf = res.rgba.buffer as ArrayBuffer
			workerSelf.postMessage(
				{ id: req.id, type: 'result', rgbaBuffer: buf, dirtyRect: res.dirtyRect },
				[buf]
			)
			return
		}

		const solved = solvePoissonPatch(
			new Uint8ClampedArray(req.targetBuffer),
			new Uint8ClampedArray(req.donorBuffer),
			new Uint8Array(req.maskBuffer),
			req.width,
			req.height,
			{
				referenceBgRgba: req.referenceBgBuffer
					? new Uint8ClampedArray(req.referenceBgBuffer)
					: undefined,
				diffusion: req.diffusion,
				mixedGradients: req.mixedGradients,
				blendMode: req.blendMode
			}
		)
		const buf = solved.buffer as ArrayBuffer
		workerSelf.postMessage({ id: req.id, type: 'result', rgbaBuffer: buf, dirtyRect: null }, [buf])
	} catch (err) {
		workerSelf.postMessage({
			id: req.id,
			type: 'error',
			message: err instanceof Error ? err.message : String(err)
		})
	}
}
