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
 * Stamps one brush dab into the 3-Attachment WebGL2 MRT Stroke Accumulator FBO:
 * - Attachment 0 (`outColor`): Premultiplied pigment flow accumulation
 * - Attachment 1 (`outPhys`):  (opacityEnv * cov, waterLoad * cov, dwellPool * cov, cov)
 * - Attachment 2 (`outFlow`):  ((pushDir.x * 0.5 + 0.5) * cov, (pushDir.y * 0.5 + 0.5) * cov, edgePool * cov, cov)
 * Fixes per-dab Wacom opacity pressure and encodes watercolor fluid vectors in ONE draw call per dab.
 */
export const BRUSH_DAB_FRAG = `#version 300 es
precision highp float;

in vec2 vLocal;
in vec2 vCanvasUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outPhys;
layout(location = 2) out vec4 outFlow;

uniform sampler2D uTipTex;
uniform sampler2D uDualTex;
uniform sampler2D uGrainTex;

uniform int uUseBitmapTip;
uniform int uColoredTip;
uniform float uHardness;
uniform vec3 uColor;
uniform float uFlow;
uniform float uOpacityEnv;
uniform float uWaterLoad;
uniform float uDwellPool;
uniform vec2 uPushDir;
uniform float uEdgePool;
uniform int uFlipX;
uniform int uFlipY;

uniform int uMultiBristle;
uniform vec4 uBristleColor[16];
uniform float uRibbonStrength;
uniform float uLoadDryness;

uniform int uDualEnabled;
uniform int uDualBlend; // 0 multiply, 1 subtract, 2 linear-burn, 3 darken, 4 color-burn, 5 overlay, 6 color-dodge, 7 hard-mix, 8 linear-height
uniform float uDualAngle;
uniform float uDualScale;
uniform vec2 uDualOffset;
uniform int uDualCanvasMode; // 1 = Photoshop continuous canvas-space dual brush cells, 0 = local dab puff
uniform float uDualSizePx;
uniform float uDualSpacing;
uniform float uDualRoundness;
uniform float uDualScatter;
uniform int uDualFlip;
uniform int uDualFlipX;
uniform int uDualFlipY;
uniform int uNoise;

uniform int uGrainEnabled;
uniform int uGrainMode; // 0 texturized (canvas-locked), 1 moving (local)
uniform float uGrainScale;
uniform float uGrainDepth;
uniform float uGrainContrast;
uniform float uGrainBrightness;
uniform int uGrainBlend; // 0 multiply, 1 subtract, 2 linear-burn, 3 height, 4 linear-height, 5 darken, 6 overlay, 7 color-dodge, 8 color-burn
uniform int uGrainInvertTex; // Photoshop InvT (1.0 - g)
uniform int uGrainInvertAlpha;
uniform vec2 uCanvasSize;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

vec4 sampleBristleStrand(int idx) {
	if (idx <= 0) return uBristleColor[0];
	if (idx == 1) return uBristleColor[1];
	if (idx == 2) return uBristleColor[2];
	if (idx == 3) return uBristleColor[3];
	if (idx == 4) return uBristleColor[4];
	if (idx == 5) return uBristleColor[5];
	if (idx == 6) return uBristleColor[6];
	if (idx == 7) return uBristleColor[7];
	if (idx == 8) return uBristleColor[8];
	if (idx == 9) return uBristleColor[9];
	if (idx == 10) return uBristleColor[10];
	if (idx == 11) return uBristleColor[11];
	if (idx == 12) return uBristleColor[12];
	if (idx == 13) return uBristleColor[13];
	if (idx == 14) return uBristleColor[14];
	return uBristleColor[15];
}

float applyDualOp(float a, float b, int mode) {
	if (mode == 1) return max(0.0, a - (1.0 - b));
	if (mode == 2) return clamp(a + b - 1.0, 0.0, 1.0);
	if (mode == 3) return min(a, b);
	if (mode == 4) return a <= 0.0001 ? 0.0 : clamp(1.0 - (1.0 - a) / max(0.01, b), 0.0, 1.0);
	if (mode == 5) return a < 0.5 ? 2.0 * a * b : 1.0 - 2.0 * (1.0 - a) * (1.0 - b);
	if (mode == 6) return b >= 0.999 ? 1.0 : clamp(a / max(0.01, 1.0 - b), 0.0, 1.0);
	if (mode == 7) return step(1.0, a + b);
	if (mode == 8) return clamp(max(2.0 * a * b, 2.0 * a - (1.0 - b)), 0.0, 1.0);
	return a * b;
}

// Evaluates Photoshop continuous canvas-space Dual Brush mask across overlapping jittered cells
float sampleCanvasDualMask(vec2 pxPos) {
	float dSize = max(4.0, uDualSizePx);
	float cellPx = max(4.0, dSize * clamp(uDualSpacing, 0.16, 2.5));
	vec2 baseCell = floor(pxPos / cellPx);
	float ca = cos(uDualAngle);
	float sa = sin(uDualAngle);
	float invRnd = 1.0 / max(0.08, uDualRoundness);
	float sctrPx = dSize * min(1.5, uDualScatter) * 0.42;
	float best = 0.0;
	for (int dy = -1; dy <= 1; dy++) {
		for (int dx = -1; dx <= 1; dx++) {
			vec2 cell = baseCell + vec2(float(dx), float(dy));
			float r1 = hash21(cell + vec2(11.3, 7.1)) * 2.0 - 1.0;
			float r2 = hash21(cell + vec2(29.7, 43.9)) * 2.0 - 1.0;
			vec2 center = (cell + 0.5) * cellPx + vec2(r1, r2) * sctrPx;
			vec2 rel = pxPos - center;
			vec2 rot = vec2(rel.x * ca + rel.y * sa, (-rel.x * sa + rel.y * ca) * invRnd);
			vec2 duv = rot / dSize + 0.5;
			if (uDualFlipX == 1) duv.x = 1.0 - duv.x;
			if (uDualFlipY == 1) duv.y = 1.0 - duv.y;
			if (duv.x >= 0.0 && duv.x <= 1.0 && duv.y >= 0.0 && duv.y <= 1.0) {
				float m = texture(uDualTex, duv).a;
				best = max(best, m);
			}
		}
	}
	return uDualFlip == 1 ? (1.0 - best) : best;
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

	// 16-Strand Multi-Bristle Per-Ribbon Oil Pigment & Natural Load Depletion
	if (uMultiBristle == 1 && uColoredTip == 0) {
		// Use unflipped vLocal.y so each strand stays locked to its canvas pickup strip even with flipY
		float ripple = 0.016 * sin(vLocal.y * 37.0 + vLocal.x * 5.0);
		float su = clamp(vLocal.y + ripple, 0.0, 1.0) * 15.0;
		int i0 = int(floor(su));
		int i1 = min(15, i0 + 1);
		float blendT = smoothstep(0.16, 0.84, fract(su));
		vec4 strand = mix(sampleBristleStrand(i0), sampleBristleStrand(i1), blendT);
		rgb = mix(rgb, strand.rgb, clamp(uRibbonStrength, 0.0, 1.0));
		alpha *= clamp(strand.a, 0.0, 1.0);
		if (alpha <= 0.002) discard;
	}
	if (uLoadDryness > 0.005) {
		// Depleting oil strokes naturally separate into dry hog-bristle fibers along uv.y
		float splitA = 0.5 + 0.5 * sin(uv.y * 53.0 + 1.2 * sin(uv.y * 19.0 + uv.x * 3.0));
		float splitB = 0.5 + 0.5 * sin(uv.y * 109.0 + 2.4);
		float dryFibers = smoothstep(
			clamp(uLoadDryness * 0.68 - 0.12, 0.0, 0.72),
			clamp(uLoadDryness * 0.68 + 0.34, 0.25, 0.98),
			splitA * 0.66 + splitB * 0.34
		);
		alpha *= mix(1.0, dryFibers, clamp(uLoadDryness * 0.92, 0.0, 0.92));
		if (alpha <= 0.002) discard;
	}

	// Dual Brush tip modulation (Photoshop continuous canvas-space mode vs local dab mode)
	if (uDualEnabled == 1) {
		float dMask = 0.0;
		if (uDualCanvasMode == 1) {
			dMask = sampleCanvasDualMask(vCanvasUv * uCanvasSize);
		} else {
			vec2 p = (vLocal - 0.5) / max(0.1, uDualScale);
			float c = cos(uDualAngle);
			float s = sin(uDualAngle);
			vec2 duv = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5 + uDualOffset;
			if (uDualFlipX == 1) duv.x = 1.0 - duv.x;
			if (uDualFlipY == 1) duv.y = 1.0 - duv.y;
			if (duv.x >= 0.0 && duv.x <= 1.0 && duv.y >= 0.0 && duv.y <= 1.0) {
				dMask = texture(uDualTex, duv).a;
			}
			if (uDualFlip == 1) dMask = 1.0 - dMask;
		}
		alpha = applyDualOp(alpha, dMask, uDualBlend);
		if (alpha <= 0.002) discard;
	}

	// Photoshop Noise toggle: subtle stochastic edge grain per pixel
	if (uNoise == 1 && alpha < 0.98) {
		float nz = hash21(gl_FragCoord.xy);
		alpha = clamp(alpha + (nz - 0.5) * 0.26 * (1.0 - alpha), 0.0, 1.0);
	}

	// Preserve pure un-grained liquid puddle silhouette BEFORE paper grain modulation so
	// watercolor capillary border coagulation ONLY outlines true outer puddle edges (never grain dots!)
	float smoothSilAlpha = alpha;

	// Texturized (canvas-locked at true native textureSize!) vs Moving (rolling) Grain modulation
	float effGrainDepth = clamp(uGrainDepth + uLoadDryness * 0.48, 0.0, 0.98);
	if (uGrainEnabled == 1 && effGrainDepth > 0.001) {
		vec2 texDim = max(vec2(16.0), vec2(textureSize(uGrainTex, 0)));
		vec2 guv = uGrainMode == 0
			? (vCanvasUv * uCanvasSize) / (texDim * max(0.1, uGrainScale))
			: (uv / max(0.1, uGrainScale)) + uDualOffset;
		float g = texture(uGrainTex, fract(guv)).r;
		if (uGrainInvertTex == 1) g = 1.0 - g;
		g = clamp((g - 0.5) * (1.0 + uGrainContrast * 1.6) + 0.5 + uGrainBrightness * 0.5, 0.0, 1.0);
		float depth = effGrainDepth;
		if (uGrainInvertAlpha == 1) {
			// SAI/Krita breakup: depth=0 stays 100% solid; higher depth reveals paper valleys naturally
			float breakup = smoothstep(0.08, 0.86, g);
			alpha *= mix(1.0, breakup, depth);
		} else if (uGrainBlend == 1) {
			// Subtract
			alpha = clamp(alpha - (1.0 - g) * depth, 0.0, 1.0);
		} else if (uGrainBlend == 2) {
			// Linear Burn
			alpha = clamp(alpha + mix(1.0, g, depth) - 1.0, 0.0, 1.0);
		} else if (uGrainBlend == 3) {
			// Photoshop Height: depth=0 is identity; higher depth sharpens relief (peaks catch light strokes, heavy fills valleys)
			float hGain = 1.0 + depth * 2.2;
			alpha = clamp((alpha - (1.0 - g) * depth) * hGain, 0.0, 1.0);
		} else if (uGrainBlend == 4) {
			// Photoshop Linear Height: smooth max(multiply, height) preserving silky transitions at 2%-40% depth
			float hGain = 1.0 + depth * 2.2;
			float hMul = alpha * mix(1.0, g, depth);
			float hSub = (alpha - (1.0 - g) * depth) * hGain;
			alpha = clamp(max(hMul, hSub), 0.0, 1.0);
		} else if (uGrainBlend == 5) {
			// Darken
			alpha = min(alpha, mix(1.0, g, depth));
		} else if (uGrainBlend == 6) {
			// Overlay
			float t = mix(0.5, g, depth);
			alpha = alpha < 0.5 ? 2.0 * alpha * t : 1.0 - 2.0 * (1.0 - alpha) * (1.0 - t);
		} else if (uGrainBlend == 7) {
			// Color Dodge
			float t = mix(0.0, 1.0 - g, depth);
			alpha = t >= 0.999 ? 1.0 : clamp(alpha / max(0.01, 1.0 - t), 0.0, 1.0);
		} else if (uGrainBlend == 8) {
			// Color Burn
			float t = mix(1.0, g, depth);
			alpha = alpha <= 0.0001 ? 0.0 : clamp(1.0 - (1.0 - alpha) / max(0.01, t), 0.0, 1.0);
		} else {
			// Multiply
			alpha *= mix(1.0, g, depth);
		}
	}

	// True Photoshop/Procreate separation of Flow vs. Opacity in RGBA16F:
	// outColor accumulates dab flow; outPhys.r tracks flow*opacity-weighted per-pixel opacity ceiling
	// so crossing back lightly NEVER bleaches heavy strokes, standalone light strokes NEVER build up
	// past their Wacom pressure ceiling, and RGBA16F eliminates all 8-bit soft-edge ringing.
	float flowA = clamp(alpha * uFlow, 0.0, 1.0);
	if (flowA <= 0.0008) discard;
	outColor = vec4(rgb * flowA, flowA);
	// Attachment 1: grain-free liquid puddle silhouette in .a + opacity/water/dwell metadata
	float opRel = clamp(uOpacityEnv, 0.03, 1.0);
	float silCov = clamp(smoothSilAlpha * max(uFlow * max(0.32, opRel), 0.16), 0.0, 1.0);
	outPhys = vec4(
		opRel * silCov,
		clamp(uWaterLoad, 0.0, 1.0) * silCov,
		clamp(uDwellPool, 0.0, 1.0) * silCov,
		silCov
	);
	vec2 encDir = clamp(uPushDir * 0.5 + 0.5, vec2(0.0), vec2(1.0));
	outFlow = vec4(
		encDir.x * silCov,
		encDir.y * silCov,
		clamp(uEdgePool, 0.0, 1.0) * silCov,
		silCov
	);
}
`

/**
 * Composites the 3-MRT Stroke Accumulator onto the Base Snapshot FBO enforcing:
 * - True per-pixel Wacom dynamic Opacity ceiling (zero dab scalloping)
 * - Tier-1 120 FPS Watercolor Physics: paper-warped Capillary Coffee-Ring + Interior Depletion,
 *   Asymmetric Directional Push & Terminal Dwell Bead Pooling, Opposite-Side Lightening,
 *   Shared Document Paper-Valley Granulation, and Optical Beer-Lambert / Kubelka-Munk Glazing
 * - Clear-Water Push (Bloomer) & Pigment Lift (Blot) deposition modes
 * - Same-Brush Eraser (`destination-out`), Alpha Lock (`source-atop`) & Selection clipping
 */
export const BRUSH_STROKE_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uBaseTex;
uniform sampler2D uStrokeTex;
uniform sampler2D uStrokePhysTex;
uniform sampler2D uStrokeFlowTex;
uniform sampler2D uPaperTex;
uniform sampler2D uSelMaskTex;
uniform vec2 uCanvasSize;

uniform float uOpacity;
uniform float uWetEdges;
uniform int uBuildup;
uniform int uSpectralMix;
uniform int uErase;
uniform int uAlphaLock;
uniform int uHasSelection;

// Tier-1 Watercolor Physics Uniforms
uniform int uWcEnabled;
uniform int uWcMode; // 0 normal, 1 optical-glaze, 2 water-push, 3 pigment-lift
uniform float uWcEdgePool;
uniform float uWcRimWidthPx;
uniform float uWcInteriorDepletion;
uniform float uWcTerminalBead;
uniform float uWcAsymmetricPush;
uniform float uWcOppositeLighten;
uniform vec2 uWcGravityDir;
uniform float uWcGravityMix;
uniform float uWcGranulation;
uniform float uWcPaperWarp;
uniform float uWcGlazeTransparency;
uniform float uPaperScale;
uniform float uPaperTooth;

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

	vec4 physP = texture(uStrokePhysTex, vUv);
	vec4 flowP = texture(uStrokeFlowTex, vUv);
	float smoothSil = clamp(physP.a, 0.0, 1.0);
	float opCeiling = physP.a > 0.002 ? clamp(physP.r / physP.a, 0.04, 1.0) : 1.0;
	float waterVol = physP.a > 0.002 ? clamp(physP.g / physP.a, 0.0, 1.0) : 0.0;
	float dwellPool = physP.a > 0.002 ? clamp(physP.b / physP.a, 0.0, 1.0) : 0.0;
	vec2 strokeDir = flowP.a > 0.002 ? (flowP.rg / flowP.a) * 2.0 - 1.0 : vec2(0.0, 1.0);
	float localEdgePool = flowP.a > 0.002 ? clamp(flowP.b / flowP.a, 0.0, 1.0) : uWcEdgePool;

	float effOpCeil = uBuildup == 1 ? mix(opCeiling, 1.0, stP.a * 0.65) : opCeiling;
	float sA = clamp(stP.a * effOpCeil * uOpacity * sel, 0.0, 1.0);
	vec3 sRgb = stP.a > 0.0005 ? clamp(stP.rgb / stP.a, 0.0, 1.0) : vec3(0.0);

	if (uErase == 1) {
		float outA = baseP.a * (1.0 - sA);
		vec3 outRgb = baseP.a > 0.001 ? baseP.rgb * (outA / baseP.a) : vec3(0.0);
		outColor = vec4(outRgb, outA);
		return;
	}

	// Sample shared cotton paper heightfield (canvas-locked so overlapping washes share exact fibers)
	vec2 paperUv = (vUv * uCanvasSize) / (256.0 * max(0.2, uPaperScale));
	float pH = 0.5;
	vec2 pGrad = vec2(0.0);
	if (uWcEnabled == 1 && uPaperTooth > 0.005) {
		pH = texture(uPaperTex, fract(paperUv)).r;
		float pR = texture(uPaperTex, fract(paperUv + vec2(0.014, 0.0))).r;
		float pD = texture(uPaperTex, fract(paperUv + vec2(0.0, 0.014))).r;
		pGrad = vec2(pR - pH, pD - pH) * 6.5 * uPaperTooth;
	}

	// Tier-1 120 FPS Watercolor Physics (Evolved Pass-1 Organic Engine):
	// Continuous paper-warped capillary meniscus + luminous translucent core + asymmetric push &
	// terminal bead + opposite-side feathering + bounded Beer-Lambert concentration (ZERO black tar,
	// ZERO plastic vector outlines, ZERO black grain-pore peppering!).
	if (uWcEnabled == 1) {
		vec2 invSz = 1.0 / max(vec2(1.0), uCanvasSize);
		float rimPx = max(3.0, uWcRimWidthPx * (0.62 + 0.50 * waterVol));
		vec2 warpOff = pGrad * uWcPaperWarp * rimPx * 0.22 * invSz;
		vec2 r1 = vec2(rimPx * 0.46) * invSz;
		vec2 r2 = vec2(rimPx * 1.05) * invSz;

		// Blend grain-free smoothSil (75%) + organic stP.a (25%) for edge sensing so outer borders keep
		// painterly organic roughness without ever outlining micro paper-grain holes in black!
		float sC = mix(smoothSil, stP.a, 0.25);
		float aL = mix(texture(uStrokePhysTex, vUv + warpOff + vec2(-r1.x, 0.0)).a, texture(uStrokeTex, vUv + warpOff + vec2(-r1.x, 0.0)).a, 0.25);
		float aR = mix(texture(uStrokePhysTex, vUv + warpOff + vec2( r1.x, 0.0)).a, texture(uStrokeTex, vUv + warpOff + vec2( r1.x, 0.0)).a, 0.25);
		float aU = mix(texture(uStrokePhysTex, vUv + warpOff + vec2(0.0, -r1.y)).a, texture(uStrokeTex, vUv + warpOff + vec2(0.0, -r1.y)).a, 0.25);
		float aD = mix(texture(uStrokePhysTex, vUv + warpOff + vec2(0.0,  r1.y)).a, texture(uStrokeTex, vUv + warpOff + vec2(0.0,  r1.y)).a, 0.25);
		float aTL = mix(texture(uStrokePhysTex, vUv + warpOff + vec2(-r2.x, -r2.y) * 0.72).a, texture(uStrokeTex, vUv + warpOff + vec2(-r2.x, -r2.y) * 0.72).a, 0.25);
		float aTR = mix(texture(uStrokePhysTex, vUv + warpOff + vec2( r2.x, -r2.y) * 0.72).a, texture(uStrokeTex, vUv + warpOff + vec2( r2.x, -r2.y) * 0.72).a, 0.25);
		float aBL = mix(texture(uStrokePhysTex, vUv + warpOff + vec2(-r2.x,  r2.y) * 0.72).a, texture(uStrokeTex, vUv + warpOff + vec2(-r2.x,  r2.y) * 0.72).a, 0.25);
		float aBR = mix(texture(uStrokePhysTex, vUv + warpOff + vec2( r2.x,  r2.y) * 0.72).a, texture(uStrokeTex, vUv + warpOff + vec2( r2.x,  r2.y) * 0.72).a, 0.25);

		float avgNear = 0.25 * (aL + aR + aU + aD);
		float avgFar = 0.25 * (aTL + aTR + aBL + aBR);
		float avgSurr = avgNear * 0.55 + avgFar * 0.45;

		// Outward-pointing puddle boundary normal (points from wet puddle toward dry exterior)
		vec2 inwardGrad = vec2((aR - aL) + 0.5 * ((aTR + aBR) - (aTL + aBL)), (aD - aU) + 0.5 * ((aBL + aBR) - (aTL + aTR)));
		float gradMag = length(inwardGrad);
		vec2 outwardN = gradMag > 0.004 ? (-inwardGrad / gradMag) : vec2(0.0);

		// Combine stroke push vector with canvas gravity vector
		vec2 blendedDir = mix(strokeDir, uWcGravityDir, clamp(uWcGravityMix, 0.0, 1.0));
		float dirLen = length(blendedDir);
		vec2 pushDir = dirLen > 0.004 ? (blendedDir / dirLen) : uWcGravityDir;

		// edgeAlign > 0 at pushed/terminal edge (bundles darker); < 0 at opposite side (feathers lighter)
		float edgeAlign = dot(outwardN, pushDir);
		float pushedSide = max(0.0, edgeAlign);
		float oppositeSide = max(0.0, -edgeAlign);

		// Continuous organic cotton-paper meniscus (keeps soft painterly feathering; NEVER binarizes into plastic!)
		float baseSharp = mix(0.42, 0.14, clamp(localEdgePool * (0.45 + 0.55 * waterVol), 0.0, 1.0));
		float sideSharp = baseSharp + oppositeSide * uWcOppositeLighten * 0.28;
		float paperRipple = (pH - 0.5) * uWcPaperWarp * uPaperTooth * 0.18;
		float puddleSignal = stP.a + paperRipple * smoothstep(0.03, 0.45, stP.a);
		float puddleMask = smoothstep(0.035, 0.035 + sideSharp, puddleSignal);

		// Organic paper-modulated capillary rim band (delicate tide edge broken naturally by cotton fibers!)
		float interiorDepth = smoothstep(0.18, 0.78, avgSurr);
		float edgeDrop = max(0.0, sC - avgFar * 0.88) / max(0.28, sC);
		float paperRimBreak = mix(1.0, 0.58 + 0.72 * (1.0 - pH), uPaperTooth * 0.75);
		float rimBand = puddleMask * (1.0 - interiorDepth) * smoothstep(0.03, 0.34, edgeDrop) * paperRimBreak;
		float interiorMask = puddleMask * interiorDepth;

		// Clean Water Pre-Wetter (uWcMode == 4): never stamps pigment onto workFbo;
		// live water sheen renders in presentToCanvas and commits cleanly to WetPaperSim on pen-up.
		if (uWcMode == 4) {
			outColor = baseP;
			return;
		}

		// Clear-Water Bloomer (uWcMode == 2): pushes existing base pigment outward into soft blooms & cauliflower rims
		if (uWcMode == 2) {
			if (baseP.a <= 0.002) {
				outColor = baseP;
				return;
			}
			vec2 pushUv = vUv - outwardN * rimPx * 0.65 * invSz * (0.4 + 0.6 * waterVol) + warpOff * 0.5;
			vec4 pushedP = texture(uBaseTex, clamp(pushUv, vec2(0.0), vec2(1.0)));
			vec4 softBlur = 0.25 * (
				texture(uBaseTex, clamp(vUv + vec2(r1.x, 0.0), vec2(0.0), vec2(1.0))) +
				texture(uBaseTex, clamp(vUv - vec2(r1.x, 0.0), vec2(0.0), vec2(1.0))) +
				texture(uBaseTex, clamp(vUv + vec2(0.0, r1.y), vec2(0.0), vec2(1.0))) +
				texture(uBaseTex, clamp(vUv - vec2(0.0, r1.y), vec2(0.0), vec2(1.0)))
			);
			float waterEffect = clamp(puddleMask * opCeiling * uOpacity * sel, 0.0, 1.0);
			vec4 mixedBase = mix(baseP, mix(softBlur, pushedP, 0.58), waterEffect * (0.5 + 0.5 * waterVol));
			float mA = mixedBase.a;
			vec3 mRgb = mA > 0.001 ? clamp(mixedBase.rgb / mA, 0.0, 1.0) : vec3(0.0);
			float bloomRim = rimBand * (0.62 + 0.95 * localEdgePool) * (1.0 + pushedSide * uWcAsymmetricPush * 0.85);
			float diluteCenter = interiorMask * (0.36 + 0.36 * waterVol) * waterEffect;
			float valley = (1.0 - pH) * uWcGranulation * uPaperTooth * 0.38;
			float concAmt = clamp((bloomRim * 0.62 + valley * 0.35) * waterEffect, 0.0, 0.68);
			mRgb = mix(mRgb, mRgb * (0.60 + 0.28 * mRgb), concAmt);
			mA = clamp(mA * (1.0 - diluteCenter * 0.65 + bloomRim * 0.32 * waterEffect), 0.0, 0.94);
			outColor = vec4(mRgb * mA, mA);
			return;
		}

		// Pigment-Lift / Blot Towel (uWcMode == 3): lifts pigment smoothly, catching paper peaks first
		if (uWcMode == 3) {
			float peakLift = mix(0.65, 1.25, pH * uPaperTooth + (1.0 - uPaperTooth) * 0.5);
			float liftAmt = clamp(puddleMask * opCeiling * uOpacity * sel * peakLift * (0.55 + 0.45 * waterVol), 0.0, 0.95);
			float outA = baseP.a * (1.0 - liftAmt);
			vec3 bRgb = baseP.a > 0.001 ? clamp(baseP.rgb / baseP.a, 0.0, 1.0) : vec3(0.0);
			outColor = vec4(bRgb * outA, outA);
			return;
		}

		// Standard / Optical Glaze Watercolor Physics (luminous translucent core + organic capillary rim)
		float oppositeAtten = 1.0 - uWcOppositeLighten * oppositeSide * 0.80;
		float poolBoost =
			(0.72 + uWcAsymmetricPush * pushedSide * 1.45 + uWcTerminalBead * dwellPool * (0.48 + 0.88 * pushedSide)) *
			oppositeAtten;
		float rimConcentrate = rimBand * localEdgePool * poolBoost * (0.58 + 0.48 * waterVol);
		float coreDeplete = interiorMask * uWcInteriorDepletion * (0.36 + 0.30 * waterVol);
		float paperValley = (1.0 - pH) * uWcGranulation * uPaperTooth * (0.48 + 0.38 * waterVol);
		float paperPeak = smoothstep(0.58, 0.96, pH) * uWcGranulation * uPaperTooth * 0.34;

		// Preserve soft painterly stP.a (gentle shaping ONLY on high-pooling brushes, zero flat plastic cutout!)
		float shapedMask = mix(stP.a, puddleMask, clamp(localEdgePool * 0.42, 0.0, 0.44));
		float pigmentDensity = clamp(
			(1.0 - coreDeplete + rimConcentrate * 0.92 + paperValley * 0.58 - paperPeak) *
				(1.0 - uWcOppositeLighten * oppositeSide * 0.40),
			0.24,
			1.72
		);
		// Bounded Beer-Lambert optical concentration: rich mineral depth on rim & valleys without black tar!
		vec3 beerRgb = pow(max(sRgb, vec3(0.01)), vec3(mix(1.0, pigmentDensity, 0.52)));
		vec3 softConcRgb = mix(sRgb, sRgb * (0.64 + 0.28 * sRgb), clamp((pigmentDensity - 1.0) * 0.85, 0.0, 0.65));
		sRgb = pigmentDensity > 1.0 ? mix(beerRgb, softConcRgb, 0.55) : mix(sRgb, min(vec3(1.0), sRgb * 1.05 + vec3(0.035)), clamp((1.0 - pigmentDensity) * 0.48, 0.0, 0.30));
		sA = clamp(
			shapedMask * opCeiling * uOpacity * sel * mix(0.74, 1.32, clamp((pigmentDensity - 0.32) / 1.35, 0.0, 1.0)),
			0.0,
			min(0.92, uOpacity * 1.18 + 0.06)
		);
	} else if (uWetEdges > 0.01) {
		// Photoshop Wet Edges (Wtdg): slightly dilutes translucent interior & concentrates outer perimeter
		vec2 tx1 = vec2(3.5) / max(vec2(1.0), uCanvasSize);
		vec2 tx2 = vec2(8.5) / max(vec2(1.0), uCanvasSize);
		float avgNear = 0.25 * (
			texture(uStrokeTex, vUv + vec2(tx1.x, 0.0)).a +
			texture(uStrokeTex, vUv - vec2(tx1.x, 0.0)).a +
			texture(uStrokeTex, vUv + vec2(0.0, tx1.y)).a +
			texture(uStrokeTex, vUv - vec2(0.0, tx1.y)).a
		);
		float avgFar = 0.25 * (
			texture(uStrokeTex, vUv + vec2(tx2.x, tx2.y) * 0.72).a +
			texture(uStrokeTex, vUv + vec2(-tx2.x, tx2.y) * 0.72).a +
			texture(uStrokeTex, vUv + vec2(tx2.x, -tx2.y) * 0.72).a +
			texture(uStrokeTex, vUv + vec2(-tx2.x, -tx2.y) * 0.72).a
		);
		float avgSurr = avgNear * 0.55 + avgFar * 0.45;
		float edgeGrad = max(0.0, stP.a - avgSurr);
		float rim = smoothstep(0.015, 0.34, edgeGrad);
		float interior = smoothstep(0.22, 0.80, avgSurr) * (1.0 - rim);
		sRgb = mix(sRgb, sRgb * (0.72 + 0.22 * sRgb), rim * uWetEdges * 0.48);
		sA = clamp(sA * (1.0 - interior * uWetEdges * 0.34 + rim * uWetEdges * 0.28), 0.0, 1.0);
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
	if (uWcEnabled == 1 && uWcMode == 1 && baseP.a > 0.02) {
		// Optical Translucent Watercolor Glazing (Beer-Lambert Multiply + Kubelka-Munk pigment harmony)
		vec3 bRgb = clamp(baseP.rgb / baseP.a, 0.0, 1.0);
		float overlap = sA * baseP.a;
		vec3 glazeMul = bRgb * mix(vec3(1.0), sRgb, clamp(sA * (0.82 + 0.36 * uWcGlazeTransparency), 0.0, 1.0));
		vec3 kmBlend = kmPigmentMix(bRgb, sRgb, clamp(sA * 0.72, 0.0, 1.0));
		vec3 glazed = mix(kmBlend, glazeMul, clamp(uWcGlazeTransparency * 0.78, 0.0, 0.9));
		vec3 overRgb = (sRgb * sA + baseP.rgb * (1.0 - sA)) / outA;
		outRgb = mix(overRgb, glazed, clamp(overlap / max(1e-4, outA), 0.0, 1.0));
	} else if (uSpectralMix == 1 && baseP.a > 0.05) {
		vec3 bRgb = clamp(baseP.rgb / baseP.a, 0.0, 1.0);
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

	// Organic tip-driven impasto height: creamy buttery plateau + subtle pushed-paint outer rim
	// + ultra-delicate non-periodic longitudinal micro-hairs along vLocal.y (ZERO periodic toothpaste tracks!)
	float h1 = sin(vLocal.y * 19.7 + 0.42 * sin(vLocal.y * 7.3 + vLocal.x * 2.6));
	float h2 = sin(vLocal.y * 47.3 + 1.85);
	float h3 = sin(vLocal.y * 89.1 + 3.17);
	float h4 = sin(vLocal.y * 143.6 + 0.91);
	float microHair = 0.045 * h1 + 0.032 * h2 + 0.022 * h3 + 0.015 * h4;
	// Bristle micro-striations stay gentle and scale quadratically with uRidgeSharpness so
	// pastel/knife stay smooth waxy/planar while hog bristles catch organic satin sheen
	float ridgeGain = uRidgeSharpness * uRidgeSharpness;
	float bristle = clamp(0.88 + microHair * (0.35 + 1.65 * ridgeGain), 0.62, 1.0);
	float edgeShoulder = smoothstep(0.08, 0.34, a) * (1.0 - smoothstep(0.44, 0.86, a));
	float plateau = smoothstep(0.04, 0.48, a);

	if (uScrape == 1) {
		// Palette-knife scrape carves downward smoothly
		float scrapeAmt = clamp(a * uDepth * 0.14, 0.0, 1.0);
		outColor = vec4(scrapeAmt, scrapeAmt, scrapeAmt, scrapeAmt);
	} else {
		// Separate target height (capped < 0.88 so grooves never clip flat) from coverage so
		// newer crossing strokes physically displace/cover older ridges beneath.
		float tipHeight = plateau * (0.64 + 0.28 * a) * bristle;
		float targetH = clamp(
			(tipHeight + edgeShoulder * (0.10 + 0.14 * uRidgeSharpness)) * (0.36 + 0.48 * uDepth),
			0.0,
			0.88
		);
		float cov = clamp(a * (0.20 + uDepth * 0.26), 0.0, 0.56);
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
	// Subtle micro cavity AO stored in alpha (1 = neutral/ridge, <1 = gentle groove, never muddy black)
	float avg = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) * 0.125;
	float ao = clamp(1.0 - max(0.0, avg - hC) * 0.72, 0.76, 1.0);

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

	// Satin linseed-oil studio lighting centered around resting normal (0,0,1) so pigment value stays luminous
	vec3 L = normalize(vec3(-0.55, -0.62, 0.56));
	vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
	float diff = (dot(n, L) - L.z) * 0.22;
	float spec = pow(max(0.0, dot(n, H)), mix(22.0, 56.0, uGloss)) * (0.03 + 0.075 * uGloss);
	float avg = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) * 0.125;
	float ao = mix(1.0, clamp(1.0 - max(0.0, avg - hC) * 0.72, 0.76, 1.0), 0.34);

	vec3 rgb = c.a > 0.001 ? c.rgb / c.a : vec3(0.0);
	vec3 specCol = mix(vec3(1.0), rgb, 0.32);
	rgb = clamp(rgb * (1.0 + diff * relief) * ao + specCol * (spec * relief), 0.0, 1.0);
	outColor = vec4(rgb * c.a, c.a);
}
`

// =========================================================================
// Tier-2 Opt-In Half-Resolution Live Wet-Paper Fluid Diffusion Shaders
// =========================================================================

/**
 * Injects a completed/active wet stroke, Clear-Water Bloomer drop, or Clean Water Brush
 * pre-wetting pass into the half-resolution suspended wet pigment & water/velocity MRT buffers.
 * Supports:
 * - uWaterMode == 0: Pigment stroke (optionally masked pixel-by-pixel to wet zones via uWetRegionOnly)
 * - uWaterMode == 1: Clear-Water Bloomer (dilutes + pushes existing wet pigment outward into cauliflower rings)
 * - uWaterMode == 2: Clean Water Brush (pre-wets dry paper cleanly + gently re-dissolves dry workFbo pigment)
 */
export const WET_SIM_INJECT_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
layout(location = 0) out vec4 outPigment;
layout(location = 1) out vec4 outWater;

uniform sampler2D uPrevPigmentTex;
uniform sampler2D uPrevWaterTex;
uniform sampler2D uStrokeTex;
uniform sampler2D uStrokePhysTex;
uniform sampler2D uStrokeFlowTex;
uniform sampler2D uWorkTex;
uniform float uInjectWeight;
uniform float uWaterBoost;
uniform int uWaterMode;
uniform int uWetRegionOnly;
uniform float uRedissolveStrength;

void main() {
	vec4 prevP = texture(uPrevPigmentTex, vUv);
	vec4 prevW = texture(uPrevWaterTex, vUv);
	vec4 stP = texture(uStrokeTex, vUv);
	vec4 physP = texture(uStrokePhysTex, vUv);
	vec4 flowP = texture(uStrokeFlowTex, vUv);

	if (stP.a <= 0.001) {
		outPigment = prevP;
		outWater = prevW;
		return;
	}

	float opEnv = physP.a > 0.001 ? clamp(physP.r / physP.a, 0.01, 1.0) : 1.0;
	float wLoad = physP.a > 0.001 ? clamp(physP.g / physP.a, 0.0, 1.0) : 0.65;
	float dwell = physP.a > 0.001 ? clamp(physP.b / physP.a, 0.0, 1.0) : 0.0;
	vec2 dir = flowP.a > 0.001 ? (flowP.rg / flowP.a) * 2.0 - 1.0 : vec2(0.0, 1.0);
	vec2 prevVel = prevW.gb * 2.0 - 1.0;

	if (uWaterMode == 2) {
		// Clean Water Brush: smooth pre-wetting basin + gentle re-dissolve of dried pigment underneath
		float wetStroke = clamp(stP.a * (0.48 + 0.52 * wLoad) * uWaterBoost * (1.0 + dwell * 0.25), 0.0, 1.0);
		float nextWater = clamp(max(prevW.r, wetStroke * 0.94) + wetStroke * 0.14 * (1.0 - prevW.r), 0.0, 1.0);
		vec2 nextVel = clamp(mix(prevVel, dir * (0.32 + 0.38 * wLoad), clamp(wetStroke * 0.85, 0.0, 1.0)), vec2(-1.0), vec2(1.0));
		float backrun = clamp(max(prevW.a, wetStroke * 0.28), 0.0, 1.0);
		outWater = vec4(nextWater, nextVel * 0.5 + 0.5, backrun);

		// Gently soften already-wet pigment without stripping it away
		vec4 curP = prevP * (1.0 - clamp(wetStroke * 0.08, 0.0, 0.12));
		// Re-dissolve a conserved fraction of dried layer pigment into live wet fluid
		vec4 workP = texture(uWorkTex, vUv);
		if (workP.a > 0.005 && uRedissolveStrength > 0.001) {
			float liftFrac = clamp(wetStroke * uRedissolveStrength, 0.0, 0.48);
			float liftA = workP.a * liftFrac;
			vec3 liftRgb = clamp(workP.rgb / workP.a, 0.0, 1.0);
			float nextA = clamp(liftA + curP.a * (1.0 - liftA * 0.5), 0.0, 1.0);
			vec3 prevRgb = curP.a > 0.001 ? clamp(curP.rgb / curP.a, 0.0, 1.0) : liftRgb;
			float mixT = liftA / max(0.001, liftA + curP.a);
			vec3 nextRgb = mix(prevRgb, liftRgb, clamp(mixT, 0.0, 1.0));
			outPigment = vec4(nextRgb * nextA, nextA);
		} else {
			outPigment = curP;
		}
		return;
	}

	if (uWaterMode == 1) {
		// Clear-water bloomer drop dilutes suspended pigment locally and pushes outward into a bloom ring
		float addWater = clamp(stP.a * wLoad * uWaterBoost * (1.0 + dwell * 0.45), 0.0, 1.0);
		float nextWater = clamp(prevW.r + addWater * 0.78, 0.0, 1.0);
		vec2 nextVel = clamp(mix(prevVel, dir * (0.45 + 0.55 * wLoad), clamp(addWater * 1.1, 0.0, 1.0)), vec2(-1.0), vec2(1.0));
		float backrun = clamp(max(prevW.a, addWater), 0.0, 1.0);
		outWater = vec4(nextWater, nextVel * 0.5 + 0.5, backrun);
		outPigment = prevP * (1.0 - clamp(stP.a * 0.35, 0.0, 0.45));
		return;
	}

	// Pigment brush injection (supports pixel-by-pixel wet-zone capture for dry-mode watercolor brushes!)
	float catchMask = uWetRegionOnly == 1 ? smoothstep(0.025, 0.18, prevW.r) : 1.0;
	if (catchMask <= 0.001) {
		outPigment = prevP;
		outWater = prevW;
		return;
	}

	float addWater = clamp(stP.a * wLoad * uWaterBoost * (1.0 + dwell * 0.45) * catchMask, 0.0, 1.0);
	float nextWater = clamp(prevW.r + addWater * 0.78, 0.0, 1.0);
	vec2 nextVel = clamp(mix(prevVel, dir * (0.45 + 0.55 * wLoad), clamp(addWater * 1.1, 0.0, 1.0)), vec2(-1.0), vec2(1.0));
	float backrun = clamp(max(prevW.a, addWater * 0.55), 0.0, 1.0);
	outWater = vec4(nextWater, nextVel * 0.5 + 0.5, backrun);

	float addA = clamp(stP.a * opEnv * uInjectWeight * catchMask, 0.0, 1.0);
	vec3 addRgb = clamp(stP.rgb / max(0.001, stP.a), 0.0, 1.0);
	float outA = clamp(addA + prevP.a * (1.0 - addA * 0.65), 0.0, 1.0);
	vec3 prevRgb = prevP.a > 0.001 ? clamp(prevP.rgb / prevP.a, 0.0, 1.0) : addRgb;
	float mixT = addA / max(0.001, addA + prevP.a * 0.85);
	// Subtle subtractive/optical pigment harmony when two wet colors meet inside a puddle
	vec3 linMix = mix(prevRgb, addRgb, clamp(mixT, 0.0, 1.0));
	vec3 subMix = sqrt(max(vec3(0.0001), mix(prevRgb * prevRgb, addRgb * addRgb, clamp(mixT, 0.0, 1.0))));
	vec3 outRgb = mix(linMix, subMix * mix(vec3(1.0), prevRgb * addRgb * 1.25 + 0.2, 0.18), clamp(min(prevP.a, addA) * 1.4, 0.0, 0.65));
	outPigment = vec4(clamp(outRgb, 0.0, 1.0) * outA, outA);
}
`

/**
 * Conserves pigment 1:1 on workFbo when pixels transfer into WetPaperSim:
 * - uRestoreMode == 0: restores pre-stroke baseTex inside wet zones captured by uWetRegionOnly
 * - uRestoreMode == 1: attenuates dried baseTex by exact re-dissolved fraction lifted by Clean Water Brush
 */
export const WET_SIM_MASK_RESTORE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uBaseTex;
uniform sampler2D uNewWorkTex;
uniform sampler2D uMaskTex;
uniform sampler2D uPhysTex;
uniform int uRestoreMode;
uniform float uWaterBoost;
uniform float uRedissolveStrength;

void main() {
	vec4 baseP = texture(uBaseTex, vUv);
	if (uRestoreMode == 1) {
		float stA = texture(uMaskTex, vUv).a;
		if (stA <= 0.001 || baseP.a <= 0.001 || uRedissolveStrength <= 0.001) {
			outColor = baseP;
			return;
		}
		vec4 physP = texture(uPhysTex, vUv);
		float wLoad = physP.a > 0.001 ? clamp(physP.g / physP.a, 0.0, 1.0) : 0.65;
		float dwell = physP.a > 0.001 ? clamp(physP.b / physP.a, 0.0, 1.0) : 0.0;
		float wetStroke = clamp(stA * (0.48 + 0.52 * wLoad) * uWaterBoost * (1.0 + dwell * 0.25), 0.0, 1.0);
		float liftFrac = clamp(wetStroke * uRedissolveStrength, 0.0, 0.48);
		outColor = baseP * (1.0 - liftFrac);
		return;
	}
	vec4 newP = texture(uNewWorkTex, vUv);
	float prevW = texture(uMaskTex, vUv).r;
	float wetCatch = smoothstep(0.025, 0.18, prevW);
	outColor = mix(newP, baseP, wetCatch);
}
`

/**
 * Adds a gentle uniform damp mist (Re-Wet Paper) to the active layer's wet buffer.
 */
export const WET_SIM_MIST_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outWater;

uniform sampler2D uPrevWaterTex;
uniform float uMistAmount;

void main() {
	vec4 prevW = texture(uPrevWaterTex, vUv);
	float w = clamp(max(prevW.r, uMistAmount), 0.0, 1.0);
	outWater = vec4(w, prevW.gb, prevW.a);
}
`

/**
 * 120 FPS Half-Res Capillary Advection, Surface-Tension Wet-Boundary Containment,
 * Concentration-Driven Pigment Bloom inside Pre-Wetted Pools, Paper-Guided Spread & Evaporation.
 */
export const WET_SIM_STEP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
layout(location = 0) out vec4 outPigment;
layout(location = 1) out vec4 outWater;

uniform sampler2D uPigmentTex;
uniform sampler2D uWaterTex;
uniform sampler2D uPaperTex;
uniform vec2 uSimTexel;
uniform vec2 uCanvasSize;
uniform float uPaperScale;
uniform float uPaperTooth;
uniform float uPaperAbsorbency;
uniform float uBleedSpeed;
uniform float uBackrunBloom;
uniform vec2 uGravityVec;
uniform float uEvapRate;
uniform int uKeepWet;

void main() {
	vec4 wC = texture(uWaterTex, vUv);
	vec4 pC = texture(uPigmentTex, vUv);

	// 8-neighbor wet-domain samples for strict surface-tension containment & smooth capillary spread
	float wL = texture(uWaterTex, vUv + vec2(-uSimTexel.x, 0.0)).r;
	float wR = texture(uWaterTex, vUv + vec2( uSimTexel.x, 0.0)).r;
	float wU = texture(uWaterTex, vUv + vec2(0.0, -uSimTexel.y)).r;
	float wD = texture(uWaterTex, vUv + vec2(0.0,  uSimTexel.y)).r;
	float wTL = texture(uWaterTex, vUv + vec2(-uSimTexel.x, -uSimTexel.y)).r;
	float wTR = texture(uWaterTex, vUv + vec2( uSimTexel.x, -uSimTexel.y)).r;
	float wBL = texture(uWaterTex, vUv + vec2(-uSimTexel.x,  uSimTexel.y)).r;
	float wBR = texture(uWaterTex, vUv + vec2( uSimTexel.x,  uSimTexel.y)).r;
	float wMax = max(max(max(wL, wR), max(wU, wD)), max(max(wTL, wTR), max(wBL, wBR)));
	if (wC.r <= 0.002 && wMax <= 0.006 && pC.a <= 0.001) {
		outPigment = vec4(0.0);
		outWater = vec4(0.0, 0.5, 0.5, 0.0);
		return;
	}

	vec2 paperUv = (vUv * uCanvasSize) / (256.0 * max(0.2, uPaperScale));
	float hC = texture(uPaperTex, fract(paperUv)).r;
	float hR = texture(uPaperTex, fract(paperUv + vec2(0.008, 0.0))).r;
	float hD = texture(uPaperTex, fract(paperUv + vec2(0.0, 0.008))).r;
	vec2 paperPull = vec2(hC - hR, hC - hD) * 0.46 * uPaperTooth;

	// Surface-tension wet channel masks: pigment ONLY flows between wet pixels (Neumann no-flux boundary!)
	float wetMaskC = smoothstep(0.025, 0.15, wC.r);
	float mL = smoothstep(0.025, 0.15, wL);
	float mR = smoothstep(0.025, 0.15, wR);
	float mU = smoothstep(0.025, 0.15, wU);
	float mD = smoothstep(0.025, 0.15, wD);
	float mTL = smoothstep(0.025, 0.15, wTL);
	float mTR = smoothstep(0.025, 0.15, wTR);
	float mBL = smoothstep(0.025, 0.15, wBL);
	float mBR = smoothstep(0.025, 0.15, wBR);

	vec4 pL = texture(uPigmentTex, vUv + vec2(-uSimTexel.x, 0.0));
	vec4 pR = texture(uPigmentTex, vUv + vec2( uSimTexel.x, 0.0));
	vec4 pU = texture(uPigmentTex, vUv + vec2(0.0, -uSimTexel.y));
	vec4 pD = texture(uPigmentTex, vUv + vec2(0.0,  uSimTexel.y));
	vec4 pTL = texture(uPigmentTex, vUv + vec2(-uSimTexel.x, -uSimTexel.y));
	vec4 pTR = texture(uPigmentTex, vUv + vec2( uSimTexel.x, -uSimTexel.y));
	vec4 pBL = texture(uPigmentTex, vUv + vec2(-uSimTexel.x,  uSimTexel.y));
	vec4 pBR = texture(uPigmentTex, vUv + vec2( uSimTexel.x,  uSimTexel.y));

	// Pressure gradient + concentration-driven Marangoni bloom inside uniform pre-wetted puddles!
	vec2 waterGrad = vec2(wL - wR, wU - wD);
	vec2 pigGrad = vec2(pL.a * mL - pR.a * mR, pU.a * mU - pD.a * mD);
	vec2 prevVel = wC.gb * 2.0 - 1.0;
	vec2 vel = clamp(
		prevVel * 0.80 +
		waterGrad * (0.48 + 0.68 * uBleedSpeed) +
		pigGrad * (0.95 + 1.35 * uBleedSpeed) * wetMaskC +
		paperPull * (0.24 + 0.34 * uPaperAbsorbency) +
		uGravityVec * 0.22,
		vec2(-1.0),
		vec2(1.0)
	);

	// Semi-Lagrangian upstream advection strictly gated by wet channel membership
	float stepPx = (0.26 + 0.82 * uBleedSpeed) * (0.35 + 0.65 * wC.r);
	vec2 backUv = clamp(vUv - vel * uSimTexel * stepPx, vec2(0.0), vec2(1.0));
	vec4 advP = texture(uPigmentTex, backUv);
	vec4 advW = texture(uWaterTex, backUv);
	float advWet = smoothstep(0.025, 0.15, advW.r) * wetMaskC;

	// Water-gated 8-neighbor diffusion (Neumann boundary: zero leakage into dry paper, zero dry dilution!)
	float wSum =
		2.0 * wetMaskC +
		2.0 * (mL + mR + mU + mD) +
		(mTL + mTR + mBL + mBR);
	vec4 pWetAvg = wSum > 0.001
		? (pC * (2.0 * wetMaskC) +
			(pL * mL + pR * mR + pU * mU + pD * mD) * 2.0 +
			(pTL * mTL + pTR * mTR + pBL * mBL + pBR * mBR)) / wSum
		: pC;

	vec4 nextP = pC;
	if (wetMaskC > 0.001) {
		float advMix = clamp((0.20 + 0.30 * uBleedSpeed) * advWet, 0.0, 0.50);
		float diffRate = clamp((0.22 + 0.36 * uBleedSpeed) * wetMaskC, 0.0, 0.54);
		nextP = mix(mix(pC, advP, advMix), pWetAvg, diffRate);
		nextP.rgb = min(nextP.rgb, vec3(nextP.a));
	}

	// Contained capillary water spread: keeps painted puddle silhouette with gentle cotton-fiber feathering
	float wAvg = 0.25 * (wL + wR + wU + wD);
	float fiberWick = mix(0.65, 1.25, (1.0 - hC) * uPaperTooth + 0.5 * (1.0 - uPaperTooth));
	float spreadAmt = clamp((0.08 + 0.12 * uBleedSpeed) * fiberWick, 0.0, 0.24);
	// Only wick outward where neighbor is distinctly wet so dry paper never floods across whole canvas
	float wickTarget = max(wC.r, wAvg * (wC.r > 0.03 ? 0.992 : 0.92));
	float nextWVal = mix(wC.r, max(advW.r * 0.985, wickTarget), spreadAmt);
	if (uKeepWet == 0) {
		// Pure clean water without pigment evaporates gently so artists have time to switch brushes
		float dryBias = pC.a <= 0.005 ? 0.62 : 1.0;
		float thinBoost = 1.0 + smoothstep(0.24, 0.02, nextWVal) * 0.65;
		nextWVal = max(0.0, nextWVal - uEvapRate * thinBoost * dryBias);
	}
	outPigment = nextP;
	outWater = vec4(nextWVal, vel * 0.5 + 0.5, wC.a * 0.96);
}
`

/**
 * Composites dried layer pixels (uWorkTex) with live suspended wet pigment (uWetPigmentTex)
 * keeping organic wispy cloud washes + delicate paper-broken outer border coagulation,
 * PLUS a subtle live-only damp-paper sheen showing where clean water is wet (NEVER baked!).
 * Used BOTH for 120 FPS live preview (uFlipY == 1) AND for final Dry Now baking (uFlipY == 0)!
 */
export const WET_SIM_COMPOSITE_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uWorkTex;
uniform sampler2D uWetPigmentTex;
uniform sampler2D uWetWaterTex;
uniform sampler2D uPaperTex;
uniform sampler2D uPreviewWaterTex;
uniform vec2 uCanvasSize;
uniform float uPaperScale;
uniform float uPaperTooth;
uniform float uEdgePool;
uniform float uGranulation;
uniform float uGlazeTransparency;
uniform float uDepositFactor; // 1.0 for live preview / full Dry Now bake
uniform float uPreviewWaterAmt; // >0 while actively dragging Water Brush / Bloomer
uniform int uShowWaterSheen; // 1 = show live damp-paper sheen (preview only, never baked!)
uniform int uFlipY;

float sampleWaterTotal(vec2 uv) {
	float w = texture(uWetWaterTex, uv).r;
	if (uPreviewWaterAmt > 0.001) {
		float pw = texture(uPreviewWaterTex, uv).a * uPreviewWaterAmt;
		w = max(w, pw);
	}
	return clamp(w, 0.0, 1.0);
}

void main() {
	vec2 uv = uFlipY == 1 ? vec2(vUv.x, 1.0 - vUv.y) : vUv;
	vec4 baseP = texture(uWorkTex, uv);
	vec4 wetP = texture(uWetPigmentTex, uv);
	vec2 invSz = 1.0 / max(vec2(1.0), uCanvasSize);

	vec2 paperUv = (uv * uCanvasSize) / (256.0 * max(0.2, uPaperScale));
	float pH = uPaperTooth > 0.005 ? texture(uPaperTex, fract(paperUv)).r : 0.5;
	vec4 waterState = texture(uWetWaterTex, uv);
	float wTotal = sampleWaterTotal(uv);

	// 5-tap smooth pre-filter removes half-res texel stepping while preserving wispy feathered clouds
	vec2 rPre = invSz * 2.2;
	vec4 wetSmooth =
		wetP * 0.40 +
		(
			texture(uWetPigmentTex, uv + vec2(-rPre.x, 0.0)) +
			texture(uWetPigmentTex, uv + vec2( rPre.x, 0.0)) +
			texture(uWetPigmentTex, uv + vec2(0.0, -rPre.y)) +
			texture(uWetPigmentTex, uv + vec2(0.0,  rPre.y))
		) * 0.15;

	vec4 comp = baseP;
	float rimForGloss = 0.0;

	if (wetSmooth.a > 0.002) {
		vec2 flowVel = waterState.gb * 2.0 - 1.0;

		// Continuous organic outer border coagulation (delicate paper-broken tide edge)
		vec2 rNear = invSz * 4.0;
		vec2 rFar = invSz * 9.0;
		float aL = texture(uWetPigmentTex, uv + vec2(-rNear.x, 0.0)).a;
		float aR = texture(uWetPigmentTex, uv + vec2( rNear.x, 0.0)).a;
		float aU = texture(uWetPigmentTex, uv + vec2(0.0, -rNear.y)).a;
		float aD = texture(uWetPigmentTex, uv + vec2(0.0,  rNear.y)).a;
		float pFar = 0.25 * (
			texture(uWetPigmentTex, uv + vec2( rFar.x,  rFar.y) * 0.72).a +
			texture(uWetPigmentTex, uv + vec2(-rFar.x,  rFar.y) * 0.72).a +
			texture(uWetPigmentTex, uv + vec2( rFar.x, -rFar.y) * 0.72).a +
			texture(uWetPigmentTex, uv + vec2(-rFar.x, -rFar.y) * 0.72).a
		);

		vec2 inwardGrad = vec2(aR - aL, aD - aU);
		float gradMag = length(inwardGrad);
		vec2 outwardN = gradMag > 0.002 ? (-inwardGrad / gradMag) : vec2(0.0);
		vec2 pushBias = length(flowVel) > 0.05 ? normalize(flowVel + vec2(0.0, 0.25)) : vec2(0.0, 1.0);
		float edgeAlign = dot(outwardN, pushBias);
		float pushedSide = max(0.0, edgeAlign);
		float oppositeSide = max(0.0, -edgeAlign);

		float relDrop = max(0.0, wetSmooth.a - pFar * 0.88) / max(0.14, wetSmooth.a);
		float paperRimBreak = mix(1.0, 0.55 + 0.75 * (1.0 - pH), uPaperTooth * 0.8);
		float rim = smoothstep(0.05, 0.42, relDrop) * (1.0 - smoothstep(0.28, 0.75, pFar)) * paperRimBreak;
		rimForGloss = rim;
		float rimFactor = rim * uEdgePool * (0.72 + pushedSide * 0.65) * (1.0 - oppositeSide * 0.55);

		float valley = (1.0 - pH) * uGranulation * uPaperTooth * 0.42;
		float peakLift = smoothstep(0.62, 0.96, pH) * uGranulation * uPaperTooth * 0.22;
		float density = clamp(1.0 + rimFactor * 0.92 + valley - peakLift - oppositeSide * 0.14, 0.30, 1.72);

		vec3 sRgb = clamp(wetSmooth.rgb / wetSmooth.a, 0.0, 1.0);
		vec3 beerRgb = pow(max(sRgb, vec3(0.01)), vec3(mix(1.0, density, 0.52)));
		vec3 softConcRgb = mix(sRgb, sRgb * (0.64 + 0.28 * sRgb), clamp((density - 1.0) * 0.85, 0.0, 0.65));
		sRgb = density > 1.0 ? mix(beerRgb, softConcRgb, 0.55) : sRgb;

		float rimAlphaLift = rimFactor * (0.05 + 0.20 * wetSmooth.a) * uDepositFactor;
		float sA = clamp(wetSmooth.a * uDepositFactor * mix(0.84, 1.24, clamp((density - 0.35) / 1.35, 0.0, 1.0)) + rimAlphaLift, 0.0, 0.92);

		float outA = sA + baseP.a * (1.0 - sA);
		if (outA > 0.0005) {
			vec3 outRgb;
			if (baseP.a > 0.02) {
				vec3 bRgb = clamp(baseP.rgb / baseP.a, 0.0, 1.0);
				vec3 glazed = bRgb * mix(vec3(1.0), sRgb, clamp(sA * (0.8 + 0.32 * uGlazeTransparency), 0.0, 1.0));
				vec3 overRgb = (sRgb * sA + baseP.rgb * (1.0 - sA)) / outA;
				outRgb = mix(overRgb, glazed, clamp((sA * baseP.a) / max(1e-4, outA) * uGlazeTransparency, 0.0, 0.88));
			} else {
				outRgb = sRgb;
			}
			comp = vec4(clamp(outRgb, 0.0, 1.0) * outA, outA);
		}
	}

	// Live-only physical damp-paper sheen (shows exact pre-wetted puddles; NEVER baked when uFlipY == 0!)
	if (uFlipY == 1 && uShowWaterSheen == 1 && wTotal > 0.025) {
		vec2 wOff = invSz * 4.5;
		float wL = sampleWaterTotal(uv + vec2(-wOff.x, 0.0));
		float wR = sampleWaterTotal(uv + vec2( wOff.x, 0.0));
		float wU = sampleWaterTotal(uv + vec2(0.0, -wOff.y));
		float wD = sampleWaterTotal(uv + vec2(0.0,  wOff.y));
		float wEdge = clamp(length(vec2(wR - wL, wD - wU)) * 2.4, 0.0, 1.0);
		float wPresence = smoothstep(0.025, 0.36, wTotal);
		float tooth = mix(0.85, 0.65 + 0.65 * (1.0 - pH), uPaperTooth);
		// Cool water-slate specular glisten (zero purple — pure aqua-slate paper dampness)
		vec3 sheenRgb = mix(vec3(0.56, 0.75, 0.84), vec3(0.88, 0.96, 0.99), wEdge * 0.65 + pH * 0.35);
		float sheenA = clamp(wPresence * 0.13 * tooth + wEdge * 0.16 * wPresence, 0.0, 0.27);
		// Subtle glossy meniscus over pigmented areas, gentle cool-water glisten over bare paper
		float bareFactor = 1.0 - smoothstep(0.08, 0.55, comp.a);
		float effectiveSheenA = sheenA * (0.28 + 0.72 * bareFactor);
		float finalA = effectiveSheenA + comp.a * (1.0 - effectiveSheenA);
		if (finalA > 0.0005) {
			vec3 finalRgb = (sheenRgb * effectiveSheenA + comp.rgb * (1.0 - effectiveSheenA)) / finalA;
			finalRgb = clamp(finalRgb + vec3(0.025 * wPresence * max(rimForGloss, wEdge * 0.6)), 0.0, 1.0);
			comp = vec4(finalRgb * finalA, finalA);
		}
	}

	outColor = comp;
}
`
