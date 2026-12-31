// Fuzzy Command Palette
// ---------------------
// Description: Pure fuzzy command matcher for the bottom '/' quick-command bar.

import { translatePhrase, type LocaleId } from './i18n/core'

export interface PaletteCommand {
	id: string
	label: string
	keywords: string[]
	shortcut?: string
	category: 'ai' | 'view' | 'layer' | 'file' | 'tool' | 'preset'
	payload?: string
}

export const PALETTE_COMMANDS: PaletteCommand[] = [
	{
		id: 'toggle-outline-view',
		label: 'View: Outline View (Vector Wireframe)',
		keywords: ['outline', 'wireframe', 'vector', 'fil de fer', 'view', 'skeleton'],
		shortcut: 'Ctrl+Y',
		category: 'view'
	},
	{
		id: 'toggle-pixel-preview',
		label: 'View: Pixel Preview (1×)',
		keywords: ['pixel', 'preview', 'apercu', '1x', 'grid', 'vector', 'view'],
		shortcut: 'Alt+Ctrl+Y',
		category: 'view'
	},
	{
		id: 'explode',
		label: 'AI: Explode Scene into 3–6 Layers',
		keywords: ['explode', 'decompose', 'layers', 'split', 'ai'],
		category: 'ai'
	},
	{
		id: 'normals',
		label: 'AI: Generate 3D Surface Normals',
		keywords: ['normals', '3d', 'relight', 'perception', 'ai'],
		category: 'ai'
	},
	{
		id: 'depth',
		label: 'AI: Generate Metric Depth Map',
		keywords: ['depth', 'bokeh', 'dof', 'fog', 'parallax', 'ai'],
		category: 'ai'
	},
	{
		id: 'ai-delight',
		label: 'AI: De-Light (Remove Original Shadows)',
		keywords: ['delight', 'albedo', 'shadows', 'remove', 'ai'],
		category: 'ai'
	},
	{
		id: 'cutout',
		label: 'AI: Cutout Subject to RGBA',
		keywords: ['cutout', 'alpha', 'transparent', 'remove background', 'ai'],
		category: 'ai'
	},
	{
		id: 'upscale-4k',
		label: 'AI: Upscale Canvas to 4K',
		keywords: ['upscale', '4k', '8k', 'resolution', 'ai'],
		category: 'ai'
	},
	{
		id: 'select-subject',
		label: 'Smart Select: Select Subject (Local WebGPU $0)',
		keywords: ['select', 'subject', 'smart', 'birefnet', 'hair', 'cutout', 'background'],
		category: 'tool'
	},
	{
		id: 'smart-object',
		label: 'Smart Select: Interactive Object Tool (EdgeTAM)',
		keywords: ['smart', 'object', 'sam', 'edgetam', 'pin', 'hover', 'select'],
		category: 'tool'
	},
	{
		id: 'smart-wand',
		label: 'Smart Select: CIELAB Smart Wand',
		keywords: ['wand', 'magic', 'color', 'flood', 'cielab', 'select'],
		category: 'tool'
	},
	{
		id: 'smart-brush',
		label: 'Smart Select: Quick Select Edge Brush',
		keywords: ['quick', 'brush', 'smart', 'edge', 'select'],
		category: 'tool'
	},
	{
		id: 'refine-selection',
		label: 'Smart Select: Refine Selection Edges (Guided Filter)',
		keywords: ['refine', 'hair', 'matte', 'edge', 'feather', 'select'],
		category: 'tool'
	},
	{
		id: 'magic-remove',
		label: 'AI Magic Remove Selected Object (NB3)',
		keywords: ['magic', 'remove', 'erase', 'inpaint', 'delete', 'object', 'clean', 'ai'],
		category: 'ai'
	},
	{
		id: 'content-aware-fill',
		label: 'Edit: Content-Aware Fill… ($0 Local PatchMatch / AI)',
		keywords: ['content', 'aware', 'fill', 'inpaint', 'remove', 'patchmatch', 'heal', 'selection'],
		shortcut: 'Shift+Backspace',
		category: 'layer'
	},
	{
		id: 'frequency-separation',
		label: 'Layer: Frequency Separation… (Gaussian & Edge-Preserving)',
		keywords: [
			'frequency',
			'separation',
			'skin',
			'portrait',
			'jewelry',
			'texture',
			'bilateral',
			'retouch'
		],
		category: 'layer'
	},
	{
		id: 'toggle-visualize-spots',
		label: 'View: Toggle Visualize Spots (Dust & Blemish Map)',
		keywords: ['visualize', 'spots', 'dust', 'blemish', 'speck', 'sensor', 'jewelry', 'retouch'],
		category: 'view'
	},
	{
		id: 'content-aware-fill',
		label: 'Edit: Content-Aware Fill… ($0 Local PatchMatch / AI)',
		keywords: ['content', 'aware', 'fill', 'inpaint', 'remove', 'patchmatch', 'heal', 'selection'],
		shortcut: 'Shift+Backspace',
		category: 'layer'
	},
	{
		id: 'frequency-separation',
		label: 'Layer: Frequency Separation… (Gaussian & Edge-Preserving)',
		keywords: [
			'frequency',
			'separation',
			'skin',
			'portrait',
			'jewelry',
			'texture',
			'bilateral',
			'retouch'
		],
		category: 'layer'
	},
	{
		id: 'toggle-visualize-spots',
		label: 'View: Toggle Visualize Spots (Dust & Blemish Map)',
		keywords: ['visualize', 'spots', 'dust', 'blemish', 'speck', 'sensor', 'jewelry', 'retouch'],
		category: 'view'
	},
	{
		id: 'invert-selection',
		label: 'Selection: Invert Selection',
		keywords: ['invert', 'selection', 'flip', 'marquee'],
		shortcut: 'Ctrl+Shift+I',
		category: 'tool'
	},
	{
		id: 'project-library',
		label: 'File: Project Library & Starter Scenes…',
		keywords: [
			'library',
			'projects',
			'home',
			'gallery',
			'saved',
			'starter',
			'demo',
			'bibliotheque'
		],
		shortcut: 'Ctrl+Shift+L',
		category: 'file'
	},
	{
		id: 'filter-gallery',
		label: 'Filter Gallery… (42 Live GPU Filters)',
		keywords: [
			'filter',
			'gallery',
			'blur',
			'sharpen',
			'distort',
			'stylize',
			'pixel',
			'kuwahara',
			'glass',
			'halation',
			'crt',
			'watercolor',
			'ascii',
			'glitch',
			'3d'
		],
		category: 'layer'
	},
	{
		id: 'filter:kuwahara',
		label: 'Filter: Anisotropic Oil Paint (Kuwahara)',
		keywords: ['filter', 'oil', 'paint', 'kuwahara', 'painterly', 'stylize', 'artistic'],
		category: 'layer',
		payload: 'kuwahara'
	},
	{
		id: 'filter:fluted-glass',
		label: 'Filter: Fluted & Frosted Glass Refraction',
		keywords: ['filter', 'glass', 'fluted', 'frosted', 'prism', 'refract', 'distort'],
		category: 'layer',
		payload: 'fluted-glass'
	},
	{
		id: 'filter:halation',
		label: 'Filter: Anamorphic Film Halation',
		keywords: ['filter', 'halation', 'anamorphic', 'glow', 'cinema', 'film', 'streak'],
		category: 'layer',
		payload: 'halation'
	},
	{
		id: 'filter:gaussian-blur',
		label: 'Filter: Gaussian Blur',
		keywords: ['filter', 'gaussian', 'blur', 'soft'],
		category: 'layer',
		payload: 'gaussian-blur'
	},
	{
		id: 'filter:unsharp-mask',
		label: 'Filter: Unsharp Mask',
		keywords: ['filter', 'sharpen', 'unsharp', 'crisp', 'detail'],
		category: 'layer',
		payload: 'unsharp-mask'
	},
	{
		id: 'filter:glitch',
		label: 'Filter: Glitch & RGB Scanlines',
		keywords: ['filter', 'glitch', 'rgb', 'scanlines', 'cyber', 'distort'],
		category: 'layer',
		payload: 'glitch'
	},
	{
		id: 'filter:toon-3d',
		label: 'Filter: 3D Normal Cel / Toon Ink',
		keywords: ['filter', '3d', 'toon', 'cel', 'normal', 'ink', 'comic'],
		category: 'layer',
		payload: 'toon-3d'
	},
	{
		id: 'filter:iridescence-3d',
		label: 'Filter: 3D Thin-Film Iridescence',
		keywords: ['filter', '3d', 'iridescence', 'dichroic', 'pearl', 'oil slick', 'normal'],
		category: 'layer',
		payload: 'iridescence-3d'
	},
	{
		id: 'filter:mosaic',
		label: 'Filter: Mosaic & Pixel Art Studio',
		keywords: [
			'filter',
			'pixel',
			'pixel art',
			'mosaic',
			'gameboy',
			'pico-8',
			'nes',
			'retro',
			'bayer'
		],
		category: 'layer',
		payload: 'mosaic'
	},
	{
		id: 'filter:crt-monitor',
		label: 'Filter: CRT Arcade Monitor',
		keywords: ['filter', 'crt', 'arcade', 'phosphor', 'scanlines', 'retro', 'monitor'],
		category: 'layer',
		payload: 'crt-monitor'
	},
	{
		id: 'filter:watercolor',
		label: 'Filter: Watercolor Wash',
		keywords: ['filter', 'watercolor', 'wash', 'pigment', 'paint', 'artistic', 'paper'],
		category: 'layer',
		payload: 'watercolor'
	},
	{
		id: 'filter:stained-glass',
		label: 'Filter: Stained Glass / Lead',
		keywords: ['filter', 'stained', 'glass', 'voronoi', 'lead', 'cathedral', 'mosaic'],
		category: 'layer',
		payload: 'stained-glass'
	},
	{
		id: 'filter:ascii-art',
		label: 'Filter: ASCII / Block Art',
		keywords: ['filter', 'ascii', 'braille', 'terminal', 'blocks', 'text', 'retro'],
		category: 'layer',
		payload: 'ascii-art'
	},
	{
		id: 'filter:orton-glow',
		label: 'Filter: Orton Ethereal Glow',
		keywords: ['filter', 'orton', 'glow', 'dreamy', 'ethereal', 'landscape', 'soft'],
		category: 'layer',
		payload: 'orton-glow'
	},
	{
		id: 'filter:starburst',
		label: 'Filter: Starburst Diffraction',
		keywords: ['filter', 'starburst', 'diffraction', 'star', 'glint', 'sparkle', 'lens'],
		category: 'layer',
		payload: 'starburst'
	},
	{
		id: 'filter:infrared-aero',
		label: 'Filter: Infrared Aerochrome',
		keywords: ['filter', 'infrared', 'aerochrome', 'kodak', 'foliage', 'film', 'ir'],
		category: 'layer',
		payload: 'infrared-aero'
	},
	{
		id: 'filter:fresnel-rim-3d',
		label: 'Filter: 3D Fresnel Rim Glow',
		keywords: ['filter', '3d', 'fresnel', 'rim', 'backlight', 'glow', 'normal'],
		category: 'layer',
		payload: 'fresnel-rim-3d'
	},
	{
		id: 'relight',
		label: '3D Relighting Tool & Rig',
		keywords: ['relight', 'light', '3d', 'shader'],
		shortcut: 'K',
		category: 'view'
	},
	{
		id: 'wipe',
		label: 'Toggle Before / After Split Wipe',
		keywords: ['wipe', 'compare', 'before', 'after', 'split'],
		category: 'view'
	},
	{
		id: 'add-ai-guide',
		label: 'Add Non-Exporting AI Guide Sketch Layer',
		keywords: ['guide', 'ai', 'sketch', 'doodle', 'annotation', 'layer'],
		category: 'layer'
	},
	{
		id: 'toggle-scopes',
		label: 'Toggle RGB / Luma Scopes',
		keywords: ['scopes', 'histogram', 'waveform', 'rgb', 'color'],
		category: 'view'
	},
	{
		id: 'toggle-history-panel',
		label: 'Toggle Dockable History & Snapshots Panel',
		keywords: ['history', 'undo', 'redo', 'snapshots', 'panel', 'photoshop'],
		category: 'view'
	},
	{
		id: 'capture-snapshot',
		label: 'History: Capture Named Snapshot',
		keywords: ['snapshot', 'checkpoint', 'history', 'save', 'compare'],
		category: 'view'
	},
	{
		id: 'toggle-procedural-timeline',
		label: 'Toggle Fusion 360 Procedural Timeline',
		keywords: ['procedural', 'timeline', 'fusion', 'rollback', 'features', 'history'],
		category: 'view'
	},
	{
		id: 'play-build-replay',
		label: 'Procedural Timeline: Play / Pause Build Replay',
		keywords: ['play', 'replay', 'build', 'timeline', 'procedural', 'fusion', 'animate'],
		category: 'view'
	},
	{
		id: 'crop-resize',
		label: 'Crop & Resize Canvas…',
		keywords: ['crop', 'resize', 'canvas', 'dimensions'],
		category: 'view'
	},
	{
		id: 'add-text',
		label: 'Add Live Text Layer',
		keywords: ['text', 'type', 'font', 'label'],
		shortcut: 'T',
		category: 'layer'
	},
	{
		id: 'tool-gradient',
		label: 'Gradient Fill Tool (Linear / Radial / Conic)',
		keywords: ['gradient', 'fill', 'linear', 'radial', 'conic', 'ramp'],
		shortcut: 'G',
		category: 'tool'
	},
	{
		id: 'tool-bucket',
		label: 'Paint Bucket Flood-Fill Tool (Color / Pattern)',
		keywords: ['bucket', 'flood', 'fill', 'paint', 'pattern'],
		shortcut: 'Shift+G',
		category: 'tool'
	},
	{
		id: 'open-procedural',
		label: 'Procedural Vector Studio (21 blob-creator Generators)…',
		keywords: ['procedural', 'blob', 'truchet', 'bauhaus', 'topo', 'leaf', 'svg', 'vector', 'mask'],
		category: 'layer'
	},
	{
		id: 'define-pattern-layer',
		label: 'Pattern: Save Active Layer to Pattern Library',
		keywords: ['pattern', 'define', 'swatch', 'tile', 'save', 'custom'],
		category: 'layer'
	},
	{
		id: 'toggle-wrap-grid',
		label: 'View: Toggle Seamless Tile Wrap-Around (Grid)',
		keywords: ['wrap', 'seamless', 'tile', 'repeat', 'pattern', 'paint'],
		category: 'view'
	},
	{
		id: 'offset-50',
		label: 'Pattern: Offset Layer 50% (Seam Check Wrap)',
		keywords: ['offset', '50', 'seam', 'wrap', 'tile', 'seamless', 'pattern'],
		category: 'layer'
	},
	{
		id: 'pattern-maker',
		label: 'Seamless Pattern Maker…',
		keywords: ['pattern', 'tile', 'seamless', 'repeat'],
		category: 'layer'
	},
	{
		id: 'fit-view',
		label: 'Fit Canvas to Viewport',
		keywords: ['fit', 'zoom', 'center', 'reset'],
		shortcut: 'Ctrl+0',
		category: 'view'
	},
	{
		id: 'toggle-theme',
		label: 'Switch Light / Dark Studio Theme',
		keywords: ['theme', 'dark', 'light', 'paper', 'ecru'],
		category: 'view'
	},
	{
		id: 'new-project',
		label: 'New Document…',
		keywords: ['new', 'document', 'canvas', 'create', 'import'],
		category: 'file'
	},
	{
		id: 'open-shoot',
		label: 'Open Shoot Folder Library…',
		keywords: ['shoot', 'folder', 'library', 'capture', 'photos'],
		category: 'file'
	},
	{
		id: 'shortcuts',
		label: 'Keyboard Shortcuts',
		keywords: ['shortcuts', 'keys', 'hotkeys', 'help'],
		shortcut: '?',
		category: 'view'
	},
	{
		id: 'preset:studio',
		label: 'Lighting Preset: Studio Key + Rim',
		keywords: ['preset', 'studio', 'relight', 'lighting'],
		category: 'preset',
		payload: 'studio'
	},
	{
		id: 'preset:golden',
		label: 'Lighting Preset: Golden Hour',
		keywords: ['preset', 'golden', 'sunset', 'warm', 'lighting'],
		category: 'preset',
		payload: 'golden'
	},
	{
		id: 'preset:cyber',
		label: 'Lighting Preset: Cyber Dual Rim',
		keywords: ['preset', 'cyber', 'teal', 'copper', 'lighting'],
		category: 'preset',
		payload: 'cyber'
	},
	{
		id: 'preset:noir',
		label: 'Lighting Preset: Film Noir',
		keywords: ['preset', 'noir', 'dramatic', 'monochrome', 'lighting'],
		category: 'preset',
		payload: 'noir'
	},
	{
		id: 'preset:flat',
		label: 'Lighting Preset: Flat Overcast',
		keywords: ['preset', 'flat', 'soft', 'overcast', 'lighting'],
		category: 'preset',
		payload: 'flat'
	},
	{
		id: 'tool:select',
		label: 'Tool: Move & Transform',
		keywords: ['tool', 'select', 'move', 'transform'],
		shortcut: 'V',
		category: 'tool',
		payload: 'select'
	},
	{
		id: 'tool:direct-select',
		label: 'Tool: Direct Select (Bezier Nodes)',
		keywords: ['tool', 'direct', 'node', 'anchor', 'bezier', 'vector'],
		shortcut: 'A',
		category: 'tool',
		payload: 'direct-select'
	},
	{
		id: 'tool:marquee',
		label: 'Tool: Marquee Selection',
		keywords: ['tool', 'marquee', 'rect', 'ellipse', 'selection'],
		shortcut: 'M',
		category: 'tool',
		payload: 'marquee'
	},
	{
		id: 'tool:lasso',
		label: 'Tool: Lasso (Freehand / Polygonal / Magnetic)',
		keywords: ['tool', 'lasso', 'polygonal', 'magnetic', 'selection'],
		shortcut: 'L',
		category: 'tool',
		payload: 'lasso'
	},
	{
		id: 'tool:smart-select',
		label: 'Tool: Smart Select (Object / Brush / Wand / Range)',
		keywords: ['tool', 'smart', 'wand', 'object', 'quick', 'selection'],
		shortcut: 'W',
		category: 'tool',
		payload: 'smart-select'
	},
	{
		id: 'tool:crop',
		label: 'Tool: Crop & Generative Expand',
		keywords: ['tool', 'crop', 'trim', 'expand'],
		shortcut: 'C',
		category: 'tool',
		payload: 'crop'
	},
	{
		id: 'tool:pixel-pencil',
		label: 'Tool: Pixel Pencil (1px / 2px + Mirror-X)',
		keywords: ['tool', 'pixel', 'pencil', 'sprite', '16px', 'grid'],
		shortcut: 'N',
		category: 'tool',
		payload: 'pixel-pencil'
	},
	{
		id: 'tool:heal',
		label: 'Tool: Spot Healing Brush & Clone Stamp ($0)',
		keywords: ['tool', 'heal', 'spot', 'clone', 'stamp', 'blemish', 'retouch'],
		shortcut: 'J',
		category: 'tool',
		payload: 'heal'
	},
	{
		id: 'tool:tone-brush',
		label: 'Tool: Dodge, Burn & Sponge Tonal Brush',
		keywords: ['tool', 'dodge', 'burn', 'sponge', 'exposure', 'retouch'],
		shortcut: 'O',
		category: 'tool',
		payload: 'tone-brush'
	},
	{
		id: 'tool:hand',
		label: 'Tool: Hand Pan',
		keywords: ['tool', 'hand', 'pan'],
		shortcut: 'H',
		category: 'tool',
		payload: 'hand'
	},
	{
		id: 'tool:zoom',
		label: 'Tool: Zoom',
		keywords: ['tool', 'zoom', 'magnify'],
		shortcut: 'Z',
		category: 'tool',
		payload: 'zoom'
	},
	{
		id: 'tool:paint',
		label: 'Tool: Brush (Layer Pixels / Mask / AI Mask)',
		keywords: ['tool', 'paint', 'brush', 'draw', 'mask'],
		shortcut: 'B',
		category: 'tool',
		payload: 'paint'
	},
	{
		id: 'tool:eraser',
		label: 'Tool: Eraser (Pixel Alpha / Layer Mask)',
		keywords: ['tool', 'eraser', 'erase', 'alpha', 'mask'],
		shortcut: 'E',
		category: 'tool',
		payload: 'eraser'
	},
	{
		id: 'tool:pen',
		label: 'Tool: Bezier Pen & Curvature',
		keywords: ['tool', 'pen', 'bezier', 'path', 'curve', 'vector'],
		shortcut: 'P',
		category: 'tool',
		payload: 'pen'
	},
	{
		id: 'tool:shape',
		label: 'Tool: Vector Shape & Pathfinder',
		keywords: ['tool', 'shape', 'vector', 'rectangle', 'circle', 'boolean', 'pathfinder'],
		shortcut: 'U',
		category: 'tool',
		payload: 'shape'
	},
	{
		id: 'tool:perspective-grid',
		label: 'Tool: Perspective Grid (1-Pt / 2-Pt / 3-Pt)',
		keywords: ['tool', 'perspective', 'grid', 'vanishing', 'plane', 'homography', '3d', 'vector'],
		shortcut: 'Shift+P',
		category: 'tool',
		payload: 'perspective-grid'
	},
	{
		id: 'tool:graph',
		label: 'Tool: Live Vector Graph (Column / Line / Area / Pie / Radar / Scatter)',
		keywords: [
			'tool',
			'graph',
			'chart',
			'bar',
			'column',
			'line',
			'pie',
			'radar',
			'scatter',
			'csv',
			'data'
		],
		shortcut: 'J',
		category: 'tool',
		payload: 'graph'
	},
	{
		id: 'tool:text',
		label: 'Tool: Text Type',
		keywords: ['tool', 'text', 'type', 'font'],
		shortcut: 'T',
		category: 'tool',
		payload: 'text'
	},
	{
		id: 'tool:light',
		label: 'Tool: 3D Light Gizmo',
		keywords: ['tool', 'light', '3d', 'relight'],
		shortcut: 'K',
		category: 'tool',
		payload: 'light'
	},
	{
		id: 'tool:eyedropper',
		label: 'Tool: Eyedropper',
		keywords: ['tool', 'eyedropper', 'color', 'sample'],
		shortcut: 'I',
		category: 'tool',
		payload: 'eyedropper'
	},
	{
		id: 'demo-mug',
		label: 'Open Mug 3D Relight Demo',
		keywords: ['mug', 'demo', 'relight', 'normals'],
		category: 'file'
	},
	{
		id: 'demo-sol',
		label: 'Open SOL 3-Layer NB3 Demo',
		keywords: ['sol', 'cactus', 'demo', 'layers'],
		category: 'file'
	},
	{
		id: 'demo-neon',
		label: 'Open Nocturne Bar (Glass & Neon FX) Demo',
		keywords: ['nocturne', 'neon', 'glass', 'foil', 'demo', 'fx'],
		category: 'file'
	},
	{
		id: 'demo-sticker',
		label: 'Open Field Guide (Sticker & Print FX) Demo',
		keywords: ['sticker', 'camera', 'rangefinder', 'long shadow', 'demo', 'fx'],
		category: 'file'
	},
	{
		id: 'export',
		label: 'Export Studio (PNG / WebP / AVIF / PSD / .imagelab)',
		keywords: ['export', 'save', 'png', 'webp', 'jpeg', 'avif', 'psd', 'photoshop', 'svg', 'zip'],
		shortcut: 'Ctrl+Shift+E',
		category: 'file'
	},
	{
		id: 'settings',
		label: 'Open API & Studio Settings',
		keywords: ['settings', 'api', 'key', 'openrouter', 'gemini'],
		category: 'file'
	}
]

export function buildDynamicLayerCommands(
	layers: Array<{ id: string; name: string; kind: string }>
): PaletteCommand[] {
	return layers.map((l) => ({
		id: `select-layer:${l.id}`,
		label: `Layer: ${l.name}`,
		keywords: ['layer', 'select', l.kind, l.name],
		category: 'layer',
		payload: l.id
	}))
}

function fuzzyScore(query: string, target: string): number {
	const q = query.trim().toLowerCase()
	const t = target.toLowerCase()
	if (!q) return 1
	if (t.startsWith(q)) return 100
	const idx = t.indexOf(q)
	if (idx >= 0) return 75 - Math.min(30, idx)

	let qi = 0
	let gaps = 0
	for (let ti = 0; ti < t.length && qi < q.length; ti++) {
		if (t[ti] === q[qi]) {
			qi++
		} else if (qi > 0) {
			gaps++
		}
	}
	if (qi === q.length) return Math.max(10, 50 - gaps)
	return 0
}

export function matchCommands(
	query: string,
	commands: PaletteCommand[] = PALETTE_COMMANDS,
	extraCommands: PaletteCommand[] = [],
	locale: LocaleId = 'en'
): PaletteCommand[] {
	const pool = extraCommands.length > 0 ? [...commands, ...extraCommands] : commands
	const clean = query.replace(/^\/+/, '').trim()
	if (!clean) return pool.slice(0, 10)
	return pool
		.map((cmd) => {
			const idScore = fuzzyScore(clean, cmd.id)
			const localizedLabel = locale !== 'en' ? translatePhrase(locale, cmd.label) : cmd.label
			const best = Math.max(
				idScore > 0 ? idScore + 10 : 0,
				fuzzyScore(clean, cmd.label),
				localizedLabel !== cmd.label ? fuzzyScore(clean, localizedLabel) : 0,
				...cmd.keywords.map((k) => fuzzyScore(clean, k))
			)
			return { cmd, score: best }
		})
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, 10)
		.map((entry) => entry.cmd)
}
