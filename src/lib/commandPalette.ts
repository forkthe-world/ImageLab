// Fuzzy Command Palette
// ---------------------
// Description: Pure fuzzy command matcher for the bottom '/' quick-command bar.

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
		shortcut: 'K',
		category: 'ai'
	},
	{
		id: 'upscale-4k',
		label: 'AI: Upscale Canvas to 4K',
		keywords: ['upscale', '4k', '8k', 'resolution', 'ai'],
		category: 'ai'
	},
	{
		id: 'relight',
		label: 'Toggle 3D Relighting Mode',
		keywords: ['relight', 'light', '3d', 'shader'],
		shortcut: 'L',
		category: 'view'
	},
	{
		id: 'wipe',
		label: 'Toggle Before / After Split Wipe',
		keywords: ['wipe', 'compare', 'before', 'after', 'split'],
		shortcut: 'W',
		category: 'view'
	},
	{
		id: 'toggle-scopes',
		label: 'Toggle RGB / Luma Scopes',
		keywords: ['scopes', 'histogram', 'waveform', 'rgb', 'color'],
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
		label: 'Tool: Brush Paint',
		keywords: ['tool', 'paint', 'brush', 'draw'],
		shortcut: 'P',
		category: 'tool',
		payload: 'paint'
	},
	{
		id: 'tool:mask-brush',
		label: 'Tool: Mask Brush',
		keywords: ['tool', 'mask', 'brush'],
		shortcut: 'B',
		category: 'tool',
		payload: 'mask-brush'
	},
	{
		id: 'tool:mask-eraser',
		label: 'Tool: Eraser',
		keywords: ['tool', 'eraser', 'erase'],
		shortcut: 'E',
		category: 'tool',
		payload: 'mask-eraser'
	},
	{
		id: 'tool:doodle',
		label: 'Tool: AI Doodle Guide',
		keywords: ['tool', 'doodle', 'sketch'],
		shortcut: 'D',
		category: 'tool',
		payload: 'doodle'
	},
	{
		id: 'tool:shape',
		label: 'Tool: Vector Shape',
		keywords: ['tool', 'shape', 'vector', 'rectangle', 'circle'],
		shortcut: 'U',
		category: 'tool',
		payload: 'shape'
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
		label: 'Tool: 3D Light',
		keywords: ['tool', 'light', '3d', 'relight'],
		shortcut: 'L',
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
		id: 'tool:wipe',
		label: 'Tool: Split Wipe',
		keywords: ['tool', 'wipe', 'compare'],
		shortcut: 'W',
		category: 'tool',
		payload: 'wipe'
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
		id: 'export',
		label: 'Export Image / .imagelab / SVG',
		keywords: ['export', 'save', 'png', 'svg', 'zip'],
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
	extraCommands: PaletteCommand[] = []
): PaletteCommand[] {
	const pool = extraCommands.length > 0 ? [...commands, ...extraCommands] : commands
	const clean = query.replace(/^\/+/, '').trim()
	if (!clean) return pool.slice(0, 10)
	return pool
		.map((cmd) => {
			const idScore = fuzzyScore(clean, cmd.id)
			const best = Math.max(
				idScore > 0 ? idScore + 10 : 0,
				fuzzyScore(clean, cmd.label),
				...cmd.keywords.map((k) => fuzzyScore(clean, k))
			)
			return { cmd, score: best }
		})
		.filter((entry) => entry.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, 10)
		.map((entry) => entry.cmd)
}
