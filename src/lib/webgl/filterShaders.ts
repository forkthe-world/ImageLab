// Modular WebGL2 GLSL ES 3.00 Filter Stack Shaders
// ------------------------------------------------
// Description: Four lazily-compiled, single-pass-per-filter GLSL ES 3.00 programs powering
// ImageLab's 45 live non-destructive filters (Optics/Blur/Sharpen, Distort/Refract,
// Stylize/Painterly/Film, and 3D Geometry-Aware), each with built-in per-filter blend & opacity.

import { BLEND_ENGINE_GLSL } from './shaders'

const FILTER_BLEND_HELPERS = `
float fltLuma(vec3 c) {
	return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

${BLEND_ENGINE_GLSL}

vec4 fltFinalize(vec4 orig, vec4 fx, float opacity, int blendMode) {
	float op = clamp(opacity, 0.0, 1.0);
	if (op <= 0.0005) return orig;
	vec3 rgb = blendMode == 0 ? fx.rgb : applyBlend(orig.rgb, fx.rgb, blendMode);
	float outA = mix(orig.a, fx.a, op);
	vec3 outRgb = outA > 1e-4
		? (orig.rgb * orig.a * (1.0 - op) + rgb * fx.a * op) / max(orig.a * (1.0 - op) + fx.a * op, 1e-4)
		: vec3(0.0);
	return vec4(clamp(outRgb, 0.0, 1.0), clamp(outA, 0.0, 1.0));
}

float fltHash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

vec2 fltHash22(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.xx + p3.yz) * p3.zy);
}

// Smooth optical spectrum weight over t in [0..1] for physically balanced Cauchy dispersion
vec3 fltSpectrumWeight(float t) {
	vec3 w = clamp(1.0 - abs(vec3(t) - vec3(0.14, 0.50, 0.86)) * 2.85, 0.0, 1.0);
	w = w * w * (3.0 - 2.0 * w);
	w.r += smoothstep(0.76, 1.0, t) * 0.28;
	return w;
}

// Thin-film iridescent prism rim color for optical glass bevel glints
vec3 fltPrismSheen(float t) {
	return 0.55 + 0.45 * cos(6.2831853 * (t + vec3(0.0, 0.33, 0.67)));
}
`

const VOGEL_DISK_16 = `
const vec2 FLT_VOGEL[16] = vec2[16](
	vec2(0.1768, 0.0000), vec2(-0.2292, 0.2082), vec2(0.0323, -0.3953), vec2(0.2896, 0.3716),
	vec2(-0.5290, -0.1072), vec2(0.4576, -0.3917), vec2(-0.1086, 0.6426), vec2(-0.4227, -0.5567),
	vec2(0.7407, 0.0884), vec2(-0.6253, 0.4910), vec2(0.1631, -0.8229), vec2(0.4979, 0.7235),
	vec2(-0.8888, -0.2464), vec2(0.7523, -0.5831), vec2(-0.2371, 0.9234), vec2(-0.5621, -0.8056)
);
`

// -----------------------------------------------------------------------------
// 1. OPTICS, BLUR & SHARPEN SHADER
// Modes: 0=MotionBlur, 1=RadialBlur, 2=TiltShift, 3=Bilateral,
//        4=UnsharpMask, 5=HighPass, 6=Clarity, 7=Halation, 8=BlendOnly,
//        9=OrtonGlow, 10=Starburst, 11=DetailEnhance, 12=SpectralSmear, 13=PolygonBokeh
// -----------------------------------------------------------------------------
export const FILTER_OPTICS_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform sampler2D uAuxTex;
uniform vec2 uResolution;
uniform int uMode;
uniform float uOpacity;
uniform int uBlendMode;
uniform vec4 uP0;
uniform vec4 uP1;
uniform vec4 uP2;
uniform vec3 uColor0;

${FILTER_BLEND_HELPERS}
${VOGEL_DISK_16}

vec4 sampleClamped(vec2 uv) {
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
	return texture(uSrcTex, uv);
}

void main() {
	vec4 orig = texture(uSrcTex, vFboUv);
	vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
	vec4 res = orig;

	if (uMode == 0) {
		// Motion Blur: uP0.x=distancePx, uP0.y=angleRad
		float dist = max(0.0, uP0.x);
		if (dist > 0.25) {
			vec2 dir = vec2(cos(uP0.y), -sin(uP0.y)) * invRes * dist;
			vec3 accRgb = vec3(0.0);
			float accA = 0.0;
			float wSum = 0.0;
			for (int i = -8; i <= 8; i++) {
				float t = float(i) / 8.0;
				float w = 1.0 - abs(t) * 0.35;
				vec4 s = sampleClamped(vFboUv + dir * t);
				accRgb += s.rgb * s.a * w;
				accA += s.a * w;
				wSum += w;
			}
			float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
			res = vec4(outA > 1e-4 ? accRgb / max(accA, 1e-4) : vec3(0.0), outA);
		}
	} else if (uMode == 1) {
		// Radial / Zoom Blur: uP0.x=mode(0=zoom,1=spin), uP0.y=amount, uP0.z=cx, uP0.w=cy
		float amt = clamp(uP0.y, 0.0, 1.0);
		if (amt > 0.002) {
			vec2 center = vec2(uP0.z, 1.0 - uP0.w);
			vec2 rel = vFboUv - center;
			float aspect = uResolution.x / max(uResolution.y, 1.0);
			vec3 accRgb = vec3(0.0);
			float accA = 0.0;
			float wSum = 0.0;
			for (int i = 0; i < 16; i++) {
				float t = (float(i) / 15.0) - 0.5;
				vec2 suv;
				if (uP0.x < 0.5) {
					suv = center + rel * (1.0 - t * amt * 0.45);
				} else {
					float ang = t * amt * 0.65;
					float ca = cos(ang);
					float sa = sin(ang);
					vec2 p = vec2(rel.x * aspect, rel.y);
					vec2 r = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
					suv = center + vec2(r.x / aspect, r.y);
				}
				float w = 1.0 - abs(t) * 0.45;
				vec4 s = sampleClamped(suv);
				accRgb += s.rgb * s.a * w;
				accA += s.a * w;
				wSum += w;
			}
			float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
			res = vec4(outA > 1e-4 ? accRgb / max(accA, 1e-4) : vec3(0.0), outA);
		}
	} else if (uMode == 2) {
		// Tilt-Shift Lens: uP0.x=blurPx, uP0.y=focusY, uP0.z=band, uP0.w=angleRad, uP1.x=bokehBoost
		float ang = uP0.w;
		vec2 p = vTopUv - vec2(0.5, uP0.y);
		float dPlane = abs(-p.x * sin(ang) + p.y * cos(ang));
		float coc = smoothstep(uP0.z * 0.5, uP0.z * 0.5 + 0.35, dPlane);
		float rPx = coc * uP0.x;
		if (rPx > 0.35) {
			vec2 stepUv = invRes * rPx;
			vec2 halfPx = 0.5 * invRes;
			vec3 accRgb = orig.rgb * orig.a;
			float accA = orig.a;
			float wSum = 1.0;
			float boost = uP1.x;
			float softMix = smoothstep(4.0, 18.0, rPx) * 0.82;
			float jitterAng = fltHash12(gl_FragCoord.xy) * 0.65;
			const int TS_TAPS = 56;
			for (int i = 0; i < TS_TAPS; i++) {
				float rNorm = sqrt((float(i) + 0.5) / float(TS_TAPS));
				float tapAng = float(i) * 2.39996323 + jitterAng;
				vec2 offset = vec2(cos(tapAng), sin(tapAng)) * rNorm * stepUv;
				vec2 suv = clamp(vFboUv + offset, halfPx, vec2(1.0) - halfPx);
				vec4 sSharp = texture(uSrcTex, suv);
				vec4 sSoft = texture(uAuxTex, suv);
				vec4 s = mix(sSharp, sSoft, softMix);
				float hi = pow(max(fltLuma(s.rgb), 0.01), 3.0) * boost * 3.2;
				float w = (1.0 + hi) * (0.4 + 0.6 * s.a);
				accRgb += s.rgb * s.a * w;
				accA += s.a * w;
				wSum += w;
			}
			float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
			res = vec4(outA > 1e-4 ? accRgb / max(accA, 1e-4) : vec3(0.0), outA);
		}
	} else if (uMode == 3) {
		// Bilateral / Surface Blur: uP0.x=radiusPx, uP0.y=rangeSigma
		float r = max(1.0, uP0.x);
		float rangeSig = max(0.015, uP0.y);
		float inv2r = 0.5 / (rangeSig * rangeSig);
		vec3 accRgb = orig.rgb * orig.a;
		float accA = orig.a;
		float wSum = 1.0;
		for (int i = 0; i < 16; i++) {
			vec2 off = FLT_VOGEL[i] * r * invRes;
			vec4 s = sampleClamped(vFboUv + off);
			vec3 diff = s.rgb - orig.rgb;
			float rangeW = exp(-dot(diff, diff) * inv2r);
			float spatialW = exp(-dot(FLT_VOGEL[i], FLT_VOGEL[i]) * 1.4);
			float w = rangeW * spatialW * s.a;
			accRgb += s.rgb * w;
			accA += s.a * spatialW * rangeW;
			wSum += spatialW * rangeW;
		}
		float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
		res = vec4(outA > 1e-4 ? accRgb / max(accA, 1e-4) : orig.rgb, orig.a);
	} else if (uMode == 4) {
		// Unsharp Mask: uAuxTex = Gaussian blurred, uP0.x=amount, uP0.y=threshold
		vec4 blur = texture(uAuxTex, vFboUv);
		vec3 diff = orig.rgb - blur.rgb;
		float mag = length(diff);
		float gate = smoothstep(uP0.y, uP0.y + 0.04, mag);
		res = vec4(clamp(orig.rgb + diff * uP0.x * gate, 0.0, 1.0), orig.a);
	} else if (uMode == 5) {
		// High Pass: uAuxTex = Gaussian blurred, uP0.x=contrast
		vec4 blur = texture(uAuxTex, vFboUv);
		vec3 hp = clamp(vec3(0.5) + (orig.rgb - blur.rgb) * uP0.x, 0.0, 1.0);
		res = vec4(hp, orig.a);
	} else if (uMode == 6) {
		// Local Micro-Contrast (Clarity): uAuxTex = wide Gaussian blur, uP0.x=strength
		vec4 blur = texture(uAuxTex, vFboUv);
		float luma = fltLuma(orig.rgb);
		float midW = 0.25 + 0.75 * clamp(4.0 * luma * (1.0 - luma), 0.0, 1.0);
		vec3 detail = orig.rgb - blur.rgb;
		res = vec4(clamp(orig.rgb + detail * uP0.x * midW, 0.0, 1.0), orig.a);
	} else if (uMode == 7) {
		// Anamorphic Halation: uAuxTex = blurred layer, uP0.x=intensity, uP0.y=threshold, uP0.z=spreadPx, uP0.w=streak, uColor0=tint
		vec2 halfPx = 0.5 * invRes;
		vec4 blur = texture(uAuxTex, clamp(vFboUv, halfPx, vec2(1.0) - halfPx));
		float thr = uP0.y;
		float bL = fltLuma(blur.rgb);
		vec3 halo = blur.rgb * blur.a * smoothstep(thr, min(0.999, thr + 0.22), bL) * uColor0 * 1.45;
		vec3 streakAcc = vec3(0.0);
		if (uP0.w > 0.01) {
			float sx = max(4.0, uP0.z * 2.2) * invRes.x;
			float wNorm = 0.0;
			for (int i = -24; i <= 24; i++) {
				float fi = float(i) / 24.0;
				vec2 suv = clamp(vFboUv + vec2(fi * sx, 0.0), halfPx, vec2(1.0) - halfPx);
				vec4 ssSharp = texture(uSrcTex, suv);
				vec4 ssSoft = texture(uAuxTex, suv);
				vec3 sRgb = mix(ssSoft.rgb, max(ssSoft.rgb, ssSharp.rgb), 0.16);
				float sA = max(ssSoft.a, ssSharp.a);
				float sL = fltLuma(sRgb);
				float wt = exp(-fi * fi * 2.6);
				float gate = smoothstep(thr, min(0.999, thr + 0.18), sL);
				streakAcc += sRgb * sA * wt * gate;
				wNorm += wt;
			}
			streakAcc = (streakAcc / max(wNorm * 0.42, 1e-4)) * mix(vec3(1.0), uColor0, 0.55) * uP0.w;
		}
		vec3 glow = (halo + streakAcc) * uP0.x;
		float glowA = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
		float outA = clamp(orig.a + glowA * (1.0 - orig.a), 0.0, 1.0);
		vec3 preRgb = orig.rgb * orig.a + glow;
		vec3 combined = outA > 1e-4 ? preRgb / outA : vec3(0.0);
		// Filmic soft clamp so halation glows naturally without harsh clipping
		combined = combined / (1.0 + max(combined - 1.0, vec3(0.0)) * 0.85);
		res = vec4(clamp(combined, 0.0, 1.0), outA);
	} else if (uMode == 8) {
		// Blend uAuxTex (e.g. Gaussian blur) over uSrcTex with opacity & blendMode
		res = texture(uAuxTex, vFboUv);
	} else if (uMode == 9) {
		// Orton Ethereal Glow: uAuxTex=blurred, uP0.x=amount, uP0.y=contrast, uP0.z=warmth
		vec4 blur = texture(uAuxTex, vFboUv);
		vec3 overExp = 1.0 - (1.0 - blur.rgb) * (1.0 - blur.rgb);
		vec3 warmShift = vec3(1.0 + uP0.z * 0.22, 1.0 + uP0.z * 0.04, 1.0 - uP0.z * 0.24);
		vec3 orton = orig.rgb * mix(vec3(1.0), overExp * warmShift * 1.18, 0.72);
		vec3 lifted = 1.0 - (1.0 - orton) * (1.0 - blur.rgb * 0.32 * warmShift);
		vec3 contrasted = clamp((lifted - 0.5) * (1.0 + uP0.y * 0.55) + 0.5, 0.0, 1.0);
		res = vec4(mix(orig.rgb, contrasted, clamp(uP0.x, 0.0, 1.0)), orig.a);
	} else if (uMode == 10) {
		// Starburst Diffraction: uAuxTex=soft highlight pre-blur, uP0.x=points(4/6/8), uP0.y=threshold, uP0.z=intensity, uP0.w=lengthPx, uP1.x=angleRad, uP1.y=dispersion
		int axes = uP0.x > 7.0 ? 4 : (uP0.x > 5.0 ? 3 : 2);
		float thr = uP0.y;
		float lenPx = max(8.0, uP0.w);
		float baseAng = uP1.x;
		float disp = uP1.y;
		vec2 halfPx = 0.5 * invRes;
		vec3 starSum = vec3(0.0);
		vec3 starPeak = vec3(0.0);
		float stepAng = 3.14159265 / float(axes);
		for (int a = 0; a < 4; a++) {
			if (a >= axes) break;
			float ang = baseAng + float(a) * stepAng;
			vec2 dir = vec2(cos(ang), -sin(ang)) * invRes;
			vec3 axisSum = vec3(0.0);
			vec3 axisPeak = vec3(0.0);
			for (int s = -36; s <= 36; s++) {
				if (s == 0) continue;
				float t = float(s) / 36.0;
				float at = abs(t);
				float distPx = t * lenPx;
				vec2 suv = clamp(vFboUv + dir * distPx, halfPx, vec2(1.0) - halfPx);
				vec4 smpSharp = texture(uSrcTex, suv);
				vec4 smpSoft = texture(uAuxTex, suv);
				// Favor smooth pre-blurred highlight envelope so long spikes never bead into dots
				vec3 smpRgb = mix(smpSoft.rgb, max(smpSharp.rgb, smpSoft.rgb), 0.22);
				float smpA = max(smpSoft.a, smpSharp.a);
				float peakVal = mix(fltLuma(smpRgb), max(smpRgb.r, max(smpRgb.g, smpRgb.b)), 0.6);
				float hi = smoothstep(thr, min(0.999, thr + 0.14), peakVal) * smpA;
				float decay = pow(max(0.0, 1.0 - at), 2.15);
				vec3 spectrum = mix(
					vec3(1.0),
					0.58 + 0.42 * cos(6.2831853 * (at * 1.6 + vec3(0.0, 0.33, 0.67))),
					disp
				);
				vec3 contrib = smpRgb * hi * decay * spectrum;
				axisSum += contrib;
				axisPeak = max(axisPeak, contrib);
			}
			starSum += axisSum / 28.0;
			starPeak = max(starPeak, axisPeak);
		}
		vec3 combinedRay = (starSum / float(axes)) * 0.65 + starPeak * 0.65;
		vec3 glow = combinedRay * uP0.z;
		float rayA = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
		float outA = clamp(max(orig.a, rayA), 0.0, 1.0);
		vec3 preRgb = orig.rgb * orig.a + glow * (1.0 - orig.rgb * orig.a * 0.28);
		vec3 outRgb = outA > 1e-4 ? preRgb / outA : vec3(0.0);
		outRgb = outRgb / (1.0 + max(outRgb - 1.0, vec3(0.0)) * 0.65);
		res = vec4(clamp(outRgb, 0.0, 1.0), outA);
	} else if (uMode == 11) {
		// Multi-Scale Detail Boost: uAuxTex=wide blur, uP0.x=fine, uP0.y=medium, uP0.z=haloGuard, uP0.w=scalePx
		vec2 dStep = invRes * max(0.5, uP0.w);
		vec3 nL = texture(uSrcTex, clamp(vFboUv - vec2(dStep.x, 0.0), 0.0, 1.0)).rgb;
		vec3 nR = texture(uSrcTex, clamp(vFboUv + vec2(dStep.x, 0.0), 0.0, 1.0)).rgb;
		vec3 nD = texture(uSrcTex, clamp(vFboUv - vec2(0.0, dStep.y), 0.0, 1.0)).rgb;
		vec3 nU = texture(uSrcTex, clamp(vFboUv + vec2(0.0, dStep.y), 0.0, 1.0)).rgb;
		vec3 localAvg = (orig.rgb * 2.0 + nL + nR + nD + nU) / 6.0;
		vec3 wideBlur = texture(uAuxTex, vFboUv).rgb;
		vec3 fineD = orig.rgb - localAvg;
		vec3 midD = localAvg - wideBlur;
		float edgeMag = length(fineD) + length(midD) * 0.5;
		float guard = 1.0 / (1.0 + edgeMag * uP0.z * 6.5);
		vec3 boosted = orig.rgb + (fineD * uP0.x * 1.85 + midD * uP0.y * 0.95) * guard;
		res = vec4(clamp(boosted, 0.0, 1.0), orig.a);
	} else if (uMode == 12) {
		// Spectral Smear & Glass Defocus:
		// uAuxTex=soft glow bloom, uP0.x=mode(0=dir,1=radial,2=echo,3=vortex), uP0.y=amount,
		// uP0.z=dispersion, uP0.w=echoes, uP1.x=glow, uP1.y=angleRad, uP1.z=threshold,
		// uP2.x=cx, uP2.y=cy
		float mode = uP0.x;
		float amt = clamp(uP0.y, 0.0, 1.0);
		float disp = clamp(uP0.z, 0.0, 1.0);
		float echoes = clamp(uP0.w, 0.0, 1.0);
		float glowAmt = clamp(uP1.x, 0.0, 1.0);
		float ang = uP1.y;
		float thr = clamp(uP1.z, 0.0, 0.99);
		float aspect = uResolution.x / max(uResolution.y, 1.0);
		vec2 center = vec2(uP2.x, 1.0 - uP2.y);
		vec2 rel = vFboUv - center;
		vec2 dirAxis = vec2(cos(ang), -sin(ang)) * vec2(1.0 / max(aspect, 0.2), 1.0);

		vec3 baseAcc = vec3(0.0);
		vec3 wSum = vec3(0.0);
		vec3 hiTrail = vec3(0.0);
		float hiNorm = 0.0;
		float accA = 0.0;
		float aNorm = 0.0;

		if (mode > 1.5 && mode < 2.5) {
			// Mode 2: Stepped Glass Defocus Echo Ghosts
			float span = amt * 0.16;
			for (int i = -3; i <= 3; i++) {
				float fi = float(i) / 3.0;
				float t = float(i + 3) / 6.0;
				float wBase = exp(-abs(fi) * 1.45);
				vec2 gOff = dirAxis * (fi * span);
				vec2 suv = clamp(vFboUv + gOff, vec2(0.0), vec2(1.0));
				vec4 s = texture(uSrcTex, suv);
				vec3 spec = mix(vec3(1.0), fltSpectrumWeight(t) * 2.05, disp * 0.85);
				float echoMix = i == 0 ? 1.0 : mix(0.22, 0.92, max(echoes, 0.25));
				vec3 wt = vec3(wBase * echoMix) * spec;
				baseAcc += s.rgb * wt;
				wSum += wt;
				accA += s.a * wBase * echoMix;
				aNorm += wBase * echoMix;
				float pk = mix(fltLuma(s.rgb), max(s.r, max(s.g, s.b)), 0.55);
				float hi = smoothstep(thr, min(0.999, thr + 0.2), pk);
				hiTrail += s.rgb * hi * spec * (0.45 + 0.55 * abs(fi));
				hiNorm += 1.0;
			}
			// Keep a subtle sharp anchor so double-pane typography reads cleanly
			baseAcc += orig.rgb * (1.25 - echoes * 0.55);
			wSum += vec3(1.25 - echoes * 0.55);
		} else {
			// Modes 0=Directional, 1=Radial Dispersion, 3=Vortex Whirl
			float radLen = length(vec2(rel.x * aspect, rel.y));
			for (int i = 0; i < 14; i++) {
				float t = float(i) / 13.0;
				float tc = t - 0.5;
				vec2 suv;
				if (mode < 0.5) {
					suv = vFboUv + dirAxis * (tc * amt * 0.26);
				} else if (mode < 1.5) {
					suv = center + rel * (1.0 - tc * amt * 0.44);
				} else {
					float swirl = tc * amt * (0.5 + 0.85 * smoothstep(0.0, 0.9, radLen)) * 1.35;
					float cs = cos(swirl);
					float ss = sin(swirl);
					vec2 p = vec2(rel.x * aspect, rel.y);
					vec2 rp = vec2(p.x * cs - p.y * ss, p.x * ss + p.y * cs);
					float z = 1.0 - tc * amt * 0.14;
					suv = center + vec2(rp.x / aspect, rp.y) * z;
				}
				suv = clamp(suv, vec2(0.0), vec2(1.0));
				vec4 s = texture(uSrcTex, suv);
				float env = 1.0 - abs(tc) * 0.72;
				vec3 spec = mix(vec3(1.0), fltSpectrumWeight(t) * 2.15, disp);
				vec3 wt = spec * env;
				baseAcc += s.rgb * wt;
				wSum += wt;
				accA += s.a * env;
				aNorm += env;
				float pk = mix(fltLuma(s.rgb), max(s.r, max(s.g, s.b)), 0.62);
				float hi = smoothstep(thr, min(0.999, thr + 0.22), pk);
				hiTrail += s.rgb * hi * spec * (0.35 + 0.65 * (1.0 - abs(tc) * 1.1));
				hiNorm += 1.0;
			}
			// Optional translucent echo ghosts stacked on top of smear/dispersion
			if (echoes > 0.02) {
				vec2 eDir = mode < 0.5 ? dirAxis * amt * 0.12 : rel * amt * 0.18;
				vec3 e1 = texture(uSrcTex, clamp(vFboUv + eDir, vec2(0.0), vec2(1.0))).rgb;
				vec3 e2 = texture(uSrcTex, clamp(vFboUv - eDir * 1.4, vec2(0.0), vec2(1.0))).rgb;
				baseAcc += (e1 * mix(vec3(1.0), vec3(1.15, 0.92, 0.8), disp * 0.6) + e2 * mix(vec3(1.0), vec3(0.78, 0.95, 1.2), disp * 0.6)) * echoes * 1.4;
				wSum += vec3(echoes * 2.8);
			}
		}

		vec3 outRgb = baseAcc / max(wSum, vec3(1e-4));
		float trailGain = disp * amt * 1.15;
		outRgb += (hiTrail / max(hiNorm, 1.0)) * trailGain;

		if (glowAmt > 0.01) {
			vec3 bloom = texture(uAuxTex, vFboUv).rgb;
			float bHi = smoothstep(thr * 0.65, min(0.999, thr * 0.65 + 0.35), fltLuma(bloom));
			outRgb += bloom * mix(0.25, 1.15, bHi) * glowAmt * 0.68;
		}
		outRgb = outRgb / (1.0 + max(outRgb - 1.0, vec3(0.0)) * 0.72);
		float outA = max(orig.a, clamp(accA / max(aNorm, 1e-4), 0.0, 1.0));
		res = vec4(clamp(outRgb, 0.0, 1.0), outA);
	} else if (uMode == 13) {
		// Polygon Aperture Bokeh:
		// uAuxTex=soft pre-blur, uP0.x=radiusPx, uP0.y=blades(0=round,5..8=ngon),
		// uP0.z=highlightBoost, uP0.w=threshold, uP1.x=dispersion, uP1.y=rotationRad
		float rPx = max(0.0, uP0.x);
		if (rPx > 0.35) {
			float blades = uP0.y;
			float boost = uP0.z;
			float thr = clamp(uP0.w, 0.05, 0.98);
			float disp = clamp(uP1.x, 0.0, 1.0);
			float rot = uP1.y;
			float halfSeg = blades >= 3.0 ? 3.14159265 / blades : 0.0;
			float seg = halfSeg * 2.0;
			vec2 halfPx = 0.5 * invRes;
			float softMix = smoothstep(5.0, 22.0, rPx) * 0.90;
			float jitterAng = fltHash12(gl_FragCoord.xy) * 0.22;

			vec3 accRgb = vec3(0.0);
			vec3 wSum = vec3(0.0);
			float accA = 0.0;
			float aNorm = 0.0;
			const int TAPS = 108;
			for (int i = 0; i < TAPS; i++) {
				float fi = (float(i) + 0.5) / float(TAPS);
				float rNorm = sqrt(fi);
				float ang = float(i) * 2.39996323 + jitterAng;
				float poly = 1.0;
				if (blades >= 3.0) {
					float a = mod(ang, seg) - halfSeg;
					poly = cos(halfSeg) / max(cos(a), 0.25);
				}
				float drawAng = ang + rot;
				vec2 offset = vec2(cos(drawAng), -sin(drawAng)) * (rNorm * poly * rPx) * invRes;
				vec2 suv = clamp(vFboUv + offset, halfPx, vec2(1.0) - halfPx);
				vec4 sSharp = texture(uSrcTex, suv);
				vec4 sSoft = texture(uAuxTex, suv);
				vec3 sRgb = mix(sSharp.rgb, max(sSoft.rgb, sSharp.rgb * 0.85), softMix);
				float sA = mix(sSharp.a, max(sSoft.a, sSharp.a), softMix);
				float pk = mix(fltLuma(sRgb), max(sRgb.r, max(sRgb.g, sRgb.b)), 0.58);
				float hi = smoothstep(thr, min(0.999, thr + 0.18), pk);
				// Subtle optical diaphragm edge-ringing gives crisp polygonal discs
				float rimBoost = 1.0 + 0.28 * smoothstep(0.7, 0.99, rNorm);
				float w = (1.0 + hi * hi * boost * 16.0) * rimBoost * (0.25 + 0.75 * sA);
				float edgeMask = smoothstep(0.55, 1.0, rNorm) * disp;
				vec3 tint = mix(vec3(1.0), 0.68 + 0.72 * fltSpectrumWeight(rNorm), edgeMask * 0.78);
				vec3 wt = tint * w;
				accRgb += sRgb * sA * wt;
				wSum += wt * sA;
				accA += sA * w;
				aNorm += w;
			}
			float outA = clamp(accA / max(aNorm, 1e-4), 0.0, 1.0);
			vec3 outRgb = outA > 1e-4 ? accRgb / max(wSum, vec3(1e-4)) : vec3(0.0);
			res = vec4(clamp(outRgb, 0.0, 1.0), mix(orig.a, outA, 0.85));
		}
	}

	fragColor = fltFinalize(orig, res, uOpacity, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 2. DISTORT & REFRACT SHADER
// Modes: 0=FlutedGlass, 1=Twirl, 2=Pinch, 3=Ripple, 4=Kaleidoscope, 5=Polar, 6=Glitch,
//        7=Fisheye, 8=CrtMonitor, 9=PrismGlass
// -----------------------------------------------------------------------------
export const FILTER_DISTORT_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform vec2 uResolution;
uniform int uMode;
uniform float uOpacity;
uniform int uBlendMode;
uniform vec4 uP0;
uniform vec4 uP1;
uniform vec4 uP2;

${FILTER_BLEND_HELPERS}

vec4 sampleSafe(vec2 uv) {
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
	return texture(uSrcTex, uv);
}

void main() {
	vec4 orig = texture(uSrcTex, vFboUv);
	float aspect = uResolution.x / max(uResolution.y, 1.0);
	vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
	vec4 res = orig;

	if (uMode == 0) {
		// Fluted & Frosted Glass: uP0.x=style(0=fluted,1=frosted,2=prism), uP0.y=scale, uP0.z=refraction, uP0.w=dispersion, uP1.x=angleRad
		float style = uP0.x;
		float sc = max(2.0, uP0.y);
		float refr = uP0.z;
		float disp = uP0.w;
		float ang = uP1.x;
		float ca = cos(ang);
		float sa = sin(ang);
		vec2 p = vec2((vFboUv.x - 0.5) * aspect, vFboUv.y - 0.5);
		vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
		vec2 refractVec = vec2(0.0);
		float sheen = 0.0;

		if (style < 0.5) {
			// Cylindrical architectural fluted ribs
			float phase = fract(rp.x * sc) * 2.0 - 1.0;
			float slope = sin(phase * 3.14159265) * 0.55 + phase * 0.45;
			refractVec = vec2(slope * ca, slope * sa) * (refr * 0.045);
			sheen = pow(max(0.0, 1.0 - abs(phase - 0.22) * 3.0), 3.0) * 0.12 * refr;
		} else if (style < 1.5) {
			// Frosted micro-sandblasted glass
			vec2 cell = floor(vFboUv * uResolution / max(1.0, 18.0 / (sc * 0.08 + 0.5)));
			vec2 rnd = fltHash22(cell) * 2.0 - 1.0;
			refractVec = rnd * (refr * 0.025);
			sheen = (rnd.x + rnd.y) * 0.025 * refr;
		} else if (style < 2.5) {
			// Hexagonal prism facets
			vec2 hp = rp * sc * 0.65;
			vec2 r = vec2(1.0, 1.7320508);
			vec2 h = r * 0.5;
			vec2 a = mod(hp, r) - h;
			vec2 b = mod(hp - h, r) - h;
			vec2 gv = dot(a, a) < dot(b, b) ? a : b;
			vec2 back = vec2(gv.x * ca + gv.y * sa, -gv.x * sa + gv.y * ca);
			refractVec = back * (refr * 0.055);
			sheen = smoothstep(0.32, 0.52, length(gv)) * 0.09 * refr;
		} else {
			// Rain Drops on Glass: procedural rounded water beads with lens refraction
			vec2 dp = rp * (sc * 0.42);
			vec2 id = floor(dp);
			vec2 gv = fract(dp) - 0.5;
			vec2 rnd = fltHash22(id);
			vec2 dropPos = (rnd - 0.5) * 0.45;
			vec2 diff = gv - dropPos;
			diff.y *= 0.72; // teardrop vertical elongation
			float dropRad = 0.16 + rnd.x * 0.18;
			float dist = length(diff);
			float inside = smoothstep(dropRad, dropRad * 0.55, dist);
			vec2 normalXY = (diff / max(dropRad, 0.01)) * inside;
			vec2 back = vec2(normalXY.x * ca + normalXY.y * sa, -normalXY.x * sa + normalXY.y * ca);
			refractVec = -back * (refr * 0.065);
			sheen = pow(max(0.0, 1.0 - length(diff - vec2(-0.05, 0.07)) / max(dropRad * 0.65, 0.02)), 3.0) * 0.28 * inside * refr;
		}

		vec2 uvG = clamp(vFboUv + refractVec, vec2(0.0), vec2(1.0));
		vec2 dispOff = refractVec * (disp * 0.65);
		vec4 sR = texture(uSrcTex, clamp(uvG + dispOff, vec2(0.0), vec2(1.0)));
		vec4 sG = texture(uSrcTex, uvG);
		vec4 sB = texture(uSrcTex, clamp(uvG - dispOff, vec2(0.0), vec2(1.0)));
		vec3 glassRgb = vec3(sR.r, sG.g, sB.b);
		if (uP1.y > 0.01) {
			vec2 fOff = invRes * (uP1.y * 2.8);
			vec3 fBlur = (
				texture(uSrcTex, clamp(uvG + vec2(fOff.x, 0.0), 0.0, 1.0)).rgb +
				texture(uSrcTex, clamp(uvG - vec2(fOff.x, 0.0), 0.0, 1.0)).rgb +
				texture(uSrcTex, clamp(uvG + vec2(0.0, fOff.y), 0.0, 1.0)).rgb +
				texture(uSrcTex, clamp(uvG - vec2(0.0, fOff.y), 0.0, 1.0)).rgb
			) * 0.25;
			glassRgb = mix(glassRgb, fBlur, uP1.y * 0.65);
		}
		res = vec4(clamp(glassRgb + vec3(sheen), 0.0, 1.0), sG.a);
	} else if (uMode == 1) {
		// Twirl: uP0.x=angleRad, uP0.y=radius, uP0.z=cx, uP0.w=cy
		vec2 center = vec2(uP0.z, 1.0 - uP0.w);
		vec2 d = vFboUv - center;
		vec2 dp = vec2(d.x * aspect, d.y);
		float dist = length(dp);
		float rad = max(0.02, uP0.y);
		if (dist < rad) {
			float pct = (rad - dist) / rad;
			float theta = pct * pct * uP0.x;
			float ca = cos(theta);
			float sa = sin(theta);
			vec2 rot = vec2(dp.x * ca - dp.y * sa, dp.x * sa + dp.y * ca);
			res = sampleSafe(center + vec2(rot.x / aspect, rot.y));
		}
	} else if (uMode == 2) {
		// Pinch / Bulge: uP0.x=amount(-1..1), uP0.y=radius, uP0.z=cx, uP0.w=cy
		vec2 center = vec2(uP0.z, 1.0 - uP0.w);
		vec2 d = vFboUv - center;
		vec2 dp = vec2(d.x * aspect, d.y);
		float dist = length(dp);
		float rad = max(0.02, uP0.y);
		if (dist < rad && dist > 1e-5) {
			float norm = dist / rad;
			float amt = clamp(uP0.x, -0.95, 0.95);
			float warped = amt >= 0.0
				? pow(norm, 1.0 - amt * 0.72)
				: pow(norm, 1.0 / max(0.2, 1.0 + amt * 0.72));
			vec2 np = dp * (warped / norm);
			res = sampleSafe(center + vec2(np.x / aspect, np.y));
		}
	} else if (uMode == 3) {
		// Ripple / Wave: uP0.x=ampPx, uP0.y=freq, uP0.z=phaseRad, uP0.w=angleRad
		float ca = cos(uP0.w);
		float sa = sin(uP0.w);
		vec2 axis = vec2(ca, sa);
		vec2 perp = vec2(-sa, ca);
		float wave = sin(dot(vFboUv - 0.5, axis) * uP0.y * 6.2831853 + uP0.z);
		vec2 uv = vFboUv + perp * (wave * uP0.x) * invRes;
		vec2 halfPx = 0.5 * invRes;
		res = texture(uSrcTex, clamp(uv, halfPx, vec2(1.0) - halfPx));
	} else if (uMode == 4) {
		// Kaleidoscope: uP0.x=segments, uP0.y=rotRad, uP0.z=zoom, uP0.w=cx, uP1.x=cy
		vec2 center = vec2(uP0.w, 1.0 - uP1.x);
		vec2 d = vFboUv - center;
		vec2 dp = vec2(d.x * aspect, d.y) / max(0.25, uP0.z);
		float r = length(dp);
		float seg = max(3.0, floor(uP0.x + 0.5));
		float slice = 6.2831853 / seg;
		float theta = atan(dp.y, dp.x) + uP0.y;
		theta = mod(theta, slice);
		if (theta < 0.0) theta += slice;
		if (theta > slice * 0.5) theta = slice - theta;
		vec2 mapped = vec2(cos(theta), sin(theta)) * r;
		vec2 suv = center + vec2(mapped.x / aspect, mapped.y);
		res = texture(uSrcTex, clamp(suv, vec2(0.0), vec2(1.0)));
	} else if (uMode == 5) {
		// Polar Coordinates: uP0.x=mode(0=rect->polar, 1=polar->rect), uP0.y=rotRad
		vec2 suv;
		if (uP0.x < 0.5) {
			vec2 d = (vFboUv - 0.5) * 2.0;
			float r = length(d);
			float a = fract((atan(d.y, d.x) + uP0.y) / 6.2831853 + 1.0);
			suv = vec2(a, clamp(1.0 - r, 0.0, 1.0));
			res = r <= 1.0 ? texture(uSrcTex, suv) : vec4(0.0);
		} else {
			float a = (vFboUv.x * 6.2831853) - uP0.y;
			float r = (1.0 - vFboUv.y) * 0.5;
			suv = vec2(0.5) + vec2(cos(a), sin(a)) * r;
			res = sampleSafe(suv);
		}
	} else if (uMode == 6) {
		// Glitch & Scanlines: uP0.x=amount, uP0.y=rgbSplitPx, uP0.z=slices, uP0.w=scanlines, uP1.x=seed, uP1.y=curvature
		vec2 uv = vFboUv;
		if (uP1.y > 0.002) {
			vec2 dc = uv * 2.0 - 1.0;
			dc *= 1.0 + dot(dc, dc) * uP1.y;
			uv = dc * 0.5 + 0.5;
		}
		if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
			res = vec4(0.0, 0.0, 0.0, orig.a);
		} else {
			float bands = max(2.0, uP0.z);
			float rowId = floor(uv.y * bands);
			float rnd = fltHash12(vec2(rowId, uP1.x * 1.37 + 0.5));
			float activeBand = step(1.0 - clamp(uP0.x * 0.72, 0.0, 0.95), rnd);
			float shiftX = (fltHash12(vec2(rowId + 19.3, uP1.x)) * 2.0 - 1.0) * uP0.x * 0.14 * activeBand;
			vec2 baseUv = vec2(fract(uv.x + shiftX), uv.y);
			float split = uP0.y * invRes.x * (0.4 + 0.9 * activeBand);
			vec4 sR = texture(uSrcTex, clamp(baseUv + vec2(split, 0.0), vec2(0.0), vec2(1.0)));
			vec4 sG = texture(uSrcTex, clamp(baseUv, vec2(0.0), vec2(1.0)));
			vec4 sB = texture(uSrcTex, clamp(baseUv - vec2(split, 0.0), vec2(0.0), vec2(1.0)));
			float scanScale = max(0.5, uP1.z);
			float scan = 1.0 - uP0.w * 0.34 * (0.5 + 0.5 * sin((uv.y * uResolution.y / scanScale) * 2.0944));
			res = vec4(vec3(sR.r, sG.g, sB.b) * scan, sG.a);
		}
	} else if (uMode == 7) {
		// Fisheye / Spherize Lens: uP0.x=strength(-1..1), uP0.y=zoom, uP0.z=caShift
		vec2 p = (vFboUv - 0.5) * 2.0;
		vec2 pa = vec2(p.x * aspect, p.y) / max(0.3, uP0.y);
		float r2 = dot(pa, pa);
		float amt = clamp(uP0.x, -1.0, 1.0);
		// Monotonic positive distortion prevents negative-scale corner folding/inversion
		float factor = amt >= 0.0
			? (1.0 + amt * 0.45 * r2)
			: (1.0 / (1.0 + (-amt) * 0.55 * r2));
		vec2 warped = pa * factor;
		vec2 uvG = vec2(warped.x / aspect, warped.y) * 0.5 + 0.5;
		float ca = uP0.z * 0.025 * r2;
		vec2 dir = normalize(pa + vec2(1e-5)) * vec2(1.0 / aspect, 1.0) * ca;
		vec2 halfPx = 0.5 * invRes;
		vec4 sR = texture(uSrcTex, clamp(uvG + dir, halfPx, vec2(1.0) - halfPx));
		vec4 sG = texture(uSrcTex, clamp(uvG, halfPx, vec2(1.0) - halfPx));
		vec4 sB = texture(uSrcTex, clamp(uvG - dir, halfPx, vec2(1.0) - halfPx));
		res = vec4(sR.r, sG.g, sB.b, sG.a);
	} else if (uMode == 8) {
		// CRT Arcade Monitor: uP0.x=scanlines, uP0.y=maskStyle(0/1/2), uP0.z=curvature, uP0.w=bloom, uP1.x=maskStrength, uP1.y=vignette, uP1.z=scale
		vec2 dc = vFboUv * 2.0 - 1.0;
		float r2 = dot(dc, dc);
		dc *= 1.0 + r2 * uP0.z;
		vec2 uv = dc * 0.5 + 0.5;
		if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
			res = vec4(0.03, 0.025, 0.022, orig.a);
		} else {
			float crtScale = max(0.5, uP1.z);
			vec2 pxOff = invRes * (0.9 * crtScale);
			vec4 sC = texture(uSrcTex, uv);
			vec3 sR = texture(uSrcTex, clamp(uv + vec2(pxOff.x * 0.7, 0.0), 0.0, 1.0)).rgb;
			vec3 sB = texture(uSrcTex, clamp(uv - vec2(pxOff.x * 0.7, 0.0), 0.0, 1.0)).rgb;
			vec3 col = vec3(sR.r, sC.g, sB.b);

			// Phosphor glow bloom scaled with tube pitch
			if (uP0.w > 0.01) {
				vec3 bSum = (
					texture(uSrcTex, clamp(uv + vec2(pxOff.x * 2.0, 0.0), 0.0, 1.0)).rgb +
					texture(uSrcTex, clamp(uv - vec2(pxOff.x * 2.0, 0.0), 0.0, 1.0)).rgb +
					texture(uSrcTex, clamp(uv + vec2(0.0, pxOff.y * 2.0), 0.0, 1.0)).rgb +
					texture(uSrcTex, clamp(uv - vec2(0.0, pxOff.y * 2.0), 0.0, 1.0)).rgb
				) * 0.25;
				col += bSum * bSum * uP0.w * 0.55;
			}

			// Horizontal scanlines scaled cleanly by crtScale
			vec2 crtPx = uv * uResolution / crtScale;
			float scan = 1.0 - uP0.x * 0.45 * (0.5 + 0.5 * sin(crtPx.y * 3.14159265));
			col *= scan;

			// RGB phosphor subpixel mask scaled cleanly by crtScale
			vec3 mask = vec3(1.0);
			float mx = mod(floor(crtPx.x), 3.0);
			if (uP0.y < 0.5) {
				// Aperture Grille
				mask = mx < 0.5 ? vec3(1.14, 0.84, 0.84) : (mx < 1.5 ? vec3(0.84, 1.14, 0.84) : vec3(0.84, 0.84, 1.14));
			} else if (uP0.y < 1.5) {
				// Shadow Mask staggered dots
				float st = mod(floor(crtPx.x) + mod(floor(crtPx.y), 2.0) * 1.5, 3.0);
				mask = st < 1.0 ? vec3(1.16, 0.83, 0.83) : (st < 2.0 ? vec3(0.83, 1.16, 0.83) : vec3(0.83, 0.83, 1.16));
			} else {
				// Slot Mask
				float rowBreak = mod(floor(crtPx.y * 0.5), 2.0);
				mask = mx < 0.5 ? vec3(1.14, 0.84, 0.84) : (mx < 1.5 ? vec3(0.84, 1.14, 0.84) : vec3(0.84, 0.84, 1.14));
				mask *= mix(1.0, 0.84, rowBreak * 0.55);
			}
			col *= mix(vec3(1.0), mask, uP1.x);

			// Rounded CRT bezel vignette
			vec2 edge = smoothstep(vec2(0.0), vec2(0.08), uv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - uv);
			float vig = mix(1.0, pow(edge.x * edge.y, 0.45) * (1.0 - r2 * 0.28), uP1.y);
			res = vec4(clamp(col * vig, 0.0, 1.0), sC.a);
		}
	} else if (uMode == 9) {
		// Optical Prism Glass:
		// uP0.x=mode(0=linear,1=split,2=facets,3=kaleido,4=tunnel,5=pane),
		// uP0.y=scale, uP0.z=refraction, uP0.w=dispersion,
		// uP1.x=ghosts, uP1.y=edgeGlint, uP1.z=angleRad, uP1.w=twist,
		// uP2.x=cx, uP2.y=cy
		float mode = uP0.x;
		float sc = max(2.0, uP0.y);
		float refr = clamp(uP0.z, 0.0, 1.0);
		float disp = clamp(uP0.w, 0.0, 1.0);
		float ghosts = clamp(uP1.x, 0.0, 1.0);
		float glint = clamp(uP1.y, 0.0, 1.0);
		float ang = uP1.z;
		float twist = uP1.w;
		vec2 center = vec2(uP2.x, 1.0 - uP2.y);
		float ca = cos(ang);
		float sa = sin(ang);
		vec2 p = vec2((vFboUv.x - center.x) * aspect, vFboUv.y - center.y);
		vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);

		vec2 baseUv = vFboUv;
		vec2 dispDir = vec2(0.0);
		vec2 ghostShift = vec2(0.0);
		float bevel = 0.0;
		float facetTint = 0.0;
		float sheenSeed = 0.0;

		if (mode < 0.5) {
			// 0: Linear repeating glass slats
			float u = rp.x * sc;
			float slatId = floor(u);
			float loc = fract(u) - 0.5;
			float alt = sin(slatId * 2.13) * 0.04;
			vec2 shiftR = vec2(loc * refr * 0.24 + alt * refr, 0.0);
			vec2 shiftBack = vec2(shiftR.x * ca + shiftR.y * sa, -shiftR.x * sa + shiftR.y * ca);
			baseUv = vFboUv - vec2(shiftBack.x / aspect, shiftBack.y);
			dispDir = vec2(ca / aspect, -sa) * (0.012 + abs(loc) * 0.036) * refr;
			ghostShift = vec2(ca / aspect, -sa) * (0.055 * refr);
			bevel = smoothstep(0.41, 0.5, abs(loc));
			sheenSeed = slatId * 0.17 + loc * 0.4;
		} else if (mode < 1.5) {
			// 1: Split prism double/triple glass planes
			float zone = rp.x * (sc * 0.25);
			float band = floor(zone + 0.5);
			float edge = abs(fract(zone + 0.5) - 0.5);
			float splitAmt = refr * 0.085;
			vec2 axis = vec2(ca / aspect, -sa);
			baseUv = vFboUv + axis * (band * splitAmt * 0.35 + (rp.x >= 0.0 ? -1.0 : 1.0) * splitAmt * 0.42);
			dispDir = axis * (splitAmt * 0.48);
			ghostShift = axis * (splitAmt * 1.15);
			bevel = 1.0 - smoothstep(0.0, 0.06, edge);
			sheenSeed = band * 0.31 + rp.y * 0.5;
		} else if (mode < 2.5) {
			// 2: Voronoi crystal facets with beveled rainbow glints
			vec2 vp = rp * (sc * 0.65);
			vec2 n = floor(vp);
			vec2 f = fract(vp);
			float md1 = 8.0;
			float md2 = 8.0;
			vec2 bestId = n;
			vec2 bestVec = vec2(0.0);
			for (int j = -1; j <= 1; j++) {
				for (int i = -1; i <= 1; i++) {
					vec2 g = vec2(float(i), float(j));
					vec2 o = fltHash22(n + g);
					vec2 diff = g + o - f;
					float d = length(diff);
					if (d < md1) {
						md2 = md1;
						md1 = d;
						bestId = n + g;
						bestVec = diff;
					} else if (d < md2) {
						md2 = d;
					}
				}
			}
			vec2 rnd = fltHash22(bestId + 11.7);
			vec2 fTilt = (rnd - 0.5) * (refr * 0.26) + bestVec * (0.04 * refr);
			vec2 back = vec2(fTilt.x * ca + fTilt.y * sa, -fTilt.x * sa + fTilt.y * ca);
			baseUv = vFboUv + vec2(back.x / aspect, back.y);
			dispDir = vec2((rnd.x - 0.5) / aspect, rnd.y - 0.5) * (0.048 * refr);
			ghostShift = vec2(back.x / aspect, back.y) * 0.65;
			bevel = 1.0 - smoothstep(0.0, 0.055, md2 - md1);
			facetTint = pow(max(0.0, rnd.x * 0.55 + rnd.y * 0.45), 3.0) * glint * 0.22;
			sheenSeed = rnd.x * 0.9 + rnd.y * 0.4 + md1 * 0.35;
		} else if (mode < 3.5) {
			// 3: Kaleido triangular prism lattice (equilateral crystal mirror facets, zero polar seam)
			float invSqrt3 = 0.57735027;
			float gridScale = sc * 0.55;
			vec2 kp = rp * gridScale;
			vec2 uvTri = vec2(kp.x - kp.y * invSqrt3, kp.y * 2.0 * invSqrt3);
			vec2 cell = floor(uvTri);
			vec2 f = fract(uvTri);
			bool isUpper = (f.x + f.y) > 1.0;
			vec3 bary = isUpper
				? vec3(1.0 - f.x, 1.0 - f.y, f.x + f.y - 1.0)
				: vec3(f.x, f.y, 1.0 - f.x - f.y);
			float triEdge = min(bary.x, min(bary.y, bary.z));

			vec2 cUv = cell + (isUpper ? vec2(0.6666667) : vec2(0.3333333));
			vec2 triCenterRp = vec2(cUv.x + cUv.y * 0.5, cUv.y * 0.8660254) / gridScale;
			vec2 dFromTri = rp - triCenterRp;

			vec2 triId = cell * 2.0 + vec2(isUpper ? 1.0 : 0.0);
			vec2 rnd = fltHash22(triId + 7.31);
			float rnd2 = fltHash12(triId * 1.73 + 2.9);

			// Alternate X mirror flip per upper/lower triangle with subtle per-facet tilt & parallax shift
			float flipSign = isUpper ? -1.0 : 1.0;
			float triAng = (rnd2 - 0.5) * twist * 1.15;
			float tc = cos(triAng);
			float ts = sin(triAng);
			vec2 folded = vec2(dFromTri.x * flipSign, dFromTri.y);
			vec2 rotLocal = vec2(folded.x * tc - folded.y * ts, folded.x * ts + folded.y * tc);
			vec2 shiftedRp = triCenterRp + rotLocal * (1.0 - refr * 0.14) + (rnd - 0.5) * (refr * 0.22);
			vec2 origP = vec2(shiftedRp.x * ca + shiftedRp.y * sa, -shiftedRp.x * sa + shiftedRp.y * ca);
			baseUv = center + vec2(origP.x / aspect, origP.y);

			vec2 fNorm = normalize(rnd - 0.5 + vec2(1e-4));
			vec2 fNormBack = vec2(fNorm.x * ca + fNorm.y * sa, -fNorm.x * sa + fNorm.y * ca);
			dispDir = vec2(fNormBack.x / aspect, fNormBack.y) * (0.014 + 0.022 * abs(rnd.x - 0.5)) * refr;
			ghostShift = vec2(fNormBack.x / aspect, fNormBack.y) * (0.042 * refr);
			bevel = 1.0 - smoothstep(0.0, 0.045, triEdge);
			facetTint = (pow(max(0.0, rnd.x * 0.6 + rnd.y * 0.4), 2.5) * 0.16 + (isUpper ? 0.035 : 0.0)) * glint;
			sheenSeed = rnd.x * 0.85 + rnd2 * 0.45 + triEdge * 0.3;
		} else if (mode < 4.5) {
			// 4: Cylindrical Warp Tunnel
			float r = max(length(p), 0.04);
			float theta = atan(p.y, p.x) + ang;
			float swirl = twist * (1.0 - smoothstep(0.0, 1.15, r)) * 2.2 + (0.28 * refr) / r;
			float ringPos = fract(log(r) * (sc * 0.28) + 0.5);
			float ringWarp = 1.0 - (ringPos - 0.5) * refr * 0.28;
			float nr = r * ringWarp;
			vec2 mapped = vec2(cos(theta + swirl), sin(theta + swirl)) * nr;
			baseUv = center + vec2(mapped.x / aspect, mapped.y);
			dispDir = vec2(-sin(theta + swirl) / aspect, cos(theta + swirl)) * (0.028 * refr);
			ghostShift = vec2(cos(theta + swirl) / aspect, sin(theta + swirl)) * (0.055 * refr);
			bevel = smoothstep(0.44, 0.5, abs(ringPos - 0.5));
			sheenSeed = theta * 0.15915 + log(r) * 0.5;
		} else {
			// 5: Thick Beveled Glass Pane frame
			float edgeX = abs(rp.x) / max(0.2, 0.5 * aspect);
			float edgeY = abs(rp.y) / 0.5;
			float borderD = max(edgeX, edgeY);
			float rimStart = clamp(1.0 - 0.06 * sc, 0.35, 0.88);
			float rimT = smoothstep(rimStart, 1.0, borderD);
			vec2 nOut = normalize(rp + vec2(1e-4));
			vec2 back = vec2(nOut.x * ca + nOut.y * sa, -nOut.x * sa + nOut.y * ca);
			baseUv = vFboUv - vec2(back.x / aspect, back.y) * (rimT * rimT * refr * 0.22);
			dispDir = vec2(back.x / aspect, back.y) * (0.01 + rimT * 0.048) * refr;
			ghostShift = vec2(back.x / aspect, back.y) * (0.032 + rimT * 0.04) * refr;
			bevel = smoothstep(rimStart - 0.025, rimStart + 0.015, borderD) * (1.0 - smoothstep(rimStart + 0.02, rimStart + 0.08, borderD));
			sheenSeed = (nOut.x + nOut.y) * 0.35 + borderD * 0.6;
		}

		// Mirror-wrap UVs softly so strong prism refraction never exposes black dead borders
		vec2 sampleBase = abs(mod(baseUv + 1.0, 2.0) - 1.0);
		vec3 glassRgb = vec3(0.0);
		float glassA = orig.a;
		if (disp > 0.01) {
			vec3 preRgb = vec3(0.0);
			vec3 aSum = vec3(0.0);
			vec3 wNorm = vec3(0.0);
			for (int i = 0; i < 7; i++) {
				float t = float(i) / 6.0;
				float tc = (t - 0.5) * 2.0;
				vec2 suv = abs(mod(sampleBase + dispDir * (tc * disp) + 1.0, 2.0) - 1.0);
				vec4 smp = texture(uSrcTex, suv);
				vec3 wt = fltSpectrumWeight(t);
				preRgb += smp.rgb * smp.a * wt;
				aSum += smp.a * wt;
				wNorm += wt;
			}
			vec3 chA = aSum / max(wNorm, vec3(1e-4));
			float sampleAlpha = (chA.r + chA.g + chA.b) / 3.0;
			glassRgb = sampleAlpha > 1e-4 ? preRgb / max(aSum, vec3(1e-4)) : orig.rgb;
			glassA = mix(orig.a, sampleAlpha, smoothstep(0.0, 0.25, orig.a + sampleAlpha));
		} else {
			vec4 smp = texture(uSrcTex, sampleBase);
			glassRgb = smp.a > 1e-4 ? smp.rgb : orig.rgb;
			glassA = smp.a;
		}

		// Overlapping translucent echo panes (alpha-aware so RGBA cutouts never gain black boxes)
		if (ghosts > 0.01) {
			vec2 g1 = abs(mod(baseUv + ghostShift + 1.0, 2.0) - 1.0);
			vec2 g2 = abs(mod(baseUv - ghostShift * 0.72 + 1.0, 2.0) - 1.0);
			vec4 e1 = texture(uSrcTex, g1);
			vec4 e2 = texture(uSrcTex, g2);
			float gA = max(e1.a, e2.a * 0.85);
			vec3 ghostCol = max(e1.rgb * e1.a, e2.rgb * e2.a * 0.85);
			float gMix = ghosts * 0.58 * gA;
			vec3 blendedPre = glassRgb * glassA * (1.0 - gMix) + max(glassRgb * glassA, ghostCol * 0.94) * gMix;
			glassA = clamp(max(glassA, gA * ghosts * 0.58), 0.0, 1.0);
			glassRgb = glassA > 1e-4 ? blendedPre / max(glassA, 1e-4) : vec3(0.0);
		}

		// Cool facet grazing frost + crisp beveled prism edge glint gated to opaque/glass area
		float sheenGate = smoothstep(0.05, 0.35, max(orig.a, glassA));
		vec3 sheenCol = mix(vec3(0.76, 0.91, 1.0), fltPrismSheen(sheenSeed), disp * 0.85);
		glassRgb += sheenCol * (facetTint + bevel * glint * 0.72) * sheenGate;
		glassRgb = glassRgb / (1.0 + max(glassRgb - 1.0, vec3(0.0)) * 0.68);
		res = vec4(clamp(glassRgb, 0.0, 1.0), clamp(glassA, 0.0, 1.0));
	}

	fragColor = fltFinalize(orig, res, uOpacity, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 3. STYLIZE, ARTISTIC & FILM SHADER
// Modes: 0=KuwaharaOil, 1=Halftone, 2=Risograph, 3=Mosaic/PixelArt,
//        4=InkSketchDoG, 5=BayerDither, 6=Emboss, 7=FilmGrain, 8=ChromaticAb, 9=Vignette,
//        10=Watercolor, 11=StainedGlass, 12=AsciiArt, 13=Solarize, 14=InfraredAero, 15=LightLeak
// -----------------------------------------------------------------------------
export const FILTER_STYLIZE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform sampler2D uAuxTex;
uniform vec2 uResolution;
uniform int uMode;
uniform float uOpacity;
uniform int uBlendMode;
uniform vec4 uP0;
uniform vec4 uP1;
uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;

${FILTER_BLEND_HELPERS}

float bayer8(vec2 p) {
	ivec2 ip = ivec2(mod(p, 8.0));
	int x = ip.x;
	int y = ip.y;
	int v = 0;
	int xc = x ^ y;
	v |= ((xc & 1) << 5) | ((y & 1) << 4);
	v |= (((xc >> 1) & 1) << 3) | (((y >> 1) & 1) << 2);
	v |= (((xc >> 2) & 1) << 1) | ((y >> 2) & 1);
	return (float(v) + 0.5) / 64.0;
}

float halftonePlate(vec2 px, float pitch, float angRad, float ink, float shape) {
	float ca = cos(angRad);
	float sa = sin(angRad);
	vec2 rot = vec2(px.x * ca - px.y * sa, px.x * sa + px.y * ca);
	vec2 cell = fract(rot / pitch) - 0.5;
	float r = sqrt(clamp(ink, 0.0, 1.0)) * 0.62;
	float d = length(cell);
	if (shape > 0.5 && shape < 1.5) {
		// Diamond screen dot
		d = (abs(cell.x) + abs(cell.y)) * 0.82;
	} else if (shape >= 1.5 && shape < 2.5) {
		// Line engraving dot
		d = abs(cell.y) * 1.15;
	} else if (shape >= 2.5) {
		// Cross screen dot
		d = min(abs(cell.x), abs(cell.y)) * 1.45;
	}
	return 1.0 - smoothstep(r - 0.08, r + 0.08, d);
}

float bayer4(vec2 p) {
	ivec2 ip = ivec2(mod(p, 4.0));
	int x = ip.x;
	int y = ip.y;
	int xc = x ^ y;
	int v = ((xc & 1) << 3) | ((y & 1) << 2) | (((xc >> 1) & 1) << 1) | ((y >> 1) & 1);
	return (float(v) + 0.5) / 16.0;
}

vec3 snapPalette4(vec3 c, vec3 p0, vec3 p1, vec3 p2, vec3 p3) {
	vec3 best = p0;
	float bd = dot(c - p0, c - p0);
	float d1 = dot(c - p1, c - p1); if (d1 < bd) { bd = d1; best = p1; }
	float d2 = dot(c - p2, c - p2); if (d2 < bd) { bd = d2; best = p2; }
	float d3 = dot(c - p3, c - p3); if (d3 < bd) { best = p3; }
	return best;
}

vec3 snapRetroPalette(vec3 c, float palId, float steps) {
	if (palId < 0.5) return clamp(c, 0.0, 1.0);
	if (palId < 1.5) {
		float lv = max(2.0, floor(steps + 0.5));
		return clamp(floor(c * (lv - 1.0) + 0.5) / (lv - 1.0), 0.0, 1.0);
	}
	if (palId < 2.5) {
		// GameBoy DMG 4-shade olive
		return snapPalette4(
			c,
			vec3(0.059, 0.220, 0.059),
			vec3(0.188, 0.384, 0.188),
			vec3(0.545, 0.675, 0.059),
			vec3(0.608, 0.737, 0.059)
		);
	}
	if (palId < 3.5) {
		// PICO-8 16-color iconic pixel-art palette
		const vec3 PICO[16] = vec3[16](
			vec3(0.000, 0.000, 0.000), vec3(0.114, 0.169, 0.325), vec3(0.494, 0.145, 0.325), vec3(0.000, 0.529, 0.318),
			vec3(0.671, 0.322, 0.212), vec3(0.373, 0.341, 0.310), vec3(0.761, 0.765, 0.780), vec3(1.000, 0.945, 0.910),
			vec3(1.000, 0.000, 0.302), vec3(1.000, 0.639, 0.000), vec3(1.000, 0.925, 0.153), vec3(0.000, 0.894, 0.212),
			vec3(0.161, 0.678, 1.000), vec3(0.514, 0.463, 0.612), vec3(1.000, 0.467, 0.659), vec3(1.000, 0.800, 0.667)
		);
		vec3 best = PICO[0];
		float bd = 99.0;
		for (int i = 0; i < 16; i++) {
			vec3 diff = c - PICO[i];
			float d = dot(diff * vec3(1.2, 1.4, 1.0), diff);
			if (d < bd) { bd = d; best = PICO[i]; }
		}
		return best;
	}
	if (palId < 4.5) {
		// NES Warm 16-color palette
		const vec3 NES[16] = vec3[16](
			vec3(0.086, 0.078, 0.075), vec3(0.322, 0.220, 0.153), vec3(0.612, 0.216, 0.157), vec3(0.847, 0.427, 0.173),
			vec3(0.957, 0.753, 0.294), vec3(0.976, 0.945, 0.847), vec3(0.525, 0.718, 0.251), vec3(0.165, 0.471, 0.255),
			vec3(0.125, 0.349, 0.412), vec3(0.243, 0.569, 0.714), vec3(0.569, 0.788, 0.859), vec3(0.173, 0.216, 0.427),
			vec3(0.478, 0.463, 0.435), vec3(0.753, 0.729, 0.682), vec3(0.863, 0.573, 0.431), vec3(0.420, 0.169, 0.220)
		);
		vec3 best = NES[0];
		float bd = 99.0;
		for (int i = 0; i < 16; i++) {
			vec3 diff = c - NES[i];
			float d = dot(diff * vec3(1.2, 1.4, 1.0), diff);
			if (d < bd) { bd = d; best = NES[i]; }
		}
		return best;
	}
	if (palId < 5.5) {
		// Atelier Écru & Burnished Copper 8-color print palette
		const vec3 ATEL[8] = vec3[8](
			vec3(0.094, 0.071, 0.059), vec3(0.224, 0.161, 0.125), vec3(0.451, 0.267, 0.145), vec3(0.769, 0.408, 0.118),
			vec3(0.875, 0.620, 0.322), vec3(0.792, 0.745, 0.678), vec3(0.910, 0.878, 0.824), vec3(0.976, 0.965, 0.945)
		);
		vec3 best = ATEL[0];
		float bd = 99.0;
		for (int i = 0; i < 8; i++) {
			vec3 diff = c - ATEL[i];
			float d = dot(diff, diff);
			if (d < bd) { bd = d; best = ATEL[i]; }
		}
		return best;
	}
	// 1-Bit Warm Ink & Paper
	return fltLuma(c) > 0.5 ? vec3(0.969, 0.953, 0.922) : vec3(0.114, 0.090, 0.075);
}

float asciiGlyphBit(int level, vec2 loc) {
	// 5x5 procedural glyph matrix for levels 0..7 (' ', '.', ':', '-', '+', '*', '#', '@')
	int gx = int(clamp(floor(loc.x * 5.0), 0.0, 4.0));
	int gy = int(clamp(floor(loc.y * 5.0), 0.0, 4.0));
	if (level <= 0) return 0.0;
	if (level == 1) return (gx == 2 && gy == 1) ? 1.0 : 0.0;
	if (level == 2) return (gx == 2 && (gy == 1 || gy == 3)) ? 1.0 : 0.0;
	if (level == 3) return (gy == 2 && gx >= 1 && gx <= 3) ? 1.0 : 0.0;
	if (level == 4) return ((gy == 2 && gx >= 1 && gx <= 3) || (gx == 2 && gy >= 1 && gy <= 3)) ? 1.0 : 0.0;
	if (level == 5) return ((gx == gy) || (gx + gy == 4) || (gx == 2 && gy == 2)) ? 1.0 : 0.0;
	if (level == 6) return (gx == 1 || gx == 3 || gy == 1 || gy == 3) ? 1.0 : 0.0;
	return ((gx == 0 || gx == 4 || gy == 0 || gy == 4) || (gx == 2 && gy == 2)) ? 1.0 : 0.0;
}

float fltValueNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = fltHash12(i);
	float b = fltHash12(i + vec2(1.0, 0.0));
	float c = fltHash12(i + vec2(0.0, 1.0));
	float d = fltHash12(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
	vec4 orig = texture(uSrcTex, vFboUv);
	vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
	vec4 res = orig;

	if (uMode == 0) {
		// Anisotropic Kuwahara Oil Paint: uP0.x=radius(2..9), uP0.y=sharpness, uP0.z=saturation, uP0.w=impasto, uP1.x=canvasTooth, uP1.y=brushScale
		int rad = int(clamp(floor(uP0.x + 0.5), 2.0, 8.0));
		float bScale = max(0.4, uP1.y);
		vec2 sStep = invRes * max(0.75, bScale * 0.75);
		// Structure tensor orientation via scaled Sobel
		vec3 gx =
			-texture(uSrcTex, clamp(vFboUv + vec2(-1.0, -1.0) * sStep, 0.0, 1.0)).rgb
			- 2.0 * texture(uSrcTex, clamp(vFboUv + vec2(-1.0, 0.0) * sStep, 0.0, 1.0)).rgb
			- texture(uSrcTex, clamp(vFboUv + vec2(-1.0, 1.0) * sStep, 0.0, 1.0)).rgb
			+ texture(uSrcTex, clamp(vFboUv + vec2(1.0, -1.0) * sStep, 0.0, 1.0)).rgb
			+ 2.0 * texture(uSrcTex, clamp(vFboUv + vec2(1.0, 0.0) * sStep, 0.0, 1.0)).rgb
			+ texture(uSrcTex, clamp(vFboUv + vec2(1.0, 1.0) * sStep, 0.0, 1.0)).rgb;
		vec3 gy =
			-texture(uSrcTex, clamp(vFboUv + vec2(-1.0, -1.0) * sStep, 0.0, 1.0)).rgb
			- 2.0 * texture(uSrcTex, clamp(vFboUv + vec2(0.0, -1.0) * sStep, 0.0, 1.0)).rgb
			- texture(uSrcTex, clamp(vFboUv + vec2(1.0, -1.0) * sStep, 0.0, 1.0)).rgb
			+ texture(uSrcTex, clamp(vFboUv + vec2(-1.0, 1.0) * sStep, 0.0, 1.0)).rgb
			+ 2.0 * texture(uSrcTex, clamp(vFboUv + vec2(0.0, 1.0) * sStep, 0.0, 1.0)).rgb
			+ texture(uSrcTex, clamp(vFboUv + vec2(1.0, 1.0) * sStep, 0.0, 1.0)).rgb;
		float E = dot(gx, gx);
		float F = dot(gx, gy);
		float G = dot(gy, gy);
		float phi = 0.5 * atan(2.0 * F, E - G);
		float ca = cos(phi);
		float sa = sin(phi);
		mat2 rot = mat2(ca, -sa, sa, ca);

		vec3 mean[4];
		vec3 sq[4];
		float cnt[4];
		for (int k = 0; k < 4; k++) {
			mean[k] = vec3(0.0);
			sq[k] = vec3(0.0);
			cnt[k] = 0.0;
		}
		for (int dy = -8; dy <= 8; dy++) {
			if (dy < -rad || dy > rad) continue;
			for (int dx = -8; dx <= 8; dx++) {
				if (dx < -rad || dx > rad) continue;
				vec2 off = rot * vec2(float(dx), float(dy)) * bScale;
				vec3 c = texture(uSrcTex, clamp(vFboUv + off * invRes, 0.0, 1.0)).rgb;
				int q = (dx >= 0 ? 1 : 0) + (dy >= 0 ? 2 : 0);
				mean[q] += c;
				sq[q] += c * c;
				cnt[q] += 1.0;
			}
		}
		vec3 finalRgb = vec3(0.0);
		float wTot = 0.0;
		float qPow = max(1.0, uP0.y);
		for (int k = 0; k < 4; k++) {
			float n = max(cnt[k], 1.0);
			vec3 m = mean[k] / n;
			vec3 v = max(sq[k] / n - m * m, vec3(0.0));
			float sigma2 = v.r + v.g + v.b;
			float w = 1.0 / (1.0 + pow(sigma2 * 45.0, qPow * 0.5));
			finalRgb += m * w;
			wTot += w;
		}
		vec3 painted = finalRgb / max(wTot, 1e-5);
		float l = fltLuma(painted);
		painted = clamp(mix(vec3(l), painted, uP0.z), 0.0, 1.0);
		// Impasto directional paint-ridge specular relief & scaled linen canvas tooth
		if (uP0.w > 0.005) {
			float ridge = clamp(dot(normalize(vec2(ca, sa)), vec2(0.65, 0.76)) * sqrt(E + G) * 0.35, -0.35, 0.45);
			painted = clamp(painted + vec3(ridge * uP0.w * 0.55), 0.0, 1.0);
		}
		if (uP1.x > 0.005) {
			vec2 wp = (vFboUv * uResolution / bScale) * 0.45;
			float weave = (sin(wp.x * 3.14159) * 0.5 + sin(wp.y * 3.14159) * 0.5) * 0.06;
			painted = clamp(painted + vec3(weave * uP1.x), 0.0, 1.0);
		}
		res = vec4(painted, orig.a);
	} else if (uMode == 1) {
		// CMYK / Mono / Line Halftone: uP0.x=mode(0=cmyk,1=mono,2=lines), uP0.y=dotSize, uP0.z=angleRad, uP0.w=contrast, uP1.x=dotShape, uColor0=paper
		float pitch = max(3.0, uP0.y);
		float shape = uP1.x;
		vec2 px = vFboUv * uResolution;
		vec3 col = clamp((orig.rgb - 0.5) * uP0.w + 0.5, 0.0, 1.0);
		vec3 paper = uColor0;
		vec3 outRgb;
		if (uP0.x < 0.5) {
			float k = 1.0 - max(col.r, max(col.g, col.b));
			float invK = 1.0 / max(1.0 - k, 0.001);
			float c = (1.0 - col.r - k) * invK;
			float m = (1.0 - col.g - k) * invK;
			float y = (1.0 - col.b - k) * invK;
			float dC = halftonePlate(px, pitch, uP0.z + 0.261799, c, shape);
			float dM = halftonePlate(px, pitch, uP0.z + 1.308997, m, shape);
			float dY = halftonePlate(px, pitch, uP0.z, y, shape);
			float dK = halftonePlate(px, pitch, uP0.z + 0.785398, k * 0.85, shape);
			outRgb = paper;
			outRgb *= mix(vec3(1.0), vec3(0.12, 0.76, 0.92), dC * 0.85);
			outRgb *= mix(vec3(1.0), vec3(0.92, 0.18, 0.56), dM * 0.85);
			outRgb *= mix(vec3(1.0), vec3(0.98, 0.88, 0.14), dY * 0.85);
			outRgb *= mix(vec3(1.0), vec3(0.12, 0.10, 0.09), dK * 0.92);
		} else if (uP0.x < 1.5) {
			float ink = 1.0 - fltLuma(col);
			float d = halftonePlate(px, pitch, uP0.z + 0.785398, ink, shape);
			outRgb = mix(paper, vec3(0.13, 0.10, 0.08), d);
		} else {
			float ca = cos(uP0.z);
			float sa = sin(uP0.z);
			float coord = (px.x * ca - px.y * sa) / pitch;
			float dist = abs(fract(coord) - 0.5);
			float ink = clamp(1.0 - fltLuma(col), 0.0, 1.0) * 0.52;
			float line = 1.0 - smoothstep(ink - 0.06, ink + 0.06, dist);
			outRgb = mix(paper, vec3(0.13, 0.10, 0.08), line);
		}
		res = vec4(outRgb, orig.a);
	} else if (uMode == 2) {
		// Risograph Duotone: uColor0=inkA, uColor1=inkB, uColor2=paper, uP0.x=misalignPx, uP0.y=grain, uP0.z=grainScale
		vec2 off = vec2(uP0.x, -uP0.x * 0.7) * invRes;
		vec3 sOff = texture(uSrcTex, clamp(vFboUv + off, 0.0, 1.0)).rgb;
		float darkInk = clamp(1.0 - fltLuma(orig.rgb), 0.0, 1.0);
		float warmInk = clamp((sOff.r * 0.75 + sOff.g * 0.25 - sOff.b * 0.65) + (1.0 - fltLuma(sOff)) * 0.45, 0.0, 1.0);
		vec2 gp = floor(vFboUv * uResolution / max(0.5, uP0.z));
		float n = (fltHash12(gp) - 0.5) * uP0.y * 0.35;
		vec3 outRgb = uColor2;
		outRgb = mix(outRgb, uColor1, clamp(warmInk * 0.92 + n, 0.0, 1.0));
		outRgb = mix(outRgb, uColor0, clamp(pow(darkInk, 1.2) * 0.88 + n * 0.7, 0.0, 1.0));
		res = vec4(clamp(outRgb, 0.0, 1.0), orig.a);
	} else if (uMode == 3) {
		// Mosaic & Pixel Art Studio:
		// uP0.x=style(0=pixelArt,1=hex,2=voronoi,3=diamond), uP0.y=cellPx, uP0.z=edgeDarken, uP0.w=palette(0..6)
		// uP1.x=colorSteps, uP1.y=dither, uP1.z=sampling(0=areaAvg,1=nearest), uP1.w=crispness
		float cell = max(2.0, uP0.y);
		vec2 px = vFboUv * uResolution;
		vec2 samplePx = px;
		vec2 cellCoord = floor(px / cell);
		float edge = 0.0;
		if (uP0.x < 0.5) {
			// Pixel Art square grid
			cellCoord = floor(px / cell);
			vec2 loc = fract(px / cell);
			samplePx = (cellCoord + 0.5) * cell;
			float d = min(min(loc.x, 1.0 - loc.x), min(loc.y, 1.0 - loc.y));
			edge = 1.0 - smoothstep(0.02, 0.09, d);
		} else if (uP0.x < 1.5) {
			// Hexagon tile
			vec2 p = px / cell;
			vec2 r = vec2(1.0, 1.7320508);
			vec2 h = r * 0.5;
			vec2 a = mod(p, r) - h;
			vec2 b = mod(p - h, r) - h;
			vec2 gv = dot(a, a) < dot(b, b) ? a : b;
			cellCoord = floor(p - gv + 0.5);
			samplePx = (p - gv) * cell;
			float hexD = max(abs(gv.x), dot(abs(gv), vec2(0.5, 0.8660254)));
			edge = smoothstep(0.42, 0.5, hexD);
		} else if (uP0.x < 2.5) {
			// Voronoi Crystal
			vec2 p = px / cell;
			vec2 n = floor(p);
			vec2 f = fract(p);
			float md1 = 8.0;
			float md2 = 8.0;
			vec2 bestCell = n + 0.5;
			for (int j = -1; j <= 1; j++) {
				for (int i = -1; i <= 1; i++) {
					vec2 g = vec2(float(i), float(j));
					vec2 o = fltHash22(n + g);
					vec2 diff = g + o - f;
					float d = length(diff);
					if (d < md1) {
						md2 = md1;
						md1 = d;
						bestCell = n + g + o;
					} else if (d < md2) {
						md2 = d;
					}
				}
			}
			cellCoord = floor(bestCell);
			samplePx = bestCell * cell;
			edge = 1.0 - smoothstep(0.02, 0.11, md2 - md1);
		} else {
			// Diamond / Isometric Tile (45 deg rotated squares)
			vec2 rp = vec2(px.x + px.y, px.y - px.x) * 0.70710678 / cell;
			cellCoord = floor(rp);
			vec2 loc = fract(rp);
			vec2 cRp = (cellCoord + 0.5) * cell;
			samplePx = vec2(cRp.x - cRp.y, cRp.x + cRp.y) * 0.70710678;
			float d = min(min(loc.x, 1.0 - loc.x), min(loc.y, 1.0 - loc.y));
			edge = 1.0 - smoothstep(0.02, 0.09, d);
		}

		// Pixel-art Area-Average (4-tap sub-cell box filter) vs crisp Nearest point sample
		vec4 s;
		if (uP1.z < 0.5 && cell >= 3.0) {
			vec2 q = vec2(cell * 0.25) * invRes;
			vec2 cUv = clamp(samplePx * invRes, vec2(0.0), vec2(1.0));
			vec4 s0 = texture(uSrcTex, clamp(cUv + vec2(-q.x, -q.y), 0.0, 1.0));
			vec4 s1 = texture(uSrcTex, clamp(cUv + vec2(q.x, -q.y), 0.0, 1.0));
			vec4 s2 = texture(uSrcTex, clamp(cUv + vec2(-q.x, q.y), 0.0, 1.0));
			vec4 s3 = texture(uSrcTex, clamp(cUv + vec2(q.x, q.y), 0.0, 1.0));
			s = (s0 + s1 + s2 + s3) * 0.25;
		} else {
			s = texture(uSrcTex, clamp(samplePx * invRes, vec2(0.0), vec2(1.0)));
		}

		vec3 pixRgb = s.rgb;
		// Pixel Pop: subtle saturation & micro-contrast punch before quantization
		if (uP1.w > 0.005) {
			float luma = fltLuma(pixRgb);
			pixRgb = mix(vec3(luma), pixRgb, 1.0 + uP1.w * 0.35);
			pixRgb = clamp((pixRgb - 0.5) * (1.0 + uP1.w * 0.24) + 0.5, 0.0, 1.0);
		}
		// Cell-space 4x4 Ordered Bayer Dithering before retro palette snapping
		if (uP1.y > 0.005 && uP0.w > 0.5) {
			float b = bayer4(cellCoord) - 0.5;
			float spread = uP0.w < 1.5 ? (1.0 / max(2.0, uP1.x)) : 0.22;
			pixRgb = clamp(pixRgb + vec3(b * spread * uP1.y * 1.35), 0.0, 1.0);
		}
		pixRgb = snapRetroPalette(pixRgb, uP0.w, uP1.x);
		// Hard alpha threshold in Pixel Art mode so sprite edges stay crisp
		float outA = uP0.x < 0.5 ? step(0.45, s.a) : s.a;
		res = vec4(pixRgb * (1.0 - edge * uP0.z * 0.45), outA);
	} else if (uMode == 4) {
		// Ink Sketch (DoG + Cross-Hatching): uAuxTex=wider blur, uP0.x=threshold, uP0.y=detail, uP0.z=paperMix, uP0.w=hatching, uP1.x=hatchAngleRad, uP1.y=hatchScale, uColor0=ink, uColor1=paper
		vec4 blur = texture(uAuxTex, vFboUv);
		float l0 = fltLuma(orig.rgb);
		float l1 = fltLuma(blur.rgb);
		float dog = (l1 - l0) * uP0.y;
		float inkMask = smoothstep(uP0.x * 0.4, uP0.x * 0.4 + 0.08, dog);
		if (uP0.w > 0.01) {
			vec2 px = vFboUv * uResolution;
			float ca = cos(uP1.x);
			float sa = sin(uP1.x);
			float pitch = max(2.0, 5.5 * max(0.4, uP1.y));
			float h1 = abs(fract((px.x * ca - px.y * sa) / pitch) - 0.5);
			float h2 = abs(fract((px.x * sa + px.y * ca) / pitch) - 0.5);
			float shadow1 = smoothstep(0.58, 0.28, l0) * (1.0 - smoothstep(0.08, 0.16, h1));
			float shadow2 = smoothstep(0.32, 0.08, l0) * (1.0 - smoothstep(0.08, 0.16, h2));
			inkMask = max(inkMask, clamp((shadow1 * 0.72 + shadow2 * 0.85) * uP0.w, 0.0, 1.0));
		}
		vec3 bg = mix(uColor1, orig.rgb, uP0.z);
		res = vec4(mix(bg, uColor0, clamp(inkMask, 0.0, 1.0)), orig.a);
	} else if (uMode == 5) {
		// Ordered Bayer Dither: uP0.x=palette(0=color,1=mono,2=copper), uP0.y=levels, uP0.z=scale
		float sc = max(1.0, floor(uP0.z + 0.5));
		vec2 qPx = floor(vFboUv * uResolution / sc);
		vec4 s = texture(uSrcTex, clamp((qPx + 0.5) * sc * invRes, vec2(0.0), vec2(1.0)));
		float t = bayer8(qPx) - 0.5;
		float lv = max(2.0, floor(uP0.y + 0.5));
		vec3 outRgb;
		if (uP0.x < 0.5) {
			outRgb = clamp(floor((s.rgb + t / lv) * (lv - 1.0) + 0.5) / (lv - 1.0), 0.0, 1.0);
		} else if (uP0.x < 1.5) {
			float l = fltLuma(s.rgb) + t * 0.9;
			outRgb = l > 0.5 ? vec3(0.965, 0.953, 0.929) : vec3(0.11, 0.09, 0.08);
		} else {
			float l = clamp(fltLuma(s.rgb) + t / 3.0, 0.0, 1.0);
			float idx = floor(l * 3.0 + 0.5);
			if (idx < 0.5) outRgb = vec3(0.125, 0.094, 0.082);
			else if (idx < 1.5) outRgb = vec3(0.54, 0.30, 0.14);
			else if (idx < 2.5) outRgb = vec3(0.84, 0.51, 0.24);
			else outRgb = vec3(0.965, 0.945, 0.905);
		}
		res = vec4(outRgb, s.a);
	} else if (uMode == 6) {
		// Relief Emboss: uP0.x=depth, uP0.y=angleRad, uP0.z=blendOriginal, uP0.w=bevelWidthPx
		float bevelPx = max(0.5, uP0.w);
		vec2 dir = vec2(cos(uP0.y), -sin(uP0.y)) * invRes * bevelPx;
		float lA = fltLuma(texture(uSrcTex, clamp(vFboUv - dir, 0.0, 1.0)).rgb);
		float lB = fltLuma(texture(uSrcTex, clamp(vFboUv + dir, 0.0, 1.0)).rgb);
		float relief = clamp(0.5 + (lB - lA) * uP0.x * 2.2, 0.0, 1.0);
		vec3 mono = vec3(relief);
		vec3 tinted = clamp(orig.rgb + vec3((relief - 0.5) * 1.35), 0.0, 1.0);
		res = vec4(mix(mono, tinted, uP0.z), orig.a);
	} else if (uMode == 7) {
		// Organic Silver Film Grain: uP0.x=amount, uP0.y=size, uP0.z=chroma
		// Rotated multi-octave value noise eliminates square mosaic blocking & lattice axes at high Grain Scale (5x–12x)
		vec2 gp = vFboUv * uResolution / max(1.0, uP0.y);
		const mat2 rot37 = mat2(0.7986355, -0.6018150, 0.6018150, 0.7986355);
		const mat2 rot71 = mat2(0.3255682, -0.9455186, 0.9455186, 0.3255682);
		vec2 gp1 = rot37 * gp * 1.45;
		vec2 gp2 = rot71 * gp * 0.74 + vec2(17.1, 31.7);
		float nFine = fltValueNoise(gp1) - 0.5;
		float nMid = fltValueNoise(gp2) - 0.5;
		float nMicro = fltHash12(floor(vFboUv * uResolution) + vec2(4.2, 9.8)) - 0.5;
		float nL = (nFine * 0.65 + nMid * 0.55 + nMicro * 0.22) * 1.9;
		vec3 nC = vec3(
			(fltValueNoise(gp1 + vec2(3.7, 9.2)) - 0.5) * 1.8 + nMid * 0.4,
			(fltValueNoise(gp2 * 1.6 + vec2(27.4, 5.1)) - 0.5) * 1.8 + nMid * 0.4,
			(fltValueNoise(gp1 * 0.92 + vec2(11.3, 41.9)) - 0.5) * 1.8 + nMid * 0.4
		);
		vec3 grain = mix(vec3(nL), nC, uP0.z);
		float luma = fltLuma(orig.rgb);
		float midW = 0.35 + 0.65 * clamp(4.0 * luma * (1.0 - luma), 0.0, 1.0);
		res = vec4(clamp(orig.rgb + grain * uP0.x * 0.28 * midW, 0.0, 1.0), orig.a);
	} else if (uMode == 8) {
		// Optical Chromatic Aberration: uP0.x=amountPx, uP0.y=radial, uP0.z=angleRad
		vec2 radialDir = (vFboUv - 0.5) * 2.0;
		vec2 latDir = vec2(cos(uP0.z), -sin(uP0.z));
		vec2 shift = mix(latDir, radialDir, uP0.y) * uP0.x * invRes;
		vec4 sR = texture(uSrcTex, clamp(vFboUv + shift, vec2(0.0), vec2(1.0)));
		vec4 sB = texture(uSrcTex, clamp(vFboUv - shift, vec2(0.0), vec2(1.0)));
		res = vec4(sR.r, orig.g, sB.b, orig.a);
	} else if (uMode == 9) {
		// Optical Lens Vignette: uP0.x=amount(-1..1), uP0.y=midpoint, uP0.z=feather, uP0.w=roundness
		float aspect = uResolution.x / max(uResolution.y, 1.0);
		vec2 p = (vFboUv - 0.5) * 2.0;
		vec2 pe = vec2(p.x * mix(1.0, aspect, uP0.w * 0.65), p.y);
		float d = length(pe) / max(1.0, mix(1.0, max(aspect, 1.0), uP0.w * 0.65));
		float f = max(0.05, uP0.z);
		float mask = smoothstep(uP0.y - f * 0.45, uP0.y + f * 0.65, d);
		vec3 vig = uP0.x >= 0.0
			? orig.rgb * (1.0 - mask * uP0.x * 0.92)
			: mix(orig.rgb, vec3(0.98, 0.96, 0.93), mask * (-uP0.x) * 0.85);
		res = vec4(clamp(vig, 0.0, 1.0), orig.a);
	} else if (uMode == 10) {
		// Watercolor Wash: uAuxTex=soft blur, uP0.x=bleed, uP0.y=edgeDarken, uP0.z=paperGrain, uP0.w=granulation, uP1.x=washScale, uColor0=paper
		float wScale = max(0.35, uP1.x);
		vec2 nUv = (vFboUv * uResolution / wScale) * 0.025;
		float n1 = fltValueNoise(nUv);
		float n2 = fltValueNoise(nUv * 2.7 + 4.3);
		float fbm = n1 * 0.65 + n2 * 0.35;
		vec2 wobble = (vec2(n1, n2) - 0.5) * uP0.x * 12.0 * wScale * invRes;
		vec3 wash = mix(texture(uSrcTex, clamp(vFboUv + wobble, 0.0, 1.0)).rgb, texture(uAuxTex, clamp(vFboUv + wobble * 0.5, 0.0, 1.0)).rgb, 0.35 + uP0.x * 0.45);
		// Wet-edge pigment pooling along luminance edges
		float edgeDiff = length(orig.rgb - texture(uAuxTex, vFboUv).rgb);
		float pool = smoothstep(0.05, 0.28, edgeDiff) * uP0.y;
		wash = wash * (1.0 - pool * 0.48);
		// Pigment granulation + cold-press paper tooth
		float gran = (fbm - 0.5) * uP0.w * 0.22;
		float tooth = (fltValueNoise((vFboUv * uResolution / wScale) * 0.28) - 0.5) * uP0.z * 0.16;
		vec3 tinted = mix(uColor0, wash, clamp(0.88 - uP0.z * 0.12 + gran, 0.5, 1.0));
		res = vec4(clamp(tinted + vec3(tooth), 0.0, 1.0), orig.a);
	} else if (uMode == 11) {
		// Stained Glass / Lead: uP0.x=cellSize, uP0.y=leadWidth, uP0.z=glow, uP0.w=bevel, uColor0=leadColor
		float cell = max(6.0, uP0.x);
		vec2 p = vFboUv * uResolution / cell;
		vec2 n = floor(p);
		vec2 f = fract(p);
		float md1 = 8.0;
		float md2 = 8.0;
		vec2 bestCell = n + 0.5;
		vec2 bestVec = vec2(0.0);
		for (int j = -1; j <= 1; j++) {
			for (int i = -1; i <= 1; i++) {
				vec2 g = vec2(float(i), float(j));
				vec2 o = fltHash22(n + g);
				vec2 diff = g + o - f;
				float d = length(diff);
				if (d < md1) {
					md2 = md1;
					md1 = d;
					bestCell = n + g + o;
					bestVec = diff;
				} else if (d < md2) {
					md2 = d;
				}
			}
		}
		vec4 s = texture(uSrcTex, clamp(bestCell * cell * invRes, 0.0, 1.0));
		float lum = fltLuma(s.rgb);
		vec3 satCol = clamp(mix(vec3(lum), s.rgb, 1.38), 0.0, 1.0);
		// Backlit glass luminance + directional bevel refraction highlight
		float bevelHi = dot(normalize(bestVec + vec2(1e-4)), vec2(0.65, 0.76)) * 0.22 * uP0.w;
		float centerGlow = (1.0 - clamp(md1 * 1.15, 0.0, 1.0)) * uP0.z * 0.45;
		vec3 glass = clamp(satCol * (1.0 + centerGlow) + vec3(bevelHi), 0.0, 1.0);
		float leadMask = 1.0 - smoothstep(uP0.y * 0.55, uP0.y, md2 - md1);
		res = vec4(mix(glass, uColor0, leadMask), s.a);
	} else if (uMode == 12) {
		// ASCII / Block / Braille Art: uP0.x=style(0/1/2), uP0.y=cellSize, uP0.z=colorMix, uColor0=ink, uColor1=bg
		float cell = max(4.0, floor(uP0.y + 0.5));
		vec2 px = vFboUv * uResolution;
		vec2 cid = floor(px / cell);
		vec2 loc = fract(px / cell);
		vec4 s = texture(uSrcTex, clamp((cid + 0.5) * cell * invRes, 0.0, 1.0));
		float lum = fltLuma(s.rgb);
		float mask = 0.0;
		if (uP0.x < 0.5) {
			int lvl = int(clamp(floor(lum * 8.0), 0.0, 7.0));
			mask = asciiGlyphBit(lvl, loc);
		} else if (uP0.x < 1.5) {
			// Stepped block density shader
			float q = floor(lum * 4.0 + 0.5) / 4.0;
			float b = bayer4(floor(loc * 4.0));
			mask = step(b, q);
		} else {
			// 2x4 Braille dot matrix
			vec2 bCell = fract(loc * vec2(2.0, 4.0)) - 0.5;
			float idx = floor(loc.x * 2.0) + floor(loc.y * 4.0) * 2.0;
			float on = step((idx + 0.5) / 8.0, lum);
			mask = on * (1.0 - smoothstep(0.28, 0.36, length(bCell)));
		}
		vec3 fg = mix(uColor0, s.rgb, uP0.z);
		res = vec4(mix(uColor1, fg, mask), s.a);
	} else if (uMode == 13) {
		// Darkroom Solarize (Sabattier): uP0.x=threshold, uP0.y=contrast, uP0.z=colorKeep, uColor0=tintColor
		float thr = clamp(uP0.x, 0.08, 0.92);
		vec3 sol = mix(orig.rgb, 1.0 - orig.rgb, smoothstep(thr - 0.08, thr + 0.08, orig.rgb));
		sol = clamp((sol - 0.5) * uP0.y + 0.5, 0.0, 1.0);
		float sl = fltLuma(sol);
		vec3 silver = mix(vec3(sl), sol, uP0.z);
		silver = mix(silver, silver * mix(vec3(1.0), uColor0 * 1.25, 0.45), 0.35);
		res = vec4(clamp(silver, 0.0, 1.0), orig.a);
	} else if (uMode == 14) {
		// Infrared Aerochrome: uP0.x=mode(0=AeroRed,1=720nmGold,2=850nmMono), uP0.y=foliageShift, uP0.z=skyDarken, uP0.w=woodGlow, uAuxTex=softBlur
		vec3 c = orig.rgb;
		// Chlorophyll proxy: green dominance over red & blue
		float veg = clamp((c.g - max(c.r * 0.72, c.b * 0.78)) * 3.2, 0.0, 1.0);
		float sky = clamp((c.b - max(c.r, c.g * 0.92)) * 2.6, 0.0, 1.0);
		vec3 ir;
		if (uP0.x < 0.5) {
			// Kodak Aerochrome crimson/copper foliage + deep cyan-slate shadows
			vec3 aeroVeg = vec3(clamp(c.g * 1.35 + 0.14, 0.0, 1.0), c.r * 0.35, c.b * 0.42);
			ir = mix(vec3(c.r * 0.92, c.g * 0.85, c.b * 0.95), aeroVeg, clamp(veg * uP0.y, 0.0, 1.0));
		} else if (uP0.x < 1.5) {
			// 720nm Gold-White foliage + deep cobalt sky
			vec3 goldVeg = vec3(clamp(c.g * 1.32 + 0.16, 0.0, 1.0), clamp(c.g * 1.18 + 0.08, 0.0, 1.0), c.b * 0.65);
			ir = mix(vec3(c.b * 0.85, c.g * 0.88, c.r * 0.95), goldVeg, clamp(veg * uP0.y, 0.0, 1.0));
		} else {
			// 850nm Silver Monochrome IR
			float irL = clamp(c.g * 0.72 + c.r * 0.42 - c.b * 0.18 + veg * 0.35 * uP0.y, 0.0, 1.0);
			ir = vec3(irL);
		}
		ir *= (1.0 - sky * uP0.z * 0.72);
		if (uP0.w > 0.01) {
			vec3 b = texture(uAuxTex, vFboUv).rgb;
			float bVeg = clamp((b.g - max(b.r * 0.72, b.b * 0.78)) * 3.0, 0.0, 1.0);
			ir += vec3(bVeg * uP0.w * 0.38) * (uP0.x < 0.5 ? vec3(1.1, 0.45, 0.38) : vec3(1.0));
		}
		res = vec4(clamp(ir, 0.0, 1.0), orig.a);
	} else if (uMode == 15) {
		// Analog Light Leak: uP0.x=intensity, uP0.y=angleRad, uP0.z=spread, uP0.w=seed, uColor0=coreBurn, uColor1=flareEdge
		float ca = cos(uP0.y);
		float sa = sin(uP0.y);
		vec2 p = vFboUv - 0.5;
		float axis = p.x * ca + p.y * sa + 0.5;
		float perp = -p.x * sa + p.y * ca;
		float n = fltValueNoise(vec2(perp * 3.2 + uP0.w * 0.7, axis * 2.0 + uP0.w * 0.3));
		float spread = max(0.12, uP0.z);
		float lobeA = exp(-pow(max(0.0, 1.0 - axis) / (spread * 0.65), 1.8));
		float lobeB = exp(-pow((axis - (0.85 - spread * 0.35)) / (spread * 0.45), 2.0)) * (0.45 + 0.55 * n);
		float core = clamp(lobeA * (0.7 + 0.45 * n), 0.0, 1.0);
		float flare = clamp((lobeA * 0.55 + lobeB * 0.85), 0.0, 1.0);
		vec3 leak = (uColor0 * core + uColor1 * flare * 0.75) * uP0.x;
		// Filmic screen blend
		vec3 outRgb = 1.0 - (1.0 - orig.rgb) * (1.0 - clamp(leak, 0.0, 1.0));
		res = vec4(clamp(outRgb, 0.0, 1.0), orig.a);
	}

	fragColor = fltFinalize(orig, res, uOpacity, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 4. 3D GEOMETRY-AWARE SHADER (ImageLab Exclusive!)
// Modes: 0=Toon3D, 1=Iridescence3D, 2=DepthHaze, 3=DepthBokeh, 4=FresnelRim3D
// -----------------------------------------------------------------------------
export const FILTER_GEO3D_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform sampler2D uNormalTex;
uniform sampler2D uDepthTex;
uniform int uHasNormal;
uniform int uHasDepth;
uniform vec2 uResolution;
uniform vec2 uArtboardSize;
uniform vec2 uParallaxShiftPx;
uniform mat3 uLayerMatInv;
uniform vec4 uNormalUvXform;
uniform vec4 uDepthUvXform;
uniform int uMode;
uniform float uOpacity;
uniform int uBlendMode;
uniform vec4 uP0;
uniform vec4 uP1;
uniform vec3 uColor0;
uniform vec3 uColor1;

${FILTER_BLEND_HELPERS}
${VOGEL_DISK_16}

vec2 fltApplyMapUv(vec2 layerUv, vec4 xform) {
	return (layerUv - vec2(0.5) - xform.xy) / max(xform.zw, vec2(0.05)) + vec2(0.5);
}

bool fltInUnitUv(vec2 uv) {
	return uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
}

vec2 fltFboUvToLayerUv(vec2 fboUv) {
	vec2 topUv = vec2(fboUv.x, 1.0 - fboUv.y);
	vec2 artPx = topUv * uArtboardSize + uParallaxShiftPx;
	return (uLayerMatInv * vec3(artPx, 1.0)).xy;
}

vec3 sampleNormalOrSobel(vec2 fboUv, vec2 invRes) {
	if (uHasNormal == 1) {
		vec2 layerUv = fltFboUvToLayerUv(fboUv);
		vec2 nUv = fltApplyMapUv(layerUv, uNormalUvXform);
		if (fltInUnitUv(nUv)) {
			vec4 nTex = texture(uNormalTex, nUv);
			if (nTex.a > 0.2) {
				vec3 n = nTex.rgb * 2.0 - 1.0;
				float len = length(n);
				if (len > 0.08) return n / len;
			}
		}
	}
	float lL = fltLuma(texture(uSrcTex, clamp(fboUv - vec2(invRes.x, 0.0), 0.0, 1.0)).rgb);
	float lR = fltLuma(texture(uSrcTex, clamp(fboUv + vec2(invRes.x, 0.0), 0.0, 1.0)).rgb);
	float lD = fltLuma(texture(uSrcTex, clamp(fboUv - vec2(0.0, invRes.y), 0.0, 1.0)).rgb);
	float lU = fltLuma(texture(uSrcTex, clamp(fboUv + vec2(0.0, invRes.y), 0.0, 1.0)).rgb);
	return normalize(vec3((lL - lR) * 3.5, (lD - lU) * 3.5, 0.75));
}

float sampleDepthOrGrad(vec2 fboUv) {
	if (uHasDepth == 1) {
		vec2 layerUv = fltFboUvToLayerUv(fboUv);
		vec2 dUv = fltApplyMapUv(layerUv, uDepthUvXform);
		if (fltInUnitUv(dUv)) {
			return texture(uDepthTex, dUv).r;
		}
	}
	// Graceful vertical depth fallback (bottom=near 1.0, top=far 0.0)
	return clamp(1.0 - fboUv.y, 0.0, 1.0);
}

vec3 thinFilmPalette(float t) {
	// Physically inspired thin-film interference cosine spectrum (warm gold -> cyan -> copper -> teal)
	return clamp(0.52 + 0.48 * cos(6.2831853 * (t + vec3(0.0, 0.33, 0.67))), 0.0, 1.0);
}

void main() {
	vec4 orig = texture(uSrcTex, vFboUv);
	vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
	vec4 res = orig;

	if (uMode == 0) {
		// 3D Normal Cel / Toon Ink:
		// uP0.x=bands, uP0.y=edgeStrength, uP0.z=sensitivity, uP0.w=shadeMode(0=soft,1=hard,2=hatch)
		// uP1.x=rimLight, uColor0=inkColor, uColor1=shadowTint
		float bands = max(2.0, floor(uP0.x + 0.5));
		float luma = fltLuma(orig.rgb);
		float qL = floor(luma * bands + 0.5) / bands;
		vec3 cel = orig.rgb * (qL / max(luma, 0.04));
		float celMix = uP0.w > 0.5 && uP0.w < 1.5 ? 0.94 : 0.78;
		cel = clamp(mix(orig.rgb, cel, celMix), 0.0, 1.0);
		// Shadow tint in deep tones
		float shadowW = smoothstep(0.42, 0.10, luma);
		cel = mix(cel, cel * mix(vec3(1.0), uColor1 * 1.45, 0.55), shadowW * 0.55);
		// Optional comic cross-hatch in cel shadows (shadeMode == 2), scaled with lineScale
		float lineScale = max(0.4, uP1.y);
		if (uP0.w > 1.5) {
			vec2 px = vFboUv * uResolution / lineScale;
			float hLine = abs(fract((px.x + px.y) * 0.14) - 0.5);
			float hatch = smoothstep(0.45, 0.15, luma) * (1.0 - smoothstep(0.08, 0.16, hLine));
			cel = mix(cel, uColor0, hatch * 0.42);
		}

		vec3 nC = sampleNormalOrSobel(vFboUv, invRes);
		// Grazing-angle anime Rim Highlight from 3D normal map
		if (uP1.x > 0.01) {
			float rim = pow(clamp(1.0 - abs(nC.z), 0.0, 1.0), 2.8) * smoothstep(-0.1, 0.65, nC.x * 0.6 + nC.y * 0.8);
			cel = clamp(cel + vec3(rim * uP1.x * 0.65), 0.0, 1.0);
		}

		vec2 stepUv = invRes * lineScale;
		vec3 nTL = sampleNormalOrSobel(clamp(vFboUv + vec2(-stepUv.x, stepUv.y), 0.0, 1.0), invRes);
		vec3 nTC = sampleNormalOrSobel(clamp(vFboUv + vec2(0.0, stepUv.y), 0.0, 1.0), invRes);
		vec3 nTR = sampleNormalOrSobel(clamp(vFboUv + vec2(stepUv.x, stepUv.y), 0.0, 1.0), invRes);
		vec3 nML = sampleNormalOrSobel(clamp(vFboUv + vec2(-stepUv.x, 0.0), 0.0, 1.0), invRes);
		vec3 nMR = sampleNormalOrSobel(clamp(vFboUv + vec2(stepUv.x, 0.0), 0.0, 1.0), invRes);
		vec3 nBL = sampleNormalOrSobel(clamp(vFboUv + vec2(-stepUv.x, -stepUv.y), 0.0, 1.0), invRes);
		vec3 nBC = sampleNormalOrSobel(clamp(vFboUv + vec2(0.0, -stepUv.y), 0.0, 1.0), invRes);
		vec3 nBR = sampleNormalOrSobel(clamp(vFboUv + vec2(stepUv.x, -stepUv.y), 0.0, 1.0), invRes);

		vec3 gx = (nTR + 2.0 * nMR + nBR) - (nTL + 2.0 * nML + nBL);
		vec3 gy = (nTL + 2.0 * nTC + nTR) - (nBL + 2.0 * nBC + nBR);
		float edge = (length(gx) + length(gy)) * 0.18;

		if (uHasDepth == 1) {
			float dL = sampleDepthOrGrad(clamp(vFboUv - vec2(stepUv.x, 0.0), 0.0, 1.0));
			float dR = sampleDepthOrGrad(clamp(vFboUv + vec2(stepUv.x, 0.0), 0.0, 1.0));
			float dD = sampleDepthOrGrad(clamp(vFboUv - vec2(0.0, stepUv.y), 0.0, 1.0));
			float dU = sampleDepthOrGrad(clamp(vFboUv + vec2(0.0, stepUv.y), 0.0, 1.0));
			float dEdge = (abs(dR - dL) + abs(dU - dD)) * 2.2;
			edge = max(edge, dEdge);
		}

		// Higher Sensitivity -> lower threshold -> more fine contour lines
		float sensNorm = clamp((uP0.z - 0.05) / 0.65, 0.0, 1.0);
		float thresh = mix(0.62, 0.10, sensNorm);
		float ink = smoothstep(thresh, thresh + 0.16, edge) * clamp(uP0.y, 0.0, 2.0) * smoothstep(0.05, 0.4, orig.a);
		res = vec4(mix(cel, uColor0, clamp(ink, 0.0, 1.0)), orig.a);
	} else if (uMode == 1) {
		// Thin-Film Iridescence: uP0.x=strength, uP0.y=thickness, uP0.z=phase, uP0.w=fresnelPower
		vec3 N = sampleNormalOrSobel(vFboUv, invRes);
		float ndv = clamp(abs(N.z), 0.0, 1.0);
		float fresnel = pow(1.0 - ndv, max(0.5, uP0.w));
		vec3 film = thinFilmPalette(ndv * uP0.y + uP0.z);
		vec3 tinted = mix(orig.rgb, orig.rgb * (0.55 + 1.15 * film) + film * 0.28 * fresnel, clamp(uP0.x * (0.35 + 0.85 * fresnel), 0.0, 1.0));
		res = vec4(clamp(tinted, 0.0, 1.0), orig.a);
	} else if (uMode == 2) {
		// Depth Atmospheric Haze: uP0.x=density, uP0.y=start, uP0.z=falloff, uColor0=hazeColor
		float depth = sampleDepthOrGrad(vFboUv);
		float dist = 1.0 - depth;
		float fog = pow(smoothstep(uP0.y, 1.0, dist), max(0.25, uP0.z)) * clamp(uP0.x, 0.0, 1.0);
		res = vec4(mix(orig.rgb, uColor0, clamp(fog, 0.0, 0.94)), orig.a);
	} else if (uMode == 3) {
		// Depth-Aware Bokeh: uP0.x=focusDepth, uP0.y=apertureGain(3.2/fStop), uP0.z=maxBlurPx, uP0.w=highlightPop, uP1.x=bokehShape(0..3), uP1.y=focusRange
		float d = sampleDepthOrGrad(vFboUv);
		float distFocus = max(0.0, abs(d - uP0.x) - uP1.y);
		float coc = clamp(distFocus * uP0.y, 0.0, 1.0);
		float rPx = coc * uP0.z;
		if (rPx > 0.4) {
			vec2 stepUv = invRes * rPx;
			vec2 halfPx = 0.5 * invRes;
			vec3 accRgb = orig.rgb * orig.a;
			float accA = orig.a;
			float wSum = 1.0;
			float bShape = uP1.x;
			float jitterAng = fltHash12(gl_FragCoord.xy) * 6.2831853;
			const int DB_TAPS = 64;
			for (int i = 0; i < DB_TAPS; i++) {
				float rNorm = sqrt((float(i) + 0.5) / float(DB_TAPS));
				float tapAng = float(i) * 2.39996323 + jitterAng;
				vec2 tap = vec2(cos(tapAng), sin(tapAng)) * rNorm;
				if (bShape > 0.5 && bShape < 1.5) {
					float a = atan(tap.y, tap.x);
					float poly = cos(3.14159265 / 6.0) / max(0.35, cos(mod(a + 3.14159265 / 6.0, 1.0471975) - 3.14159265 / 6.0));
					tap *= clamp(poly, 0.85, 1.15);
				} else if (bShape >= 1.5 && bShape < 2.5) {
					float a = atan(tap.y, tap.x);
					float poly = cos(3.14159265 / 8.0) / max(0.35, cos(mod(a + 3.14159265 / 8.0, 0.7853981) - 3.14159265 / 8.0));
					tap *= clamp(poly, 0.9, 1.1);
				} else if (bShape >= 2.5) {
					tap = vec2(tap.x * 0.55, tap.y * 1.45);
				}
				vec2 suv = clamp(vFboUv + tap * stepUv, halfPx, vec2(1.0) - halfPx);
				vec4 s = texture(uSrcTex, suv);
				float sd = sampleDepthOrGrad(suv);
				float sCoc = clamp(max(0.0, abs(sd - uP0.x) - uP1.y) * uP0.y, 0.0, 1.0);
				// Never bleed in-focus foreground cutouts or their rims into empty transparent pixels
				if (orig.a < 0.05 && sd > d + 0.08 && sCoc < 0.65) {
					continue;
				}
				float fgGate = orig.a < 0.05
					? smoothstep(0.35, 0.75, sCoc)
					: (sd > d + 0.04 ? smoothstep(0.15, 0.65, sCoc) : 1.0);
				float hi = pow(max(fltLuma(s.rgb), 0.01), 3.0) * uP0.w * 3.0;
				float w = fgGate * (0.3 + 0.7 * sCoc) * (1.0 + hi);
				accRgb += s.rgb * s.a * w;
				accA += s.a * w;
				wSum += w;
			}
			float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
			if (orig.a < 0.02 && outA < 0.08) outA = 0.0;
			res = vec4(accA > 1e-4 ? accRgb / max(accA, 1e-4) : orig.rgb, outA);
		}
	} else if (uMode == 4) {
		// 3D Fresnel Rim Glow: uP0.x=intensity, uP0.y=power, uP0.z=angleRad, uP0.w=wrap, uColor0=rimColor
		vec3 N = sampleNormalOrSobel(vFboUv, invRes);
		float ndv = clamp(abs(N.z), 0.0, 1.0);
		float fresnel = pow(1.0 - ndv, max(0.8, uP0.y));
		vec2 keyDir = vec2(cos(uP0.z), sin(uP0.z));
		float dirBias = mix(1.0, smoothstep(-0.35, 0.85, dot(N.xy, keyDir)), uP0.w);
		float glow = fresnel * dirBias * uP0.x * smoothstep(0.05, 0.45, orig.a);
		vec3 outRgb = orig.rgb + uColor0 * glow;
		outRgb = outRgb / (1.0 + max(outRgb - 1.0, vec3(0.0)) * 0.7);
		res = vec4(clamp(outRgb, 0.0, 1.0), orig.a);
	}

	fragColor = fltFinalize(orig, res, uOpacity, uBlendMode);
}
`
