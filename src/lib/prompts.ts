// Nano Banana 3 Prompt Builders
// -----------------------------
// Description: Pure prompt constructors for alpha generation, layer decomposition, cutouts, and dense perception.

import type {
	BrandKit,
	DepthFxSettings,
	IntrinsicPbrMapKind,
	Light3D,
	ReferenceSlot,
	RelightSettings,
	ResolutionTier
} from './types'

export function appendBrandAndRefHints(
	prompt: string,
	brandKit?: BrandKit,
	references?: ReferenceSlot[]
): string {
	const parts: string[] = [prompt.trim()]
	const activeRefs = (references ?? []).filter((r) => r.enabled).slice(0, 14)

	if (activeRefs.length > 0) {
		const refLines = activeRefs.map((r, i) => `Reference ${i + 1} (${r.role}): ${r.label}`)
		parts.push(`Reference mapping:\n${refLines.join('\n')}`)
	}

	if (brandKit && brandKit.swatches.length > 0) {
		const hexList = brandKit.swatches.map((s) => `${s.name} ${s.hex}`).join(', ')
		parts.push(`Use exact brand colors: ${hexList}.`)
	}

	if (brandKit && brandKit.fonts.length > 0) {
		parts.push(`Typography preference: ${brandKit.fonts.join(', ')}.`)
	}

	return parts.filter(Boolean).join('\n\n')
}

export function buildGeneratePrompt(
	prompt: string,
	options: {
		transparent?: boolean
		brandKit?: BrandKit
		references?: ReferenceSlot[]
	} = {}
): string {
	const base = appendBrandAndRefHints(prompt, options.brandKit, options.references)
	if (options.transparent) {
		return `${base}\n\nIsolate the subject cleanly on a completely transparent background. Output a 4-channel RGBA PNG with crisp anti-aliased alpha edges.`
	}
	return base
}

export function buildExplodePrompt(
	prompt: string,
	options: {
		layerCount?: number
		hasSourceImage?: boolean
		padded?: boolean
		brandKit?: BrandKit
		references?: ReferenceSlot[]
	} = {}
): string {
	const count = Math.min(6, Math.max(3, options.layerCount ?? 3))
	const base = appendBrandAndRefHints(
		prompt || 'Decompose this image into cleanly separated, registered layers.',
		options.brandKit,
		options.references
	)
	const sourceClause = options.hasSourceImage
		? 'Decompose the provided source image'
		: 'Generate the described scene and decompose it'
	const registrationClause = options.hasSourceImage
		? '\n- Strict Geometric Registration: every output layer must share the exact pixel-for-pixel camera framing, perspective, aspect ratio, position, and scale of the source image with zero panning, zooming, cropping, warping, or stretching between layers.\n- Mutually Exclusive Separation: any foreground subject or element placed onto Layers 1 to ' +
			`${count - 1} must be cleanly removed and inpainted out of Layer 0 so no duplicate elements, split edges, or ghost halos remain across adjacent layers.`
		: ''
	const paddingClause = options.padded
		? '\n- Outer Padding Preservation: the input image contains uniform transparent outer letterbox/pillarbox padding bars solely to match the requested aspect ratio. Keep the inner artwork at its exact pixel position, scale, and aspect ratio on every layer without zooming or cropping into it, and keep those outer bars completely transparent on every layer.'
		: ''

	return `${base}\n\n${sourceClause} into ${count} separate full-canvas registered layers with identical framing and dimensions:\n- Layer 0: clean background plate with all foreground objects and text removed and naturally inpainted.\n- Layers 1 to ${count - 1}: individual foreground objects, subjects, or typography isolated onto transparent 4-channel RGBA PNG backgrounds.${registrationClause}${paddingClause}`
}

export function buildCutoutPrompt(
	targetDescription: string,
	options: { padded?: boolean } = {}
): string {
	const target = targetDescription.trim() || 'the main foreground subject'
	const paddingClause = options.padded
		? ' The input image contains uniform transparent outer letterbox/pillarbox padding bars solely to match the requested aspect ratio. Keep the inner artwork at its exact pixel position, scale, and aspect ratio without zooming or cropping into it, and keep those outer bars completely transparent.'
		: ''
	return `Isolate ${target} from the provided image onto a completely transparent 4-channel RGBA PNG background. Keep the exact pixel position, scale, lighting, and edge detail untouched.${paddingClause}`
}

export function buildInpaintPrompt(
	instruction: string,
	options: {
		hasMask?: boolean
		hasDoodle?: boolean
		brandKit?: BrandKit
		references?: ReferenceSlot[]
	} = {}
): string {
	const base = appendBrandAndRefHints(instruction, options.brandKit, options.references)
	const clauses: string[] = [base]
	if (options.hasMask) {
		clauses.push(
			'A binary/soft edit mask image is attached: edit ONLY the white masked regions and keep all black unmasked pixels completely unchanged.'
		)
	}
	if (options.hasDoodle) {
		clauses.push(
			'An annotation sketch overlay is attached indicating where and how to modify the scene; follow the visual markup naturally without rendering the annotation ink itself.'
		)
	}
	return clauses.join('\n\n')
}

export function buildUpscalePrompt(tier: ResolutionTier): string {
	return `Upscale the provided image to crisp ${tier} detail. Preserve the exact composition, colors, typography, silhouette, and transparent alpha channel without altering subject identity.`
}

export function summarizeRelightLights(lights: Light3D[]): string {
	const active = lights.filter((l) => l.enabled && l.intensity > 0.01)
	if (active.length === 0) return ''
	const posDesc = (x: number, y: number) => {
		const v = y < 0.36 ? 'top' : y > 0.64 ? 'bottom' : 'mid'
		const h = x < 0.36 ? 'left' : x > 0.64 ? 'right' : 'center'
		return v === 'mid' && h === 'center' ? 'center-front' : `${v}-${h}`
	}
	return active
		.map((l) => {
			const specNote = l.specular > 0.05 ? `, specular ${l.specular.toFixed(1)}` : ', matte diffuse'
			const falloffNote =
				l.radius < 1.15 ? ', tight hard beam' : l.radius > 1.65 ? ', soft wide falloff' : ''
			return `${l.name} (${l.kind} at ${posDesc(l.x, l.y)}, Z=${l.z.toFixed(2)}, color ${l.color}, intensity ${l.intensity.toFixed(1)}${falloffNote}${specNote})`
		})
		.join('; ')
}

export function summarizeRelightScene(relight: RelightSettings, depthFx?: DepthFxSettings): string {
	const parts: string[] = []
	const lightsStr = summarizeRelightLights(relight.lights)
	if (lightsStr) parts.push(`Lights: ${lightsStr}`)

	const amb = relight.ambientIntensity
	const ambDesc =
		amb <= 0.18
			? 'very dark low-key shadows'
			: amb <= 0.32
				? 'moody medium-dark shadows'
				: amb >= 0.55
					? 'bright high-key ambient fill'
					: 'balanced studio ambient fill'
	parts.push(`Ambient: ${ambDesc} (${amb.toFixed(2)}, ${relight.ambientColor})`)

	const rough = relight.roughness
	const roughDesc = rough >= 0.68 ? 'matte' : rough >= 0.38 ? 'satin' : 'glossy'
	const matBits = [`${roughDesc} finish (roughness ${rough.toFixed(2)})`]
	if ((relight.metallic ?? 0) > 0.05) {
		matBits.push(`metallic reflectance ${(relight.metallic ?? 0).toFixed(2)}`)
	}
	if ((relight.clearcoat ?? 0) > 0.02) {
		matBits.push(
			`glossy clearcoat glaze ${(relight.clearcoat ?? 0).toFixed(2)} (coat roughness ${(relight.clearcoatRoughness ?? 0.15).toFixed(2)})`
		)
	}
	if ((relight.subsurface ?? 0) > 0.05) {
		matBits.push(
			`subsurface translucency ${(relight.subsurface ?? 0).toFixed(2)} tinted ${relight.subsurfaceColor ?? '#ff6b4a'} through skin/thin edges`
		)
	}
	if ((relight.microBump ?? 0) > 0.05) {
		matBits.push(`crisp surface micro-texture detail ${(relight.microBump ?? 0).toFixed(2)}`)
	}
	parts.push(`Surface: ${matBits.join(', ')}`)

	const shadowBits: string[] = []
	if (relight.castShadows !== false) {
		shadowBits.push(
			`cast shadows (strength ${(relight.shadowStrength ?? 0.45).toFixed(2)}, softness ${(relight.shadowSoftness ?? 0.6).toFixed(2)})`
		)
	}
	if ((relight.selfShadowStrength ?? 0) > 0.05) {
		shadowBits.push(
			`self-shadowing across facial/surface relief ${(relight.selfShadowStrength ?? 0).toFixed(2)}`
		)
	}
	if ((relight.ssaoStrength ?? 0) > 0.05) {
		shadowBits.push(
			`deep contact ambient occlusion (SSAO ${(relight.ssaoStrength ?? 0).toFixed(2)}) in folds, hair, and crevices`
		)
	}
	if (shadowBits.length > 0) parts.push(`Shadows & Occlusion: ${shadowBits.join(', ')}`)

	if (depthFx?.dofEnabled) {
		parts.push(
			`Camera DoF: shallow bokeh blur (${Math.round(depthFx.maxBlurPx)}px) focused at depth ${depthFx.focusDepth.toFixed(2)}`
		)
	}
	if (depthFx?.fogEnabled && depthFx.fogDensity > 0.02) {
		parts.push(
			`Atmosphere: depth fog density ${depthFx.fogDensity.toFixed(2)} tinted ${depthFx.fogColor}`
		)
	}

	return parts.join(' | ')
}

export function buildRelightPolishPrompt(
	note?: string,
	options: {
		padded?: boolean
		hasUnlitReference?: boolean
		userPrompt?: string
		lockBackground?: boolean
	} = {}
): string {
	const extra = note?.trim() ? ` Scene lighting & material parameters: ${note.trim()}.` : ''
	const refClause = options.hasUnlitReference
		? ' The main input image is the STRICT, AUTHORITATIVE lighting, shadow-depth, contrast, and light-falloff blueprint — match its exact dark shadow zones, dramatic key falloff, and shadow brightness without brightening or flattening shadows. Reference 1 is provided ONLY for fine facial/subject identity, pores, hair/fabric micro-texture, and unlit base pigment hues — NEVER copy Reference 1’s flat shadowless lighting or bright exposure.'
		: ''
	const lockBg = options.lockBackground !== false
	const bgClause = lockBg
		? ' Keep the background’s underlying material and unlit wall hue faithful without inventing unrelated colors, while strictly preserving every dark shadow falloff, vignette, and spotlight pool cast onto the background in the main input.'
		: ''
	const steeringClause = options.userPrompt?.trim()
		? ` User art direction (highest priority): ${options.userPrompt.trim()}.`
		: ''
	const paddingClause = options.padded
		? ' Preserve any outer transparent padding bars untouched without zooming or cropping.'
		: ''
	return `Re-illuminate this photograph physically so the final render matches every lighting, shadow, occlusion, and material nuance of the main GPU-relit input with photorealistic fidelity.${refClause} Completely erase any residual conflicting shadows or overhead lamp hotspots from the original room lighting, and refine the main input’s directional cast shadows, soft contact shadows, crevice ambient occlusion, subsurface scattering, and natural multi-bounce global illumination while honoring the specified material finish without artificial plastic shine.${bgClause} Preserve exact subject identity, geometry, camera framing, palette, and typography.${extra}${steeringClause}${paddingClause}`
}

export function buildPerceptionPrompt(
	kind: 'normals' | 'depth' | 'segmentation' | IntrinsicPbrMapKind,
	target?: string,
	options: { padded?: boolean; hasAlpha?: boolean } = {}
): string {
	const registrationClause =
		'Preserve the exact pixel-for-pixel composition, camera framing, alignment, and scale of the input image with zero panning, zooming, cropping, or stretching.'
	const paddingClause = options.padded
		? ' The input image has uniform outer letterbox/pillarbox padding bars solely to fit the requested aspect ratio. Keep the inner image at its exact pixel position, scale, and aspect ratio without zooming or cropping into it, and leave the outer padding bars completely flat and uniform.'
		: ''

	if (kind === 'normals') {
		const alphaClause =
			options.hasAlpha === false
				? 'The input image is fully opaque edge-to-edge; output a fully opaque normal map filling the entire frame with no transparent cutout or background removal.'
				: 'Fill any transparent or empty background with flat neutral (128, 128, 255) while preserving the transparent alpha channel.'
		return `Output a pixel-aligned OpenGL right-handed camera-space 3D surface normal map of the provided image as a lossless PNG (+X right in R, +Y up in G, +Z toward camera in B, unit-length normalized). ${registrationClause} ${alphaClause}${paddingClause}`
	}
	if (kind === 'depth') {
		return `Output a pixel-aligned continuous metric depth map of the provided image as a lossless PNG with smooth anti-banded gradients and crisp subject edges, where closer surfaces are bright white and distant or background surfaces are pure black (#000000). ${registrationClause}${paddingClause}`
	}
	if (kind === 'albedo') {
		const alphaClause =
			options.hasAlpha === false
				? 'Keep the image fully opaque edge-to-edge.'
				: 'Preserve the exact transparent alpha channel.'
		return `Re-illuminate the provided photograph under completely flat, shadowless 360-degree overcast softbox lighting (a true de-lit diffuse albedo base color map) as a lossless PNG. Completely erase ALL directional shadows, hard cast shadows on floors, walls, doors, and behind furniture, and dark under-chin/under-eye shadows, and remove ALL bright ceiling-lamp hotspots, mirror glare, and specular reflections. Lift shaded skin and shaded room surfaces to even, neutral ambient brightness while keeping genuinely dark materials (such as black jackets, dark hair, or dark leather) true to their real unlit fabric color. ${registrationClause} ${alphaClause}${paddingClause}`
	}
	if (kind === 'roughness') {
		return `Output a pixel-aligned linear grayscale PBR Roughness map of the provided image as a lossless PNG (pure black #000000 = mirror-smooth glossy surface such as wet eyes, glass, polished ceramic, or lacquered metal; mid-gray = satin; pure white #ffffff = completely matte cloth, paper, stone, or skin). ${registrationClause}${paddingClause}`
	}
	if (kind === 'metallic') {
		return `Output a pixel-aligned linear grayscale PBR Metallic mask of the provided image as a lossless PNG (pure black #000000 = non-metallic dielectric such as skin, wood, fabric, ceramic, foliage; pure white #ffffff = bare conductive metal such as gold, chrome, brass, or steel). ${registrationClause}${paddingClause}`
	}
	if (kind === 'ao') {
		return `Output a pixel-aligned baked Ambient Occlusion (AO) map of the provided image as a lossless grayscale PNG (pure white #ffffff on open exposed surfaces, dark gray/black inside tight contact crevices, folds, and under-rim shadows). ${registrationClause}${paddingClause}`
	}
	if (kind === 'emissive') {
		return `Output a pixel-aligned Emissive self-illumination map of the provided image as a lossless PNG. Make all non-luminous surfaces pure black (#000000) and isolate ONLY self-glowing elements (neon, lamps, fire, screens, glowing windows, magic light) in their emitted glow color. ${registrationClause}${paddingClause}`
	}
	const scope = target?.trim() ? `focusing on ${target.trim()}` : 'covering every distinct object'
	const segAlphaClause =
		options.hasAlpha === false
			? 'The input image is fully opaque edge-to-edge; fill the entire frame with solid instance colors.'
			: 'Preserve the transparent alpha channel (or pure black #000000 background).'
	return `Output a pixel-aligned color-coded instance segmentation map of the provided image (${scope}) as a lossless PNG using flat, uniform, un-antialiased solid RGB ID colors with crisp borders and no shading or gradients. ${registrationClause} ${segAlphaClause}${paddingClause}`
}

export function buildSeamlessTilePrompt(
	prompt: string,
	options: { hasReference?: boolean; transparent?: boolean; brand?: BrandKit } = {}
): string {
	const base = prompt.trim()
	const refClause = options.hasReference
		? ' Preserve the visual motif, style, colors, and craft of the provided reference artwork while arranging it cleanly as a seamless repeating tile.'
		: ''
	const bgClause = options.transparent
		? ' Render isolated motifs over a clean transparent RGBA background with crisp edges.'
		: ' Fill the entire square frame edge-to-edge with continuous, uniform background tone and zero vignette or border frame.'
	const brandClause =
		options.brand && options.brand.swatches.length > 0
			? ` Use brand palette colors: ${options.brand.swatches.map((s) => `${s.name} ${s.hex}`).join(', ')}.`
			: ''
	return `Create a flat, orthographic top-down 1:1 seamless repeating pattern tile of: ${base}.${refClause}${bgClause} Maintain strictly uniform density, even shadowless illumination across all four edges, and natural continuity so top wraps cleanly into bottom and left wraps cleanly into right.${brandClause}`
}

export function buildSeamHealPrompt(prompt?: string): string {
	const theme = prompt?.trim() ? ` matching "${prompt.trim()}"` : ''
	return `Seamlessly heal and blend ONLY the masked center horizontal and vertical seam cross${theme} so the pattern motifs, textures, brush strokes, and background tone flow continuously across the center lines with zero visible cut, blur smear, or lighting shift. Keep all unmasked outer quadrants pixel-identical.`
}

export function buildMagicRemovePrompt(hint?: string): string {
	const extra = hint?.trim() ? ` Additional guidance: ${hint.trim()}.` : ''
	return `Completely remove all foreground objects, blemishes, people, or elements inside the white masked region and seamlessly reconstruct the natural background surfaces, textures, perspective lines, grain, and ambient lighting behind them with zero residual halo or ghosting.${extra} Keep every single pixel outside the white mask strictly untouched and pixel-identical to the source image.`
}

export function buildGenerativeExpandPrompt(hint?: string): string {
	const extra = hint?.trim() ? ` Scene extension direction: ${hint.trim()}.` : ''
	return `Seamlessly outpaint and extend the scene ONLY across the white masked exterior border regions, naturally continuing the environment, architecture, horizon, depth of field, film grain, focal length, and lighting direction of the untouched interior image with zero visible seam.${extra} Keep the unmasked interior region strictly pixel-identical.`
}
