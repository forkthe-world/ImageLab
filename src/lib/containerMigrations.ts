// .imagelab Format Schema Validation & Forward Migration Registry
// -----------------------------------------------------------------
// Description: Validates project.json payloads on open, backfills defaults for older minor
// revisions, preserves unknown extension namespaces, and runs declarative v->v+1 migrations.

export const IMAGELAB_SCHEMA_REVISION = '1.12'

export type ContainerErrorCode =
	'invalid_archive' | 'unsupported_version' | 'integrity_failed' | 'invalid_schema'

export class ContainerFormatError extends Error {
	public readonly code: ContainerErrorCode

	constructor(code: ContainerErrorCode, message: string) {
		super(message)
		this.name = 'ContainerFormatError'
		this.code = code
	}
}

export type ProjectMigrationFn = (raw: Record<string, unknown>) => Record<string, unknown>

/**
 * Forward migration registry mapping source major version `v` -> `v + 1`.
 * Keeps v1 archives upgradeable cleanly when future breaking v2+ schemas are introduced.
 */
export const MIGRATIONS: Record<number, ProjectMigrationFn> = {}

export function migrateProjectPayload(
	raw: Record<string, unknown>,
	targetVersion: number
): Record<string, unknown> {
	let current = { ...raw }
	let v = typeof current.formatVersion === 'number' ? current.formatVersion : 1
	while (v < targetVersion) {
		const step = MIGRATIONS[v]
		if (!step) {
			throw new ContainerFormatError(
				'unsupported_version',
				`No migration path from .imagelab v${v} to v${targetVersion}`
			)
		}
		current = step(current)
		v = typeof current.formatVersion === 'number' ? current.formatVersion : v + 1
	}
	return current
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function validateAndNormalizeProjectV1(raw: unknown): Record<string, unknown> {
	if (!isPlainObject(raw)) {
		throw new ContainerFormatError('invalid_schema', 'project.json must be a JSON object')
	}
	if (typeof raw.id !== 'string' || raw.id.length === 0) {
		throw new ContainerFormatError('invalid_schema', 'project.json is missing a valid "id"')
	}
	if (typeof raw.name !== 'string' || raw.name.length === 0) {
		throw new ContainerFormatError('invalid_schema', 'project.json is missing a valid "name"')
	}
	if (typeof raw.width !== 'number' || !Number.isFinite(raw.width) || raw.width < 8) {
		throw new ContainerFormatError(
			'invalid_schema',
			`project.json has invalid "width": ${String(raw.width)}`
		)
	}
	if (typeof raw.height !== 'number' || !Number.isFinite(raw.height) || raw.height < 8) {
		throw new ContainerFormatError(
			'invalid_schema',
			`project.json has invalid "height": ${String(raw.height)}`
		)
	}
	if (!Array.isArray(raw.layers)) {
		throw new ContainerFormatError('invalid_schema', 'project.json is missing "layers" array')
	}

	const normalizedLayers = raw.layers.map((item, idx) => {
		if (!isPlainObject(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
			throw new ContainerFormatError(
				'invalid_schema',
				`Layer at index ${idx} is missing required "id" or "name"`
			)
		}
		const adj = isPlainObject(item.adjustments) ? item.adjustments : {}
		return {
			...item,
			kind: typeof item.kind === 'string' ? item.kind : 'raster',
			visible: typeof item.visible === 'boolean' ? item.visible : true,
			locked: typeof item.locked === 'boolean' ? item.locked : false,
			opacity: typeof item.opacity === 'number' ? item.opacity : 1,
			blendMode: typeof item.blendMode === 'string' ? item.blendMode : 'normal',
			x: typeof item.x === 'number' ? item.x : 0,
			y: typeof item.y === 'number' ? item.y : 0,
			width: typeof item.width === 'number' && item.width >= 1 ? item.width : raw.width,
			height: typeof item.height === 'number' && item.height >= 1 ? item.height : raw.height,
			scaleX: typeof item.scaleX === 'number' ? item.scaleX : 1,
			scaleY: typeof item.scaleY === 'number' ? item.scaleY : 1,
			rotation: typeof item.rotation === 'number' ? item.rotation : 0,
			zDepth: typeof item.zDepth === 'number' ? item.zDepth : 0.5,
			maskInverted: typeof item.maskInverted === 'boolean' ? item.maskInverted : false,
			maskFeather: typeof item.maskFeather === 'number' ? item.maskFeather : 0,
			maskDisabled: typeof item.maskDisabled === 'boolean' ? item.maskDisabled : undefined,
			maskDensity:
				typeof item.maskDensity === 'number' && Number.isFinite(item.maskDensity)
					? Math.max(0, Math.min(1, item.maskDensity))
					: undefined,
			clippedToBelow: typeof item.clippedToBelow === 'boolean' ? item.clippedToBelow : undefined,
			alphaLock: typeof item.alphaLock === 'boolean' ? item.alphaLock : undefined,
			isAiGuide: typeof item.isAiGuide === 'boolean' ? item.isAiGuide : undefined,
			colorTag:
				typeof item.colorTag === 'string' &&
				['none', 'copper', 'amber', 'sage', 'slate', 'crimson'].includes(item.colorTag)
					? item.colorTag
					: undefined,
			groupId: typeof item.groupId === 'string' ? item.groupId : undefined,
			smartSourceId: typeof item.smartSourceId === 'string' ? item.smartSourceId : undefined,
			adjustments: {
				exposure: typeof adj.exposure === 'number' ? adj.exposure : 0,
				contrast: typeof adj.contrast === 'number' ? adj.contrast : 0,
				saturation: typeof adj.saturation === 'number' ? adj.saturation : 0,
				temperature: typeof adj.temperature === 'number' ? adj.temperature : 0,
				tint: typeof adj.tint === 'number' ? adj.tint : 0,
				vignette: typeof adj.vignette === 'number' ? adj.vignette : 0,
				...(typeof adj.highlights === 'number' ? { highlights: adj.highlights } : {}),
				...(typeof adj.shadows === 'number' ? { shadows: adj.shadows } : {}),
				...(typeof adj.whites === 'number' ? { whites: adj.whites } : {}),
				...(typeof adj.blacks === 'number' ? { blacks: adj.blacks } : {}),
				...(typeof adj.clarity === 'number' ? { clarity: adj.clarity } : {}),
				...(typeof adj.dehaze === 'number' ? { dehaze: adj.dehaze } : {}),
				...(Array.isArray(adj.shadowTint) ? { shadowTint: adj.shadowTint } : {}),
				...(Array.isArray(adj.midtoneTint) ? { midtoneTint: adj.midtoneTint } : {}),
				...(Array.isArray(adj.highlightTint) ? { highlightTint: adj.highlightTint } : {}),
				...(isPlainObject(adj.curves) ? { curves: adj.curves } : {})
			},
			extensions: isPlainObject(item.extensions) ? item.extensions : undefined
		}
	})

	const relightRaw = isPlainObject(raw.relight) ? raw.relight : {}
	const depthFxRaw = isPlainObject(raw.depthFx) ? raw.depthFx : {}

	return {
		...raw,
		formatVersion: 1,
		schemaRevision:
			typeof raw.schemaRevision === 'string' ? raw.schemaRevision : IMAGELAB_SCHEMA_REVISION,
		aspectRatio: typeof raw.aspectRatio === 'string' ? raw.aspectRatio : '1:1',
		backgroundColor: typeof raw.backgroundColor === 'string' ? raw.backgroundColor : 'transparent',
		selectedLayerId:
			typeof raw.selectedLayerId === 'string' || raw.selectedLayerId === null
				? raw.selectedLayerId
				: null,
		layers: normalizedLayers,
		groups: Array.isArray(raw.groups) ? raw.groups : undefined,
		smartSources: isPlainObject(raw.smartSources) ? raw.smartSources : undefined,
		postFx: isPlainObject(raw.postFx) ? raw.postFx : undefined,
		domainProfile:
			typeof raw.domainProfile === 'string' &&
			['freeform', 'pixel-16-cozy', 'pixel-32-iso', 'icon-pack', 'sticker-pack'].includes(
				raw.domainProfile
			)
				? raw.domainProfile
				: undefined,
		styleBible: isPlainObject(raw.styleBible) ? raw.styleBible : undefined,
		pixelArtMode: typeof raw.pixelArtMode === 'boolean' ? raw.pixelArtMode : undefined,
		guides: Array.isArray(raw.guides)
			? raw.guides
					.filter(
						(g): g is Record<string, unknown> =>
							isPlainObject(g) &&
							typeof g.id === 'string' &&
							(g.axis === 'x' || g.axis === 'y') &&
							typeof g.pos === 'number' &&
							Number.isFinite(g.pos)
					)
					.map((g) => ({
						id: g.id as string,
						axis: g.axis as 'x' | 'y',
						pos: g.pos as number
					}))
			: undefined,
		relight: {
			enabled: typeof relightRaw.enabled === 'boolean' ? relightRaw.enabled : false,
			ambientIntensity:
				typeof relightRaw.ambientIntensity === 'number' ? relightRaw.ambientIntensity : 0.34,
			ambientColor:
				typeof relightRaw.ambientColor === 'string' ? relightRaw.ambientColor : '#dce6f5',
			roughness: typeof relightRaw.roughness === 'number' ? relightRaw.roughness : 0.28,
			normalStrength:
				typeof relightRaw.normalStrength === 'number' ? relightRaw.normalStrength : 1.0,
			bumpFromDepth:
				typeof relightRaw.bumpFromDepth === 'boolean' ? relightRaw.bumpFromDepth : false,
			castShadows: typeof relightRaw.castShadows === 'boolean' ? relightRaw.castShadows : true,
			layerDepthSpread:
				typeof relightRaw.layerDepthSpread === 'number' ? relightRaw.layerDepthSpread : 0.4,
			toneMapper: typeof relightRaw.toneMapper === 'string' ? relightRaw.toneMapper : 'aces',
			lights: Array.isArray(relightRaw.lights) ? relightRaw.lights : [],
			...relightRaw
		},
		depthFx: {
			dofEnabled: typeof depthFxRaw.dofEnabled === 'boolean' ? depthFxRaw.dofEnabled : false,
			focusDepth: typeof depthFxRaw.focusDepth === 'number' ? depthFxRaw.focusDepth : 0.85,
			aperture: typeof depthFxRaw.aperture === 'number' ? depthFxRaw.aperture : 0.45,
			maxBlurPx: typeof depthFxRaw.maxBlurPx === 'number' ? depthFxRaw.maxBlurPx : 14,
			fogEnabled: typeof depthFxRaw.fogEnabled === 'boolean' ? depthFxRaw.fogEnabled : false,
			fogColor: typeof depthFxRaw.fogColor === 'string' ? depthFxRaw.fogColor : '#11151c',
			fogDensity: typeof depthFxRaw.fogDensity === 'number' ? depthFxRaw.fogDensity : 0.25,
			fogStart: typeof depthFxRaw.fogStart === 'number' ? depthFxRaw.fogStart : 0.35,
			parallaxEnabled:
				typeof depthFxRaw.parallaxEnabled === 'boolean' ? depthFxRaw.parallaxEnabled : false,
			parallaxStrength:
				typeof depthFxRaw.parallaxStrength === 'number' ? depthFxRaw.parallaxStrength : 18,
			parallaxX: typeof depthFxRaw.parallaxX === 'number' ? depthFxRaw.parallaxX : 0,
			parallaxY: typeof depthFxRaw.parallaxY === 'number' ? depthFxRaw.parallaxY : 0,
			...depthFxRaw
		},
		references: Array.isArray(raw.references) ? raw.references : [],
		brandKit: isPlainObject(raw.brandKit) ? raw.brandKit : { swatches: [], fonts: [] },
		conversation: Array.isArray(raw.conversation) ? raw.conversation : [],
		timeline: isPlainObject(raw.timeline) ? raw.timeline : undefined,
		snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : undefined,
		extensions: isPlainObject(raw.extensions) ? raw.extensions : undefined
	}
}
