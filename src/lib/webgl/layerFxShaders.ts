// Modular WebGL2 Layer Styles Studio Shaders (GLSL ES 3.00)
// ----------------------------------------------------------
// Description: Powers all 10 Photoshop core Layer Styles (Drop Shadow, Inner Shadow,
// Outer Glow, Inner Glow, Bevel & Emboss, Satin, Color/Gradient/Pattern Overlay, Stroke)
// with Jump-Flood SDF anti-aliasing, 1D Contour LUT shaping, Fill Opacity, and 35 blend modes.

import { BLEND_ENGINE_GLSL } from './shaders'

const SDF_DECODE_GLSL = `
float fxHash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float fxReadSdf(sampler2D sdfTex, vec2 uv, int isFloat) {
	vec2 cu = clamp(uv, vec2(0.0), vec2(1.0));
	vec4 s = texture(sdfTex, cu);
	if (isFloat == 1) return s.r;
	float norm = (s.r * 255.0 * 256.0 + s.g * 255.0) / 65535.0;
	return norm * 512.0 - 256.0;
}

float fxSampleContour(sampler2D lutTex, float t) {
	return texture(lutTex, vec2(clamp(t, 0.0, 1.0), 0.5)).r;
}

float fxBiRamp(float v, vec4 r) {
	float lo = r.y <= r.x ? step(r.x, v) : clamp((v - r.x) / max(1e-4, r.y - r.x), 0.0, 1.0);
	float hi = r.w <= r.z ? step(v, r.w) : clamp((r.w - v) / max(1e-4, r.w - r.z), 0.0, 1.0);
	return lo * hi;
}

// Smooth multi-ring SDF gradient eliminates staircase ridges on diagonal cutouts
vec2 fxSmoothSdfGrad(sampler2D sdfTex, vec2 uv, vec2 texelSize, int isFloat, float radiusPx) {
	vec2 g = vec2(0.0);
	vec2 r1 = texelSize * radiusPx;
	vec2 r2 = texelSize * (radiusPx * 0.55);
	float e = fxReadSdf(sdfTex, uv + vec2(r1.x, 0.0), isFloat);
	float w = fxReadSdf(sdfTex, uv - vec2(r1.x, 0.0), isFloat);
	float n = fxReadSdf(sdfTex, uv + vec2(0.0, r1.y), isFloat);
	float s = fxReadSdf(sdfTex, uv - vec2(0.0, r1.y), isFloat);
	g += vec2(e - w, n - s) * 0.5;
	float ne = fxReadSdf(sdfTex, uv + vec2(r2.x, r2.y), isFloat);
	float nw = fxReadSdf(sdfTex, uv + vec2(-r2.x, r2.y), isFloat);
	float se = fxReadSdf(sdfTex, uv + vec2(r2.x, -r2.y), isFloat);
	float sw = fxReadSdf(sdfTex, uv + vec2(-r2.x, -r2.y), isFloat);
	g += vec2((ne + se) - (nw + sw), (ne + nw) - (se + sw)) * 0.35;
	return g;
}

vec4 fxCompositeOver(vec4 bg, vec3 srcRgb, float srcA, int blendMode) {
	float a = clamp(srcA, 0.0, 1.0);
	if (a <= 0.0005) return bg;
	if (blendMode == 32) {
		return vec4(bg.rgb, bg.a * (1.0 - a));
	}
	if (blendMode == 33) {
		float finalA = bg.a + a * (1.0 - bg.a);
		vec3 finalRgb = finalA > 1e-5 ? (bg.rgb * bg.a + srcRgb * a * (1.0 - bg.a)) / finalA : vec3(0.0);
		return vec4(clamp(finalRgb, 0.0, 1.0), clamp(finalA, 0.0, 1.0));
	}
	vec3 blended = blendMode == 0 ? srcRgb : applyBlend(bg.rgb, srcRgb, blendMode);
	vec3 srcComp = mix(srcRgb, blended, bg.a);
	float finalA = a + bg.a * (1.0 - a);
	vec3 finalRgb = finalA > 1e-5 ? (srcComp * a + bg.rgb * bg.a * (1.0 - a)) / finalA : vec3(0.0);
	return vec4(clamp(finalRgb, 0.0, 1.0), clamp(finalA, 0.0, 1.0));
}

float fxEvalGradientT(vec2 artUv, vec4 layerBoxUv, int alignWithLayer, int gradKind, float angleRad, float scale, vec2 offset, int reverseGrad) {
	vec2 baseUv = alignWithLayer == 1
		? (artUv - layerBoxUv.xy) / max(layerBoxUv.zw, vec2(1e-4))
		: artUv;
	vec2 p = (baseUv - vec2(0.5) - offset) / max(scale, 0.05);
	float ca = cos(angleRad);
	float sa = sin(angleRad);
	vec2 rp = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
	float t = 0.0;
	if (gradKind == 0) {
		t = rp.x + 0.5;
	} else if (gradKind == 1) {
		t = length(p) * 2.0;
	} else if (gradKind == 2) {
		t = fract((atan(rp.y, rp.x) / 6.2831853) + 1.0);
	} else {
		t = (abs(rp.x) + abs(rp.y)) * 2.0;
	}
	t = clamp(t, 0.0, 1.0);
	return reverseGrad == 1 ? 1.0 - t : t;
}
`

// -----------------------------------------------------------------------------
// 1. SHADOW & GLOW SHADER
// Modes: 0=DropShadow, 1=InnerShadow, 2=OuterGlow, 3=InnerGlow
// -----------------------------------------------------------------------------
export const FX_SHADOW_GLOW_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uMaskAlphaTex; // Blurred alpha (for softer technique/shadows)
uniform sampler2D uSdfTex;
uniform sampler2D uContourTex;
uniform sampler2D uGradTex;

uniform int uMode; // 0=drop-shadow, 1=inner-shadow, 2=outer-glow, 3=inner-glow
uniform int uSdfIsFloat;
uniform int uHasSdf;
uniform vec2 uOffsetUv;
uniform vec3 uColor;
uniform int uFillType; // 0=color, 1=gradient
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform int uBlendMode;
uniform float uSpread; // choke/spread 0..1
uniform float uSizePx;
uniform float uNoise;
uniform float uRange;
uniform int uTechnique; // 0=softer, 1=precise
uniform int uSource; // 0=edge, 1=center (inner-glow)
uniform int uKnocksOut; // 1=subtract original fill alpha (drop-shadow)
uniform int uHasContour;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

float sampleTexAlpha(sampler2D t, vec2 uv) {
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
	return texture(t, uv).a;
}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);
	vec4 orig = texture(uLayerTex, vFboUv);
	float rawMask = 0.0;
	float gradT = 0.0;

	if (uMode == 0) {
		// Drop Shadow (behind layer)
		if (uTechnique == 1 && uHasSdf == 1) {
			vec2 suv = vFboUv + uOffsetUv;
			if (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0) {
				float sdOff = fxReadSdf(uSdfTex, suv, uSdfIsFloat);
				float maxD = max(1.5, uSizePx);
				float sp = clamp(uSpread, 0.0, 0.92);
				float innerEdge = -maxD * 0.25 + sp * maxD * 0.5;
				rawMask = 1.0 - smoothstep(innerEdge, maxD, sdOff);
				rawMask = rawMask * rawMask * (3.0 - 2.0 * rawMask);
				if (uKnocksOut == 1) {
					float sdHere = fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat);
					rawMask *= (1.0 - smoothstep(0.6, -0.5, sdHere));
				}
			}
			gradT = 1.0 - rawMask;
		} else {
			float blurA = sampleTexAlpha(uMaskAlphaTex, vFboUv + uOffsetUv);
			float sp = clamp(uSpread, 0.0, 0.96);
			rawMask = sp > 0.001 ? clamp(blurA / max(1.0 - sp, 0.05), 0.0, 1.0) : blurA;
			if (uKnocksOut == 1) {
				rawMask *= (1.0 - clamp(orig.a, 0.0, 1.0));
			}
			gradT = 1.0 - rawMask;
		}
	} else if (uMode == 1) {
		// Inner Shadow (clipped to layer interior)
		if (orig.a <= 0.001) {
			fragColor = bg;
			return;
		}
		float invA = 1.0 - sampleTexAlpha(uMaskAlphaTex, vFboUv + uOffsetUv);
		float ch = clamp(uSpread, 0.0, 0.96);
		rawMask = ch > 0.001 ? clamp(invA / max(1.0 - ch, 0.05), 0.0, 1.0) : invA;
		rawMask *= orig.a;
		gradT = rawMask;
	} else if (uMode == 2) {
		// Outer Glow (outside layer silhouette)
		if (uTechnique == 1 && uHasSdf == 1) {
			float sd = fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat);
			if (sd <= 0.0) {
				rawMask = 0.0;
			} else {
				float maxD = max(1.0, uSizePx);
				float t = clamp(sd / maxD, 0.0, 1.0);
				float solidStop = clamp(uSpread * 0.85, 0.0, 0.92);
				float ramp = 1.0 - smoothstep(solidStop, 1.0, t / max(0.15, uRange * 2.0));
				rawMask = clamp(ramp, 0.0, 1.0);
				gradT = t;
			}
		} else {
			float blurA = sampleTexAlpha(uMaskAlphaTex, vFboUv);
			float sp = clamp(uSpread, 0.0, 0.96);
			rawMask = sp > 0.001 ? clamp(blurA / max(1.0 - sp, 0.05), 0.0, 1.0) : blurA;
			rawMask *= (1.0 - clamp(orig.a, 0.0, 1.0));
			gradT = 1.0 - rawMask;
		}
	} else {
		// Inner Glow (inside layer silhouette: edge or center)
		if (orig.a <= 0.001) {
			fragColor = bg;
			return;
		}
		if (uHasSdf == 1 && (uTechnique == 1 || uSource == 1)) {
			float sd = fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat);
			float innerD = max(0.0, -sd);
			float maxD = max(1.0, uSizePx);
			float t = clamp(innerD / maxD, 0.0, 1.0);
			float ch = clamp(uSpread * 0.85, 0.0, 0.92);
			float span = max(0.15, uRange * 2.0);
			if (uSource == 1) {
				// Center glow peaks deep inside the shape and fades toward the edge
				rawMask = smoothstep(0.0, span, t + ch * 0.5);
				gradT = 1.0 - rawMask;
			} else {
				// Edge glow peaks on the inner rim and fades inward
				rawMask = 1.0 - smoothstep(ch, 1.0, t / span);
				gradT = t;
			}
		} else {
			float invA = 1.0 - sampleTexAlpha(uMaskAlphaTex, vFboUv);
			float ch = clamp(uSpread, 0.0, 0.96);
			rawMask = ch > 0.001 ? clamp(invA / max(1.0 - ch, 0.05), 0.0, 1.0) : invA;
			if (uSource == 1) rawMask = 1.0 - rawMask;
			gradT = 1.0 - rawMask;
		}
		rawMask *= orig.a;
	}

	if (uHasContour == 1 && rawMask > 0.001) {
		rawMask = fxSampleContour(uContourTex, rawMask);
	}
	if (uNoise > 0.005 && rawMask > 0.001) {
		float n = (fxHash12(gl_FragCoord.xy) - 0.5) * uNoise * 0.85;
		rawMask = clamp(rawMask + n * rawMask, 0.0, 1.0);
	}

	float finalCov = clamp(rawMask * uFxOpacity * uLayerOpacity, 0.0, 1.0);
	vec3 col = uFillType == 1
		? texture(uGradTex, vec2(clamp(gradT, 0.0, 1.0), 0.5)).rgb
		: uColor;

	fragColor = fxCompositeOver(bg, col, finalCov, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 2. BEVEL & EMBOSS SHADER (SDF heightfield + optional 3D normal mix)
// Styles: 0=inner-bevel, 1=outer-bevel, 2=emboss, 3=pillow-emboss, 4=stroke-emboss
// Techniques: 0=smooth, 1=chisel-hard, 2=chisel-soft
// -----------------------------------------------------------------------------
export const FX_BEVEL_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uSdfTex;
uniform sampler2D uGlossTex;
uniform sampler2D uNormalTex;
uniform sampler2D uContourTex;

uniform int uSdfIsFloat;
uniform int uHasNormal;
uniform float uNormalMapMix;
uniform vec2 uTexelSize;
uniform vec4 uLayerBoxUv; // top-down (x/W, y/H, w/W, h/H)
uniform int uPass; // 0 = outer/behind component, 1 = interior/surface component
uniform int uStyle; // 0=inner, 1=outer, 2=emboss, 3=pillow, 4=stroke-emboss
uniform int uTechnique; // 0=smooth, 1=chisel-hard, 2=chisel-soft
uniform float uDirection; // 1.0=up, -1.0=down
uniform float uDepth;
uniform float uSizePx;
uniform float uSoftenPx;
uniform float uAngleRad;
uniform float uAltitudeRad;
uniform int uHighlightMode;
uniform vec3 uHighlightColor;
uniform float uHighlightOpacity;
uniform int uShadowMode;
uniform vec3 uShadowColor;
uniform float uShadowOpacity;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform int uContourEnabled;
uniform float uContourRange;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

float evalBevelHeight(vec2 uv) {
	float sd = fxReadSdf(uSdfTex, uv, uSdfIsFloat);
	float sz = max(1.0, uSizePx);
	float h = 0.0;
	if (uStyle == 0 || uStyle == 4) {
		h = clamp(-sd / sz, 0.0, 1.0);
	} else if (uStyle == 1) {
		h = clamp(1.0 - max(0.0, sd) / sz, 0.0, 1.0);
	} else if (uStyle == 2) {
		h = clamp(0.5 - sd / (sz * 2.0), 0.0, 1.0);
	} else {
		// Pillow Emboss: ridge drops inside & outside the silhouette edge
		h = clamp(1.0 - abs(sd) / sz, 0.0, 1.0);
	}
	if (uTechnique == 0) {
		// Smooth rounded profile
		h = sin(h * 1.5707963);
	} else if (uTechnique == 2) {
		// Chisel soft
		h = h * h * (3.0 - 2.0 * h);
	}
	// Optional contour profile shaping
	if (uContourEnabled == 1) {
		float ct = fxSampleContour(uContourTex, h);
		h = mix(h, ct, clamp(uContourRange, 0.0, 1.0));
	}
	return h;
}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);
	float origA = texture(uLayerTex, vFboUv).a;
	float sd = fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat);
	float sz = max(1.0, uSizePx);

	float mask = 0.0;
	if (uPass == 0) {
		// Behind/outer pass
		if (uStyle == 1) mask = (1.0 - origA) * clamp(1.0 - max(0.0, sd) / sz, 0.0, 1.0);
		else if (uStyle == 2 || uStyle == 3) mask = (1.0 - origA) * clamp(1.0 - max(0.0, sd) / sz, 0.0, 1.0);
	} else {
		// Interior/surface pass
		if (uStyle == 0 || uStyle == 4 || uStyle == 2 || uStyle == 3) mask = origA;
	}

	if (mask <= 0.001) {
		fragColor = bg;
		return;
	}

	float stepPx = max(1.0, 1.0 + uSoftenPx * 0.45);
	vec2 dx = vec2(uTexelSize.x * stepPx, 0.0);
	vec2 dy = vec2(0.0, uTexelSize.y * stepPx);
	float hL = evalBevelHeight(vFboUv - dx);
	float hR = evalBevelHeight(vFboUv + dx);
	float hD = evalBevelHeight(vFboUv - dy);
	float hU = evalBevelHeight(vFboUv + dy);

	float slopeScale = (uTechnique == 1 ? 3.8 : 2.5) * uDepth * uDirection;
	vec3 N = normalize(vec3((hL - hR) * slopeScale, (hD - hU) * slopeScale, 1.0));

	if (uHasNormal == 1 && uNormalMapMix > 0.01) {
		vec2 topUv = vec2(vFboUv.x, 1.0 - vFboUv.y);
		vec2 layerUv = (topUv - uLayerBoxUv.xy) / max(uLayerBoxUv.zw, vec2(1e-4));
		if (layerUv.x >= 0.0 && layerUv.x <= 1.0 && layerUv.y >= 0.0 && layerUv.y <= 1.0) {
			vec4 nSample = texture(uNormalTex, layerUv);
			if (nSample.a > 0.2) {
				vec3 mapN = normalize(vec3(nSample.r * 2.0 - 1.0, -(nSample.g * 2.0 - 1.0), max(0.05, nSample.b * 2.0 - 1.0)));
				N = normalize(mix(N, mapN, clamp(uNormalMapMix, 0.0, 1.0)));
			}
		}
	}

	// Photoshop Global Light convention: 120 deg = upper-left
	vec3 L = normalize(vec3(
		cos(uAngleRad) * cos(uAltitudeRad),
		sin(uAngleRad) * cos(uAltitudeRad),
		sin(uAltitudeRad)
	));

	float ndl = dot(N, L);
	float flatRef = sin(uAltitudeRad);
	float diff = ndl - flatRef;
	float hiRaw = clamp(diff / max(0.08, 1.0 - flatRef), 0.0, 1.0);
	float shRaw = clamp(-diff / max(0.08, flatRef), 0.0, 1.0);

	float hiVal = fxSampleContour(uGlossTex, hiRaw);
	float shVal = fxSampleContour(uGlossTex, shRaw);

	vec4 res = bg;
	if (hiVal > 0.002 && uHighlightOpacity > 0.001) {
		res = fxCompositeOver(res, uHighlightColor, hiVal * uHighlightOpacity * mask * uFxOpacity * uLayerOpacity, uHighlightMode);
	}
	if (shVal > 0.002 && uShadowOpacity > 0.001) {
		res = fxCompositeOver(res, uShadowColor, shVal * uShadowOpacity * mask * uFxOpacity * uLayerOpacity, uShadowMode);
	}
	fragColor = res;
}
`

// -----------------------------------------------------------------------------
// 3. OVERLAYS, SATIN & EXACT SDF STROKE SHADER
// Modes: 0=ColorOverlay, 1=GradientOverlay, 2=PatternOverlay, 3=Satin, 4=Stroke
// -----------------------------------------------------------------------------
export const FX_OVERLAY_STROKE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uSdfTex;
uniform sampler2D uGradTex;
uniform sampler2D uPatternTex;
uniform sampler2D uContourTex;

uniform int uMode;
uniform int uSdfIsFloat;
uniform vec2 uResolution;
uniform vec4 uLayerBoxUv; // (x/W, y/H, w/W, h/H) in FBO UV coords (bottom-left)
uniform int uAlignWithLayer;
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;

// Color / Gradient / Pattern uniforms
uniform vec3 uColor;
uniform int uGradKind; // 0=linear, 1=radial, 2=conic, 3=diamond
uniform float uAngleRad;
uniform float uScale;
uniform vec2 uOffset;
uniform int uReverse;
uniform int uDither;
uniform vec2 uPatternSizePx;

// Satin uniforms
uniform float uDistancePx;
uniform float uSizePx;
uniform int uInvert;
uniform int uHasContour;

// Stroke uniforms
uniform int uStrokePos; // 0=outside, 1=center, 2=inside
uniform int uFillType; // 0=color, 1=gradient, 2=pattern

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);
	float origA = texture(uLayerTex, vFboUv).a;
	vec2 topUv = vec2(vFboUv.x, 1.0 - vFboUv.y);

	vec3 paintRgb = uColor;
	if (uFillType == 1 || uMode == 1) {
		float t = fxEvalGradientT(topUv, uLayerBoxUv, uAlignWithLayer, uGradKind, uAngleRad, uScale, uOffset, uReverse);
		if (uDither == 1) {
			t = clamp(t + (fxHash12(gl_FragCoord.xy) - 0.5) * 0.008, 0.0, 1.0);
		}
		paintRgb = texture(uGradTex, vec2(t, 0.5)).rgb;
	} else if (uFillType == 2 || uMode == 2) {
		vec2 originPx = uAlignWithLayer == 1 ? uLayerBoxUv.xy * uResolution : vec2(0.0);
		vec2 localPx = (topUv * uResolution - originPx) / max(uScale, 0.05) - uOffset * uResolution;
		float ca = cos(uAngleRad);
		float sa = sin(uAngleRad);
		vec2 rotPx = vec2(localPx.x * ca - localPx.y * sa, localPx.x * sa + localPx.y * ca);
		vec2 tileUv = rotPx / max(uPatternSizePx, vec2(4.0));
		paintRgb = texture(uPatternTex, tileUv).rgb;
	}

	if (uMode == 0 || uMode == 1 || uMode == 2) {
		float cov = origA * uFxOpacity * uLayerOpacity;
		fragColor = fxCompositeOver(bg, paintRgb, cov, uBlendMode);
		return;
	}

	if (uMode == 3) {
		// Satin: difference between two opposing SDF offsets shaped by contour LUT
		if (origA <= 0.001) {
			fragColor = bg;
			return;
		}
		vec2 offUv = vec2(cos(uAngleRad), sin(uAngleRad)) * uDistancePx / max(uResolution, vec2(1.0));
		float sz = max(1.0, uSizePx);
		float sdA = fxReadSdf(uSdfTex, vFboUv + offUv, uSdfIsFloat);
		float sdB = fxReadSdf(uSdfTex, vFboUv - offUv, uSdfIsFloat);
		float aA = clamp(0.5 - sdA / sz, 0.0, 1.0);
		float aB = clamp(0.5 - sdB / sz, 0.0, 1.0);
		float sat = abs(aA - aB);
		if (uHasContour == 1) sat = fxSampleContour(uContourTex, sat);
		if (uInvert == 1) sat = 1.0 - sat;
		fragColor = fxCompositeOver(bg, uColor, sat * origA * uFxOpacity * uLayerOpacity, uBlendMode);
		return;
	}

	// Mode 4: Crisp Anti-Aliased SDF Stroke (zero ringing up to 128px!)
	float sd = fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat);
	float sw = max(0.5, uSizePx);
	float cov = 0.0;
	if (uStrokePos == 0) {
		// Outside: 0 < sd <= sw
		float outer = 1.0 - smoothstep(sw - 0.85, sw + 0.35, sd);
		float inner = smoothstep(-0.6, 0.45, sd);
		cov = outer * inner;
	} else if (uStrokePos == 2) {
		// Inside: -sw <= sd < 0
		float innerBound = smoothstep(-sw - 0.35, -sw + 0.85, sd);
		float outerBound = 1.0 - smoothstep(-0.45, 0.6, sd);
		cov = innerBound * outerBound * origA;
	} else {
		// Center: |sd| <= sw * 0.5
		float halfW = sw * 0.5;
		cov = 1.0 - smoothstep(halfW - 0.85, halfW + 0.35, abs(sd));
	}

	fragColor = fxCompositeOver(bg, paintRgb, cov * uFxOpacity * uLayerOpacity, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 4. FILL OPACITY & BLEND IF COMPOSITE PASS
// Composites isolated layer fill (scaled by fillOpacity + Photoshop Blend If)
// with true blendMode & master opacity.
// -----------------------------------------------------------------------------
export const FX_FILL_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uSrcTex;
uniform float uFillOpacity;
uniform float uOpacity;
uniform int uBlendMode;
uniform int uHasBlendIf;
uniform vec4 uBiSrcGray;
uniform vec4 uBiDstGray;
uniform vec4 uBiSrcRed;
uniform vec4 uBiDstRed;
uniform vec4 uBiSrcGreen;
uniform vec4 uBiDstGreen;
uniform vec4 uBiSrcBlue;
uniform vec4 uBiDstBlue;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);
	vec4 src = texture(uSrcTex, vFboUv);
	float biWeight = 1.0;
	if (uHasBlendIf == 1) {
		float srcG = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
		float dstG = dot(bg.rgb, vec3(0.2126, 0.7152, 0.0722));
		biWeight *= fxBiRamp(srcG, uBiSrcGray) * fxBiRamp(dstG, uBiDstGray);
		biWeight *= fxBiRamp(src.r, uBiSrcRed) * fxBiRamp(bg.r, uBiDstRed);
		biWeight *= fxBiRamp(src.g, uBiSrcGreen) * fxBiRamp(bg.g, uBiDstGreen);
		biWeight *= fxBiRamp(src.b, uBiSrcBlue) * fxBiRamp(bg.b, uBiDstBlue);
	}
	float alpha = src.a * clamp(uFillOpacity, 0.0, 1.0) * clamp(uOpacity, 0.0, 1.0) * clamp(biWeight, 0.0, 1.0);
	fragColor = fxCompositeOver(bg, src.rgb, alpha, uBlendMode);
}
`

// -----------------------------------------------------------------------------
// 5. SPLIT MODERN & 3D PERCEPTION FX SHADERS (LAZY PER-MODE COMPILE)
// -----------------------------------------------------------------------------
const FOIL_RAMP_GLSL = `
vec3 fxFoilRamp(int palette, float t) {
	float s = clamp(t, 0.0, 1.0);
	if (palette == 1) {
		// Brushed Gold
		return mix(vec3(0.45, 0.29, 0.09), vec3(1.0, 0.90, 0.56), smoothstep(0.0, 0.65, s))
			+ vec3(0.18, 0.14, 0.04) * sin(s * 6.28318);
	}
	if (palette == 2) {
		// Brushed Silver
		return mix(vec3(0.32, 0.34, 0.36), vec3(0.96, 0.97, 0.98), s)
			+ vec3(0.08, 0.10, 0.11) * cos(s * 6.28318);
	}
	if (palette == 3) {
		// Verdigris Brass (zero purple!)
		vec3 a = vec3(0.18, 0.38, 0.36);
		vec3 b = vec3(0.55, 0.80, 0.72);
		vec3 c = vec3(0.84, 0.58, 0.26);
		return s < 0.5 ? mix(a, b, s * 2.0) : mix(b, c, (s - 0.5) * 2.0);
	}
	// Default: Burnished Copper & Warm Amber
	vec3 a = vec3(0.36, 0.16, 0.07);
	vec3 b = vec3(0.77, 0.41, 0.12);
	vec3 c = vec3(0.98, 0.84, 0.64);
	return s < 0.5 ? mix(a, b, s * 2.0) : mix(b, c, (s - 0.5) * 2.0);
}
`

export const FX_LIQUID_GLASS_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uBlurBackdrop;
uniform sampler2D uSdfTex;

uniform int uSdfIsFloat;
uniform int uHasSdf;
uniform vec2 uTexelSize;
uniform int uBlendMode;
uniform int uLayerBlendMode;
uniform int uHasBlendIf;
uniform vec4 uBiSrcGray;
uniform vec4 uBiDstGray;
uniform vec4 uBiSrcRed;
uniform vec4 uBiDstRed;
uniform vec4 uBiSrcGreen;
uniform vec4 uBiDstGreen;
uniform vec4 uBiSrcBlue;
uniform vec4 uBiDstBlue;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform float uAngleRad;
uniform vec3 uColorA;
uniform float uParam0;
uniform float uParam1;
uniform float uParam2;
uniform float uParam3;
uniform float uParam4;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	// Liquid Glass / Frosted Meniscus Refraction
	// uParam0=bevelWidthPx, uParam1=refractionPx, uParam2=dispersion, uParam3=tintOpacity, uParam4=specular
	vec4 bg = texture(uBackdrop, vFboUv);
	float sd = uHasSdf == 1 ? fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat) : -10.0;
	float mask = smoothstep(0.6, -0.5, sd);
	if (mask <= 0.001) {
		fragColor = bg;
		return;
	}
	vec2 lightDir = normalize(vec2(cos(uAngleRad), sin(uAngleRad)));
	vec2 g = vec2(0.0);
	if (uHasSdf == 1) {
		g = fxSmoothSdfGrad(uSdfTex, vFboUv, uTexelSize, uSdfIsFloat, clamp(uParam0 * 0.22, 2.5, 8.0));
	}
	float gLen = length(g);
	vec2 n2 = gLen > 1e-4 ? g / gLen : vec2(0.0);
	float meniscus = 1.0 - smoothstep(0.0, max(2.0, uParam0), max(0.0, -sd));
	vec2 refrOff = -n2 * (meniscus * meniscus) * uParam1 * uTexelSize;
	float disp = uParam2 * 0.45 * meniscus;
	vec2 uvR = clamp(vFboUv + refrOff * (1.0 + disp), vec2(0.001), vec2(0.999));
	vec2 uvG = clamp(vFboUv + refrOff, vec2(0.001), vec2(0.999));
	vec2 uvB = clamp(vFboUv + refrOff * (1.0 - disp), vec2(0.001), vec2(0.999));
	vec3 frost = vec3(
		texture(uBlurBackdrop, uvR).r,
		texture(uBlurBackdrop, uvG).g,
		texture(uBlurBackdrop, uvB).b
	);
	vec3 glassRgb = mix(frost, uColorA, clamp(uParam3 * 0.65, 0.0, 1.0));
	float rimSpec = pow(clamp(abs(dot(n2, lightDir)), 0.0, 1.0), 5.0) * pow(meniscus, 1.8);
	float edgeHighlight = smoothstep(-2.2, 0.0, sd) * (0.25 + 0.75 * clamp(dot(n2, lightDir), 0.0, 1.0));
	glassRgb = clamp(glassRgb + vec3(1.0, 0.98, 0.94) * (rimSpec * 0.35 + edgeHighlight * 0.40) * uParam4, 0.0, 1.0);
	float biWeight = 1.0;
	if (uHasBlendIf == 1) {
		float srcG = dot(glassRgb, vec3(0.2126, 0.7152, 0.0722));
		float dstG = dot(bg.rgb, vec3(0.2126, 0.7152, 0.0722));
		biWeight *= fxBiRamp(srcG, uBiSrcGray) * fxBiRamp(dstG, uBiDstGray);
		biWeight *= fxBiRamp(glassRgb.r, uBiSrcRed) * fxBiRamp(bg.r, uBiDstRed);
		biWeight *= fxBiRamp(glassRgb.g, uBiSrcGreen) * fxBiRamp(bg.g, uBiDstGreen);
		biWeight *= fxBiRamp(glassRgb.b, uBiSrcBlue) * fxBiRamp(bg.b, uBiDstBlue);
	}
	int effBlend = uLayerBlendMode != 0 ? uLayerBlendMode : uBlendMode;
	fragColor = fxCompositeOver(bg, glassRgb, mask * uFxOpacity * uLayerOpacity * clamp(biWeight, 0.0, 1.0), effBlend);
}
`

export const FX_LONG_SHADOW_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;

uniform int uSubMode;
uniform vec2 uTexelSize;
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform float uAngleRad;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uParam0;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	// Long Shadow / 3D Extrude (deterministic 128-step march with sub-step linear edge refinement)
	// uParam0=lengthPx, uSubMode: 0=solid, 1=fade, 2=extrude
	vec4 bg = texture(uBackdrop, vFboUv);
	vec2 lightDir = normalize(vec2(cos(uAngleRad), sin(uAngleRad)));
	float maxLen = max(2.0, uParam0);
	const int STEPS = 128;
	float hitT = -1.0;
	float hitAlpha = 0.0;
	float prevFi = 0.0;
	float prevA = 0.0;
	for (int i = 1; i <= STEPS; i++) {
		float fi = float(i) / float(STEPS);
		vec2 sUv = vFboUv + lightDir * (fi * maxLen) * uTexelSize;
		if (sUv.x < 0.0 || sUv.x > 1.0 || sUv.y < 0.0 || sUv.y > 1.0) break;
		float a = texture(uLayerTex, sUv).a;
		if (a > 0.25) {
			float frac = (0.25 - prevA) / max(1e-4, a - prevA);
			hitT = mix(prevFi, fi, clamp(frac, 0.0, 1.0));
			hitAlpha = smoothstep(0.22, 0.72, a);
			break;
		}
		prevFi = fi;
		prevA = a;
	}
	if (hitT < 0.0) {
		fragColor = bg;
		return;
	}
	// Solid/Extrude keep crisp full-opacity coverage; Fade smoothly tapers along hitT
	vec3 col = uColorA;
	float cov = 1.0;
	if (uSubMode == 0) {
		cov = max(hitAlpha, 0.96);
	} else if (uSubMode == 1) {
		cov = max(hitAlpha, 0.96) * (1.0 - hitT) * (1.0 - hitT * 0.35);
	} else if (uSubMode == 2) {
		cov = max(hitAlpha, 0.96);
		float sideShade = 0.55 + 0.45 * (1.0 - hitT);
		float litSide = smoothstep(0.15, 0.85, 1.0 - hitT);
		col = mix(uColorA, uColorB, litSide * 0.88) * sideShade;
	}
	fragColor = fxCompositeOver(bg, col, cov * uFxOpacity * uLayerOpacity, uBlendMode);
}
`

export const FX_NEON_TUBE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uSdfTex;

uniform int uSdfIsFloat;
uniform int uHasSdf;
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uParam0;
uniform float uParam1;
uniform float uParam2;
uniform float uParam3;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	// Neon Tube (Hot filament core + inverse-square multi-stop outer halo)
	// uParam0=coreWidthPx, uParam1=haloSizePx, uParam2=intensity, uParam3=tubeRim
	vec4 bg = texture(uBackdrop, vFboUv);
	float sd = uHasSdf == 1 ? fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat) : 100.0;
	float absD = abs(sd);
	float core = exp(-pow(absD / max(0.75, uParam0), 2.0));
	float haloNorm = absD / max(2.0, uParam1 * 0.32);
	float halo = (1.0 / (1.0 + haloNorm * haloNorm)) * smoothstep(uParam1 * 1.45, 0.0, absD);
	float rim = smoothstep(uParam0 * 0.4, 0.0, abs(sd + uParam0 * 1.35)) * uParam3;
	float lum = clamp((core * 1.15 + halo * 0.85 + rim * 0.45) * uParam2, 0.0, 1.0);
	vec3 col = mix(uColorB, uColorA, clamp(core + rim * 0.5, 0.0, 1.0));
	fragColor = fxCompositeOver(bg, col, lum * uFxOpacity * uLayerOpacity, uBlendMode);
}
`

export const FX_FOIL_SHIMMER_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uSdfTex;
uniform sampler2D uNormalTex;

uniform int uSubMode;
uniform int uSdfIsFloat;
uniform int uHasSdf;
uniform int uHasNormal;
uniform vec2 uTexelSize;
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform float uAngleRad;
uniform float uParam0;
uniform float uParam1;
uniform float uParam2;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}
${FOIL_RAMP_GLSL}

void main() {
	// Anisotropic Foil & Iridescent Rim Shimmer
	// uSubMode=palette (0=copper,1=gold,2=silver,3=verdigris), uParam0=anisotropy, uParam1=iridescence, uParam2=scale
	vec4 bg = texture(uBackdrop, vFboUv);
	float origA = texture(uLayerTex, vFboUv).a;
	if (origA <= 0.001) {
		fragColor = bg;
		return;
	}
	vec2 topUv = vec2(vFboUv.x, 1.0 - vFboUv.y);
	vec2 lightDir = normalize(vec2(cos(uAngleRad), sin(uAngleRad)));
	vec2 n2 = vec2(0.0, 1.0);
	if (uHasSdf == 1) {
		vec2 g = fxSmoothSdfGrad(uSdfTex, vFboUv, uTexelSize, uSdfIsFloat, 4.0);
		if (length(g) > 1e-4) n2 = normalize(g);
	}
	if (uHasNormal == 1) {
		vec3 nm = texture(uNormalTex, topUv).xyz * 2.0 - 1.0;
		n2 = normalize(mix(n2, vec2(nm.x, -nm.y), 0.65));
	}
	vec2 perp = vec2(-lightDir.y, lightDir.x);
	float band = dot((topUv - 0.5) * uParam2, lightDir) * 2.2 + 0.5;
	float grain = sin(dot(gl_FragCoord.xy, perp) * 0.45) * 0.08 * uParam0;
	float filmT = fract(band + dot(n2, lightDir) * (0.28 + uParam1 * 0.45) + grain);
	float wave = 0.5 + 0.5 * cos(filmT * 6.28318);
	vec3 foil = fxFoilRamp(uSubMode, clamp(wave * (0.65 + 0.35 * uParam1) + 0.15 * dot(n2, lightDir), 0.0, 1.0));
	fragColor = fxCompositeOver(bg, foil, origA * uFxOpacity * uLayerOpacity, uBlendMode);
}
`

export const FX_STICKER_DIECUT_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uSdfTex;

uniform int uSubMode;
uniform int uSdfIsFloat;
uniform int uHasSdf;
uniform vec2 uTexelSize;
uniform vec4 uLayerBoxUv; // top-down (x/W, y/H, w/W, h/H)
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform vec3 uColorA;
uniform float uParam0;
uniform float uParam1;
uniform float uParam2;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	// Sticker Die-Cut Contour & Asymmetric Curl Shadow
	// uParam0=borderWidthPx, uParam1=sheen, uParam2=curlAmount, uSubMode=corner (0:br,1:bl,2:tr,3:tl)
	vec4 bg = texture(uBackdrop, vFboUv);
	float sd = uHasSdf == 1 ? fxReadSdf(uSdfTex, vFboUv, uSdfIsFloat) : 100.0;
	float bw = max(2.0, uParam0);
	float stickerCov = smoothstep(bw + 0.6, bw - 0.85, sd);
	vec2 cornerDir = uSubMode == 1 ? vec2(-1.0, -1.0)
		: uSubMode == 2 ? vec2(1.0, 1.0)
		: uSubMode == 3 ? vec2(-1.0, 1.0)
		: vec2(1.0, -1.0);
	vec2 rel = (vFboUv - vec2(uLayerBoxUv.x + uLayerBoxUv.z * 0.5, 1.0 - (uLayerBoxUv.y + uLayerBoxUv.w * 0.5))) / max(vec2(0.05), uLayerBoxUv.zw);
	float curlMask = smoothstep(-0.25, 0.45, dot(rel, normalize(cornerDir)));
	float sdCurl = uHasSdf == 1 ? fxReadSdf(uSdfTex, vFboUv - cornerDir * (8.0 + 26.0 * uParam2 * curlMask) * uTexelSize, uSdfIsFloat) : 100.0;
	float curlShadow = smoothstep(bw + 24.0 * max(0.25, uParam2), bw - 2.0, sdCurl) * curlMask * (1.0 - stickerCov * 0.85) * uParam2 * 0.72;
	vec4 res = fxCompositeOver(bg, vec3(0.06, 0.04, 0.02), curlShadow * uFxOpacity * uLayerOpacity, 1);
	vec3 paper = uColorA;
	float sheenBand = smoothstep(0.42, 0.0, abs(dot(rel, normalize(vec2(0.7, 0.7))) - 0.12)) * uParam1 * 0.42;
	float cornerLift = curlMask * uParam2 * 0.14;
	paper = clamp(paper + vec3(sheenBand + cornerLift), 0.0, 1.0);
	fragColor = fxCompositeOver(res, paper, stickerCov * uFxOpacity * uLayerOpacity, uBlendMode);
}
`

export const FX_GROUND_SHADOW_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;

uniform vec2 uTexelSize;
uniform vec4 uLayerBoxUv; // top-down (x/W, y/H, w/W, h/H)
uniform int uBlendMode;
uniform float uFxOpacity;
uniform float uLayerOpacity;
uniform vec3 uColorA;
uniform float uParam0;
uniform float uParam1;
uniform float uParam2;
uniform float uParam3;

${BLEND_ENGINE_GLSL}
${SDF_DECODE_GLSL}

void main() {
	// Depth Ground Shadow (perspective-squashed contact + soft penumbra shadow)
	// uParam0=stretch, uParam1=skew, uParam2=softnessPx, uParam3=groundOffsetPx
	vec4 bg = texture(uBackdrop, vFboUv);
	vec2 topUv = vec2(vFboUv.x, 1.0 - vFboUv.y);
	float anchorTopY = uLayerBoxUv.y + uLayerBoxUv.w;
	float boxH = max(0.005, uLayerBoxUv.w);
	float stretch = max(0.08, uParam0);
	float dyTop = (topUv.y - (anchorTopY + uParam3 * uTexelSize.y)) / stretch;
	if (dyTop < -boxH * 0.2 || dyTop > boxH * 1.4) {
		fragColor = bg;
		return;
	}
	float srcTopY = anchorTopY - dyTop;
	float srcTopX = topUv.x - dyTop * uParam1;
	vec2 srcFboUv = vec2(srcTopX, 1.0 - srcTopY);
	if (srcFboUv.x < 0.0 || srcFboUv.x > 1.0 || srcFboUv.y < 0.0 || srcFboUv.y > 1.0) {
		fragColor = bg;
		return;
	}
	float distNorm = clamp(dyTop / boxH, 0.0, 1.0);
	float rad = uParam2 * (0.25 + distNorm * 1.25);
	float sumA = 0.0;
	for (int i = 0; i < 9; i++) {
		float ang = float(i) * 0.69813;
		float ring = i == 0 ? 0.0 : (mod(float(i), 2.0) == 0.0 ? 1.0 : 0.55);
		vec2 off = vec2(cos(ang), sin(ang)) * rad * ring * uTexelSize;
		sumA += texture(uLayerTex, clamp(srcFboUv + off, vec2(0.0), vec2(1.0))).a;
	}
	float shadowA = (sumA / 9.0) * (1.0 - distNorm * 0.72);
	fragColor = fxCompositeOver(bg, uColorA, shadowA * uFxOpacity * uLayerOpacity, uBlendMode);
}
`
