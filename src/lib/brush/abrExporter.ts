// Lossless .imagelab-brush ZIP & Full Photoshop .ABR v6.2 Exporter
// -----------------------------------------------------------------
// Description: Exports any set of ImageLab BrushPresets + bitmap assets either as
// a lossless `.imagelab-brush` ZIP (preserving Kubelka-Munk, 3D Impasto, Ribbon,
// stabilizers, and custom curves) OR as a full binary Photoshop `.abr` v6.2 file
// (`8BIM samp` PackBits-RLE grayscale tip masks + `8BIM patt` VMA v3 paper/grain
// textures + `8BIM desc` complete ActionDescriptor tree) compatible with Photoshop,
// Krita, Procreate, and Affinity.

import { strToU8, zipSync } from 'fflate'
import { encodePackBits } from './abrParser'
import { generateGrainBuffer, generateProceduralTipBuffer } from './brushTextures'
import type {
	BrushBitmapAsset,
	BrushDualBlendMode,
	BrushGrainSettings,
	BrushPreset,
	BrushSensorBinding
} from './brushTypes'

export interface RawGrayscaleBitmap {
	width: number
	height: number
	gray: Uint8Array
}

class BinaryWriter {
	private chunks: number[] = []

	u8(v: number): void {
		this.chunks.push(v & 0xff)
	}

	u16(v: number): void {
		this.chunks.push((v >> 8) & 0xff, v & 0xff)
	}

	u32(v: number): void {
		this.chunks.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)
	}

	i32(v: number): void {
		this.u32(v | 0)
	}

	f64(v: number): void {
		const buf = new ArrayBuffer(8)
		new DataView(buf).setFloat64(0, v, false)
		const arr = new Uint8Array(buf)
		for (let i = 0; i < arr.length; i++) this.chunks.push(arr[i]!)
	}

	ascii(s: string): void {
		for (let i = 0; i < s.length; i++) this.chunks.push(s.charCodeAt(i) & 0x7f)
	}

	pascalString(s: string): void {
		const len = Math.min(255, s.length)
		this.u8(len)
		this.ascii(s.slice(0, len))
	}

	bytes(arr: Uint8Array): void {
		for (let i = 0; i < arr.length; i++) this.chunks.push(arr[i]!)
	}

	unicodeString(s: string): void {
		this.u32(s.length + 1)
		for (let i = 0; i < s.length; i++) this.u16(s.charCodeAt(i))
		this.u16(0)
	}

	descriptorKey(k: string): void {
		if (k.length === 4) {
			this.u32(0)
			this.ascii(k)
		} else {
			this.u32(k.length)
			this.ascii(k)
		}
	}

	pad4(): void {
		while (this.chunks.length % 4 !== 0) this.chunks.push(0)
	}

	toUint8Array(): Uint8Array {
		return new Uint8Array(this.chunks)
	}
}

function makeUuidLike(seed: string): string {
	// Deterministic 36-char ASCII UUID matching Photoshop `8BIM samp` / `patt` expectations
	let h1 = 0x811c9dc5
	let h2 = 0x9e3779b9
	for (let i = 0; i < seed.length; i++) {
		const c = seed.charCodeAt(i)
		h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
		h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
	}
	const hex = (n: number, w = 8) => (n >>> 0).toString(16).padStart(w, '0').slice(-w)
	return `${hex(h1)}-${hex(h2, 4)}-4${hex(h1 ^ h2, 3)}-a${hex(h2 >>> 4, 3)}-${hex(h1 + h2)}${hex(h2 ^ 0x55aa, 4)}`
}

function writeBoolField(w: BinaryWriter, key: string, val: boolean): void {
	w.descriptorKey(key)
	w.ascii('bool')
	w.u8(val ? 1 : 0)
}

function writeLongField(w: BinaryWriter, key: string, val: number): void {
	w.descriptorKey(key)
	w.ascii('long')
	w.i32(Math.round(val))
}

function writeUntFField(w: BinaryWriter, key: string, unit: string, val: number): void {
	w.descriptorKey(key)
	w.ascii('UntF')
	w.ascii(unit)
	w.f64(val)
}

function writeTextField(w: BinaryWriter, key: string, val: string): void {
	w.descriptorKey(key)
	w.ascii('TEXT')
	w.unicodeString(val)
}

function writeEnumField(w: BinaryWriter, key: string, enumType: string, value: string): void {
	w.descriptorKey(key)
	w.ascii('enum')
	w.descriptorKey(enumType)
	w.descriptorKey(value)
}

function dualBlendToPs(mode: BrushDualBlendMode): string {
	switch (mode) {
		case 'subtract':
			return 'Sbtr'
		case 'linear-burn':
			return 'linearBurn'
		case 'linear-height':
			return 'linearHeight'
		case 'darken':
			return 'Drkn'
		case 'color-burn':
			return 'CBrn'
		case 'color-dodge':
			return 'CDdg'
		case 'overlay':
			return 'Ovrl'
		case 'hard-mix':
			return 'hardMix'
		default:
			return 'Mltp'
	}
}

function grainBlendToPs(mode: BrushGrainSettings['blendMode']): string {
	switch (mode) {
		case 'subtract':
			return 'Sbtr'
		case 'linear-burn':
			return 'linearBurn'
		case 'linear-height':
			return 'linearHeight'
		case 'height':
			return 'Hght'
		case 'darken':
			return 'Drkn'
		case 'overlay':
			return 'Ovrl'
		case 'color-dodge':
			return 'CDdg'
		case 'color-burn':
			return 'CBrn'
		default:
			return 'Mltp'
	}
}

function sensorToPsControl(sensor?: BrushSensorBinding['sensor']): number {
	switch (sensor) {
		case 'fade':
			return 1
		case 'pressure':
			return 2
		case 'tilt':
			return 3
		case 'barrel':
			return 4
		case 'direction':
			return 6
		default:
			return 0
	}
}

function writeBrVrObject(
	w: BinaryWriter,
	key: string,
	bindings: readonly BrushSensorBinding[] | undefined,
	forceFollowDirection = false
): void {
	const primary = bindings?.find((b) => b.sensor !== 'random-dab' && b.sensor !== 'random-stroke')
	const rand = bindings?.find((b) => b.sensor === 'random-dab' || b.sensor === 'random-stroke')
	const ctl = forceFollowDirection ? 6 : sensorToPsControl(primary?.sensor)
	const jitterPct = Math.round((rand?.amount ?? 0) * 100)
	const minValPct = Math.round((primary?.curve?.[0]?.y ?? 0) * 100)
	const fadeSteps = Math.max(1, Math.round((primary?.fadeLength ?? 200) / 8))

	w.descriptorKey(key)
	w.ascii('Objc')
	w.unicodeString('')
	w.descriptorKey('brVr')
	w.u32(4)
	writeLongField(w, 'bVTy', ctl)
	writeLongField(w, 'fStp', fadeSteps)
	writeUntFField(w, 'jitter', '#Prc', jitterPct)
	writeUntFField(w, 'Mnm ', '#Prc', minValPct)
}

function encodeSampledTipEntry(uuid: string, bmp: RawGrayscaleBitmap): Uint8Array {
	const ew = new BinaryWriter()
	ew.pascalString(uuid)
	// Standard Photoshop v6.2 / v10 post-UUID padding (264 bytes before top/left/bottom/right)
	for (let i = 0; i < 264; i++) ew.u8(0)
	ew.i32(0) // top
	ew.i32(0) // left
	ew.i32(bmp.height) // bottom
	ew.i32(bmp.width) // right
	ew.u16(8) // 8-bit grayscale depth
	ew.u8(1) // PackBits RLE compression
	const packed = encodePackBits(bmp.gray, bmp.width, bmp.height)
	for (const c of packed.rowCounts) ew.u16(c)
	ew.bytes(packed.data)
	return ew.toUint8Array()
}

function encodePatternEntry(uuid: string, name: string, bmp: RawGrayscaleBitmap): Uint8Array {
	const pw = new BinaryWriter()
	pw.u32(1) // pattern version
	pw.u32(1) // Grayscale colorMode
	pw.u16(bmp.height)
	pw.u16(bmp.width)
	pw.unicodeString(name)
	pw.pascalString(uuid)

	// Encode channel 0 (VMA v3)
	const packed = encodePackBits(bmp.gray, bmp.width, bmp.height)
	const ch = new BinaryWriter()
	ch.u32(8) // depth
	ch.i32(0) // top
	ch.i32(0) // left
	ch.i32(bmp.height) // bottom
	ch.i32(bmp.width) // right
	ch.u16(8) // pixelDepth
	ch.u8(1) // PackBits RLE
	for (const c of packed.rowCounts) ch.u16(c)
	ch.bytes(packed.data)
	const chBytes = ch.toUint8Array()

	const vmaBody = new BinaryWriter()
	vmaBody.i32(0) // top
	vmaBody.i32(0) // left
	vmaBody.i32(bmp.height) // bottom
	vmaBody.i32(bmp.width) // right
	vmaBody.u32(1) // numChannels (Grayscale)
	vmaBody.u32(1) // isWritten
	vmaBody.u32(chBytes.length)
	vmaBody.bytes(chBytes)
	const vmaBytes = vmaBody.toUint8Array()

	pw.u32(3) // VMA version 3
	pw.u32(vmaBytes.length)
	pw.bytes(vmaBytes)
	return pw.toUint8Array()
}

function rgbaToAlphaGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
	const out = new Uint8Array(width * height)
	for (let i = 0; i < width * height; i++) out[i] = rgba[i * 4 + 3] ?? 0
	return out
}

function rgbaToLumaGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
	const out = new Uint8Array(width * height)
	for (let i = 0; i < width * height; i++) out[i] = rgba[i * 4] ?? 0
	return out
}

function writePresetDescriptor(
	w: BinaryWriter,
	preset: BrushPreset,
	tipUuid?: string,
	dualTipUuid?: string,
	grainUuid?: string
): void {
	w.unicodeString('')
	w.descriptorKey('brushPreset')

	const hasTipDyn = Boolean(
		preset.tip.followStroke ||
		(preset.dynamics.size && preset.dynamics.size.length > 0) ||
		(preset.dynamics.angle && preset.dynamics.angle.length > 0) ||
		(preset.dynamics.roundness && preset.dynamics.roundness.length > 0)
	)
	const hasScatter =
		preset.tip.scatterX > 0.001 || preset.tip.scatterY > 0.001 || preset.tip.count > 1
	const hasPaintDyn = Boolean(
		(preset.dynamics.opacity && preset.dynamics.opacity.length > 0) ||
		(preset.dynamics.flow && preset.dynamics.flow.length > 0)
	)
	const hasColor = preset.colorDynamics.enabled
	const hasTex = preset.grain.enabled
	const hasDual = preset.dual.enabled

	let count = 12 // Nm, Opct, Flw, Wtdg, Rpt, useTipDynamics, useScatter, usePaintDynamics, useTexture, useDualBrush, useColorDynamics, Brsh
	count += 2 // useSmoothing, smoothingValue
	if (hasTipDyn) count += 3 // szVr, angleDynamics, roundnessDynamics
	if (hasScatter) count += 3 // Sctr, Cnt, bothAxes
	if (hasPaintDyn) count += 2 // opVr, prVr
	if (hasTex) count += grainUuid ? 8 : 7
	if (hasDual) count += 1 // dualBrush
	if (hasColor) count += 6 // colorDynamicsPerTip, H, Strt, Brgh, prty, clVr

	w.u32(count)

	writeTextField(w, 'Nm  ', preset.name)
	writeUntFField(w, 'Opct', '#Prc', Math.round(preset.opacity * 100))
	writeUntFField(w, 'Flw ', '#Prc', Math.round(preset.flow * 100))
	writeBoolField(w, 'Wtdg', preset.wetEdges > 0.05)
	writeBoolField(w, 'Rpt ', preset.buildup)
	writeBoolField(w, 'useSmoothing', preset.stabilization.mode !== 'off')
	writeUntFField(w, 'smoothingValue', '#Prc', Math.round(preset.stabilization.strength * 100))

	writeBoolField(w, 'useTipDynamics', hasTipDyn)
	if (hasTipDyn) {
		writeBrVrObject(w, 'szVr', preset.dynamics.size)
		writeBrVrObject(w, 'angleDynamics', preset.dynamics.angle, preset.tip.followStroke)
		writeBrVrObject(w, 'roundnessDynamics', preset.dynamics.roundness)
	}

	writeBoolField(w, 'useScatter', hasScatter)
	if (hasScatter) {
		writeUntFField(w, 'Sctr', '#Prc', Math.round(preset.tip.scatterX * 100))
		writeLongField(w, 'Cnt ', Math.max(1, Math.min(12, Math.round(preset.tip.count))))
		writeBoolField(w, 'bothAxes', preset.tip.scatterBothAxes ?? preset.tip.scatterY > 0.02)
	}

	writeBoolField(w, 'usePaintDynamics', hasPaintDyn)
	if (hasPaintDyn) {
		writeBrVrObject(w, 'opVr', preset.dynamics.opacity)
		writeBrVrObject(w, 'prVr', preset.dynamics.flow)
	}

	writeBoolField(w, 'useTexture', hasTex)
	if (hasTex) {
		writeBoolField(w, 'InvT', Boolean(preset.grain.invertTexture))
		writeBoolField(w, 'TxtC', preset.grain.mode === 'moving')
		writeUntFField(w, 'textureScale', '#Prc', Math.round(preset.grain.scale * 100))
		writeUntFField(w, 'textureDepth', '#Prc', Math.round(preset.grain.depth * 100))
		writeUntFField(w, 'textureContrast', '#Prc', Math.round(preset.grain.contrast * 100))
		writeUntFField(w, 'textureBrightness', '#Prc', Math.round(preset.grain.brightness * 100))
		writeEnumField(w, 'textureBlendMode', 'BlnM', grainBlendToPs(preset.grain.blendMode))
		if (grainUuid) {
			w.descriptorKey('Txtr')
			w.ascii('Objc')
			w.unicodeString('')
			w.descriptorKey('Ptrn')
			w.u32(1)
			writeTextField(w, 'Idnt', grainUuid)
		}
	}

	writeBoolField(w, 'useDualBrush', hasDual)
	if (hasDual) {
		w.descriptorKey('dualBrush')
		w.ascii('Objc')
		w.unicodeString('')
		w.descriptorKey('dualBrush')
		w.u32(6)
		writeBoolField(w, 'useDualBrush', true)
		writeBoolField(w, 'Flip', Boolean(preset.dual.flip))
		writeEnumField(w, 'BlnM', 'BlnM', dualBlendToPs(preset.dual.blendMode))
		writeUntFField(w, 'Sctr', '#Prc', Math.round(preset.dual.scatter * 100))
		writeLongField(w, 'Cnt ', Math.max(1, Math.min(12, Math.round(preset.dual.count))))
		w.descriptorKey('Brsh')
		w.ascii('Objc')
		w.unicodeString('')
		w.descriptorKey(dualTipUuid ? 'sampledBrush' : 'computedBrush')
		w.u32(dualTipUuid ? 8 : 7)
		writeUntFField(w, 'Dmtr', '#Pxl', preset.tip.size * preset.dual.sizeRatio)
		writeUntFField(w, 'Hrdn', '#Prc', Math.round((preset.dual.hardness ?? 0.8) * 100))
		writeUntFField(w, 'Angl', '#Ang', Math.round(-preset.dual.angle))
		writeUntFField(w, 'Rndn', '#Prc', Math.round(preset.dual.roundness * 100))
		writeUntFField(w, 'Spcn', '#Prc', Math.round(preset.dual.spacing * 100))
		writeBoolField(w, 'flipX', preset.dual.flipX)
		writeBoolField(w, 'flipY', preset.dual.flipY)
		if (dualTipUuid) writeTextField(w, 'sampledData', dualTipUuid)
	}

	writeBoolField(w, 'useColorDynamics', hasColor)
	if (hasColor) {
		writeBoolField(w, 'colorDynamicsPerTip', preset.colorDynamics.applyPerTip)
		writeUntFField(w, 'H   ', '#Ang', Math.round(preset.colorDynamics.hueJitter * 360))
		writeUntFField(w, 'Strt', '#Prc', Math.round(preset.colorDynamics.saturationJitter * 100))
		writeUntFField(w, 'Brgh', '#Prc', Math.round(preset.colorDynamics.luminanceJitter * 100))
		writeUntFField(w, 'prty', '#Prc', Math.round(preset.colorDynamics.purity * 100))
		writeBrVrObject(w, 'clVr', [
			{
				sensor: 'random-dab',
				amount: preset.colorDynamics.fgBgJitter,
				curve: [
					{ x: 0, y: 0 },
					{ x: 1, y: 1 }
				]
			}
		])
	}

	// Inner Brsh descriptor (`sampledBrush` when carrying a real `8BIM samp` tip UUID!)
	w.descriptorKey('Brsh')
	w.ascii('Objc')
	w.unicodeString('')
	w.descriptorKey(tipUuid ? 'sampledBrush' : 'computedBrush')
	w.u32(tipUuid ? 8 : 7)
	writeUntFField(w, 'Dmtr', '#Pxl', preset.tip.size)
	writeUntFField(w, 'Hrdn', '#Prc', Math.round(preset.tip.hardness * 100))
	writeUntFField(w, 'Angl', '#Ang', Math.round(-preset.tip.angle))
	writeUntFField(w, 'Rndn', '#Prc', Math.round(preset.tip.roundness * 100))
	writeUntFField(w, 'Spcn', '#Prc', Math.round(preset.tip.spacing * 100))
	writeBoolField(w, 'flipX', preset.tip.flipX)
	writeBoolField(w, 'flipY', preset.tip.flipY)
	if (tipUuid) writeTextField(w, 'sampledData', tipUuid)
}

/**
 * Exports ImageLab brushes as a lossless `.imagelab-brush` ZIP bundle preserving
 * all native parameters (Kubelka-Munk, Impasto, Ribbon, Stabilizers, custom curves, bitmaps).
 */
export function exportImagelabBrushBundle(
	presets: readonly BrushPreset[],
	assets: readonly BrushBitmapAsset[]
): Uint8Array {
	const manifest = JSON.stringify(
		{
			format: 'imagelab-brush',
			version: 1,
			exportedAt: new Date().toISOString(),
			presets,
			assets
		},
		null,
		'\t'
	)
	return zipSync({ 'brush.json': strToU8(manifest) }, { level: 6 })
}

/**
 * Exports a full Photoshop `.abr` v6.2 binary pack (`8BIM samp` PackBits tip masks +
 * `8BIM patt` VMA v3 paper grains + `8BIM desc` ActionDescriptor tree).
 * Pass `rawAssets` (decoded custom PNG bitmaps) when exporting imported `.abr` tips/grains.
 */
export function exportAbrV6Binary(
	presets: readonly BrushPreset[],
	rawAssets?: ReadonlyMap<string, RawGrayscaleBitmap>
): Uint8Array {
	const sampEntries: Uint8Array[] = []
	const pattEntries: Uint8Array[] = []
	const tipUuidByKey = new Map<string, string>()
	const grainUuidByKey = new Map<string, string>()

	const ensureTip = (
		kind: BrushPreset['tip']['kind'],
		hardness: number,
		tipId?: string
	): string | undefined => {
		if (kind === 'round' && !tipId) return undefined
		const key =
			tipId && rawAssets?.has(tipId)
				? `asset:${tipId}`
				: `proc:${kind}:${Math.round(hardness * 10)}`
		const hit = tipUuidByKey.get(key)
		if (hit) return hit
		const uuid = makeUuidLike(`tip:${key}`)
		let bmp: RawGrayscaleBitmap | undefined
		if (tipId && rawAssets?.has(tipId)) {
			bmp = rawAssets.get(tipId)
		} else {
			const buf = generateProceduralTipBuffer(kind === 'bitmap' ? 'round' : kind, 128, hardness)
			bmp = {
				width: buf.width,
				height: buf.height,
				gray: rgbaToAlphaGray(buf.data, buf.width, buf.height)
			}
		}
		if (bmp) {
			sampEntries.push(encodeSampledTipEntry(uuid, bmp))
			tipUuidByKey.set(key, uuid)
			return uuid
		}
		return undefined
	}

	const ensureGrain = (grainId: string): string | undefined => {
		const key = rawAssets?.has(grainId) ? `asset:${grainId}` : `proc:${grainId}`
		const hit = grainUuidByKey.get(key)
		if (hit) return hit
		const uuid = makeUuidLike(`grain:${key}`)
		let bmp: RawGrayscaleBitmap | undefined
		if (rawAssets?.has(grainId)) {
			bmp = rawAssets.get(grainId)
		} else {
			const buf = generateGrainBuffer(grainId, 128)
			bmp = {
				width: buf.width,
				height: buf.height,
				gray: rgbaToLumaGray(buf.data, buf.width, buf.height)
			}
		}
		if (bmp) {
			pattEntries.push(encodePatternEntry(uuid, grainId, bmp))
			grainUuidByKey.set(key, uuid)
			return uuid
		}
		return undefined
	}

	const descWriter = new BinaryWriter()
	descWriter.u32(16) // ActionDescriptor version 16
	descWriter.unicodeString('')
	descWriter.descriptorKey('null')
	descWriter.u32(1)
	descWriter.descriptorKey('Brsh')
	descWriter.ascii('VlLs')
	descWriter.u32(presets.length)
	for (const preset of presets) {
		const tipUuid = ensureTip(preset.tip.kind, preset.tip.hardness, preset.tip.tipId)
		const dualTipUuid = preset.dual.enabled
			? ensureTip(preset.dual.tipKind, 0.7, preset.dual.tipId)
			: undefined
		const grainUuid = preset.grain.enabled ? ensureGrain(preset.grain.grainId) : undefined
		descWriter.ascii('Objc')
		writePresetDescriptor(descWriter, preset, tipUuid, dualTipUuid, grainUuid)
	}
	const descBytes = descWriter.toUint8Array()

	const sampWriter = new BinaryWriter()
	for (const entry of sampEntries) {
		sampWriter.u32(entry.length)
		sampWriter.bytes(entry)
		sampWriter.pad4()
	}
	const sampBytes = sampWriter.toUint8Array()

	const pattWriter = new BinaryWriter()
	for (const entry of pattEntries) {
		pattWriter.u32(entry.length)
		pattWriter.bytes(entry)
		pattWriter.pad4()
	}
	const pattBytes = pattWriter.toUint8Array()

	const out = new BinaryWriter()
	// ABR header: version 6, subversion 2
	out.u16(6)
	out.u16(2)

	// `8BIM samp` (PackBits-RLE grayscale tip bitmaps)
	out.ascii('8BIM')
	out.ascii('samp')
	out.u32(sampBytes.length)
	out.bytes(sampBytes)
	out.pad4()

	// `8BIM patt` (VMA v3 embedded grain/paper patterns)
	if (pattBytes.length > 0) {
		out.ascii('8BIM')
		out.ascii('patt')
		out.u32(pattBytes.length)
		out.bytes(pattBytes)
		out.pad4()
	}

	// `8BIM desc` (complete ActionDescriptor v16 tree)
	out.ascii('8BIM')
	out.ascii('desc')
	out.u32(descBytes.length)
	out.bytes(descBytes)
	out.pad4()

	return out.toUint8Array()
}
