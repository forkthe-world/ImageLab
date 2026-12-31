// WebGL2 GLSL ES 3.00 Shaders
// ----------------------------
// Description: Fullscreen quad vertex shader, 12-blend + 3D-relight layer shader,
// Vogel-disk DoF bokeh + fog + channel inspection post shader, and artboard present shader.

// Shared 32-Mode Color/Math/Perceptual GLSL ES 3.00 Blend Engine
// Indices 0..11 locked to legacy modes; 12..25 Photoshop/PSD classics; 26..31 modern perceptual/physical.
// Porter-Duff / Geometry modes 32 (erase), 33 (behind), 34 (depth-intersect) are handled at compositing time.
export const BLEND_ENGINE_GLSL = `
float bndLum(vec3 c) {
	return dot(c, vec3(0.299, 0.587, 0.114));
}

float bndSat(vec3 c) {
	return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
}

vec3 bndClipColor(vec3 c) {
	float l = bndLum(c);
	float mn = min(c.r, min(c.g, c.b));
	float mx = max(c.r, max(c.g, c.b));
	if (mn < 0.0) c = vec3(l) + ((c - vec3(l)) * l) / max(l - mn, 1e-4);
	if (mx > 1.0) c = vec3(l) + ((c - vec3(l)) * (1.0 - l)) / max(mx - l, 1e-4);
	return clamp(c, 0.0, 1.0);
}

vec3 bndSetLum(vec3 c, float l) {
	return bndClipColor(c + vec3(l - bndLum(c)));
}

vec3 bndSetSat(vec3 c, float s) {
	float mn = min(c.r, min(c.g, c.b));
	float mx = max(c.r, max(c.g, c.b));
	float d = mx - mn;
	if (d <= 1e-5) return vec3(0.0);
	return ((c - vec3(mn)) * s) / d;
}

vec3 bndSrgbToLin(vec3 c) {
	vec3 v = max(c, vec3(0.0));
	return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), v));
}

vec3 bndLinToSrgb(vec3 c) {
	vec3 v = clamp(c, 0.0, 1.0);
	return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), v));
}

vec3 bndLinToOklab(vec3 rgb) {
	float l = pow(max(0.0, 0.4122214708 * rgb.r + 0.5363325363 * rgb.g + 0.0514459929 * rgb.b), 1.0 / 3.0);
	float m = pow(max(0.0, 0.2119034982 * rgb.r + 0.6806995451 * rgb.g + 0.1073969566 * rgb.b), 1.0 / 3.0);
	float s = pow(max(0.0, 0.0883024619 * rgb.r + 0.2817188376 * rgb.g + 0.6299787005 * rgb.b), 1.0 / 3.0);
	return vec3(
		0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
		1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
		0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
	);
}

vec3 bndOklabToLin(vec3 lab) {
	float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
	float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
	float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
	float l = l_ * l_ * l_;
	float m = m_ * m_ * m_;
	float s = s_ * s_ * s_;
	return vec3(
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
	);
}

vec3 bndOklabGamutClamp(float L, vec2 ab) {
	vec3 rgb = bndOklabToLin(vec3(L, ab));
	if (min(rgb.r, min(rgb.g, rgb.b)) >= 0.0 && max(rgb.r, max(rgb.g, rgb.b)) <= 1.0) {
		return rgb;
	}
	vec3 safeRgb = bndOklabToLin(vec3(L, 0.0, 0.0));
	float lo = 0.0;
	float hi = 1.0;
	for (int i = 0; i < 10; i++) {
		float mid = 0.5 * (lo + hi);
		vec3 t = bndOklabToLin(vec3(L, ab * mid));
		if (min(t.r, min(t.g, t.b)) >= 0.0 && max(t.r, max(t.g, t.b)) <= 1.0) {
			lo = mid;
			safeRgb = t;
		} else {
			hi = mid;
		}
	}
	return clamp(safeRgb, 0.0, 1.0);
}

vec4 bndKmRefl(vec3 lin) {
	return clamp(vec4(lin.r, lin.r * 0.42 + lin.g * 0.58, lin.g * 0.65 + lin.b * 0.35, lin.b), vec4(0.008), vec4(0.992));
}

vec3 bndPigmentMixRaw(vec3 b, vec3 s) {
	vec4 rB = bndKmRefl(bndSrgbToLin(b));
	vec4 rS = bndKmRefl(bndSrgbToLin(s));
	vec4 kB = ((vec4(1.0) - rB) * (vec4(1.0) - rB)) / (2.0 * rB);
	vec4 kS = ((vec4(1.0) - rS) * (vec4(1.0) - rS)) / (2.0 * rS);
	vec4 kM = 0.5 * (kB + kS);
	vec4 rM = vec4(1.0) + kM - sqrt(kM * kM + 2.0 * kM);
	float outR = rM.x;
	float outG = clamp(rM.y * 0.55 + rM.z * 0.55 - outR * 0.05 - rM.w * 0.05, 0.0, 1.0);
	float outB = rM.w;
	return bndLinToSrgb(vec3(outR, outG, outB));
}

vec3 bndPigmentMix(vec3 b, vec3 s) {
	if (length(b - s) < 0.008) {
		return mix(b, s, 0.5);
	}
	vec3 raw = bndPigmentMixRaw(b, s);
	vec3 idB = bndPigmentMixRaw(b, b);
	vec3 idS = bndPigmentMixRaw(s, s);
	return clamp(raw - 0.5 * ((idB - b) + (idS - s)), 0.0, 1.0);
}

vec3 applyBlend(vec3 b, vec3 s, int mode) {
	if (mode == 1) return b * s; // multiply
	if (mode == 2) return 1.0 - (1.0 - b) * (1.0 - s); // screen
	if (mode == 3) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b)); // overlay
	if (mode == 4) return min(b, s); // darken
	if (mode == 5) return max(b, s); // lighten
	if (mode == 6) return min(vec3(1.0), b / max(vec3(0.001), 1.0 - s)); // color-dodge
	if (mode == 7) return 1.0 - min(vec3(1.0), (1.0 - b) / max(vec3(0.001), s)); // color-burn
	if (mode == 8) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s)); // hard-light
	if (mode == 9) { // soft-light
		vec3 d = mix(sqrt(max(b, vec3(0.0))), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25)));
		vec3 lo = b - (1.0 - 2.0 * s) * b * (1.0 - b);
		vec3 hi = b + (2.0 * s - 1.0) * (d - b);
		return mix(lo, hi, step(0.5, s));
	}
	if (mode == 10) return abs(b - s); // difference
	if (mode == 11) return b + s - 2.0 * b * s; // exclusion
	if (mode == 12) return max(b + s - vec3(1.0), vec3(0.0)); // linear-burn
	if (mode == 13) return bndLum(s) < bndLum(b) ? s : b; // darker-color
	if (mode == 14) return min(b + s, vec3(1.0)); // linear-dodge (add)
	if (mode == 15) return bndLum(s) > bndLum(b) ? s : b; // lighter-color
	if (mode == 16) { // vivid-light
		vec3 burn = 1.0 - min(vec3(1.0), (1.0 - b) / max(vec3(0.001), 2.0 * s));
		vec3 dodge = min(vec3(1.0), b / max(vec3(0.001), 2.0 * (1.0 - s)));
		return mix(burn, dodge, step(0.5, s));
	}
	if (mode == 17) return clamp(b + 2.0 * s - vec3(1.0), 0.0, 1.0); // linear-light
	if (mode == 18) return mix(min(b, 2.0 * s), max(b, 2.0 * s - vec3(1.0)), step(0.5, s)); // pin-light
	if (mode == 19) return step(vec3(1.0), b + s); // hard-mix
	if (mode == 20) return max(b - s, vec3(0.0)); // subtract
	if (mode == 21) return clamp(b / max(s, vec3(0.001)), 0.0, 1.0); // divide
	if (mode == 22) return bndSetLum(bndSetSat(s, bndSat(b)), bndLum(b)); // hue
	if (mode == 23) return bndSetLum(bndSetSat(b, bndSat(s)), bndLum(b)); // saturation
	if (mode == 24) return bndSetLum(s, bndLum(b)); // color
	if (mode == 25) return bndSetLum(b, bndLum(s)); // luminosity
	if (mode == 26) return clamp(b - s + vec3(0.5), 0.0, 1.0); // grain-extract
	if (mode == 27) return clamp(b + s - vec3(0.5), 0.0, 1.0); // grain-merge
	if (mode == 28) { // oklab-color
		vec3 bLab = bndLinToOklab(bndSrgbToLin(b));
		vec3 sLab = bndLinToOklab(bndSrgbToLin(s));
		return bndLinToSrgb(bndOklabGamutClamp(bLab.x, sLab.yz));
	}
	if (mode == 29) { // oklab-luminosity
		vec3 bLab = bndLinToOklab(bndSrgbToLin(b));
		vec3 sLab = bndLinToOklab(bndSrgbToLin(s));
		return bndLinToSrgb(bndOklabGamutClamp(sLab.x, bLab.yz));
	}
	if (mode == 30) return bndPigmentMix(b, s); // spectral pigment-mix
	if (mode == 31) { // scene-linear optical glow (add + soft filmic shoulder)
		vec3 sum = bndSrgbToLin(b) + bndSrgbToLin(s);
		vec3 d = max(sum - vec3(0.8), vec3(0.0));
		vec3 rolled = vec3(0.8) + (vec3(0.2) * d) / (d + vec3(0.25));
		return bndLinToSrgb(mix(sum, rolled, step(vec3(0.8), sum)));
	}
	return s; // normal / alpha / depth-intersect
}
`

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;

const vec2 QUAD[6] = vec2[6](
	vec2(-1.0, -1.0),
	vec2( 1.0, -1.0),
	vec2(-1.0,  1.0),
	vec2(-1.0,  1.0),
	vec2( 1.0, -1.0),
	vec2( 1.0,  1.0)
);

out vec2 vFboUv;
out vec2 vTopUv;

void main() {
	vec2 pos = QUAD[gl_VertexID];
	vFboUv = pos * 0.5 + 0.5;
	vTopUv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
	gl_Position = vec4(pos, 0.0, 1.0);
}
`

export const LAYER_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uMaskTex;
uniform sampler2D uNormalTex;
uniform sampler2D uDepthTex;
uniform sampler2D uSegTex;
uniform sampler2D uShadowTex0;
uniform sampler2D uShadowTex1;
uniform sampler2D uAlbedoTex;
uniform sampler2D uRoughnessTex;
uniform sampler2D uMetallicTex;
uniform sampler2D uAoTex;
uniform sampler2D uEmissiveTex;
uniform sampler2D uClipBaseTex;
uniform sampler2D uCurveLutTex;
uniform sampler2D uSceneDepthTex;
uniform int uHasSceneDepth;

uniform vec2 uArtboardSize;
uniform vec4 uFboRect;
uniform vec4 uLayerSubUv;
uniform vec4 uMaskSubUv;
uniform vec4 uClipBaseSubUv;
uniform float uArtboardAspect;
uniform mat3 uLayerMatInv;
uniform mat3 uClipBaseMatInv;
uniform int uHasClipBase;
uniform mat2 uNormalRotMat;
uniform float uOpacity;
uniform int uBlendMode;
uniform int uIsAdjustment;
uniform int uHasMask;
uniform int uMaskMode;
uniform int uMaskInverted;
uniform float uMaskFeather;
uniform float uMaskDensity;
uniform int uMaskDisabled;
uniform int uMaskRubylith;
uniform int uHasNormal;
uniform int uHasDepth;
uniform int uHasSeg;
uniform int uHasAlbedo;
uniform int uHasRoughness;
uniform int uHasMetallic;
uniform int uHasAo;
uniform int uHasEmissive;
uniform int uBumpFromDepth;
uniform vec2 uDepthTexelSize;

// Color & Darkroom adjustments
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uTemperature;
uniform float uTint;
uniform float uVignette;
uniform float uHighlights;
uniform float uShadows;
uniform float uWhites;
uniform float uBlacks;
uniform float uClarity;
uniform float uDehaze;
uniform vec2 uShadowTint;
uniform vec2 uMidtoneTint;
uniform vec2 uHighlightTint;
uniform int uHasCurveLut;
// Extended Adjustment Layer uniforms (Levels, Vibrance, B&W, Photo Filter, Gradient Map, Invert/Threshold/Posterize)
uniform vec4 uAdjLevelsVib; // x=black, y=gamma, z=white, w=vibrance
uniform vec4 uAdjStylize;   // x=invert(0/1), y=threshold(0..1), z=posterize(0/2..24), w=bwEnabled(0/1)
uniform vec4 uAdjPhotoBw;   // x=photoFilterDensity, y=bwFilterRad, z=gradientMapEnabled(0/1), w=0
uniform vec3 uAdjPhotoColor;
uniform vec3 uAdjGradShadow;
uniform vec3 uAdjGradMid;
uniform vec3 uAdjGradHigh;

// 2.5D parallax
uniform float uParallaxEnabled;
uniform vec2 uParallaxOffset;
uniform float uLayerZDepth;

// 3D Relighting (up to 6 lights, Cook-Torrance GGX PBR + Clearcoat + SSS + Raymarched Self-Shadows)
uniform float uRelightEnabled;
uniform int uHasImpastoSheen;
uniform float uAmbientIntensity;
uniform vec3 uAmbientColor;
uniform float uRoughness;
uniform float uMetallic;
uniform float uNormalStrength;
uniform int uFlipNormalX;
uniform int uFlipNormalY;
uniform float uDepthHeightScale;
uniform float uLayerDepthSpread;
uniform float uLayerRelightIntensity;
uniform int uHasShadowMap;
uniform float uShadowStrength;
uniform int uToneMapper; // 0=aces, 1=agx, 2=pbr-neutral, 3=reinhard, 4=linear
uniform float uClearcoat;
uniform float uClearcoatRoughness;
uniform float uSubsurface;
uniform vec3 uSubsurfaceColor;
uniform float uMicroBump;
uniform vec2 uLayerTexelSize;
uniform float uSelfShadowStrength;
uniform float uLightLayerMask[6];
uniform int uLightCount;
uniform vec4 uLightPosKind[6];   // xyz = norm(0..1, 0..1, z), w = kind (0=point, 1=dir, 2=rim)
uniform vec4 uLightColorInt[6];  // rgb = color, w = intensity
uniform vec4 uLightSpecRad[6];   // x = radius, y = specular

// Channel inspection override
uniform int uInspectChannel; // 0=composite, 1=alpha, 2=normals, 3=depth, 4=mask, 5=segmentation, 6=albedo
uniform int uDepthColormap;  // 0=grayscale, 1=relief
uniform int uNormalDiag;     // 0=off, 1=edge/validity overlay
uniform int uInspectSolo;    // 0=all mapped layers, 1=selected layer only
uniform float uInspectOpacity;
uniform float uDelightStrength;

// Per-map UV alignment transforms: xy = offset, zw = scale
uniform vec4 uNormalUvXform;
uniform vec4 uDepthUvXform;
uniform vec4 uSegUvXform;
uniform vec4 uAlbedoUvXform;

// Scene-referred linear Camera RAW develop uniforms (active when uIsRawLinear == 1)
uniform int uIsRawLinear;
uniform vec3 uRawWbGain;
uniform vec4 uRawToneA; // x=exposureEv, y=contrast, z=highlights, w=shadowLift
uniform vec4 uRawToneB; // x=whites, y=blacks, z=highlightRecovery, w=highlightRolloff
uniform vec4 uRawPresence; // x=dehaze, y=vibrance, z=saturation, w=profileStrength
uniform int uRawProfile; // 0=atelier-natural, 1=filmic-agx, 2=portrait-skin, 3=landscape-vivid, 4=classic-chrome, 5=camera-standard, 6=flat-linear, 7=monochrome
uniform float uRawMonoFilterRad;
uniform vec4 uRawOptics; // x=lensDistortion, y=caRedCyan, z=caBlueYellow, w=lensVignette
uniform vec4 uRawDetail; // x=chromaDenoise, y=lumaDenoise, z=sharpen, w=sharpenMask
uniform mat3 uRawCalibMat;
uniform int uRawHslActive;
uniform vec3 uRawHsl[8];

vec2 applyMapUv(vec2 uv, vec4 xform) {
	return (uv - vec2(0.5) - xform.xy) / max(xform.zw, vec2(0.05)) + vec2(0.5);
}

bool inUnitUv(vec2 uv) {
	return uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
}

vec3 srgbToLinear(vec3 c) {
	vec3 v = max(c, vec3(0.0));
	vec3 lo = v / 12.92;
	vec3 hi = pow((v + 0.055) / 1.055, vec3(2.4));
	return mix(lo, hi, step(vec3(0.04045), v));
}

vec3 linearToSrgb(vec3 c) {
	vec3 v = clamp(c, vec3(0.0), vec3(1.0));
	vec3 lo = v * 12.92;
	vec3 hi = 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055;
	return mix(lo, hi, step(vec3(0.0031308), v));
}

vec3 rawFilmicShoulder(vec3 x, float knee, float denom) {
	vec3 d = max(x - vec3(knee), vec3(0.0));
	vec3 rolled = vec3(knee) + (vec3(1.0 - knee) * d) / (d + vec3(denom));
	return mix(x, rolled, step(vec3(knee), x));
}

vec3 rawRgbToHsv(vec3 c) {
	vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
	vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
	vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
	float d = q.x - min(q.w, q.y);
	float e = 1e-5;
	return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 rawHsvToRgb(vec3 c) {
	vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
	return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

vec3 toneMapACES(vec3 x) {
	vec3 v = max(x, vec3(0.0)) * 0.78;
	return clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), vec3(0.0), vec3(1.0));
}

vec3 agxDefaultContrastApprox(vec3 x) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 toneMapAgX(vec3 rgb) {
	const mat3 inset = mat3(
		0.842479062253094, 0.0423282422610123, 0.0423756549057051,
		0.0784335999999992, 0.878468636469772, 0.0784336,
		0.0792237451477643, 0.0791661274605434, 0.879142973793104
	);
	const mat3 outset = mat3(
		1.19687900512017, -0.0528968517574562, -0.0529716355144438,
		-0.0980208811401368, 1.15190312990417, -0.0980434501171241,
		-0.0990297440797205, -0.0989611768448433, 1.15107367264116
	);
	vec3 val = inset * max(rgb, vec3(1e-6));
	const float minEv = -12.47393;
	const float maxEv = 4.026069;
	val = clamp((log2(max(val, vec3(1e-6))) - minEv) / (maxEv - minEv), 0.0, 1.0);
	val = agxDefaultContrastApprox(val);
	val = clamp(outset * val, 0.0, 1.0);
	return srgbToLinear(val);
}

vec4 sampleRawOpticalUv(vec2 uv) {
	vec2 p = uv - vec2(0.5);
	float r2 = dot(p, p) * 4.0;
	vec2 baseUv = uv;
	float distK = uRawOptics.x;
	if (abs(distK) > 0.001) {
		float scale = distK < 0.0 ? (1.0 / (1.0 - distK * 0.24)) : 1.0;
		float warp = 1.0 + distK * 0.28 * r2;
		baseUv = vec2(0.5) + p * warp * scale;
	}
	if (baseUv.x < 0.0 || baseUv.x > 1.0 || baseUv.y < 0.0 || baseUv.y > 1.0) {
		return vec4(0.0);
	}
	vec4 cG = texture(uLayerTex, baseUv);
	if (abs(uRawOptics.y) > 0.001 || abs(uRawOptics.z) > 0.001) {
		vec2 caR = clamp(baseUv + p * (uRawOptics.y * 0.016 * r2), vec2(0.0), vec2(1.0));
		vec2 caB = clamp(baseUv + p * (uRawOptics.z * 0.016 * r2), vec2(0.0), vec2(1.0));
		float rCh = texture(uLayerTex, caR).r;
		float bCh = texture(uLayerTex, caB).b;
		return vec4(rCh, cG.g, bCh, cG.a);
	}
	return cG;
}

vec3 applyRawLinearDevelop(vec3 linRgb, vec2 uv) {
	vec3 c = max(linRgb, vec3(0.0));
	const vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);

	// 1. Fast 5-tap linear sensor chroma & luma denoise + edge-masked sharpening
	if (uRawDetail.x > 0.001 || uRawDetail.y > 0.001 || uRawDetail.z > 0.001) {
		vec2 ts = max(uLayerTexelSize, vec2(1e-4));
		vec3 nL = max(texture(uLayerTex, clamp(uv - vec2(ts.x, 0.0), 0.0, 1.0)).rgb, vec3(0.0));
		vec3 nR = max(texture(uLayerTex, clamp(uv + vec2(ts.x, 0.0), 0.0, 1.0)).rgb, vec3(0.0));
		vec3 nU = max(texture(uLayerTex, clamp(uv - vec2(0.0, ts.y), 0.0, 1.0)).rgb, vec3(0.0));
		vec3 nD = max(texture(uLayerTex, clamp(uv + vec2(0.0, ts.y), 0.0, 1.0)).rgb, vec3(0.0));
		vec3 avg = (c * 2.0 + nL + nR + nU + nD) / 6.0;

		float yC = dot(c, lumaW);
		float yAvg = dot(avg, lumaW);
		float edgeDiff = abs(yC - yAvg) / max(0.03, yC + 0.05);
		float edgeKeep = exp(-edgeDiff * edgeDiff * 14.0);

		if (uRawDetail.x > 0.001) {
			vec3 chromaC = c - vec3(yC);
			vec3 chromaAvg = avg - vec3(yAvg);
			c = vec3(yC) + mix(chromaC, chromaAvg, clamp(uRawDetail.x, 0.0, 1.0) * 0.85);
		}
		if (uRawDetail.y > 0.001) {
			float yNew = mix(yC, yAvg, clamp(uRawDetail.y, 0.0, 1.0) * 0.75 * edgeKeep);
			float ratio = yC > 1e-4 ? yNew / yC : 1.0;
			c *= clamp(ratio, 0.5, 1.8);
		}
		if (uRawDetail.z > 0.001) {
			vec3 detail = c - avg;
			float grad = length(nR - nL) + length(nD - nU);
			float edgeMask = mix(1.0, smoothstep(0.025, 0.16, grad / max(0.06, yC + 0.06)), clamp(uRawDetail.w, 0.0, 1.0));
			c = max(c + detail * clamp(uRawDetail.z, 0.0, 1.0) * 1.2 * edgeMask, vec3(0.0));
		}
	}

	// 2. Optical lens vignette compensation in linear light
	if (abs(uRawOptics.w) > 0.001) {
		vec2 dv = (uv - vec2(0.5)) * 2.0;
		float r2 = min(2.0, dot(dv, dv));
		c *= max(0.15, 1.0 + uRawOptics.w * 0.55 * r2);
	}

	// 3. Scene-referred WB gain + true photographic Exposure EV
	c *= uRawWbGain * exp2(clamp(uRawToneA.x, -5.0, 5.0));

	// 4. Camera RGB Primary Calibration Matrix (white-point preserving)
	c = max(uRawCalibMat * c, vec3(0.0));

	// 5. Physical linear Dehaze (airlight transmission in linear light)
	float dehaze = clamp(uRawPresence.x, -1.0, 1.0);
	if (abs(dehaze) > 0.001) {
		float darkCh = min(c.r, min(c.g, c.b));
		float airlight = min(0.42, darkCh * 0.85);
		if (dehaze > 0.0) {
			float k = dehaze * 0.58;
			float gain = 1.0 / max(0.42, 1.0 - k * 0.65);
			c = max((c - vec3(airlight * k)) * gain, vec3(0.0));
		} else {
			float veil = -dehaze * 0.14;
			c = c * (1.0 - veil) + vec3(veil);
		}
	}

	// 6. Linear Tone Suite: Blacks, Whites, Pivoted Contrast (18% grey), Bidirectional Highlights & Shadows
	float blacks = clamp(uRawToneB.y, -1.0, 1.0);
	if (abs(blacks) > 0.001) {
		float bOff = blacks * 0.045;
		float bSlope = 1.0 / max(0.55, 1.0 + bOff);
		c = max((c + vec3(bOff)) * bSlope, vec3(0.0));
	}

	float whites = clamp(uRawToneB.x, -1.0, 1.0);
	if (abs(whites) > 0.001) {
		float wGain = exp2(whites * 0.85);
		float lumaW0 = dot(c, lumaW);
		float wMask = smoothstep(0.22, 0.80, lumaW0);
		c *= 1.0 + (wGain - 1.0) * wMask;
	}

	float contrast = clamp(uRawToneA.y, -1.0, 1.0);
	if (abs(contrast) > 0.001) {
		float cPow = exp2(contrast * 0.65);
		c = vec3(0.18) * pow(max(c, vec3(1e-5)) / 0.18, vec3(cPow));
	}

	float hiAdj = clamp(uRawToneA.z, -1.0, 1.0);
	if (abs(hiAdj) > 0.001) {
		float lumaH = dot(c, lumaW);
		float hMask = smoothstep(0.28, 0.90, lumaH);
		c *= exp2(hiAdj * 1.15 * hMask);
	}

	float sh = clamp(uRawToneA.w, -1.0, 1.0);
	if (abs(sh) > 0.001) {
		float lumaS = dot(c, lumaW);
		float sWeight = exp(-lumaS * 8.5);
		float lift = sh >= 0.0 ? (1.0 + sh * 1.85 * sWeight) : max(0.18, 1.0 + sh * 0.78 * sWeight);
		c *= lift;
	}

	// 7. HDR >1.0 Soft-Knee Highlight Recovery + Filmic Chroma Desaturation Roll-off
	float rec = clamp(uRawToneB.z, 0.0, 1.0);
	if (rec > 0.001) {
		float peak = max(c.r, max(c.g, c.b));
		float knee = 0.72 - rec * 0.18;
		if (peak > knee) {
			float excess = peak - knee;
			float maxRoom = max(0.12, 1.0 - knee);
			float compressed = knee + (maxRoom * excess) / (excess + maxRoom / (1.0 + rec * 2.2));
			c *= compressed / max(peak, 1e-5);
		}
	}

	float rolloff = clamp(uRawToneB.w, 0.0, 1.0);
	if (rolloff > 0.001) {
		float peak = max(c.r, max(c.g, c.b));
		if (peak > 0.55) {
			float lumaR = dot(c, lumaW);
			float t = min(1.0, (peak - 0.55) / 0.95);
			float desat = t * t * rolloff * 0.78;
			c = mix(c, vec3(lumaR), desat);
		}
	}

	// 8. Skin-safe Linear Vibrance & Saturation
	float vib = clamp(uRawPresence.y, -1.0, 1.0);
	float sat = clamp(uRawPresence.z, -1.0, 1.0);
	if (abs(vib) > 0.001 || abs(sat) > 0.001) {
		float lumaV = dot(c, lumaW);
		float mx = max(c.r, max(c.g, c.b));
		float mn = min(c.r, min(c.g, c.b));
		float curSat = mx > 1e-4 ? (mx - mn) / mx : 0.0;
		float skinGuard = (c.r > c.g && c.g > c.b) ? 0.55 : 1.0;
		float satScale = max(0.0, 1.0 + sat + vib * (1.0 - curSat) * skinGuard * 0.85);
		c = max(vec3(lumaV) + (c - vec3(lumaV)) * satScale, vec3(0.0));
	}

	// 9. 8-Band Targeted HSL Color Mixer
	if (uRawHslActive == 1) {
		vec3 hsv = rawRgbToHsv(c);
		if (hsv.y > 0.02 && hsv.z > 1e-4) {
			const float centers[8] = float[8](0.0, 32.0, 62.0, 122.0, 178.0, 222.0, 262.0, 318.0);
			float hDeg = hsv.x * 360.0;
			float dH = 0.0;
			float dS = 0.0;
			float dL = 0.0;
			for (int i = 0; i < 8; i++) {
				vec3 adj = uRawHsl[i];
				float diff = abs(hDeg - centers[i]);
				if (diff > 180.0) diff = 360.0 - diff;
				if (diff < 42.0) {
					float w = 0.5 + 0.5 * cos((diff / 42.0) * 3.14159265);
					dH += adj.x * w;
					dS += adj.y * w;
					dL += adj.z * w;
				}
			}
			float satGate = min(1.0, hsv.y / 0.18);
			hsv.x = fract(hsv.x + (dH * 30.0 * satGate) / 360.0);
			hsv.y = clamp(hsv.y * (1.0 + dS * 0.85), 0.0, 1.0);
			hsv.z = max(0.0, hsv.z * exp2(dL * 0.65 * satGate));
			c = rawHsvToRgb(hsv);
		}
	}

	// 10. 8 Camera & Cinema Profiles blended by profileStrength (0..1.5)
	float pStr = clamp(uRawPresence.w, 0.0, 1.5);
	if (uRawProfile != 5 && pStr > 0.001) {
		vec3 p = c;
		if (uRawProfile == 0) {
			p = rawFilmicShoulder(c, 0.80, 0.20);
		} else if (uRawProfile == 1) {
			p = toneMapAgX(c);
		} else if (uRawProfile == 2) {
			p = rawFilmicShoulder(c * vec3(1.03, 1.01, 0.97), 0.76, 0.26);
			float lP = dot(p, lumaW);
			p = vec3(lP) + (p - vec3(lP)) * vec3(0.92, 0.95, 0.92);
		} else if (uRawProfile == 3) {
			float lV = dot(c, lumaW);
			vec3 punched = vec3(0.18) * pow(max(c, vec3(1e-5)) / 0.18, vec3(1.12));
			p = max(vec3(lV) + (punched - vec3(lV)) * vec3(1.18, 1.20, 1.24), vec3(0.0));
			p = rawFilmicShoulder(p, 0.82, 0.20);
		} else if (uRawProfile == 4) {
			float lC = dot(c, lumaW);
			vec3 cr = vec3(0.19) * pow(max(c, vec3(1e-5)) / 0.19, vec3(1.16));
			p = max(vec3(lC) + (cr - vec3(lC)) * vec3(0.84, 0.82, 0.88), vec3(0.0)) * vec3(1.03, 1.0, 0.96);
			p = rawFilmicShoulder(p, 0.78, 0.24);
		} else if (uRawProfile == 6) {
			p = log(vec3(1.0) + max(c, vec3(0.0)) * 3.5) / log(4.5);
		} else if (uRawProfile == 7) {
			float rad = uRawMonoFilterRad;
			float wR = max(0.05, 0.34 + 0.28 * cos(rad));
			float wG = max(0.05, 0.50 + 0.28 * cos(rad - 2.0944));
			float wB = max(0.05, 0.16 + 0.24 * cos(rad - 4.1888));
			float mono = (wR * c.r + wG * c.g + wB * c.b) / (wR + wG + wB);
			p = rawFilmicShoulder(vec3(mono), 0.82, 0.22);
		}
		c = max(c + (p - c) * pStr, vec3(0.0));
	}

	return linearToSrgb(c);
}

vec3 toneMapPbrNeutral(vec3 color) {
	color = max(color, vec3(0.0));
	const float startCompression = 0.8 - 0.04;
	const float desaturation = 0.15;
	float x = min(color.r, min(color.g, color.b));
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max(color.r, max(color.g, color.b));
	if (peak < startCompression) return clamp(color, 0.0, 1.0);
	const float d = 1.0 - startCompression;
	float newPeak = 1.0 - d * d / (peak + d - startCompression);
	color *= newPeak / max(peak, 1e-6);
	float g = 1.0 / (desaturation * (peak - newPeak) + 1.0);
	return clamp(mix(vec3(newPeak), color, g), 0.0, 1.0);
}

vec3 applyToneMap(vec3 x, int mode) {
	if (mode == 1) return toneMapAgX(x);
	if (mode == 2) return toneMapPbrNeutral(x);
	if (mode == 3) {
		vec3 v = max(x, vec3(0.0));
		return clamp(v / (vec3(1.0) + v), 0.0, 1.0);
	}
	if (mode == 4) return clamp(x, 0.0, 1.0);
	return toneMapACES(x);
}

vec3 depthToReliefRamp(float d) {
	float t = clamp(d, 0.0, 1.0);
	vec3 c0 = vec3(0.043, 0.086, 0.157); // #0b1628 deep navy
	vec3 c1 = vec3(0.114, 0.306, 0.847); // #1d4ed8 cobalt
	vec3 c2 = vec3(0.063, 0.725, 0.506); // #10b981 emerald
	vec3 c3 = vec3(0.961, 0.620, 0.043); // #f59e0b amber
	vec3 c4 = vec3(0.996, 0.953, 0.780); // #fef3c7 warm ivory
	if (t < 0.28) return mix(c0, c1, t / 0.28);
	if (t < 0.56) return mix(c1, c2, (t - 0.28) / 0.28);
	if (t < 0.82) return mix(c2, c3, (t - 0.56) / 0.26);
	return mix(c3, c4, (t - 0.82) / 0.18);
}

vec3 decodeLayerNormal(vec2 layerUv, out float nValidity, out vec4 nTexOut) {
	vec2 uv = applyMapUv(layerUv, uNormalUvXform);
	if (!inUnitUv(uv)) {
		nValidity = 0.0;
		nTexOut = vec4(0.5, 0.5, 1.0, 0.0);
		return vec3(0.0, 0.0, 1.0);
	}
	vec4 nTex = texture(uNormalTex, uv);
	nTexOut = nTex;
	vec3 rawN = nTex.rgb * 2.0 - 1.0;
	float rawLen = length(rawN);

	float alphaValid = smoothstep(0.25, 0.96, nTex.a);
	float lenValid = smoothstep(0.15, 0.55, rawLen);
	float zValid = smoothstep(-0.20, 0.12, rawN.z);
	nValidity = alphaValid * lenValid * zValid;

	vec3 safeRaw = rawLen > 0.001 ? rawN / rawLen : vec3(0.0, 0.0, 1.0);
	float nx = safeRaw.x * (uFlipNormalX == 1 ? -1.0 : 1.0);
	// Flip Y because OpenGL normal maps encode +Y up while screen +Y is down
	float ny = -safeRaw.y * (uFlipNormalY == 1 ? -1.0 : 1.0);
	float nz = max(0.08, safeRaw.z);

	vec3 localN = normalize(vec3(nx * uNormalStrength, ny * uNormalStrength, nz));
	localN = normalize(mix(vec3(0.0, 0.0, 1.0), localN, nValidity));
	return normalize(vec3(uNormalRotMat * localN.xy, localN.z));
}

float sampleDepthClamped(vec2 uv, float dCenter) {
	float dS = texture(uDepthTex, clamp(uv, vec2(0.0), vec2(1.0))).r;
	return abs(dS - dCenter) > 0.22 ? dCenter : dS;
}

vec3 sampleSobelDepthNormal(vec2 layerUv) {
	vec2 uv = applyMapUv(layerUv, uDepthUvXform);
	if (!inUnitUv(uv)) {
		return vec3(0.0, 0.0, 1.0);
	}
	float dC = texture(uDepthTex, uv).r;
	vec2 stepPx = uDepthTexelSize * 2.0;
	float dTL = sampleDepthClamped(uv + vec2(-stepPx.x, -stepPx.y), dC);
	float dTC = sampleDepthClamped(uv + vec2(0.0, -stepPx.y), dC);
	float dTR = sampleDepthClamped(uv + vec2(stepPx.x, -stepPx.y), dC);
	float dML = sampleDepthClamped(uv + vec2(-stepPx.x, 0.0), dC);
	float dMR = sampleDepthClamped(uv + vec2(stepPx.x, 0.0), dC);
	float dBL = sampleDepthClamped(uv + vec2(-stepPx.x, stepPx.y), dC);
	float dBC = sampleDepthClamped(uv + vec2(0.0, stepPx.y), dC);
	float dBR = sampleDepthClamped(uv + vec2(stepPx.x, stepPx.y), dC);

	float gx = (dTL + 2.0 * dML + dBL) - (dTR + 2.0 * dMR + dBR);
	float gy = (dTL + 2.0 * dTC + dTR) - (dBL + 2.0 * dBC + dBR);
	gx *= (uFlipNormalX == 1 ? -1.0 : 1.0);
	gy *= (uFlipNormalY == 1 ? -1.0 : 1.0);

	vec3 localN = normalize(vec3(gx * 1.45 * uNormalStrength, gy * 1.45 * uNormalStrength, 1.0));
	return normalize(vec3(uNormalRotMat * localN.xy, localN.z));
}

${BLEND_ENGINE_GLSL}

vec3 applyWheelShift(vec3 col, vec2 wheel, float weight) {
	if (abs(wheel.x) < 0.0001 && abs(wheel.y) < 0.0001) return col;
	float s = weight * 0.28;
	col.r += (wheel.x * 0.9 - wheel.y * 0.5) * s;
	col.g += wheel.y * 0.9 * s;
	col.b += (-wheel.x * 0.9 - wheel.y * 0.5) * s;
	return col;
}

vec3 applyGpuDelight(vec3 linRgb, vec2 uv, float strength) {
	float s = clamp(strength, 0.0, 1.0);
	if (s <= 0.001) return linRgb;
	float luma = max(0.001, dot(linRgb, vec3(0.2126, 0.7152, 0.0722)));
	vec2 r1 = max(uLayerTexelSize * 20.0, vec2(0.025));
	vec2 r2 = max(uLayerTexelSize * 64.0, vec2(0.085));
	float sumL = 0.0;
	for (int k = 0; k < 8; k++) {
		float ang = float(k) * 0.78539816;
		vec2 dir = vec2(cos(ang), sin(ang));
		vec2 uv1 = clamp(uv + dir * r1, vec2(0.001), vec2(0.999));
		vec2 uv2 = clamp(uv + dir * r2, vec2(0.001), vec2(0.999));
		vec3 t1 = uHasAlbedo == 1
			? srgbToLinear(texture(uAlbedoTex, clamp(applyMapUv(uv1, uAlbedoUvXform), 0.001, 0.999)).rgb)
			: srgbToLinear(texture(uLayerTex, uv1).rgb);
		vec3 t2 = uHasAlbedo == 1
			? srgbToLinear(texture(uAlbedoTex, clamp(applyMapUv(uv2, uAlbedoUvXform), 0.001, 0.999)).rgb)
			: srgbToLinear(texture(uLayerTex, uv2).rgb);
		sumL += dot(t1, vec3(0.2126, 0.7152, 0.0722)) * 0.45 + dot(t2, vec3(0.2126, 0.7152, 0.0722)) * 0.55;
	}
	float smoothLuma = clamp(sumL * 0.125, 0.06, 1.5);
	float targetMid = mix(smoothLuma, 0.36, 0.72);
	float retinexScale = clamp(targetMid / smoothLuma, 0.45, 3.2);
	float shadowLift = luma < 0.14 ? 1.0 + (0.14 - luma) * 2.2 : 1.0;
	float hiCompress = luma > 0.65 ? 0.65 + (luma - 0.65) * 0.45 : luma;
	float hiScale = luma > 0.65 ? hiCompress / luma : 1.0;
	float gain = retinexScale * shadowLift * hiScale;
	vec3 delit = clamp(linRgb * gain, vec3(0.0), vec3(1.0));
	return mix(linRgb, delit, s);
}

vec3 adjustColor(vec3 col, vec2 uv) {
	col *= exp2(uExposure);
	col = (col - 0.5) * (1.0 + uContrast) + 0.5;

	float blacks = uBlacks * 0.18;
	float whites = 1.0 + uWhites * 0.22;
	col = col * whites + blacks * (1.0 - clamp(col, 0.0, 1.0));

	float luma = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
	if (abs(uShadows) > 0.0005) {
		col += uShadows * 0.42 * smoothstep(0.58, 0.0, luma);
	}
	if (abs(uHighlights) > 0.0005) {
		col += uHighlights * 0.42 * smoothstep(0.42, 1.0, luma);
	}

	if (abs(uDehaze) > 0.0005) {
		float dh = uDehaze * 0.35;
		col = (col - 0.5) * (1.0 + dh) + 0.5 - dh * 0.08;
	}

	if (abs(uClarity) > 0.0005) {
		vec2 off = uLayerTexelSize * 2.5;
		float nL;
		if (uIsAdjustment == 1) {
			nL = (
				dot(texture(uBackdrop, clamp(vFboUv + vec2(off.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uBackdrop, clamp(vFboUv - vec2(off.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uBackdrop, clamp(vFboUv + vec2(0.0, off.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uBackdrop, clamp(vFboUv - vec2(0.0, off.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722))
			) * 0.25;
		} else {
			nL = (
				dot(texture(uLayerTex, clamp(uv + vec2(off.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uLayerTex, clamp(uv - vec2(off.x, 0.0), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uLayerTex, clamp(uv + vec2(0.0, off.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722)) +
				dot(texture(uLayerTex, clamp(uv - vec2(0.0, off.y), 0.0, 1.0)).rgb, vec3(0.2126, 0.7152, 0.0722))
			) * 0.25;
		}
		float curL = dot(col, vec3(0.2126, 0.7152, 0.0722));
		float midW = max(0.0, 4.0 * clamp(curL, 0.0, 1.0) * (1.0 - clamp(curL, 0.0, 1.0)));
		col += (curL - nL) * uClarity * 0.85 * midW;
	}

	luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
	col = mix(vec3(luma), col, 1.0 + uSaturation + uDehaze * 0.18);
	col.r += uTemperature * 0.14;
	col.b -= uTemperature * 0.14;
	col.g += uTint * 0.12;

	float cL = clamp(luma, 0.0, 1.0);
	col = applyWheelShift(col, uShadowTint, smoothstep(0.55, 0.0, cL));
	col = applyWheelShift(col, uMidtoneTint, max(0.0, 4.0 * cL * (1.0 - cL)));
	col = applyWheelShift(col, uHighlightTint, smoothstep(0.45, 1.0, cL));

	if (uHasCurveLut == 1) {
		vec3 c01 = clamp(col, 0.0, 1.0);
		const float lutScale = 255.0 / 256.0;
		const float lutBias = 0.5 / 256.0;
		col.r = texture(uCurveLutTex, vec2(c01.r * lutScale + lutBias, 0.5)).r;
		col.g = texture(uCurveLutTex, vec2(c01.g * lutScale + lutBias, 0.5)).g;
		col.b = texture(uCurveLutTex, vec2(c01.b * lutScale + lutBias, 0.5)).b;
	}

	col = clamp(col, 0.0, 1.0);

	// Levels (black point, white point, midtone gamma)
	if (uAdjLevelsVib.x > 0.0005 || uAdjLevelsVib.z < 0.9995 || abs(uAdjLevelsVib.y - 1.0) > 0.0005) {
		float lvB = clamp(uAdjLevelsVib.x, 0.0, 0.95);
		float lvW = max(lvB + 0.01, clamp(uAdjLevelsVib.z, 0.05, 1.0));
		float invG = 1.0 / max(0.2, min(3.0, uAdjLevelsVib.y));
		col = pow(clamp((col - vec3(lvB)) / (lvW - lvB), 0.0, 1.0), vec3(invG));
	}

	// Vibrance (skin-safe smart saturation)
	if (abs(uAdjLevelsVib.w) > 0.0005) {
		float mx = max(col.r, max(col.g, col.b));
		float mn = min(col.r, min(col.g, col.b));
		float satNow = mx - mn;
		float vLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
		float skinGuard = max(0.0, 1.0 - max(0.0, col.r - max(col.g, col.b)) * 1.4);
		float amt = uAdjLevelsVib.w * (1.0 - satNow) * (0.65 + 0.35 * skinGuard);
		col = clamp(mix(vec3(vLum), col, 1.0 + amt), 0.0, 1.0);
	}

	// Photo Filter (luminosity-preserving optical lens gel)
	if (uAdjPhotoBw.x > 0.0005) {
		float pfD = clamp(uAdjPhotoBw.x, 0.0, 1.0);
		float origL = dot(col, vec3(0.2126, 0.7152, 0.0722));
		vec3 tinted = col * (vec3(1.0 - pfD) + uAdjPhotoColor * (pfD * 1.35));
		float newL = max(0.0001, dot(tinted, vec3(0.2126, 0.7152, 0.0722)));
		float gain = 1.0 + (origL / newL - 1.0) * 0.75;
		col = clamp(tinted * gain, 0.0, 1.0);
	}

	// Black & White optical filter mix
	if (uAdjStylize.w > 0.5) {
		float rad = uAdjPhotoBw.y;
		float wR = max(0.05, 0.34 + 0.30 * cos(rad));
		float wG = max(0.05, 0.50 + 0.30 * cos(rad - 2.0944));
		float wB = max(0.05, 0.16 + 0.24 * cos(rad - 4.1888));
		float mono = clamp((wR * col.r + wG * col.g + wB * col.b) / (wR + wG + wB), 0.0, 1.0);
		col = vec3(mono);
	}

	// Gradient Map (3-stop shadow -> mid -> highlight ramp)
	if (uAdjPhotoBw.z > 0.5) {
		float gL = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
		col = gL < 0.5
			? mix(uAdjGradShadow, uAdjGradMid, gL * 2.0)
			: mix(uAdjGradMid, uAdjGradHigh, (gL - 0.5) * 2.0);
	}

	// Posterize
	if (uAdjStylize.z >= 1.5) {
		float steps = max(2.0, min(24.0, floor(uAdjStylize.z + 0.5))) - 1.0;
		col = floor(col * steps + 0.5) / steps;
	}

	// Threshold
	if (uAdjStylize.y > 0.005) {
		float tL = dot(col, vec3(0.2126, 0.7152, 0.0722));
		col = vec3(step(uAdjStylize.y, tL));
	}

	// Invert
	if (uAdjStylize.x > 0.5) {
		col = vec3(1.0) - col;
	}

	if (uVignette > 0.001) {
		float d = length(uv - 0.5) * 1.4142;
		col *= 1.0 - smoothstep(0.35, 1.1, d) * uVignette;
	}
	return clamp(col, 0.0, 1.0);
}

const vec2 MASK_VOGEL[12] = vec2[12](
	vec2(0.204, 0.000), vec2(-0.264, 0.240), vec2(0.037, -0.456), vec2(0.334, 0.429),
	vec2(-0.611, -0.124), vec2(0.528, -0.452), vec2(-0.125, 0.742), vec2(-0.488, -0.643),
	vec2(0.855, 0.102), vec2(-0.722, 0.567), vec2(0.188, -0.950), vec2(0.575, 0.835)
);

float sampleMaskValue(vec2 uv) {
	vec2 mUv = clamp((uv - uMaskSubUv.xy) / max(uMaskSubUv.zw, vec2(1e-5)), vec2(0.0), vec2(1.0));
	vec4 c = texture(uMaskTex, mUv);
	float raw = c.r * c.a;
	if (uMaskFeather > 0.1) {
		vec2 radUv = (uLayerTexelSize / max(uMaskSubUv.zw, vec2(1e-5))) * clamp(uMaskFeather, 0.0, 48.0);
		float acc = raw * 1.6;
		float wSum = 1.6;
		for (int i = 0; i < 12; i++) {
			vec2 sUv = clamp(mUv + MASK_VOGEL[i] * radUv, vec2(0.0), vec2(1.0));
			vec4 ms = texture(uMaskTex, sUv);
			float rLen = length(MASK_VOGEL[i]);
			float w = exp(-2.2 * rLen * rLen);
			acc += (ms.r * ms.a) * w;
			wSum += w;
		}
		raw = acc / wSum;
	}
	if (uMaskInverted == 1) raw = 1.0 - raw;
	return mix(1.0, clamp(raw, 0.0, 1.0), clamp(uMaskDensity, 0.0, 1.0));
}

vec4 porterDuffOver(vec4 bg, vec3 srcRgb, float srcA) {
	float outA = srcA + bg.a * (1.0 - srcA);
	vec3 outRgb = outA > 1e-5
		? (srcRgb * srcA + bg.rgb * bg.a * (1.0 - srcA)) / outA
		: vec3(0.0);
	return vec4(outRgb, outA);
}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);

	vec2 artPx = uFboRect.xy + vTopUv * uFboRect.zw;
	vec2 artUv = artPx / max(uArtboardSize, vec2(1.0));
	// Compute exact affine UV derivatives unconditionally before any branch/return so mipmapped
	// textures never hit non-uniform 2x2 quad LOD spikes (1px edge hairlines) on layer borders!
	vec2 artStepX = dFdx(artPx);
	vec2 artStepY = dFdy(artPx);
	vec2 invSubSpan = 1.0 / max(uLayerSubUv.zw, vec2(1e-5));
	vec2 layerGradX = (mat2(uLayerMatInv) * artStepX) * invSubSpan;
	vec2 layerGradY = (mat2(uLayerMatInv) * artStepY) * invSubSpan;
	vec2 clipInvSubSpan = 1.0 / max(uClipBaseSubUv.zw, vec2(1e-5));
	vec2 clipGradX = (mat2(uClipBaseMatInv) * artStepX) * clipInvSubSpan;
	vec2 clipGradY = (mat2(uClipBaseMatInv) * artStepY) * clipInvSubSpan;

	// Full-GPU Adjustment Layer Pass: grades accumulated backdrop directly with mask, clip, blend & opacity
	if (uIsAdjustment == 1) {
		float effMask = uHasMask == 1 ? sampleMaskValue(artUv) : 1.0;

		if (uInspectChannel != 0) {
			if (uInspectChannel == 4 && uHasMask == 1) {
				fragColor = vec4(vec3(effMask), 1.0);
				return;
			}
			fragColor = bg;
			return;
		}

		float clipAlpha = 1.0;
		if (uHasClipBase == 1) {
			vec3 clipP = uClipBaseMatInv * vec3(artPx, 1.0);
			if (clipP.x < 0.0 || clipP.x > 1.0 || clipP.y < 0.0 || clipP.y > 1.0) {
				clipAlpha = 0.0;
			} else {
				vec2 clipSampleUv = (clipP.xy - uClipBaseSubUv.xy) / max(uClipBaseSubUv.zw, vec2(1e-5));
				clipAlpha = (clipSampleUv.x < 0.0 || clipSampleUv.x > 1.0 || clipSampleUv.y < 0.0 || clipSampleUv.y > 1.0)
					? 0.0
					: textureGrad(uClipBaseTex, clipSampleUv, clipGradX, clipGradY).a;
			}
		}

		float rubylithOverlayA = 0.0;
		if (uMaskRubylith == 1 && uHasMask == 1 && uMaskDisabled == 0) {
			rubylithOverlayA = uMaskMode == 1 ? effMask * 0.44 : (1.0 - effMask) * 0.44;
		}

		float maskFactor = (uHasMask == 1 && uMaskMode == 0 && uMaskDisabled == 0) ? effMask : 1.0;
		float effWeight = clamp(uOpacity * maskFactor * clipAlpha, 0.0, 1.0);

		vec4 outCol = bg;
		if (bg.a > 0.001 && effWeight > 0.001) {
			vec3 graded = adjustColor(bg.rgb, artUv);
			vec3 blended = applyBlend(bg.rgb, graded, uBlendMode);
			outCol = vec4(mix(bg.rgb, blended, effWeight), bg.a);
		}
		if (rubylithOverlayA > 0.001) {
			outCol = porterDuffOver(outCol, vec3(0.88, 0.16, 0.18), rubylithOverlayA);
		}
		fragColor = outCol;
		return;
	}
	// 2.5D parallax shift using layer zDepth and optional per-pixel depth map
	if (uParallaxEnabled > 0.5 && uInspectChannel == 0) {
		float depthBoost = 1.0 - uLayerZDepth;
		artPx += uParallaxOffset * depthBoost;
	}

	vec3 mapped = uLayerMatInv * vec3(artPx, 1.0);
	vec2 layerUv = mapped.xy;

	if (layerUv.x < 0.0 || layerUv.x > 1.0 || layerUv.y < 0.0 || layerUv.y > 1.0) {
		fragColor = bg;
		return;
	}

	if (uParallaxEnabled > 0.5 && uHasDepth == 1 && uInspectChannel == 0) {
		vec2 pTexUv = (layerUv - uLayerSubUv.xy) / max(uLayerSubUv.zw, vec2(1e-5));
		float baseAlpha = (pTexUv.x < 0.0 || pTexUv.x > 1.0 || pTexUv.y < 0.0 || pTexUv.y > 1.0)
			? 0.0
			: textureGrad(uLayerTex, pTexUv, layerGradX, layerGradY).a;
		vec2 dUv = applyMapUv(layerUv, uDepthUvXform);
		float dSample = inUnitUv(dUv) ? texture(uDepthTex, dUv).r : 0.5;
		vec2 shiftArtPx = uParallaxOffset * (dSample - 0.5) * 0.55 * baseAlpha;
		layerUv = layerUv + mat2(uLayerMatInv) * shiftArtPx;
		if (layerUv.x < 0.0 || layerUv.x > 1.0 || layerUv.y < 0.0 || layerUv.y > 1.0) {
			fragColor = bg;
			return;
		}
	}

	vec2 layerTexUv = (layerUv - uLayerSubUv.xy) / max(uLayerSubUv.zw, vec2(1e-5));

	// Color layer textures are uploaded premultiplied so GPU bilinear/mipmap filtering is dark-fringe-free.
	// Linear RGBA16F RAW textures bypass clamping and enter optical lens + scene-referred RAW develop before sRGB transfer.
	vec4 src;
	if (uIsRawLinear == 1) {
		vec4 srcRaw = sampleRawOpticalUv(layerUv);
		src = vec4(applyRawLinearDevelop(srcRaw.rgb, layerUv), clamp(srcRaw.a, 0.0, 1.0));
	} else if (layerTexUv.x < 0.0 || layerTexUv.x > 1.0 || layerTexUv.y < 0.0 || layerTexUv.y > 1.0) {
		src = vec4(0.0);
	} else {
		vec4 srcRaw = textureGrad(uLayerTex, layerTexUv, layerGradX, layerGradY);
		src = vec4(srcRaw.a > 1e-4 ? clamp(srcRaw.rgb / srcRaw.a, 0.0, 1.0) : vec3(0.0), srcRaw.a);
	}
	float effMask = 1.0;
	if (uHasMask == 1) {
		effMask = sampleMaskValue(layerUv);
	}

	// Clean Channel Inspection Modes (bypass color grading, 3D relighting, and blend modes)
	if (uInspectChannel != 0) {
		if (uInspectChannel == 1) {
			float a = src.a * uOpacity;
			if (uHasMask == 1 && uMaskMode == 0 && uMaskDisabled == 0) a *= effMask;
			if (uInspectSolo == 1) {
				fragColor = vec4(vec3(a), 1.0);
				return;
			}
			if (a <= 0.001) {
				fragColor = bg;
				return;
			}
			float outA = max(bg.a, a);
			fragColor = vec4(vec3(outA), outA);
			return;
		}

		if (uInspectChannel == 2) {
			if (uHasNormal == 0) {
				fragColor = bg;
				return;
			}
			vec2 nUv = applyMapUv(layerUv, uNormalUvXform);
			float nValidity = 1.0;
			vec4 nTex = vec4(0.0);
			vec3 N = decodeLayerNormal(layerUv, nValidity, nTex);
			// Re-encode oriented screen normal in OpenGL preview colors (+X=R, +Yup=G, +Z=B)
			vec3 inspRgb = vec3(N.x * 0.5 + 0.5, -N.y * 0.5 + 0.5, N.z * 0.5 + 0.5);
			float outA = src.a;
			if (!inUnitUv(nUv) && src.a > 0.001) {
				inspRgb = mix(src.rgb, vec3(0.94, 0.24, 0.22), uNormalDiag == 1 ? 0.65 : 0.25);
			} else if (uNormalDiag == 1) {
				bool outsideCutout = src.a < 0.05 && nTex.a > 0.05;
				if (outsideCutout) {
					inspRgb = vec3(0.96, 0.62, 0.04);
					outA = max(src.a, nTex.a * 0.9);
				} else if (nValidity < 0.25 && src.a > 0.02) {
					inspRgb = mix(inspRgb, vec3(0.94, 0.24, 0.22), 0.85);
				} else if (nValidity < 0.85 && src.a > 0.02) {
					inspRgb = mix(inspRgb, vec3(0.96, 0.62, 0.04), 0.82);
				}
			}
			if (src.a > 0.001 && inUnitUv(nUv)) {
				inspRgb = mix(src.rgb, inspRgb, uInspectOpacity);
			}
			if (outA <= 0.001) {
				fragColor = bg;
				return;
			}
			fragColor = porterDuffOver(bg, inspRgb, outA);
			return;
		}

		if (uInspectChannel == 3) {
			if (uHasDepth == 0 || src.a <= 0.001) {
				fragColor = bg;
				return;
			}
			vec2 dUv = applyMapUv(layerUv, uDepthUvXform);
			vec3 inspRgb;
			if (!inUnitUv(dUv)) {
				inspRgb = mix(src.rgb, vec3(0.043, 0.086, 0.157), uInspectOpacity * 0.55);
			} else {
				float d = texture(uDepthTex, dUv).r;
				vec3 mapRgb = uDepthColormap == 1 ? depthToReliefRamp(d) : vec3(d);
				inspRgb = mix(src.rgb, mapRgb, uInspectOpacity);
			}
			float outA = src.a;
			fragColor = porterDuffOver(bg, inspRgb, outA);
			return;
		}

		if (uInspectChannel == 4) {
			if (uHasMask == 0) {
				fragColor = bg;
				return;
			}
			if (uMaskMode == 0) {
				// Photoshop-style crisp grayscale solo mask view (white = revealed, black = hidden)
				fragColor = vec4(vec3(effMask), 1.0);
				return;
			}
			vec3 inspRgb = mix(src.rgb, vec3(0.95, 0.22, 0.24), effMask * 0.65);
			float outA = max(src.a, effMask * 0.65);
			if (outA <= 0.001) {
				fragColor = bg;
				return;
			}
			fragColor = porterDuffOver(bg, inspRgb, outA);
			return;
		}

		if (uInspectChannel == 5) {
			if (uHasSeg == 0) {
				fragColor = bg;
				return;
			}
			vec2 sUv = applyMapUv(layerUv, uSegUvXform);
			if (!inUnitUv(sUv)) {
				if (src.a <= 0.001 || uInspectOpacity >= 0.99) {
					fragColor = bg;
					return;
				}
				vec3 dimRgb = src.rgb * 0.45;
				fragColor = porterDuffOver(bg, dimRgb, src.a);
				return;
			}
			vec4 seg = texture(uSegTex, sUv);
			float outA = seg.a > 0.01 ? seg.a : src.a;
			if (outA <= 0.001) {
				fragColor = bg;
				return;
			}
			vec3 inspRgb = src.a > 0.001 ? mix(src.rgb, seg.rgb, uInspectOpacity) : seg.rgb;
			fragColor = porterDuffOver(bg, inspRgb, outA);
			return;
		}

		if (uInspectChannel == 6) {
			if (src.a <= 0.001) {
				fragColor = bg;
				return;
			}
			vec3 mapRgb = src.rgb;
			if (uHasAlbedo == 1) {
				vec2 aUv = applyMapUv(layerUv, uAlbedoUvXform);
				mapRgb = inUnitUv(aUv) ? texture(uAlbedoTex, aUv).rgb : src.rgb * 0.45;
			} else {
				float prevStrength = max(uDelightStrength, 0.75);
				mapRgb = linearToSrgb(applyGpuDelight(srgbToLinear(src.rgb), layerUv, prevStrength));
			}
			vec3 inspRgb = mix(src.rgb, mapRgb, uInspectOpacity);
			fragColor = porterDuffOver(bg, inspRgb, src.a);
			return;
		}
	}

	float alpha = src.a * uOpacity;
	if (uHasMask == 1 && uMaskMode == 0 && uMaskDisabled == 0) {
		alpha *= effMask;
	}
	if (uHasClipBase == 1) {
		vec3 clipP = uClipBaseMatInv * vec3(artPx, 1.0);
		if (clipP.x < 0.0 || clipP.x > 1.0 || clipP.y < 0.0 || clipP.y > 1.0) {
			alpha = 0.0;
		} else {
			vec2 clipSampleUv = (clipP.xy - uClipBaseSubUv.xy) / max(uClipBaseSubUv.zw, vec2(1e-5));
			alpha *= (clipSampleUv.x < 0.0 || clipSampleUv.x > 1.0 || clipSampleUv.y < 0.0 || clipSampleUv.y > 1.0)
				? 0.0
				: textureGrad(uClipBaseTex, clipSampleUv, clipGradX, clipGradY).a;
		}
	}

	float rubylithOverlayA = 0.0;
	if (uMaskRubylith == 1 && uHasMask == 1 && uMaskDisabled == 0) {
		rubylithOverlayA = uMaskMode == 1 ? effMask * 0.44 : (1.0 - effMask) * 0.44;
	}

	if (alpha <= 0.001) {
		if (rubylithOverlayA > 0.001) {
			fragColor = porterDuffOver(bg, vec3(0.88, 0.16, 0.18), rubylithOverlayA);
			return;
		}
		fragColor = bg;
		return;
	}

	vec3 rgb = adjustColor(src.rgb, layerUv);

	// 3D Cook-Torrance GGX PBR Relighting (or Sobel depth bump fallback) in linear space
	if (uRelightEnabled > 0.5 && (uHasNormal == 1 || (uHasDepth == 1 && uBumpFromDepth == 1))) {
		const float PI = 3.14159265359;
		vec3 N;
		if (uHasNormal == 1) {
			float nValidity = 1.0;
			vec4 nTex = vec4(0.0);
			N = decodeLayerNormal(layerUv, nValidity, nTex);
		} else {
			N = sampleSobelDepthNormal(layerUv);
		}

		// Optional micro-bump whiteout blend from albedo luminance gradients
		if (uMicroBump > 0.001) {
			vec2 ts = max(uLayerTexelSize, vec2(1e-4));
			const vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
			float lL = dot(textureGrad(uLayerTex, clamp(layerTexUv - vec2(ts.x, 0.0), 0.0, 1.0), layerGradX, layerGradY).rgb, lumaW);
			float lR = dot(textureGrad(uLayerTex, clamp(layerTexUv + vec2(ts.x, 0.0), 0.0, 1.0), layerGradX, layerGradY).rgb, lumaW);
			float lU = dot(textureGrad(uLayerTex, clamp(layerTexUv - vec2(0.0, ts.y), 0.0, 1.0), layerGradX, layerGradY).rgb, lumaW);
			float lD = dot(textureGrad(uLayerTex, clamp(layerTexUv + vec2(0.0, ts.y), 0.0, 1.0), layerGradX, layerGradY).rgb, lumaW);
			vec2 microGrad = vec2((lL - lR) * (uFlipNormalX == 1 ? -1.0 : 1.0), (lU - lD) * (uFlipNormalY == 1 ? -1.0 : 1.0));
			vec2 rotGrad = uNormalRotMat * microGrad;
			N = normalize(vec3(N.xy + rotGrad * uMicroBump * 1.8, N.z));
		}

		vec2 surfDUv = applyMapUv(layerUv, uDepthUvXform);
		float surfD = (uHasDepth == 1 && inUnitUv(surfDUv)) ? texture(uDepthTex, surfDUv).r : 0.5;
		float layerBaseZ = (1.0 - clamp(uLayerZDepth, 0.0, 1.0)) * max(0.0, uLayerDepthSpread);
		float surfZ = layerBaseZ + (surfD - 0.5) * uDepthHeightScale;
		float edgeFade = smoothstep(0.05, 0.65, src.a);
		float edgeHalo = smoothstep(0.02, 0.45, src.a) * (1.0 - smoothstep(0.55, 0.99, src.a));

		float rough = clamp(uRoughness, 0.04, 1.0);
		if (uHasRoughness == 1) {
			rough = clamp(texture(uRoughnessTex, layerUv).r * (0.35 + rough * 1.3), 0.04, 1.0);
		}
		float metal = clamp(uMetallic, 0.0, 1.0);
		if (uHasMetallic == 1) {
			float texM = texture(uMetallicTex, layerUv).r;
			metal = clamp(metal > 0.01 ? texM * (0.4 + metal * 1.2) : texM, 0.0, 1.0);
		}
		float aoFactor = uHasAo == 1 ? mix(1.0, texture(uAoTex, layerUv).r, 0.85) : 1.0;
		// Floor alpha slightly so 8-bit AI-estimated normal maps avoid sub-pixel sparkle aliasing
		float a = max(0.045, rough * rough);
		float a2 = a * a;
		float coat = clamp(uClearcoat, 0.0, 1.0);
		float coatAlpha = max(0.045, clamp(uClearcoatRoughness, 0.04, 1.0) * clamp(uClearcoatRoughness, 0.04, 1.0));
		float coatA2 = coatAlpha * coatAlpha;
		float sss = clamp(uSubsurface, 0.0, 1.0);
		vec3 sssCol = srgbToLinear(uSubsurfaceColor);

		vec3 V = vec3(0.0, 0.0, 1.0);
		float ndotv = max(dot(N, V), 0.001);
		vec3 baseSrgb = rgb;
		if (uHasAlbedo == 1) {
			vec2 albUv = applyMapUv(layerUv, uAlbedoUvXform);
			if (inUnitUv(albUv)) {
				baseSrgb = adjustColor(texture(uAlbedoTex, albUv).rgb, layerUv);
			}
		}
		vec3 albedo = srgbToLinear(baseSrgb);
		if (uDelightStrength > 0.001) {
			albedo = applyGpuDelight(albedo, layerUv, uDelightStrength);
		}
		vec3 F0 = mix(vec3(0.04), albedo, metal);
		vec3 ambCol = srgbToLinear(uAmbientColor);

		// Hemisphere-tinted ambient diffuse + gloss-gated specular fill (zero milky plastic sheen on matte surfaces)
		float hemi = mix(0.75, 1.12, clamp(-N.y * 0.5 + 0.5, 0.0, 1.0));
		float gloss = 1.0 - rough;
		float envSpecWeight = max(metal, gloss * gloss * 0.85);
		float envFresnelPow = pow(clamp(1.0 - ndotv, 0.0, 1.0), 5.0);
		vec3 Fenv = F0 + (max(vec3(gloss), F0) - F0) * envFresnelPow;
		vec3 colorAccum = albedo * (vec3(1.0) - Fenv * envSpecWeight) * (1.0 - metal) * ambCol * uAmbientIntensity * hemi * aoFactor;
		colorAccum += Fenv * ambCol * uAmbientIntensity * mix(1.0, 0.2, rough) * (0.45 + 0.55 * hemi) * envSpecWeight * aoFactor;

		vec2 shadowUv = clamp(vec2(artUv.x, 1.0 - artUv.y), vec2(0.0), vec2(1.0));
		vec4 sh0 = uHasShadowMap == 1 ? texture(uShadowTex0, shadowUv) : vec4(0.0);
		vec4 sh1 = uHasShadowMap == 1 ? texture(uShadowTex1, shadowUv) : vec4(0.0);
		float radiusScale = max(1.0, uArtboardAspect * 0.75);
		float directGain = max(1.0, uLayerRelightIntensity);

		for (int i = 0; i < 6; i++) {
			if (i >= uLightCount) break;
			if (uLightLayerMask[i] < 0.5) continue;
			vec4 pk = uLightPosKind[i];
			vec4 ci = uLightColorInt[i];
			vec4 sr = uLightSpecRad[i];
			if (ci.w <= 0.001) continue;

			vec3 L;
			float atten = 1.0;
			float frontVis = 1.0;
			float backRim = 0.0;
			vec2 toLightXY = vec2((pk.x - artUv.x) * uArtboardAspect, pk.y - artUv.y);
			int kind = int(pk.w + 0.5);

			if (kind == 1) {
				toLightXY = vec2((pk.x - 0.5) * uArtboardAspect, pk.y - 0.5);
				L = normalize(vec3(toLightXY, max(0.08, pk.z)));
			} else {
				float rawDz = pk.z - surfZ;
				frontVis = smoothstep(-0.14, 0.08, rawDz);
				backRim = (1.0 - frontVis) * smoothstep(-0.75, -0.02, rawDz);
				float dist = length(vec3(toLightXY, rawDz));
				L = normalize(vec3(toLightXY, max(0.05, rawDz)));
				float r = max(0.15, sr.x) * radiusScale;
				float u = clamp(1.0 - (dist / (r * 1.65)) * (dist / (r * 1.65)), 0.0, 1.0);
				atten = u * u;
			}

			float shadowVis = 1.0;
			if (uHasShadowMap == 1) {
				float occ = 0.0;
				if (i == 0) occ = sh0.r;
				else if (i == 1) occ = sh0.g;
				else if (i == 2) occ = sh0.b;
				else if (i == 3) occ = sh0.a;
				else if (i == 4) occ = sh1.r;
				else occ = sh1.g;
				shadowVis = 1.0 - clamp(occ, 0.0, 1.0) * uShadowStrength;
			}

			// Depth-heightfield screen-space raymarched self-shadows
			if (uSelfShadowStrength > 0.001 && uHasDepth == 1 && inUnitUv(surfDUv) && frontVis > 0.01) {
				vec2 dirXY = normalize(toLightXY + vec2(1e-4));
				vec2 marchDir = (mat2(uLayerMatInv) * (dirXY * vec2(uArtboardSize.x / max(uArtboardAspect, 1e-4), uArtboardSize.y))) * 0.0065;
				float lightSlope = clamp(max(0.08, pk.z - surfZ) / max(0.15, length(toLightXY)), 0.05, 1.5);
				float selfOcc = 0.0;
				for (int m = 1; m <= 6; m++) {
					float fm = float(m);
					vec2 mUv = applyMapUv(layerUv + marchDir * fm, uDepthUvXform);
					if (!inUnitUv(mUv)) break;
					float mD = texture(uDepthTex, mUv).r;
					float rayH = surfD + fm * 0.022 * lightSlope;
					selfOcc = max(selfOcc, smoothstep(0.012, 0.075, mD - rayH));
				}
				shadowVis *= (1.0 - selfOcc * clamp(uSelfShadowStrength, 0.0, 1.0));
			}

			vec3 radiance = srgbToLinear(ci.rgb) * ci.w * atten * directGain;
			float rawDot = dot(N, L);
			float ndotl = max(rawDot, 0.0);
			vec3 H = normalize(L + V);
			float ndoth = max(dot(N, H), 0.0);
			float vdoth = max(dot(V, H), 0.0);

			// Trowbridge-Reitz GGX distribution + height-correlated Smith-GGX visibility + Schlick Fresnel
			float denomD = ndoth * ndoth * (a2 - 1.0) + 1.0;
			float D = a2 / max(PI * denomD * denomD, 1e-5);
			float ggxV = ndotl * sqrt(ndotv * ndotv * (1.0 - a2) + a2);
			float ggxL = ndotv * sqrt(ndotl * ndotl * (1.0 - a2) + a2);
			float Vis = 0.5 / max(ggxV + ggxL, 1e-4);
			vec3 F = F0 + (vec3(1.0) - F0) * pow(clamp(1.0 - vdoth, 0.0, 1.0), 5.0);
			float specGate = smoothstep(0.0, 0.14, ndotl) * edgeFade;
			vec3 specBrdf = min(D * Vis * F * ndotl, vec3(12.0)) * sr.y * specGate;

			// Clearcoat outer glaze lobe (F0 = 0.04) with energy-conserving base attenuation
			float coatSpec = 0.0;
			float coatAtten = 1.0;
			if (coat > 0.001) {
				float cDenom = ndoth * ndoth * (coatA2 - 1.0) + 1.0;
				float cD = coatA2 / max(PI * cDenom * cDenom, 1e-5);
				float cGgxV = ndotl * sqrt(ndotv * ndotv * (1.0 - coatA2) + coatA2);
				float cGgxL = ndotv * sqrt(ndotl * ndotl * (1.0 - coatA2) + coatA2);
				float cVis = 0.5 / max(cGgxV + cGgxL, 1e-4);
				float Fc = 0.04 + 0.96 * pow(clamp(1.0 - vdoth, 0.0, 1.0), 5.0);
				coatSpec = min(cD * cVis * Fc * ndotl, 12.0) * sr.y * specGate * coat;
				coatAtten = 1.0 - Fc * coat;
			}

			float nzRim = max(0.18, ndotv);
			float rimPow = mix(2.2, 3.8, gloss);
			float rimFresnel = pow(clamp(1.0 - nzRim, 0.0, 1.0), rimPow) * edgeFade;
			float rimGloss = clamp(sr.y, 0.0, 2.0) * gloss * gloss;
			vec3 rimSpecTint = mix(vec3(1.0), albedo, metal * 0.72);
			// Matte surfaces scatter rim light through true albedo (no white plastic strips on dark hair/edges)
			vec3 rimMatColor = mix(albedo, rimSpecTint, clamp(rimGloss * 0.75 + metal * 0.65, 0.0, 1.0));

			if (kind == 2) {
				float dirMask = smoothstep(-0.18, 0.82, rawDot);
				vec3 rimCol = radiance * rimMatColor * rimFresnel * dirMask * frontVis * shadowVis * (0.75 + 0.35 * gloss);
				colorAccum += rimCol + radiance * (specBrdf * coatAtten + vec3(coatSpec * 0.5)) * frontVis * shadowVis * 0.45;
			} else {
				float fd90 = 0.5 + 1.15 * rough * vdoth * vdoth;
				float fl = 1.0 + (fd90 - 1.0) * pow(clamp(1.0 - ndotl, 0.0, 1.0), 5.0);
				float fv = 1.0 + (fd90 - 1.0) * envFresnelPow * (1.0 - rough * 0.65);
				float burley = min(ndotl * fl * fv, ndotl * 1.12);
				float wrapped = max((rawDot + 0.28) / 1.28, 0.0);
				float diffTerm = mix(wrapped, burley, 0.65);
				vec3 kD = (vec3(1.0) - F * clamp(sr.y, 0.0, 1.0)) * (1.0 - metal);
				vec3 baseContrib = (albedo * kD * diffTerm + specBrdf) * coatAtten + vec3(coatSpec);
				if (sss > 0.001) {
					float wrapSss = max((rawDot + 0.55) / 1.55, 0.0);
					baseContrib += sssCol * albedo * sss * wrapSss * 0.45;
				}
				colorAccum += radiance * baseContrib * frontVis * shadowVis;
			}

			// Silhouette backlighting when a point or rim light slips behind this layer's Z plane
			if (backRim > 0.001) {
				vec2 xyDir = normalize(toLightXY + vec2(1e-4));
				float sideWeight = 0.42 + 0.58 * smoothstep(-0.35, 0.85, dot(N.xy, xyDir));
				colorAccum += radiance * rimMatColor * backRim * sideWeight * (rimFresnel * 1.15 + edgeHalo * 0.38);
				if (sss > 0.001) {
					colorAccum += radiance * sssCol * albedo * sss * backRim * 0.85;
				}
			}
		}

		if (uHasEmissive == 1) {
			colorAccum += srgbToLinear(texture(uEmissiveTex, layerUv).rgb) * 1.35;
		}

		vec3 litSrgb = linearToSrgb(applyToneMap(colorAccum, uToneMapper));
		rgb = mix(rgb, litSrgb, clamp(uLayerRelightIntensity, 0.0, 1.0));
	} else {
		if (uHasImpastoSheen == 1 && uHasNormal == 1) {
			// Persistent flat-mode tactile oil impasto volume from baked Scharr normal + cavity AO
			// (matches IMPASTO_FLAT_SHEEN_FRAG while keeping srcDataUrl pixels clean across strokes).
			vec4 nSamp = texture(uNormalTex, layerUv);
			vec3 rawN = normalize(nSamp.rgb * 2.0 - 1.0);
			vec3 n = normalize(vec3(uNormalRotMat * rawN.xy, rawN.z));
			float relief = smoothstep(0.015, 0.14, length(n.xy));
			if (relief > 0.001) {
				vec3 L = normalize(vec3(-0.55, -0.62, 0.56));
				vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
				float gloss = 0.42;
				// Zero-bias diffuse centered at L.z so impasto retains the exact value/saturation of flat paint
				float diff = (dot(n, L) - L.z) * 0.22;
				float spec = pow(max(0.0, dot(n, H)), mix(22.0, 56.0, gloss)) * (0.03 + 0.075 * gloss);
				float ao = mix(1.0, clamp(nSamp.a, 0.76, 1.0), 0.34);
				vec3 specCol = mix(vec3(1.0), rgb, 0.32);
				rgb = clamp(rgb * (1.0 + diff * relief) * ao + specCol * (spec * relief), 0.0, 1.0);
			}
		}

		// Receive projected 2.5D cast shadows even on flat/unmapped receiver layers (e.g. plaster wall backdrop)
		if (uHasShadowMap == 1 && uShadowStrength > 0.001 && uLightCount > 0) {
			vec2 shadowUv = clamp(vec2(artUv.x, 1.0 - artUv.y), vec2(0.0), vec2(1.0));
			vec4 sh0 = texture(uShadowTex0, shadowUv);
			vec4 sh1 = texture(uShadowTex1, shadowUv);
			float occAcc = 0.0;
			float wAcc = 0.0;
			for (int i = 0; i < 6; i++) {
				if (i >= uLightCount) break;
				if (uLightLayerMask[i] < 0.5) continue;
				float wL = max(0.0, uLightColorInt[i].w);
				if (wL <= 0.001) continue;
				float occ = 0.0;
				if (i == 0) occ = sh0.r;
				else if (i == 1) occ = sh0.g;
				else if (i == 2) occ = sh0.b;
				else if (i == 3) occ = sh0.a;
				else if (i == 4) occ = sh1.r;
				else occ = sh1.g;
				occAcc += clamp(occ, 0.0, 1.0) * wL;
				wAcc += wL;
			}
			if (wAcc > 0.001) {
				float occNorm = clamp(occAcc / wAcc, 0.0, 1.0);
				float darken = occNorm * clamp(uShadowStrength, 0.0, 1.0) * clamp(uLayerRelightIntensity, 0.0, 1.0);
				vec3 linRgb = srgbToLinear(rgb);
				vec3 shadowTint = mix(vec3(1.0), srgbToLinear(uAmbientColor) * 0.22, darken * 0.85);
				rgb = linearToSrgb(linRgb * mix(vec3(1.0), shadowTint, darken));
			}
		}
	}

	vec4 outCol;
	if (uBlendMode == 32) {
		// Erase (Non-destructive Alpha Knockout / Destination-Out)
		outCol = vec4(bg.rgb, bg.a * (1.0 - alpha));
	} else if (uBlendMode == 33) {
		// Behind (Destination-Over — composites strictly behind existing opaque pixels)
		float finalA = bg.a + alpha * (1.0 - bg.a);
		vec3 finalRgb = finalA > 1e-5
			? (bg.rgb * bg.a + rgb * alpha * (1.0 - bg.a)) / finalA
			: vec3(0.0);
		outCol = vec4(finalRgb, finalA);
	} else if (uBlendMode == 34) {
		// 3D Depth Intersect (Z-Compare against accumulated scene World Depth)
		float zVis = 1.0;
		if (uHasSceneDepth == 1) {
			vec2 sdUv = applyMapUv(layerUv, uDepthUvXform);
			float myD = (uHasDepth == 1 && inUnitUv(sdUv)) ? texture(uDepthTex, sdUv).r : 0.5;
			float myWorldD = clamp((1.0 - clamp(uLayerZDepth, 0.0, 1.0)) * 0.65 + myD * 0.35, 0.0, 1.0);
			vec4 sceneD = texture(uSceneDepthTex, vFboUv);
			zVis = mix(1.0, smoothstep(-0.025, 0.025, myWorldD - sceneD.r), sceneD.a);
		}
		outCol = porterDuffOver(bg, rgb, alpha * zVis);
	} else {
		vec3 blended = applyBlend(bg.rgb, rgb, uBlendMode);
		vec3 srcComp = mix(rgb, blended, bg.a);
		outCol = porterDuffOver(bg, srcComp, alpha);
	}

	if (rubylithOverlayA > 0.001) {
		outCol = porterDuffOver(outCol, vec3(0.88, 0.16, 0.18), rubylithOverlayA);
	}

	fragColor = outCol;
}
`

export const SHADOW_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uOccTex;
uniform sampler2D uOccMaskTex;
uniform vec2 uArtboardSize;
uniform mat3 uOccMatInv;
uniform float uOccOpacity;
uniform int uOccHasMask;
uniform int uOccMaskMode;
uniform int uOccMaskInverted;
uniform float uOccMaskDensity;
uniform int uOccMaskDisabled;
uniform float uParallaxEnabled;
uniform vec2 uParallaxOffset;
uniform float uOccZDepth;
uniform float uRecvBaseZ;
uniform float uOccBaseZ;
uniform float uShadowSoftness;
uniform int uLightCount;
uniform int uLightOffset;
uniform vec4 uLightPosKind[6];

float sampleOccAlpha(vec2 artUv) {
	vec2 artPx = artUv * uArtboardSize;
	if (uParallaxEnabled > 0.5) {
		artPx += uParallaxOffset * (1.0 - uOccZDepth);
	}
	vec2 uv = (uOccMatInv * vec3(artPx, 1.0)).xy;
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
		return 0.0;
	}
	float a = texture(uOccTex, uv).a * uOccOpacity;
	if (uOccHasMask == 1 && uOccMaskMode == 0 && uOccMaskDisabled == 0) {
		vec4 ms = texture(uOccMaskTex, uv);
		float em = ms.r * ms.a;
		if (uOccMaskInverted == 1) em = 1.0 - em;
		em = mix(1.0, em, clamp(uOccMaskDensity, 0.0, 1.0));
		a *= em;
	}
	return clamp(a, 0.0, 1.0);
}

float evalLightShadow(int li) {
	if (li >= uLightCount) return 0.0;
	vec4 pk = uLightPosKind[li];
	int kind = int(pk.w + 0.5);
	float dzOcc = uOccBaseZ - uRecvBaseZ;
	if (dzOcc <= 0.005) return 0.0;

	vec2 projUv;
	float blurPx;
	float distFade = 1.0;
	if (kind == 1) {
		vec2 shiftUv = (pk.xy - vec2(0.5)) * (dzOcc / max(0.14, pk.z));
		projUv = vTopUv + shiftUv;
		blurPx = clamp(dzOcc * uShadowSoftness * 58.0, 1.5, 42.0);
	} else {
		if (pk.z <= uOccBaseZ + 0.02) return 0.0;
		float t = clamp(dzOcc / max(0.04, pk.z - uRecvBaseZ), 0.0, 0.92);
		projUv = mix(vTopUv, pk.xy, t);
		blurPx = clamp(t * uShadowSoftness * 46.0, 1.5, 46.0);
		distFade = smoothstep(uOccBaseZ + 0.02, uOccBaseZ + 0.14, pk.z);
	}

	vec2 radiusUv = vec2(blurPx) / max(uArtboardSize, vec2(1.0));
	float seed = fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
	float baseAng = seed * 6.2831853;
	float accum = sampleOccAlpha(projUv) * 0.20;
	float wSum = 0.20;
	for (int s = 0; s < 8; s++) {
		float fi = float(s) + 0.5;
		float r = sqrt(fi / 8.0);
		float ang = baseAng + fi * 2.39996323;
		float w = 1.0 - r * 0.35;
		vec2 off = vec2(cos(ang), sin(ang)) * r * radiusUv;
		accum += sampleOccAlpha(projUv + off) * w;
		wSum += w;
	}
	return clamp((accum / wSum) * distFade, 0.0, 1.0);
}

void main() {
	fragColor = vec4(
		evalLightShadow(uLightOffset),
		evalLightShadow(uLightOffset + 1),
		evalLightShadow(uLightOffset + 2),
		evalLightShadow(uLightOffset + 3)
	);
}
`

export const WORLD_DEPTH_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uLayerTex;
uniform sampler2D uMaskTex;
uniform sampler2D uDepthTex;
uniform vec2 uArtboardSize;
uniform vec4 uFboRect;
uniform vec4 uLayerSubUv;
uniform vec4 uMaskSubUv;
uniform mat3 uLayerMatInv;
uniform float uOpacity;
uniform int uHasMask;
uniform int uMaskMode;
uniform int uMaskInverted;
uniform float uMaskDensity;
uniform int uMaskDisabled;
uniform int uHasDepth;
uniform vec4 uDepthUvXform;
uniform float uLayerZDepth;
uniform float uParallaxEnabled;
uniform vec2 uParallaxOffset;

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);
	vec2 artPx = uFboRect.xy + vTopUv * uFboRect.zw;
	vec2 invSubSpan = 1.0 / max(uLayerSubUv.zw, vec2(1e-5));
	vec2 layerGradX = (mat2(uLayerMatInv) * dFdx(artPx)) * invSubSpan;
	vec2 layerGradY = (mat2(uLayerMatInv) * dFdy(artPx)) * invSubSpan;
	if (uParallaxEnabled > 0.5) {
		artPx += uParallaxOffset * (1.0 - uLayerZDepth);
	}
	vec2 layerUv = (uLayerMatInv * vec3(artPx, 1.0)).xy;
	if (layerUv.x < 0.0 || layerUv.x > 1.0 || layerUv.y < 0.0 || layerUv.y > 1.0) {
		fragColor = bg;
		return;
	}

	vec2 layerTexUv = (layerUv - uLayerSubUv.xy) / max(uLayerSubUv.zw, vec2(1e-5));
	float texA = (layerTexUv.x < 0.0 || layerTexUv.x > 1.0 || layerTexUv.y < 0.0 || layerTexUv.y > 1.0)
		? 0.0
		: textureGrad(uLayerTex, layerTexUv, layerGradX, layerGradY).a;
	float a = texA * uOpacity;
	if (uHasMask == 1 && uMaskMode == 0 && uMaskDisabled == 0) {
		vec2 mUv = clamp((layerUv - uMaskSubUv.xy) / max(uMaskSubUv.zw, vec2(1e-5)), vec2(0.0), vec2(1.0));
		vec4 ms = texture(uMaskTex, mUv);
		float em = ms.r * ms.a;
		if (uMaskInverted == 1) em = 1.0 - em;
		em = mix(1.0, em, clamp(uMaskDensity, 0.0, 1.0));
		a *= em;
	}
	if (a <= 0.02) {
		fragColor = bg;
		return;
	}

	float dVal = 0.5;
	if (uHasDepth == 1) {
		vec2 dUv = (layerUv - vec2(0.5) - uDepthUvXform.xy) / max(uDepthUvXform.zw, vec2(0.05)) + vec2(0.5);
		if (dUv.x >= 0.0 && dUv.x <= 1.0 && dUv.y >= 0.0 && dUv.y <= 1.0) {
			dVal = texture(uDepthTex, dUv).r;
		}
	}
	float worldD = clamp((1.0 - clamp(uLayerZDepth, 0.0, 1.0)) * 0.65 + dVal * 0.35, 0.0, 1.0);
	float outA = a + bg.a * (1.0 - a);
	float outD = mix(bg.r, worldD, a);
	fragColor = vec4(outD, outD, outD, outA);
}
`

export const POST_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 vFboUv;
in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uColorTex;
uniform sampler2D uRawTex;
uniform sampler2D uDepthTex;
uniform int uHasDepth;
uniform int uUseWorldDepth;
uniform vec2 uResolution;
uniform vec2 uArtboardSize;
uniform vec4 uFboRect;
uniform mat3 uDepthLayerMatInv;
uniform vec4 uDepthUvXform;
uniform float uDepthLayerZDepth;
uniform float uDepthParallaxEnabled;
uniform vec2 uDepthParallaxOffset;

// Depth of Field Bokeh
uniform float uDofEnabled;
uniform float uFocusDepth;
uniform float uAperture;
uniform float uMaxBlurPx;

// Screen-Space Ambient Occlusion (SSAO)
uniform float uSsaoStrength;
uniform float uSsaoRadius;

// Atmospheric Depth Fog
uniform float uFogEnabled;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFogStart;

// Split Wipe
uniform float uWipeEnabled;
uniform float uWipeX;

// Print-FX & Film Finish
uniform float uFilmGrain;
uniform float uChromaticAberration;
uniform float uHalftone;
uniform float uHalftoneScale;
uniform float uRisograph;
uniform float uPaperEmboss;
uniform float uBloom;
uniform int uOutputPremult;
uniform int uShowZebras;
uniform vec2 uSpotViz;

// Print CMYK Soft-Proof 17^3 3D LUT (0=off, 1=soft-proof, 2=gamut-warning, 3=tac-heatmap)
uniform sampler3D uCmykLut;
uniform int uCmykMode;
uniform float uTacLimitPct;

// 16-tap Vogel disk offsets
const vec2 VOGEL[16] = vec2[16](
	vec2(0.176, 0.000), vec2(-0.228, 0.207), vec2(0.032, -0.394), vec2(0.289, 0.371),
	vec2(-0.528, -0.107), vec2(0.457, -0.391), vec2(-0.108, 0.642), vec2(-0.422, -0.556),
	vec2(0.740, 0.088), vec2(-0.625, 0.491), vec2(0.163, -0.822), vec2(0.497, 0.722),
	vec2(-0.903, -0.130), vec2(0.751, -0.573), vec2(-0.194, 0.961), vec2(-0.562, -0.826)
);

float sampleAlignedDepth(vec2 topUv) {
	if (uUseWorldDepth == 1) {
		vec2 fboUv = vec2(topUv.x, 1.0 - topUv.y);
		return texture(uDepthTex, clamp(fboUv, vec2(0.0), vec2(1.0))).r;
	}
	vec2 artPx = uFboRect.xy + topUv * uFboRect.zw;
	if (uDepthParallaxEnabled > 0.5) {
		artPx += uDepthParallaxOffset * (1.0 - uDepthLayerZDepth);
	}
	vec2 uv = (uDepthLayerMatInv * vec3(artPx, 1.0)).xy;
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
		return 0.0;
	}
	if (uDepthParallaxEnabled > 0.5) {
		vec2 dUv0 = (uv - vec2(0.5) - uDepthUvXform.xy) / max(uDepthUvXform.zw, vec2(0.05)) + vec2(0.5);
		float d0 = (dUv0.x >= 0.0 && dUv0.x <= 1.0 && dUv0.y >= 0.0 && dUv0.y <= 1.0)
			? texture(uDepthTex, dUv0).r
			: 0.5;
		vec2 shiftUv = mat2(uDepthLayerMatInv) * (uDepthParallaxOffset * (d0 - 0.5) * 0.55);
		uv = uv + shiftUv;
		if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
			return 0.0;
		}
	}
	vec2 dUv = (uv - vec2(0.5) - uDepthUvXform.xy) / max(uDepthUvXform.zw, vec2(0.05)) + vec2(0.5);
	if (dUv.x < 0.0 || dUv.x > 1.0 || dUv.y < 0.0 || dUv.y > 1.0) {
		return 0.0;
	}
	return texture(uDepthTex, dUv).r;
}

void main() {
	float artUvX = (uFboRect.x + vTopUv.x * uFboRect.z) / max(uArtboardSize.x, 1.0);
	if (uWipeEnabled > 0.5 && artUvX < uWipeX) {
		vec4 rawOut = texture(uRawTex, vFboUv);
		if (uOutputPremult == 1) rawOut.rgb *= rawOut.a;
		fragColor = rawOut;
		return;
	}

	vec4 base = texture(uColorTex, vFboUv);

	if (uHasDepth == 1) {
		float d = sampleAlignedDepth(vTopUv);

		if (uDofEnabled > 0.5 && uMaxBlurPx > 0.5) {
			float coc = clamp(abs(d - uFocusDepth) * uAperture * 2.2, 0.0, 1.0);
			float radiusPx = coc * uMaxBlurPx;
			if (radiusPx > 0.5) {
				vec2 pxScale = radiusPx / max(uResolution, vec2(1.0));
				vec3 accRgb = base.rgb * base.a;
				float accA = base.a;
				float wSum = 1.0;
				for (int i = 0; i < 16; i++) {
					vec2 sampleUv = clamp(vFboUv + vec2(VOGEL[i].x, -VOGEL[i].y) * pxScale, vec2(0.0), vec2(1.0));
					vec4 s = texture(uColorTex, sampleUv);
					vec2 sampleTopUv = vec2(sampleUv.x, 1.0 - sampleUv.y);
					float sDepth = sampleAlignedDepth(sampleTopUv);
					float sCoc = clamp(abs(sDepth - uFocusDepth) * uAperture * 2.2, 0.0, 1.0);
					float fgGate = sDepth > d + 0.04 ? sCoc : 1.0;
					float w = fgGate * (0.25 + 0.75 * sCoc);
					accRgb += s.rgb * s.a * w;
					accA += s.a * w;
					wSum += w;
				}
				float outA = clamp(accA / max(wSum, 1e-5), 0.0, 1.0);
				vec3 outRgb = accA > 1e-4 ? clamp(accRgb / accA, 0.0, 1.0) : vec3(0.0);
				base = vec4(outRgb, outA);
			}
		}

		if (uSsaoStrength > 0.001 && base.a > 0.01) {
			vec2 aoScale = max(uSsaoRadius, 2.0) / max(uResolution, vec2(1.0));
			float aoAcc = 0.0;
			for (int i = 0; i < 8; i++) {
				vec2 sTopUv = clamp(vTopUv + VOGEL[i * 2] * aoScale, vec2(0.0), vec2(1.0));
				float nD = sampleAlignedDepth(sTopUv);
				float diff = nD - d;
				aoAcc += clamp(diff * 18.0, 0.0, 1.0) * smoothstep(0.18, 0.02, abs(diff));
			}
			float ao = clamp(aoAcc / 8.0, 0.0, 1.0);
			base.rgb *= (1.0 - ao * clamp(uSsaoStrength, 0.0, 1.0) * 0.65);
		}

		if (uFogEnabled > 0.5 && uFogDensity > 0.001) {
			float distFactor = 1.0 - d;
			float fog = smoothstep(uFogStart, 1.0, distFactor) * uFogDensity;
			base.rgb = mix(base.rgb, uFogColor, clamp(fog, 0.0, 0.92) * base.a);
		}
	}

	// Print-FX & Film Finish
	if (uChromaticAberration > 0.001) {
		vec2 dir = vFboUv - 0.5;
		vec2 caOff = dir * uChromaticAberration * (6.0 / max(uResolution, vec2(1.0)));
		float rCa = texture(uColorTex, clamp(vFboUv + caOff, 0.0, 1.0)).r;
		float bCa = texture(uColorTex, clamp(vFboUv - caOff, 0.0, 1.0)).b;
		base.r = mix(base.r, rCa, clamp(uChromaticAberration, 0.0, 1.0));
		base.b = mix(base.b, bCa, clamp(uChromaticAberration, 0.0, 1.0));
	}

	if (uBloom > 0.001) {
		vec2 bStep = 6.0 / max(uResolution, vec2(1.0));
		vec3 glow = vec3(0.0);
		for (int i = 0; i < 8; i++) {
			vec4 s = texture(uColorTex, clamp(vFboUv + VOGEL[i * 2] * bStep, 0.0, 1.0));
			float sL = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
			glow += s.rgb * max(0.0, sL - 0.68) * 3.125;
		}
		base.rgb = clamp(base.rgb + (glow / 8.0) * uBloom * 0.85 * base.a, 0.0, 1.0);
	}

	if (uHalftone > 0.001 && base.a > 0.01) {
		float pitch = max(4.0, uHalftoneScale);
		vec2 px = gl_FragCoord.xy;
		float c45 = 0.70710678;
		vec2 rot = vec2(px.x * c45 - px.y * c45, px.x * c45 + px.y * c45);
		vec2 cell = fract(rot / pitch) - 0.5;
		float luma = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
		float dotR = sqrt(clamp(1.0 - luma, 0.0, 1.0)) * 0.56;
		float inkMask = 1.0 - smoothstep(dotR - 0.08, dotR + 0.08, length(cell));
		vec3 htRgb = mix(vec3(0.976, 0.965, 0.945), vec3(0.11, 0.08, 0.07), inkMask);
		base.rgb = mix(base.rgb, htRgb, clamp(uHalftone, 0.0, 1.0) * base.a);
	}

	if (uRisograph > 0.001 && base.a > 0.01) {
		vec2 misreg = vec2(2.2, -1.6) / max(uResolution, vec2(1.0));
		vec3 sOff = texture(uColorTex, clamp(vFboUv + misreg, 0.0, 1.0)).rgb;
		float darkInk = clamp(1.0 - dot(base.rgb, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
		float copperInk = clamp((sOff.r - sOff.b) * 1.4 + (1.0 - sOff.g) * 0.35, 0.0, 1.0);
		float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 0.14;
		vec3 paper = vec3(0.976, 0.965, 0.945);
		vec3 inkEspresso = vec3(0.125, 0.094, 0.082);
		vec3 inkCopper = vec3(0.769, 0.408, 0.118);
		vec3 riso = mix(paper, inkCopper, clamp(copperInk * (0.9 + grain), 0.0, 1.0));
		riso = mix(riso, inkEspresso, clamp(darkInk * 0.85, 0.0, 1.0));
		base.rgb = mix(base.rgb, riso, clamp(uRisograph, 0.0, 1.0) * base.a);
	}

	if (uPaperEmboss > 0.001 && base.a > 0.01) {
		vec2 p = gl_FragCoord.xy;
		float weave = sin(p.x * 1.25) * cos(p.y * 1.25) * 0.5 +
			(fract(sin(dot(floor(p * 0.5), vec2(41.1, 289.7))) * 43758.5) - 0.5);
		base.rgb = clamp(base.rgb + vec3(weave * uPaperEmboss * 0.065) * base.a, 0.0, 1.0);
	}

	if (uFilmGrain > 0.001 && base.a > 0.01) {
		float luma = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
		float midW = 0.35 + 0.65 * (4.0 * luma * (1.0 - luma));
		float gNoise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
		base.rgb = clamp(base.rgb + vec3(gNoise * uFilmGrain * 0.18 * midW) * base.a, 0.0, 1.0);
	}

	// Triangular PDF dithering to eliminate 8-bit banding on dark gradients
	float n1 = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
	float n2 = fract(sin(dot(gl_FragCoord.xy + vec2(1.0, 0.0), vec2(12.9898, 78.233))) * 43758.5453);
	float triDither = (n1 + n2 - 1.0) * (0.5 / 255.0);
	base.rgb = clamp(base.rgb + vec3(triDither) * base.a, 0.0, 1.0);

	// Calibrated 17^3 3D LUT Print CMYK Soft-Proof, Gamut Warning & TAC Ink Heatmap (screen preview only)
	if (uCmykMode > 0 && uOutputPremult == 1 && base.a > 0.01) {
		vec3 srgb = clamp(base.rgb, 0.0, 1.0);
		vec3 lutCoord = srgb * (16.0 / 17.0) + vec3(0.5 / 17.0);
		vec4 lutSample = texture(uCmykLut, lutCoord);
		if (uCmykMode == 1) {
			base.rgb = lutSample.rgb;
		} else if (uCmykMode == 2) {
			float srgbChroma = max(srgb.r, max(srgb.g, srgb.b)) - min(srgb.r, min(srgb.g, srgb.b));
			float delta = length(srgb - lutSample.rgb);
			if (srgbChroma > 0.18 && delta > 0.145) {
				// Zero-Purple Atelier Amber & Deep Teal diagonal out-of-gamut hatch
				float stripe = mod(floor((gl_FragCoord.x + gl_FragCoord.y) / 6.0), 2.0);
				vec3 hatchCol = mix(vec3(0.851, 0.608, 0.322), vec3(0.184, 0.424, 0.412), stripe);
				float weight = clamp(0.45 + (delta - 0.145) * 1.4, 0.45, 0.88);
				base.rgb = mix(lutSample.rgb, hatchCol, weight);
			} else {
				base.rgb = lutSample.rgb;
			}
		} else if (uCmykMode == 3) {
			float tacPct = lutSample.a * 400.0;
			float luma = dot(lutSample.rgb, vec3(0.2126, 0.7152, 0.0722));
			vec3 muted = mix(vec3(luma), lutSample.rgb, 0.32);
			if (tacPct > uTacLimitPct) {
				float over = clamp((tacPct - uTacLimitPct) / 65.0, 0.0, 1.0);
				vec3 heat = mix(vec3(0.90, 0.61, 0.20), vec3(0.85, 0.22, 0.16), over);
				base.rgb = mix(muted, heat, 0.78 + over * 0.18);
			} else if (tacPct > uTacLimitPct - 25.0) {
				float nearW = clamp((tacPct - (uTacLimitPct - 25.0)) / 25.0, 0.0, 1.0);
				base.rgb = mix(muted, vec3(0.85, 0.68, 0.34), nearW * 0.35);
			} else {
				base.rgb = muted;
			}
		}
	}

	// Highlight & Shadow Clipping Zebras (screen preview only, excluded from straight-alpha exports)
	if (uShowZebras == 1 && uOutputPremult == 1 && base.a > 0.1) {
		float peak = max(base.r, max(base.g, base.b));
		if (peak >= 0.992) {
			float stripe = mod(floor((gl_FragCoord.x + gl_FragCoord.y) / 5.0), 2.0);
			base.rgb = mix(vec3(0.88, 0.20, 0.16), vec3(0.99, 0.96, 0.92), stripe);
		} else if (peak <= 0.008) {
			float stripe = mod(floor((gl_FragCoord.x - gl_FragCoord.y) / 5.0), 2.0);
			base.rgb = mix(vec3(0.77, 0.41, 0.12), vec3(0.12, 0.10, 0.09), stripe);
		}
	}

	// 120fps Live GPU Visualize Spots Dust & Blemish Map (screen preview only)
	if (uSpotViz.x > 0.5 && uOutputPremult == 1 && base.a > 0.05) {
		vec2 texel = 1.0 / max(uResolution, vec2(1.0));
		vec3 lw = vec3(0.2126, 0.7152, 0.0722);
		float lC = dot(texture(uColorTex, vFboUv).rgb, lw);
		float lL = dot(texture(uColorTex, clamp(vFboUv + vec2(-1.25, 0.0) * texel, 0.0, 1.0)).rgb, lw);
		float lR = dot(texture(uColorTex, clamp(vFboUv + vec2(1.25, 0.0) * texel, 0.0, 1.0)).rgb, lw);
		float lT = dot(texture(uColorTex, clamp(vFboUv + vec2(0.0, -1.25) * texel, 0.0, 1.0)).rgb, lw);
		float lB = dot(texture(uColorTex, clamp(vFboUv + vec2(0.0, 1.25) * texel, 0.0, 1.0)).rgb, lw);
		float lTL = dot(texture(uColorTex, clamp(vFboUv + vec2(-2.6, -2.6) * texel, 0.0, 1.0)).rgb, lw);
		float lTR = dot(texture(uColorTex, clamp(vFboUv + vec2(2.6, -2.6) * texel, 0.0, 1.0)).rgb, lw);
		float lBL = dot(texture(uColorTex, clamp(vFboUv + vec2(-2.6, 2.6) * texel, 0.0, 1.0)).rgb, lw);
		float lBR = dot(texture(uColorTex, clamp(vFboUv + vec2(2.6, 2.6) * texel, 0.0, 1.0)).rgb, lw);
		float avg1 = (lL + lR + lT + lB) * 0.25;
		float avg2 = (lTL + lTR + lBL + lBR) * 0.25;
		float maxJump = max(max(abs(lC - lL), abs(lC - lR)), max(abs(lC - lT), abs(lC - lB)));
		float edgeMag = abs(lC - avg1) * 1.45 + abs(lC - avg2) * 1.15 + maxJump * 0.55;
		float thresh = mix(0.015, 0.24, clamp(uSpotViz.y, 0.0, 1.0));
		float speck = smoothstep(thresh * 0.45, thresh * 1.4, edgeMag);
		base.rgb = mix(vec3(0.04, 0.035, 0.032), vec3(0.985, 0.968, 0.942), speck);
	}

	if (uOutputPremult == 1) {
		base.rgb *= base.a;
	}
	fragColor = base;
}
`

export const PRESENT_FRAG = `#version 300 es
precision highp float;

in vec2 vTopUv;
out vec4 fragColor;

uniform sampler2D uFinalTex;
uniform vec2 uViewportPx;
uniform vec2 uArtboardPx;
uniform vec4 uFboRect;
uniform vec2 uPanPx;
uniform float uZoom;
uniform float uDpr;
uniform vec3 uWorkspaceBg;
uniform float uHasBgColor;
uniform vec3 uBgColor;
uniform int uWrapMode;
uniform int uPixelArtMode;
uniform int uArtboardCount;
uniform int uUseArtboardRects;
uniform vec4 uArtboards[32];
uniform int uFacingSpineCount;
uniform vec4 uFacingSpines[16];
uniform int uPrintPreviewMode;
uniform float uBleedPadPx;

vec2 erfApprox(vec2 x) {
	vec2 s = sign(x);
	vec2 a = abs(x);
	x = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
	x *= x;
	return s - s / (x * x);
}

// Analytic 2D Gaussian-blurred rectangle shadow (separable erf convolution)
float boxShadow(vec2 lower, vec2 upper, vec2 point, float sigma) {
	vec2 query = point - lower;
	vec2 size = upper - lower;
	float scale = 1.0 / (1.41421356 * max(sigma, 0.5));
	vec2 v = 0.5 * (erfApprox(query * scale) - erfApprox((query - size) * scale));
	return clamp(v.x * v.y, 0.0, 1.0);
}

// Samples premultiplied artboard FBO cleanly across all zoom levels:
// <= 100%: trilinear mipmap / linear filtering (zero shimmer)
// > 100%: analytical sharp-texel anti-aliasing (or 1:1 Retina when uFboRect is frustum-windowed)
vec4 sampleArtboardPx(vec2 artPx) {
	vec2 fboUv = (artPx - uFboRect.xy) / max(uFboRect.zw, vec2(1.0));
	if (fboUv.x < 0.0 || fboUv.x > 1.0 || fboUv.y < 0.0 || fboUv.y > 1.0) {
		return vec4(0.0);
	}
	if (uPixelArtMode == 1) {
		return texture(uFinalTex, vec2(fboUv.x, 1.0 - fboUv.y));
	}
	vec2 fboSize = vec2(textureSize(uFinalTex, 0));
	float pxPerTexel = uZoom * (uFboRect.z / max(fboSize.x, 1.0));
	if (pxPerTexel <= 1.05) {
		return texture(uFinalTex, vec2(fboUv.x, 1.0 - fboUv.y));
	}
	vec2 texelPos = fboUv * fboSize;
	vec2 p = texelPos - 0.5;
	vec2 i = floor(p);
	vec2 f = p - i;
	vec2 aa = clamp((f - 0.5) * pxPerTexel + 0.5, 0.0, 1.0);
	vec2 halfTexel = 0.5 / max(fboSize, vec2(1.0));
	vec2 sharpUv = clamp((i + 0.5 + aa) / max(fboSize, vec2(1.0)), halfTexel, 1.0 - halfTexel);
	return texture(uFinalTex, vec2(sharpUv.x, 1.0 - sharpUv.y));
}

vec4 sampleArtboard(vec2 artUv) {
	return sampleArtboardPx(artUv * uArtboardPx);
}

void main() {
	vec2 screenPx = vTopUv * uViewportPx;
	vec2 artPx = (screenPx - uPanPx) / uZoom;

	// Crisp 10px screen-space transparency checkerboard
	vec2 cell = floor(screenPx / 10.0);
	float checker = mod(cell.x + cell.y, 2.0);
	vec3 checkCol = mix(vec3(0.84, 0.84, 0.84), vec3(0.94, 0.94, 0.94), checker);
	vec3 artBg = uHasBgColor > 0.5 ? uBgColor : checkCol;

	if (uArtboardCount > 1 || uUseArtboardRects == 1) {
		bool insideAny = false;
		bool insideBleed = false;
		for (int idx = 0; idx < 32; idx++) {
			if (idx >= uArtboardCount) break;
			vec4 ab = uArtboards[idx];
			if (
				artPx.x >= ab.x &&
				artPx.y >= ab.y &&
				artPx.x <= ab.x + ab.z &&
				artPx.y <= ab.y + ab.w
			) {
				insideAny = true;
				break;
			}
			if (
				uPrintPreviewMode == 0 &&
				uBleedPadPx > 0.5 &&
				artPx.x >= ab.x - uBleedPadPx &&
				artPx.y >= ab.y - uBleedPadPx &&
				artPx.x <= ab.x + ab.z + uBleedPadPx &&
				artPx.y <= ab.y + ab.w + uBleedPadPx
			) {
				insideBleed = true;
			}
		}
		if (insideAny) {
			vec4 comp = sampleArtboardPx(artPx);
			vec3 outRgb = comp.rgb + artBg * (1.0 - comp.a);
			// Tactile editorial gutter crease along shared facing-spread spines
			if (uFacingSpineCount > 0) {
				float dprS = max(uDpr, 1.0);
				float cssZoomS = uZoom / dprS;
				for (int sIdx = 0; sIdx < 16; sIdx++) {
					if (sIdx >= uFacingSpineCount) break;
					vec4 sp = uFacingSpines[sIdx];
					if (artPx.y >= sp.y && artPx.y <= sp.z) {
						float distCss = abs(artPx.x - sp.x) * cssZoomS;
						if (distCss < 16.0) {
							float crease = exp(-distCss * 0.28) * 0.065;
							float line = (1.0 - smoothstep(0.0, 1.1, distCss)) * 0.09;
							outRgb = mix(outRgb, vec3(0.08, 0.06, 0.04), clamp(crease + line, 0.0, 0.16));
						}
					}
				}
			}
			fragColor = vec4(outRgb, 1.0);
			return;
		}
		float dpr = max(uDpr, 1.0);
		float cssZoom = uZoom / dpr;
		float bgLuma = dot(uWorkspaceBg, vec3(0.2126, 0.7152, 0.0722));
		bool isLightWell = bgLuma > 0.5;
		float maxShadow = 0.0;
		float maxHairline = 0.0;
		vec2 pCss = artPx * cssZoom;
		for (int idx = 0; idx < 32; idx++) {
			if (idx >= uArtboardCount) break;
			vec4 ab = uArtboards[idx];
			vec2 lo = ab.xy * cssZoom;
			vec2 hi = (ab.xy + ab.zw) * cssZoom;
			vec2 cl = clamp(pCss, lo, hi);
			float ed = max(abs(pCss.x - cl.x), abs(pCss.y - cl.y));
			maxHairline = max(maxHairline, 1.0 - smoothstep(0.55, 1.25, ed));
			float cS = boxShadow(lo + vec2(0.0, 1.5), hi + vec2(0.0, 1.5), pCss, 2.5);
			float aS = boxShadow(
				lo + vec2(0.0, isLightWell ? 6.0 : 8.0),
				hi + vec2(0.0, isLightWell ? 6.0 : 8.0),
				pCss,
				isLightWell ? 13.0 : 18.0
			);
			float sA = isLightWell
				? clamp(cS * 0.06 + aS * 0.09, 0.0, 0.15)
				: clamp(cS * 0.24 + aS * 0.42, 0.0, 0.62);
			maxShadow = max(maxShadow, sA);
		}
		vec3 shadowTint = isLightWell ? vec3(0.14, 0.11, 0.09) : vec3(0.02, 0.015, 0.01);
		vec3 col = mix(uWorkspaceBg, shadowTint, maxShadow);
		// In normal edit mode, softly reveal live bleed artwork extending past trim inside the bleed apron
		if (insideBleed) {
			vec4 bleedComp = sampleArtboardPx(artPx);
			if (bleedComp.a > 0.004) {
				vec3 bleedRgb = bleedComp.rgb / max(bleedComp.a, 0.004);
				col = mix(col, bleedRgb, clamp(bleedComp.a * 0.55, 0.0, 0.55));
			}
		}
		vec3 frameTint = isLightWell ? vec3(0.16, 0.12, 0.09) : vec3(0.94, 0.90, 0.86);
		col = mix(col, frameTint, maxHairline * (isLightWell ? 0.13 : 0.08));
		fragColor = vec4(col, 1.0);
		return;
	}

	bool outside =
		artPx.x < 0.0 || artPx.y < 0.0 || artPx.x > uArtboardPx.x || artPx.y > uArtboardPx.y;

	if (outside) {
		if (uWrapMode > 0) {
			vec2 rawUv = artPx / uArtboardPx;
			vec2 tileIdx = floor(rawUv);
			vec2 wUv = fract(rawUv);
			if (uWrapMode == 2 && mod(abs(tileIdx.y), 2.0) > 0.5) {
				wUv.x = fract(wUv.x + 0.5);
			} else if (uWrapMode == 3 && mod(abs(tileIdx.x), 2.0) > 0.5) {
				wUv.y = fract(wUv.y + 0.5);
			}
			vec4 ghost = sampleArtboard(wUv);
			vec3 ghostRgb = ghost.rgb + artBg * (1.0 - ghost.a);
			fragColor = vec4(mix(uWorkspaceBg, ghostRgb, 0.82), 1.0);
			return;
		}
		// Theme-aware directional Gaussian paper elevation shadow + crisp 1px artboard hairline
		float dpr = max(uDpr, 1.0);
		float cssZoom = uZoom / dpr;
		vec2 artSizeCss = uArtboardPx * cssZoom;
		vec2 pCss = artPx * cssZoom;
		vec2 clampedCss = clamp(pCss, vec2(0.0), artSizeCss);
		vec2 deltaCss = pCss - clampedCss;
		float edgeDist = max(abs(deltaCss.x), abs(deltaCss.y));
		float hairline = 1.0 - smoothstep(0.55, 1.25, edgeDist);

		float bgLuma = dot(uWorkspaceBg, vec3(0.2126, 0.7152, 0.0722));
		bool isLightWell = bgLuma > 0.5;

		float contact = boxShadow(vec2(0.0, 1.5), artSizeCss + vec2(0.0, 1.5), pCss, 2.5);
		float ambient = boxShadow(
			vec2(0.0, isLightWell ? 6.0 : 8.0),
			artSizeCss + vec2(0.0, isLightWell ? 6.0 : 8.0),
			pCss,
			isLightWell ? 13.0 : 18.0
		);

		vec3 shadowTint = isLightWell ? vec3(0.14, 0.11, 0.09) : vec3(0.02, 0.015, 0.01);
		float shadowAlpha = isLightWell
			? clamp(contact * 0.06 + ambient * 0.09, 0.0, 0.15)
			: clamp(contact * 0.24 + ambient * 0.42, 0.0, 0.62);
		vec3 col = mix(uWorkspaceBg, shadowTint, shadowAlpha);

		vec3 frameTint = isLightWell ? vec3(0.16, 0.12, 0.09) : vec3(0.94, 0.90, 0.86);
		float frameAlpha = isLightWell ? 0.13 : 0.08;
		col = mix(col, frameTint, hairline * frameAlpha);

		fragColor = vec4(col, 1.0);
		return;
	}

	vec2 artUv = artPx / uArtboardPx;
	vec4 comp = sampleArtboard(artUv);
	vec3 outRgb = comp.rgb + artBg * (1.0 - comp.a);
	fragColor = vec4(outRgb, 1.0);
}
`

export const FX_BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uSrcTex;
uniform vec2 uTexelDir;
uniform float uRadiusPx;

void main() {
	float r = clamp(uRadiusPx, 0.0, 96.0);
	if (r < 0.15) {
		fragColor = texture(uSrcTex, vFboUv);
		return;
	}
	float sigma = max(0.5, r * 0.45);
	float inv2s2 = 0.5 / (sigma * sigma);
	float stepPx = r / 8.0;

	vec3 rgbAccum = vec3(0.0);
	float aAccum = 0.0;
	float wSum = 0.0;
	for (int i = -8; i <= 8; i++) {
		float fi = float(i);
		float d = fi * stepPx;
		float w = exp(-d * d * inv2s2);
		vec2 uv = vFboUv + uTexelDir * d;
		vec4 s = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0)
			? vec4(0.0)
			: texture(uSrcTex, uv);
		rgbAccum += s.rgb * s.a * w;
		aAccum += s.a * w;
		wSum += w;
	}
	float outA = clamp(aAccum / max(wSum, 1e-5), 0.0, 1.0);
	vec3 outRgb = outA > 1e-4 ? (rgbAccum / max(aAccum, 1e-4)) : vec3(0.0);
	fragColor = vec4(outRgb, outA);
}
`

export const FX_STYLE_FRAG = `#version 300 es
precision highp float;

in vec2 vFboUv;
out vec4 fragColor;

uniform sampler2D uBackdrop;
uniform sampler2D uSrcTex;
uniform int uMode; // 0 = tinted alpha halo (drop shadow / outer glow), 1 = layer + stroke + blend
uniform vec2 uOffsetUv;
uniform vec3 uTintColor;
uniform float uTintOpacity;
uniform float uSpread;
uniform int uScreenBlend;
uniform int uStrokeEnabled;
uniform float uStrokeWidthPx;
uniform int uStrokePos; // 0 = outside, 1 = center, 2 = inside
uniform vec3 uStrokeColor;
uniform float uStrokeOpacity;
uniform vec2 uFboTexelSize;
uniform int uBlendMode;
uniform float uOpacity;

${BLEND_ENGINE_GLSL}

float sampleAlphaClamped(vec2 uv) {
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
	return texture(uSrcTex, uv).a;
}

void main() {
	vec4 bg = texture(uBackdrop, vFboUv);

	if (uMode == 0) {
		vec2 suv = vFboUv + uOffsetUv;
		float rawA = sampleAlphaClamped(suv);
		float sp = clamp(uSpread, 0.0, 0.92);
		float shapedA = sp > 0.001 ? clamp(rawA / max(1.0 - sp, 0.08), 0.0, 1.0) : rawA;
		float a = clamp(shapedA * uTintOpacity * uOpacity, 0.0, 1.0);
		if (a <= 0.001) {
			fragColor = bg;
			return;
		}
		vec3 col = uScreenBlend == 1
			? mix(uTintColor, 1.0 - (1.0 - bg.rgb) * (1.0 - uTintColor), bg.a)
			: uTintColor;
		float finalA = a + bg.a * (1.0 - a);
		vec3 finalRgb = finalA > 1e-5
			? (col * a + bg.rgb * bg.a * (1.0 - a)) / finalA
			: vec3(0.0);
		fragColor = vec4(finalRgb, finalA);
		return;
	}

	vec4 src = texture(uSrcTex, vFboUv);
	vec3 layerRgb = src.rgb;
	float layerA = src.a;

	if (uStrokeEnabled == 1 && uStrokeWidthPx > 0.1 && uStrokeOpacity > 0.001) {
		float sw = clamp(uStrokeWidthPx, 0.25, 48.0);
		float maxA = layerA;
		float minA = layerA;
		float rOuter = uStrokePos == 0 ? sw : (uStrokePos == 1 ? sw * 0.5 : 0.0);
		float rInner = uStrokePos == 2 ? sw : (uStrokePos == 1 ? sw * 0.5 : 0.0);

		for (int i = 0; i < 16; i++) {
			float ang = float(i) * 0.39269908; // 2*PI / 16
			vec2 dir = vec2(cos(ang), sin(ang)) * uFboTexelSize;
			if (rOuter > 0.05) {
				maxA = max(maxA, sampleAlphaClamped(vFboUv + dir * rOuter));
				if (rOuter > 3.0) {
					maxA = max(maxA, sampleAlphaClamped(vFboUv + dir * (rOuter * 0.55)));
				}
			}
			if (rInner > 0.05) {
				minA = min(minA, sampleAlphaClamped(vFboUv + dir * rInner));
				if (rInner > 3.0) {
					minA = min(minA, sampleAlphaClamped(vFboUv + dir * (rInner * 0.55)));
				}
			}
		}

		float strokeCov = 0.0;
		if (uStrokePos == 0) {
			strokeCov = clamp(maxA - layerA, 0.0, 1.0);
		} else if (uStrokePos == 2) {
			strokeCov = clamp(layerA * (1.0 - minA), 0.0, 1.0);
		} else {
			strokeCov = clamp(max(maxA - layerA, layerA * (1.0 - minA)), 0.0, 1.0);
		}
		float stA = strokeCov * uStrokeOpacity;
		if (uStrokePos == 0) {
			// Stroke sits cleanly around/behind translucent fringes
			float combA = layerA + stA * (1.0 - layerA);
			if (combA > 1e-4) {
				layerRgb = (layerRgb * layerA + uStrokeColor * stA * (1.0 - layerA)) / combA;
			}
			layerA = combA;
		} else {
			// Center / Inside stroke paints over the layer interior edge
			float combA = stA + layerA * (1.0 - stA);
			if (combA > 1e-4) {
				layerRgb = (uStrokeColor * stA + layerRgb * layerA * (1.0 - stA)) / combA;
			}
			layerA = combA;
		}
	}

	float alpha = clamp(layerA * uOpacity, 0.0, 1.0);
	if (alpha <= 0.001) {
		fragColor = bg;
		return;
	}
	if (uBlendMode == 32) {
		fragColor = vec4(bg.rgb, bg.a * (1.0 - alpha));
		return;
	}
	if (uBlendMode == 33) {
		float finalA = bg.a + alpha * (1.0 - bg.a);
		vec3 finalRgb = finalA > 1e-5
			? (bg.rgb * bg.a + layerRgb * alpha * (1.0 - bg.a)) / finalA
			: vec3(0.0);
		fragColor = vec4(finalRgb, finalA);
		return;
	}
	vec3 blended = applyBlend(bg.rgb, layerRgb, uBlendMode);
	vec3 srcComp = mix(layerRgb, blended, bg.a);
	float finalA = alpha + bg.a * (1.0 - alpha);
	vec3 finalRgb = finalA > 1e-5
		? (srcComp * alpha + bg.rgb * bg.a * (1.0 - alpha)) / finalA
		: vec3(0.0);
	fragColor = vec4(finalRgb, finalA);
}
`
