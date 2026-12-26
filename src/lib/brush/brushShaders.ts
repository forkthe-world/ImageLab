// WebGL2 GLSL ES 3.00 GPU Brush Engine Shaders
// ----------------------------------------------
// Description: Dedicated GPU shaders for zero-lag dab stamping (with Dual Brush,
// Texturized/Moving Grain, Invert-for-Transparency, Color Dynamics), Opacity vs.
// Flow stroke accumulation, Kubelka-Munk optical pigment mixing, Wet Edges,
// Wet Color Smudge / Mixer, 3D Impasto Height deposit/scrape, and RNM Normal Combine.

export const BRUSH_QUAD_VERT = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
	vec2(-1.0, -1.0),
	vec2( 1.0, -1.0),
	vec2(-1.0,  1.0),
	vec2( 1.0,  1.0)
);
out vec2 vUv;
void main() {
	vec2 p = POS[gl_VertexID];
	vUv = p * 0.5 + 0.5;
	gl_Position = vec4(p, 0.0, 1.0);
}
`

export const BRUSH_DAB_VERT = `#version 300 es
precision highp float;
uniform vec2 uCanvasSize;
uniform vec2 uCenter;
uniform float uSize;
uniform float uRoundness;
uniform float uAngle;
const vec2 POS[4] = vec2[4](
	vec2(-1.0, -1.0),
	vec2( 1.0, -1.0),
	vec2(-1.0,  1.0),
	vec2( 1.0,  1.0)
);
out vec2 vLocal;
out vec2 vCanvasUv;
void main() {
	vec2 p = POS[gl_VertexID];
	vLocal = p * 0.5 + 0.5;
	float r = uSize * 0.5;
	vec2 scaled = vec2(p.x * r, p.y * r * max(0.05, uRoundness));
	float c = cos(uAngle);
	float s = sin(uAngle);
	vec2 rot = vec2(scaled.x * c - scaled.y * s, scaled.x * s + scaled.y * c);
	vec2 px = uCenter + rot;
	vec2 uv = px / max(vec2(1.0), uCanvasSize);
	vCanvasUv = uv;
	// Top-left pixel origin -> WebGL NDC (matches ImageLabCompositor FBO layout)
	gl_Position = vec4(uv.x * 2.0 - 1.0, uv.y * 2.0 - 1.0, 0.0, 1.0);
}
`

/**
 * Stamps one brush dab into the Stroke Accumulator FBO (supports procedural hardness,
 * bitmap/RGBA tip, Dual Brush modulation, Texturized/Moving Grain + Invert-for-Transparency,
 * and per-dab HSB Color Dynamics).
 */
export const BRUSH_DAB_FRAG = `#version 300 es
precision highp float;

in vec2 vLocal;
in vec2 vCanvasUv;
out vec4 outColor;

uniform sampler2D uTipTex;
uniform sampler2D uDualTex;
uniform sampler2D uGrainTex;

uniform int uUseBitmapTip;
uniform int uColoredTip;
uniform float uHardness;
uniform vec3 uColor;
uniform float uFlow;
uniform int uFlipX;
uniform int uFlipY;

uniform int uDualEnabled;
uniform int uDualBlend; // 0 multiply, 1 subtract, 2 linear-burn, 3 darken, 4 color-burn
uniform float uDualAngle;
uniform float uDualScale;
uniform vec2 uDualOffset;

uniform int uGrainEnabled;
uniform int uGrainMode; // 0 texturized (canvas-locked), 1 moving (local)
uniform float uGrainScale;
uniform float uGrainDepth;
uniform float uGrainContrast;
uniform float uGrainBrightness;
uniform int uGrainBlend; // 0 multiply, 1 subtract, 2 linear-burn, 3 height
uniform int uGrainInvertAlpha;
uniform vec2 uCanvasSize;

float applyDualOp(float a, float b, int mode) {
	if (mode == 1) return max(0.0, a - (1.0 - b));
	if (mode == 2) return max(0.0, a + b - 1.0);
	if (mode == 3) return min(a, b);
	if (mode == 4) return 1.0 - min(1.0, (1.0 - a) / max(0.02, b));
	return a * b;
}

void main() {
	vec2 uv = vLocal;
	if (uFlipX == 1) uv.x = 1.0 - uv.x;
	if (uFlipY == 1) uv.y = 1.0 - uv.y;

	vec3 rgb = uColor;
	float alpha = 0.0;

	if (uUseBitmapTip == 1) {
		vec4 t = texture(uTipTex, uv);
		if (uColoredTip == 1) {
			rgb = t.rgb;
			alpha = t.a;
		} else {
			alpha = t.a;
		}
	} else {
		float d = length((uv - 0.5) * 2.0);
		if (d >= 1.0) discard;
		float inner = clamp(uHardness * 0.94, 0.0, 0.96);
		if (d <= inner) {
			alpha = 1.0;
		} else {
			float f = (d - inner) / max(1e-4, 1.0 - inner);
			alpha = 0.5 * (1.0 + cos(3.14159265 * f));
		}
	}

	if (alpha <= 0.002) discard;

	// Dual Brush tip modulation
	if (uDualEnabled == 1) {
		vec2 p = (vLocal - 0.5) / max(0.1, uDualScale);
		float c = cos(uDualAngle);
		float s = sin(uDualAngle);
		vec2 duv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5 + uDualOffset;
		float dMask = 0.0;
		if (duv.x >= 0.0 && duv.x <= 1.0 && duv.y >= 0.0 && duv.y <= 1.0) {
			dMask = texture(uDualTex, duv).a;
		}
		alpha = applyDualOp(alpha, dMask, uDualBlend);
		if (alpha <= 0.002) discard;
	}

	// Texturized (canvas-locked) vs Moving (rolling) Grain modulation
	if (uGrainEnabled == 1 && uGrainDepth > 0.001) {
		vec2 guv = uGrainMode == 0
			? (vCanvasUv * uCanvasSize) / (256.0 * max(0.15, uGrainScale))
			: (uv / max(0.15, uGrainScale)) + uDualOffset;
		float g = texture(uGrainTex, fract(guv)).r;
		g = clamp((g - 0.5) * (1.0 + uGrainContrast * 1.6) + 0.5 + uGrainBrightness * 0.5, 0.0, 1.0);
		if (uGrainInvertAlpha == 1) {
			// SAI/Krita breakup: depth=0 stays 100% solid; higher depth reveals paper valleys naturally
			float breakup = smoothstep(0.08, 0.86, g);
			alpha *= mix(1.0, breakup, clamp(uGrainDepth, 0.0, 1.0));
		} else if (uGrainBlend == 1) {
			alpha = max(0.0, alpha - (1.0 - g) * uGrainDepth);
		} else if (uGrainBlend == 2) {
			alpha = clamp(alpha + mix(1.0, g, uGrainDepth) - 1.0, 0.0, 1.0);
		} else if (uGrainBlend == 3) {
			float hVal = clamp((alpha - (1.0 - g) * uGrainDepth) * (1.0 + uGrainDepth * 0.5), 0.0, 1.0);
			alpha = hVal;
		} else {
			alpha *= mix(1.0, g, uGrainDepth);
		}
	}

	float outA = clamp(alpha * uFlow, 0.0, 1.0);
	if (outA <= 0.001) discard;
	// Premultiplied alpha output for exact flow accumulation with blendFunc(ONE, ONE_MINUS_SRC_ALPHA)
	outColor = vec4(rgb * outA, outA);
}
`

/**
 * Composites the Stroke Accumulator onto the Base Snapshot FBO enforcing:
 * - Stroke-level Opacity ceiling (never double-darkens overlapping dabs)
 * - Wet Edges (darkened capillary pigment rim around stroke boundary)
 * - Lightweight Kubelka-Munk optical pigment mixing (Blue + Yellow -> Green)
 * - Same-Brush Eraser (`destination-out`) & Alpha Lock (`source-atop`)
 * - Selection Mask clipping
 */
export const BRUSH_STROKE_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uBaseTex;
uniform sampler2D uStrokeTex;
uniform sampler2D uSelMaskTex;
uniform vec2 uCanvasSize;

uniform float uOpacity;
uniform float uWetEdges;
uniform int uSpectralMix;
uniform int uErase;
uniform int uAlphaLock;
uniform int uHasSelection;

vec3 kmSrgbToLin(vec3 c) {
	vec3 v = max(c, vec3(0.0));
	return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v));
}

vec3 kmLinToSrgb(vec3 c) {
	vec3 v = clamp(c, 0.0, 1.0);
	return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v));
}

vec4 kmRefl(vec3 lin) {
	return clamp(vec4(lin.r, lin.r * 0.42 + lin.g * 0.58, lin.g * 0.65 + lin.b * 0.35, lin.b), vec4(0.008), vec4(0.992));
}

vec3 kmRaw(vec3 b, vec3 s, float t) {
	vec4 rB = kmRefl(kmSrgbToLin(b));
	vec4 rS = kmRefl(kmSrgbToLin(s));
	vec4 kB = ((vec4(1.0) - rB) * (vec4(1.0) - rB)) / (2.0 * rB);
	vec4 kS = ((vec4(1.0) - rS) * (vec4(1.0) - rS)) / (2.0 * rS);
	vec4 kM = mix(kB, kS, clamp(t, 0.0, 1.0));
	vec4 rM = vec4(1.0) + kM - sqrt(kM * kM + 2.0 * kM);
	float outR = rM.x;
	float outG = clamp(rM.y * 0.55 + rM.z * 0.55 - outR * 0.05 - rM.w * 0.05, 0.0, 1.0);
	float outB = rM.w;
	return kmLinToSrgb(vec3(outR, outG, outB));
}

// Endpoint-calibrated Kubelka-Munk mix: preserves identical colors (km(c, c, t) == c)
// with zero hue/green drift on overlapping strokes while mixing Blue + Yellow -> Green.
vec3 kmPigmentMix(vec3 b, vec3 s, float t) {
	float wt = clamp(t, 0.0, 1.0);
	if (distance(b, s) < 0.008) return mix(b, s, wt);
	vec3 raw = kmRaw(b, s, wt);
	vec3 idCorr = mix(kmRaw(b, b, 0.5) - b, kmRaw(s, s, 0.5) - s, wt);
	return clamp(raw - idCorr, 0.0, 1.0);
}

void main() {
	vec4 baseP = texture(uBaseTex, vUv);
	vec4 stP = texture(uStrokeTex, vUv);
	if (stP.a <= 0.0005) {
		outColor = baseP;
		return;
	}

	float sel = 1.0;
	if (uHasSelection == 1) {
		sel = texture(uSelMaskTex, vUv).r;
		if (sel <= 0.001) {
			outColor = baseP;
			return;
		}
	}

	float sA = clamp(stP.a * uOpacity * sel, 0.0, 1.0);
	vec3 sRgb = stP.a > 0.0005 ? clamp(stP.rgb / stP.a, 0.0, 1.0) : vec3(0.0);

	// Watercolor Wet Edges: soft multi-radius capillary pooling bloom (never a harsh 2px sepia outline)
	if (uWetEdges > 0.01 && uErase == 0) {
		vec2 tx1 = vec2(4.0) / max(vec2(1.0), uCanvasSize);
		vec2 tx2 = vec2(9.0) / max(vec2(1.0), uCanvasSize);
		float avgNear = 0.25 * (
			texture(uStrokeTex, vUv + vec2(tx1.x, 0.0)).a +
			texture(uStrokeTex, vUv - vec2(tx1.x, 0.0)).a +
			texture(uStrokeTex, vUv + vec2(0.0, tx1.y)).a +
			texture(uStrokeTex, vUv - vec2(0.0, tx1.y)).a
		);
		float avgFar = 0.25 * (
			texture(uStrokeTex, vUv + vec2(tx2.x, tx2.y) * 0.7).a +
			texture(uStrokeTex, vUv + vec2(-tx2.x, tx2.y) * 0.7).a +
			texture(uStrokeTex, vUv + vec2(tx2.x, -tx2.y) * 0.7).a +
			texture(uStrokeTex, vUv + vec2(-tx2.x, -tx2.y) * 0.7).a
		);
		float edgeGrad = max(0.0, stP.a - (avgNear * 0.55 + avgFar * 0.45));
		float rim = smoothstep(0.02, 0.38, edgeGrad);
		// Subtle rich capillary pigment deposit (gentle darkening + slight chroma retention)
		sRgb = mix(sRgb, sRgb * sRgb * 0.92 + sRgb * 0.08, rim * uWetEdges * 0.45);
		sA = clamp(sA * (1.0 + rim * uWetEdges * 0.16), 0.0, 1.0);
	}

	if (uErase == 1) {
		float outA = baseP.a * (1.0 - sA);
		vec3 outRgb = baseP.a > 0.001 ? baseP.rgb * (outA / baseP.a) : vec3(0.0);
		outColor = vec4(outRgb, outA);
		return;
	}

	if (uAlphaLock == 1) {
		if (baseP.a <= 0.001) {
			outColor = baseP;
			return;
		}
		vec3 bRgb = clamp(baseP.rgb / baseP.a, 0.0, 1.0);
		vec3 mixed = uSpectralMix == 1 ? kmPigmentMix(bRgb, sRgb, sA) : mix(bRgb, sRgb, sA);
		outColor = vec4(mixed * baseP.a, baseP.a);
		return;
	}

	float outA = sA + baseP.a * (1.0 - sA);
	if (outA <= 0.0005) {
		outColor = vec4(0.0);
		return;
	}

	vec3 outRgb;
	if (uSpectralMix == 1 && baseP.a > 0.05) {
		vec3 bRgb = clamp(baseP.rgb / baseP.a, 0.0, 1.0);
		// Optical Kubelka-Munk mixing blended strictly proportional to overlap alpha
		float kmW = sA / max(1e-4, outA);
		outRgb = kmPigmentMix(bRgb, sRgb, kmW);
	} else {
		outRgb = (sRgb * sA + baseP.rgb * (1.0 - sA)) / outA;
	}

	outColor = vec4(clamp(outRgb, 0.0, 1.0) * outA, outA);
}
`

/**
 * 3D Impasto Height Deposit / Scrape Dab Shader.
 * Accumulates tactile thickness (with bristle groove modulation) into a single-channel
 * height FBO that drives live Reoriented Normal Mapping & cavity AO in ImageLabCompositor.
 */
export const BRUSH_IMPASTO_DAB_FRAG = `#version 300 es
precision highp float;

in vec2 vLocal;
in vec2 vCanvasUv;
out vec4 outColor;

uniform sampler2D uTipTex;
uniform int uUseBitmapTip;
uniform float uHardness;
uniform float uDepth;
uniform float uRidgeSharpness;
uniform int uScrape;

void main() {
	float a = 0.0;
	if (uUseBitmapTip == 1) {
		a = texture(uTipTex, vLocal).a;
	} else {
		float d = length((vLocal - 0.5) * 2.0);
		if (d >= 1.0) discard;
		float inner = clamp(uHardness * 0.85, 0.0, 0.92);
		a = d <= inner ? 1.0 : 0.5 * (1.0 + cos(3.14159265 * (d - inner) / max(1e-4, 1.0 - inner)));
	}
	if (a <= 0.005) discard;

	// Organic multi-frequency bristle ridge profile + raised edge shoulders (no flat 1.0 plateau or sine stripes)
	float g1 = sin(vLocal.x * 29.3 + 0.7 * sin(vLocal.y * 5.2));
	float g2 = sin(vLocal.x * 57.1 + 1.9);
	float g3 = sin(vLocal.x * 91.7 + 3.4);
	float bristle = 0.56 + 0.24 * g1 + 0.13 * g2 + 0.07 * g3;
	float edgeMask = smoothstep(0.06, 0.30, a) * (1.0 - 0.55 * smoothstep(0.36, 0.88, a));

	if (uScrape == 1) {
		// Palette-knife scrape carves downward along bristles
		float scrapeAmt = clamp(a * bristle * uDepth * 0.14, 0.0, 1.0);
		outColor = vec4(scrapeAmt, scrapeAmt, scrapeAmt, scrapeAmt);
	} else {
		// Separate target height (capped < 1.0 so grooves never clip flat) from coverage so
		// newer crossing strokes physically displace/cover older ridges beneath.
		float targetH = clamp(
			mix(a * 0.68, a * bristle * 0.76 + edgeMask * 0.26, uRidgeSharpness) * (0.42 + 0.44 * uDepth),
			0.0,
			0.92
		);
		float cov = clamp(a * (0.18 + uDepth * 0.28), 0.0, 0.55);
		outColor = vec4(targetH * cov, targetH * cov, targetH * cov, cov);
	}
}
`

/**
 * Derives crisp Scharr tangent-space normals + cavity AO from a layer's Impasto Heightmap
 * and optionally combines them via Reoriented Normal Mapping (RNM) with an AI/base normal map.
 * Keeps LAYER_FRAG strictly within the 16 sampler2D unit budget!
 */
export const IMPASTO_NORMAL_COMBINE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uHeightTex;
uniform sampler2D uBaseNormalTex;
uniform int uHasBaseNormal;
uniform vec2 uTexelSize;
uniform float uStrength;

vec3 rnmBlend(vec3 n1, vec3 n2) {
	vec3 t = n1 + vec3(0.0, 0.0, 1.0);
	vec3 u = n2 * vec3(-1.0, -1.0, 1.0);
	float d = dot(t, u);
	return normalize(t * d - u * t.z);
}

void main() {
	vec2 e = uTexelSize;
	float hC  = texture(uHeightTex, vUv).r;
	// Match IMPASTO_FLAT_SHEEN_FRAG: zero-height pixels never bake cavity AO shadows or outward normals
	// (prevents a dark shadow halo from appearing on pen-up and vanishing on click, including in mipmaps).
	if (hC <= 0.005) {
		if (uHasBaseNormal == 1) {
			vec4 baseSample = texture(uBaseNormalTex, vUv);
			if (baseSample.a > 0.05) {
				outColor = baseSample;
				return;
			}
		}
		outColor = vec4(0.5, 0.5, 1.0, 1.0);
		return;
	}
	float hTL = texture(uHeightTex, vUv + vec2(-e.x, -e.y)).r;
	float hT  = texture(uHeightTex, vUv + vec2( 0.0, -e.y)).r;
	float hTR = texture(uHeightTex, vUv + vec2( e.x, -e.y)).r;
	float hL  = texture(uHeightTex, vUv + vec2(-e.x,  0.0)).r;
	float hR  = texture(uHeightTex, vUv + vec2( e.x,  0.0)).r;
	float hBL = texture(uHeightTex, vUv + vec2(-e.x,  e.y)).r;
	float hB  = texture(uHeightTex, vUv + vec2( 0.0,  e.y)).r;
	float hBR = texture(uHeightTex, vUv + vec2( e.x,  e.y)).r;

	float dx = (hTR + 2.0 * hR + hBR) - (hTL + 2.0 * hL + hBL);
	float dy = (hBL + 2.0 * hB + hBR) - (hTL + 2.0 * hT + hTR);

	vec3 impN = normalize(vec3(-dx * uStrength, -dy * uStrength, 1.0));
	// Micro cavity AO stored in alpha (1 = neutral/ridge, <1 = recessed groove)
	float avg = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) * 0.125;
	float ao = clamp(1.0 - max(0.0, avg - hC) * 1.4, 0.55, 1.0);

	vec3 finalN = impN;
	if (uHasBaseNormal == 1) {
		vec4 baseSample = texture(uBaseNormalTex, vUv);
		if (baseSample.a > 0.05) {
			vec3 baseN = normalize(baseSample.rgb * 2.0 - 1.0);
			finalN = rnmBlend(baseN, impN);
		}
	}

	outColor = vec4(finalN * 0.5 + 0.5, ao);
}
`

/** Flat-mode tactile ridge sheen overlay matched 1:1 with IMPASTO_NORMAL_COMBINE_FRAG + LAYER_FRAG. */
export const IMPASTO_FLAT_SHEEN_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uColorTex;
uniform sampler2D uHeightTex;
uniform vec2 uTexelSize;
uniform float uGloss;
uniform float uStrength;

void main() {
	vec2 fUv = vec2(vUv.x, 1.0 - vUv.y);
	vec4 c = texture(uColorTex, fUv);
	if (c.a <= 0.002) {
		outColor = c;
		return;
	}
	float hC = texture(uHeightTex, fUv).r;
	if (hC <= 0.005) {
		outColor = c;
		return;
	}
	vec2 e = uTexelSize;
	float hTL = texture(uHeightTex, fUv + vec2(-e.x, -e.y)).r;
	float hT  = texture(uHeightTex, fUv + vec2( 0.0, -e.y)).r;
	float hTR = texture(uHeightTex, fUv + vec2( e.x, -e.y)).r;
	float hL  = texture(uHeightTex, fUv + vec2(-e.x,  0.0)).r;
	float hR  = texture(uHeightTex, fUv + vec2( e.x,  0.0)).r;
	float hBL = texture(uHeightTex, fUv + vec2(-e.x,  e.y)).r;
	float hB  = texture(uHeightTex, fUv + vec2( 0.0,  e.y)).r;
	float hBR = texture(uHeightTex, fUv + vec2( e.x,  e.y)).r;

	float dx = (hTR + 2.0 * hR + hBR) - (hTL + 2.0 * hL + hBL);
	float dy = (hBL + 2.0 * hB + hBR) - (hTL + 2.0 * hT + hTR);
	vec3 n = normalize(vec3(-dx * uStrength, -dy * uStrength, 1.0));
	float relief = smoothstep(0.015, 0.14, length(n.xy));
	if (relief <= 0.001) {
		outColor = c;
		return;
	}

	// Zero-bias studio key light centered around resting normal (0,0,1) so pigment value stays true
	vec3 L = normalize(vec3(-0.55, -0.62, 0.56));
	vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
	float diff = (dot(n, L) - L.z) * 0.26;
	float spec = pow(max(0.0, dot(n, H)), mix(20.0, 64.0, uGloss)) * (0.035 + 0.095 * uGloss);
	float avg = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) * 0.125;
	float ao = mix(1.0, clamp(1.0 - max(0.0, avg - hC) * 1.4, 0.55, 1.0), 0.58);

	vec3 rgb = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);
	vec3 specCol = mix(vec3(1.0), rgb, 0.28);
	rgb = clamp(rgb * (1.0 + diff * relief) * ao + specCol * (spec * relief), 0.0, 1.0);
	outColor = vec4(rgb * c.a, c.a);
}
`
