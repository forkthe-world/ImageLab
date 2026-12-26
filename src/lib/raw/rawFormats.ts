// Camera RAW Format Registry & Canonical Types
// --------------------------------------------
// Description: Recognizes 24 camera RAW formats (.CR3, .CR2, .ARW, .NEF, .RAF, .ORF, .RW2, .DNG, etc.),
// defines EXIF camera metadata, non-destructive linear RawDevelopParams, and LayerRawSpec.

export const RAW_EXTENSIONS = [
	'cr3',
	'cr2',
	'crw',
	'nef',
	'nrw',
	'arw',
	'srf',
	'sr2',
	'raf',
	'orf',
	'rw2',
	'dng',
	'pef',
	'srw',
	'3fr',
	'fff',
	'rwl',
	'iiq',
	'erf',
	'kdc',
	'dcr',
	'mrw',
	'mos',
	'x3f'
] as const

export type RawExtension = (typeof RAW_EXTENSIONS)[number]

const RAW_EXT_SET = new Set<string>(RAW_EXTENSIONS)

export type RawWbPreset =
	'as-shot' | 'daylight' | 'cloudy' | 'shade' | 'tungsten' | 'fluorescent' | 'flash' | 'custom'

export type RawColorProfile =
	| 'atelier-natural'
	| 'filmic-agx'
	| 'portrait-skin'
	| 'landscape-vivid'
	| 'classic-chrome'
	| 'camera-standard'
	| 'flat-linear'
	| 'monochrome'
export type RawProfileId = RawColorProfile

export type RawHslBandId =
	'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'indigo' | 'magenta'

export const RAW_HSL_BANDS: ReadonlyArray<{
	id: RawHslBandId
	label: string
	centerDeg: number
	swatch: string
}> = [
	{ id: 'red', label: 'Red', centerDeg: 0, swatch: '#d6453a' },
	{ id: 'orange', label: 'Orange', centerDeg: 32, swatch: '#d97a2b' },
	{ id: 'yellow', label: 'Yellow', centerDeg: 62, swatch: '#d4b337' },
	{ id: 'green', label: 'Green', centerDeg: 122, swatch: '#4a9e52' },
	{ id: 'aqua', label: 'Aqua', centerDeg: 178, swatch: '#2e9e9b' },
	{ id: 'blue', label: 'Blue', centerDeg: 222, swatch: '#3574c4' },
	{ id: 'indigo', label: 'Indigo', centerDeg: 262, swatch: '#5260a8' },
	{ id: 'magenta', label: 'Magenta', centerDeg: 318, swatch: '#bd4c7a' }
]

export interface RawHslBandAdjust {
	/** Hue shift (-1..+1, maps to -30°..+30°). */
	h: number
	/** Saturation shift (-1..+1). */
	s: number
	/** Luminance shift (-1..+1). */
	l: number
}

export interface RawCalibrationParams {
	redHue: number
	redSat: number
	greenHue: number
	greenSat: number
	blueHue: number
	blueSat: number
}

export const DEFAULT_RAW_CALIBRATION: RawCalibrationParams = {
	redHue: 0,
	redSat: 0,
	greenHue: 0,
	greenSat: 0,
	blueHue: 0,
	blueSat: 0
}

export interface RawExifMeta {
	format?: string
	make?: string
	model?: string
	lens?: string
	iso?: number
	shutterSpeed?: string
	shutterSec?: number
	aperture?: number
	focalLengthMm?: number
	dateTaken?: string
	capturedAt?: string
	orientation?: number
	rawWidth?: number
	rawHeight?: number
	bitDepth?: number
	/** Linear As-Shot camera WB multipliers [R, G, B, G2] normalized so G=1. */
	asShotWb?: [number, number, number, number]
}

export interface RawDevelopParams {
	wbPreset: RawWbPreset
	/** Target Kelvin temperature (2000K–12000K). */
	temperatureK: number
	/** Green/Magenta tint shift (-150..+150). */
	tint: number
	/** True linear sensor exposure compensation in stops (-5..+5 EV). */
	exposureEv: number
	/** Linear midtone photographic contrast pivoted around 18% grey (-1..+1). */
	contrast: number
	/** Bidirectional linear highlight tone adjustment (-1..+1). */
	highlights: number
	/** Soft-knee linear >1.0 highlight reconstruction & shoulder compression (0..1). */
	highlightRecovery: number
	/** Filmic/AgX highlight chromaticity desaturation rolloff toward neutral white (0..1). */
	highlightRolloff: number
	/** Bidirectional linear shadow toe lift / deepen (-1..+1). */
	shadowLift: number
	/** Linear white point gain (-1..+1). */
	whites: number
	/** Linear black point toe offset (-1..+1). */
	blacks: number
	/** Scene-to-display color rendering profile. */
	profile: RawColorProfile
	/** Profile intensity blend (0..1.5, default 1). */
	profileStrength: number
	/** Optical B&W spectral color filter angle in degrees (0..360, used by Silver Monochrome). */
	monoFilterHue: number
	/** Physical linear airlight atmospheric dehaze (-1..+1). */
	dehaze: number
	/** Skin-tone-safe linear vibrance (-1..+1). */
	vibrance: number
	/** Linear saturation (-1..+1). */
	saturation: number
	/** Radial optical barrel/pincushion lens distortion correction (-1..+1). */
	lensDistortion: number
	/** Lateral Red/Cyan chromatic aberration defringe (-1..+1). */
	caRedCyan: number
	/** Lateral Blue/Yellow chromatic aberration defringe (-1..+1). */
	caBlueYellow: number
	/** Optical corner vignette compensation (-1..+1). */
	lensVignette: number
	/** Color noise reduction in linear/opponent chroma space (0..1). */
	chromaDenoise: number
	/** Edge-preserving luminance noise smoothing (0..1). */
	lumaDenoise: number
	/** Linear micro-sharpen (0..1). */
	sharpen: number
	/** Sharpening edge mask (0=all pixels, 1=crisp edges only, skipping smooth sky/skin). */
	sharpenMask: number
	/** Optional 8-band perceptual HSL color mixer overrides. */
	hsl?: Partial<Record<RawHslBandId, RawHslBandAdjust>>
	/** Optional camera RGB primary hue/saturation calibration overrides. */
	calibration?: Partial<RawCalibrationParams>
}

export interface LayerRawSpec {
	/** Runtime imperative cache key referencing decoded RGBA16F linear buffer. */
	rawAssetId: string
	/** Original camera filename (e.g. IMG_0421.CR3). */
	sourceFileName: string
	/** Optional Tauri native path for zero-copy re-hydration & full-res export. */
	sourceNativePath?: string
	/** Short uppercase format badge (e.g. 'CR3', 'ARW', 'NEF', 'RAF', 'DNG'). */
	format: string
	/** Full sensor output width & height in pixels. */
	fullWidth: number
	fullHeight: number
	/** Active interactive GPU linear proxy width & height. */
	workingWidth: number
	workingHeight: number
	/** Baseline Kelvin estimated for As-Shot WB so presets/sliders stay calibrated. */
	asShotKelvin: number
	asShotTint: number
	exif: RawExifMeta
	develop: RawDevelopParams
}

export const DEFAULT_RAW_DEVELOP: RawDevelopParams = {
	wbPreset: 'as-shot',
	temperatureK: 5500,
	tint: 0,
	exposureEv: 0,
	contrast: 0,
	highlights: 0,
	highlightRecovery: 0.35,
	highlightRolloff: 0.25,
	shadowLift: 0,
	whites: 0,
	blacks: 0,
	profile: 'atelier-natural',
	profileStrength: 1,
	monoFilterHue: 40,
	dehaze: 0,
	vibrance: 0,
	saturation: 0,
	lensDistortion: 0,
	caRedCyan: 0,
	caBlueYellow: 0,
	lensVignette: 0,
	chromaDenoise: 0.15,
	lumaDenoise: 0,
	sharpen: 0.15,
	sharpenMask: 0.25
}

export function getFileExtensionLower(filename: string): string {
	const name = filename.trim()
	const dot = name.lastIndexOf('.')
	if (dot <= 0 || dot === name.length - 1) return ''
	return name.slice(dot + 1).toLowerCase()
}

export function isRawFileName(filename: string): boolean {
	return RAW_EXT_SET.has(getFileExtensionLower(filename))
}

export function getRawFormatBadge(filename: string): string {
	const ext = getFileExtensionLower(filename)
	return RAW_EXT_SET.has(ext) ? ext.toUpperCase() : 'RAW'
}

export function inferRawMime(filename: string): string {
	const ext = getFileExtensionLower(filename)
	switch (ext) {
		case 'cr3':
			return 'image/x-canon-cr3'
		case 'cr2':
			return 'image/x-canon-cr2'
		case 'crw':
			return 'image/x-canon-crw'
		case 'nef':
		case 'nrw':
			return 'image/x-nikon-nef'
		case 'arw':
		case 'srf':
		case 'sr2':
			return 'image/x-sony-arw'
		case 'raf':
			return 'image/x-fuji-raf'
		case 'orf':
			return 'image/x-olympus-orf'
		case 'rw2':
		case 'rwl':
			return 'image/x-panasonic-rw2'
		case 'dng':
			return 'image/x-adobe-dng'
		case 'pef':
			return 'image/x-pentax-pef'
		case 'srw':
			return 'image/x-samsung-srw'
		case '3fr':
		case 'fff':
			return 'image/x-hasselblad-3fr'
		case 'iiq':
			return 'image/x-phaseone-iiq'
		case 'erf':
			return 'image/x-epson-erf'
		case 'kdc':
		case 'dcr':
			return 'image/x-kodak-dcr'
		case 'mrw':
			return 'image/x-minolta-mrw'
		case 'mos':
			return 'image/x-leaf-mos'
		case 'x3f':
			return 'image/x-sigma-x3f'
		default:
			return 'application/octet-stream'
	}
}

export function formatExifSummary(exif?: RawExifMeta | null): string {
	if (!exif) return ''
	const parts: string[] = []
	const body = [exif.make, exif.model]
		.filter(Boolean)
		.join(' ')
		.replace(/\b(\w+)\s+\1\b/gi, '$1')
		.trim()
	if (body) parts.push(body)
	if (exif.focalLengthMm && exif.focalLengthMm > 0) {
		parts.push(`${Math.round(exif.focalLengthMm)}mm`)
	}
	if (exif.aperture && exif.aperture > 0) {
		parts.push(`f/${exif.aperture.toFixed(1).replace(/\.0$/, '')}`)
	}
	if (exif.shutterSpeed) {
		parts.push(exif.shutterSpeed)
	} else if (exif.shutterSec && exif.shutterSec > 0) {
		parts.push(
			exif.shutterSec < 1
				? `1/${Math.max(1, Math.round(1 / exif.shutterSec))}s`
				: `${Number(exif.shutterSec.toFixed(1))}s`
		)
	}
	if (exif.iso && exif.iso > 0) parts.push(`ISO ${Math.round(exif.iso)}`)
	if (exif.format) parts.push(exif.format)
	return parts.join(' · ')
}
