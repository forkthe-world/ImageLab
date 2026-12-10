// Cook-Torrance GGX PBR & Layer-Z Lighting Math
// ----------------------------------------------
// Description: Shared DOM-free microfacet PBR, ACES filmic tone mapping, and multi-layer Z-plane
// backlighting / shadow projection helpers matching LAYER_FRAG and SHADOW_FRAG.

import type { ToneMapperMode } from '../types'
import { smoothstep } from './normalMath'

export const DEFAULT_LAYER_DEPTH_SPREAD = 0.4
export const DEFAULT_SHADOW_STRENGTH = 0.58
export const DEFAULT_SHADOW_SOFTNESS = 0.45

const PI = Math.PI

export function clamp01(x: number): number {
	return Math.max(0, Math.min(1, x))
}

/** Maps layer stacking zDepth (1 = back wall, 0 = closest front plane) to lighting Z height. */
export function computeLayerBaseZ(zDepth: number, layerDepthSpread: number): number {
	return (1 - clamp01(zDepth)) * Math.max(0, layerDepthSpread)
}

/**
 * Splits a point/rim light relative height (lightZ - surfZ) into smooth direct front visibility
 * and behind-layer rim backlighting when the light passes behind a foreground cutout.
 */
export function computeLightZWeights(
	lightZ: number,
	surfZ: number
): { frontVis: number; backRim: number } {
	const rawDz = lightZ - surfZ
	const frontVis = smoothstep(-0.14, 0.08, rawDz)
	const backRim = (1 - frontVis) * smoothstep(-0.75, -0.02, rawDz)
	return { frontVis, backRim }
}

/**
 * Computes planar shadow projection factor t along the ray from receiver plane to a point light
 * intersecting an occluder plane strictly between them. Returns null when no shadow can be cast.
 */
export function computePointShadowProjectionT(
	recvZ: number,
	occZ: number,
	lightZ: number
): number | null {
	const dzOcc = occZ - recvZ
	if (dzOcc <= 0.005 || lightZ <= occZ + 0.02) return null
	const t = dzOcc / Math.max(0.04, lightZ - recvZ)
	return Math.max(0, Math.min(0.92, t))
}

/** Perceptually linear GGX roughness alpha clamped to avoid shimmering on 8-bit AI normals. */
export function roughnessToAlpha(roughness: number): number {
	const r = Math.max(0.04, Math.min(1, roughness))
	return Math.max(0.045, r * r)
}

/** Trowbridge-Reitz GGX normal distribution function D(N, H, alpha). */
export function distributionGGX(ndoth: number, alpha: number): number {
	const a2 = alpha * alpha
	const h = clamp01(ndoth)
	const denom = h * h * (a2 - 1) + 1
	return a2 / Math.max(PI * denom * denom, 1e-5)
}

/** Height-correlated Smith-GGX visibility term V = G / (4 * ndotv * ndotl). */
export function visibilitySmithGGX(ndotv: number, ndotl: number, alpha: number): number {
	const a2 = alpha * alpha
	const v = Math.max(0.001, clamp01(ndotv))
	const l = Math.max(0, clamp01(ndotl))
	const ggxV = l * Math.sqrt(v * v * (1 - a2) + a2)
	const ggxL = v * Math.sqrt(l * l * (1 - a2) + a2)
	return 0.5 / Math.max(ggxV + ggxL, 1e-4)
}

/** Schlick Fresnel approximation for RGB base reflectance F0. */
export function fresnelSchlickRgb(
	cosTheta: number,
	f0: [number, number, number]
): [number, number, number] {
	const factor = Math.pow(clamp01(1 - cosTheta), 5)
	return [f0[0] + (1 - f0[0]) * factor, f0[1] + (1 - f0[1]) * factor, f0[2] + (1 - f0[2]) * factor]
}

export function computeBaseReflectanceF0(
	albedoLinear: [number, number, number],
	metallic: number
): [number, number, number] {
	const m = clamp01(metallic)
	return [
		0.04 + (albedoLinear[0] - 0.04) * m,
		0.04 + (albedoLinear[1] - 0.04) * m,
		0.04 + (albedoLinear[2] - 0.04) * m
	]
}

/** Exact piecewise IEC 61966-2-1 sRGB -> linear channel conversion. */
export function srgbChannelToLinear(c: number): number {
	const v = Math.max(0, c)
	return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

/** Exact piecewise IEC 61966-2-1 linear -> sRGB channel conversion. */
export function linearChannelToSrgb(c: number): number {
	const v = clamp01(c)
	return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

/** Calibrated Narkowicz ACES filmic tone map curve matching LAYER_FRAG. */
export function acesToneMapChannel(x: number): number {
	const v = Math.max(0, x) * 0.78
	return clamp01((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14))
}

export function toneMapACES(rgb: [number, number, number]): [number, number, number] {
	return [acesToneMapChannel(rgb[0]), acesToneMapChannel(rgb[1]), acesToneMapChannel(rgb[2])]
}

function agxDefaultContrastApprox(x: number): number {
	const x2 = x * x
	const x4 = x2 * x2
	return (
		15.5 * x4 * x2 -
		40.14 * x4 * x +
		31.96 * x4 -
		6.868 * x2 * x +
		0.4298 * x2 +
		0.1191 * x -
		0.00232
	)
}

/** Troy Sobotka AgX view transform preserving hue stability on saturated highlights. */
export function toneMapAgX(rgb: [number, number, number]): [number, number, number] {
	const r = Math.max(1e-6, rgb[0])
	const g = Math.max(1e-6, rgb[1])
	const b = Math.max(1e-6, rgb[2])
	// Inset matrix (row-major equivalent of GLSL column-major)
	const ir = 0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b
	const ig = 0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b
	const ib = 0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b

	const minEv = -12.47393
	const maxEv = 4.026069
	const encodeLog = (v: number) => clamp01((Math.log2(Math.max(1e-6, v)) - minEv) / (maxEv - minEv))
	const cr = agxDefaultContrastApprox(encodeLog(ir))
	const cg = agxDefaultContrastApprox(encodeLog(ig))
	const cb = agxDefaultContrastApprox(encodeLog(ib))

	// Outset matrix
	const or = clamp01(1.19687900512017 * cr - 0.0980208811401368 * cg - 0.0990297440797205 * cb)
	const og = clamp01(-0.0528968517574562 * cr + 1.15190312990417 * cg - 0.0989611768448433 * cb)
	const ob = clamp01(-0.0529716355144438 * cr - 0.0980434501171241 * cg + 1.15107367264116 * cb)
	// AgX output is already sRGB-encoded by its curve; convert back to linear for unified pipeline
	return [srgbChannelToLinear(or), srgbChannelToLinear(og), srgbChannelToLinear(ob)]
}

/** Khronos PBR Neutral tone mapper preserving exact brand/product colors below 0.8. */
export function toneMapPbrNeutral(rgb: [number, number, number]): [number, number, number] {
	let r = Math.max(0, rgb[0])
	let g = Math.max(0, rgb[1])
	let b = Math.max(0, rgb[2])
	const startCompression = 0.8 - 0.04
	const desaturation = 0.15
	const x = Math.min(r, g, b)
	const offset = x < 0.08 ? x - 6.25 * x * x : 0.04
	r -= offset
	g -= offset
	b -= offset
	const peak = Math.max(r, g, b)
	if (peak < startCompression) return [clamp01(r), clamp01(g), clamp01(b)]
	const d = 1 - startCompression
	const newPeak = 1 - (d * d) / (peak + d - startCompression)
	const scale = newPeak / Math.max(peak, 1e-6)
	r *= scale
	g *= scale
	b *= scale
	const weight = 1 / (desaturation * (peak - newPeak) + 1)
	return [
		clamp01(r * weight + newPeak * (1 - weight)),
		clamp01(g * weight + newPeak * (1 - weight)),
		clamp01(b * weight + newPeak * (1 - weight))
	]
}

export function toneMapReinhard(rgb: [number, number, number]): [number, number, number] {
	const r = Math.max(0, rgb[0])
	const g = Math.max(0, rgb[1])
	const b = Math.max(0, rgb[2])
	return [clamp01(r / (1 + r)), clamp01(g / (1 + g)), clamp01(b / (1 + b))]
}

export function toneMapRgb(
	rgb: [number, number, number],
	mode: ToneMapperMode
): [number, number, number] {
	switch (mode) {
		case 'agx':
			return toneMapAgX(rgb)
		case 'pbr-neutral':
			return toneMapPbrNeutral(rgb)
		case 'reinhard':
			return toneMapReinhard(rgb)
		case 'linear':
			return [clamp01(rgb[0]), clamp01(rgb[1]), clamp01(rgb[2])]
		case 'aces':
		default:
			return toneMapACES(rgb)
	}
}

/** Energy-conserving GGX clearcoat outer glaze lobe (F0 = 0.04). */
export function evaluateClearcoatLobe(params: {
	ndotl: number
	ndotv: number
	ndoth: number
	vdoth: number
	clearcoat: number
	clearcoatRoughness: number
}): { specular: number; attenuation: number } {
	const coat = clamp01(params.clearcoat)
	if (coat <= 0.001) return { specular: 0, attenuation: 1 }
	const alpha = roughnessToAlpha(params.clearcoatRoughness)
	const D = distributionGGX(params.ndoth, alpha)
	const Vis = visibilitySmithGGX(params.ndotv, params.ndotl, alpha)
	const Fc = 0.04 + 0.96 * Math.pow(clamp01(1 - params.vdoth), 5)
	const nl = clamp01(params.ndotl)
	return {
		specular: Math.min(12, D * Vis * Fc * nl * coat),
		attenuation: 1 - Fc * coat
	}
}

/** Wrap + backlit subsurface translucency weight. */
export function evaluateSubsurfaceWrap(
	rawDot: number,
	backRim: number,
	subsurface: number
): number {
	const s = clamp01(subsurface)
	if (s <= 0.001) return 0
	const wrap = Math.max(0, (rawDot + 0.55) / 1.55)
	return s * (wrap * 0.45 + clamp01(backRim) * 0.85)
}

/** Calibrates per-layer zDepth + optional depth sample into unified 0..1 scene depth (1 = closest). */
export function computeCalibratedWorldDepth(
	layerZDepth: number,
	depthSample: number | null,
	hasDepthMap: boolean
): number {
	const base = (1 - clamp01(layerZDepth)) * 0.65
	const relief = (hasDepthMap ? clamp01(depthSample ?? 0.5) : 0.5) * 0.35
	return clamp01(base + relief)
}

export function evaluateDirectCookTorrance(params: {
	albedoLinear: [number, number, number]
	roughness: number
	metallic: number
	ndotl: number
	ndotv: number
	ndoth: number
	vdoth: number
}): { diffuse: [number, number, number]; specular: [number, number, number] } {
	const { albedoLinear, roughness, metallic, ndotl, ndotv, ndoth, vdoth } = params
	const r = Math.max(0.04, Math.min(1, roughness))
	const m = clamp01(metallic)
	const alpha = roughnessToAlpha(r)
	const f0 = computeBaseReflectanceF0(albedoLinear, m)
	const F = fresnelSchlickRgb(vdoth, f0)
	const D = distributionGGX(ndoth, alpha)
	const Vis = visibilitySmithGGX(ndotv, ndotl, alpha)
	const nl = clamp01(ndotl)
	const nv = Math.max(0.001, clamp01(ndotv))

	const specScalar = D * Vis * nl
	const specular: [number, number, number] = [
		Math.min(12, specScalar * F[0]),
		Math.min(12, specScalar * F[1]),
		Math.min(12, specScalar * F[2])
	]

	const fd90 = 0.5 + 2 * r * vdoth * vdoth
	const fl = 1 + (fd90 - 1) * Math.pow(clamp01(1 - nl), 5)
	const fv = 1 + (fd90 - 1) * Math.pow(clamp01(1 - nv), 5)
	const burley = nl * fl * fv
	const diffuse: [number, number, number] = [
		albedoLinear[0] * (1 - F[0]) * (1 - m) * burley,
		albedoLinear[1] * (1 - F[1]) * (1 - m) * burley,
		albedoLinear[2] * (1 - F[2]) * (1 - m) * burley
	]
	return { diffuse, specular }
}

/**
 * Chroma-preserving linear-space Retinex de-lighting: lifts baked shadows and compresses
 * original highlights toward neutral albedo reflectance.
 */
export function applyDelightRgb(
	r: number,
	g: number,
	b: number,
	localLuma: number,
	strength: number
): [number, number, number] {
	const s = clamp01(strength)
	if (s <= 0.001) return [r, g, b]
	const luma = Math.max(0.001, 0.2126 * r + 0.7152 * g + 0.0722 * b)
	const smoothLuma = Math.max(0.06, Math.min(1.5, localLuma))
	const targetMid = smoothLuma + (0.36 - smoothLuma) * 0.72
	const retinexScale = Math.max(0.45, Math.min(3.2, targetMid / smoothLuma))
	const shadowLift = luma < 0.14 ? 1 + (0.14 - luma) * 2.2 : 1
	const hiCompress = luma > 0.65 ? 0.65 + (luma - 0.65) * 0.45 : luma
	const hiScale = luma > 0.65 ? hiCompress / luma : 1
	const gain = retinexScale * shadowLift * hiScale
	const nr = Math.min(1, Math.max(0, r * gain))
	const ng = Math.min(1, Math.max(0, g * gain))
	const nb = Math.min(1, Math.max(0, b * gain))
	return [r + (nr - r) * s, g + (ng - g) * s, b + (nb - b) * s]
}
