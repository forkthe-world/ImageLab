// Minimal Zero-Dependency Pure-TS XML Parser
// ------------------------------------------
// Description: Lightweight, Node + Browser safe XML tree parser for IDML packages and XMP
// metadata packets. Ignores <!DOCTYPE> and <!ENTITY> declarations (immune to XXE / entity
// expansion attacks), decodes standard XML + numeric character references, preserves CDATA
// sections, and exposes compact DOM-free traversal helpers.

export interface XmlNode {
	/** Qualified tag name as written (e.g. `idPkg:Spread` or `TextFrame`). */
	tag: string
	/** Namespace-stripped local tag name (e.g. `Spread` or `TextFrame`). */
	localName: string
	attrs: Record<string, string>
	children: XmlNode[]
	/** Concatenated direct text content inside this element. */
	text: string
	/** Ordered child items preserving interleaved text & elements (critical for IDML Content + Br). */
	parts: Array<string | XmlNode>
}

const NAMED_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'"
}

export function decodeXmlEntities(input: string): string {
	if (!input.includes('&')) return input
	return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, body: string) => {
		if (body.startsWith('#x') || body.startsWith('#X')) {
			const code = Number.parseInt(body.slice(2), 16)
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: full
		}
		if (body.startsWith('#')) {
			const code = Number.parseInt(body.slice(1), 10)
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: full
		}
		return NAMED_ENTITIES[body] ?? full
	})
}

function localTagName(tag: string): string {
	const idx = tag.indexOf(':')
	return idx >= 0 ? tag.slice(idx + 1) : tag
}

function parseAttributes(raw: string): Record<string, string> {
	const attrs: Record<string, string> = {}
	let i = 0
	const len = raw.length
	while (i < len) {
		while (i < len && raw.charCodeAt(i) <= 32) i++
		if (i >= len) break
		const nameStart = i
		while (
			i < len &&
			raw.charCodeAt(i) > 32 &&
			raw[i] !== '=' &&
			raw[i] !== '/' &&
			raw[i] !== '>'
		) {
			i++
		}
		const name = raw.slice(nameStart, i)
		if (!name) {
			i++
			continue
		}
		while (i < len && raw.charCodeAt(i) <= 32) i++
		if (raw[i] !== '=') {
			attrs[name] = ''
			continue
		}
		i++ // skip '='
		while (i < len && raw.charCodeAt(i) <= 32) i++
		const quote = raw[i]
		if (quote === '"' || quote === "'") {
			i++
			const valStart = i
			while (i < len && raw[i] !== quote) i++
			attrs[name] = decodeXmlEntities(raw.slice(valStart, i))
			if (i < len) i++
		} else {
			const valStart = i
			while (i < len && raw.charCodeAt(i) > 32 && raw[i] !== '/' && raw[i] !== '>') i++
			attrs[name] = decodeXmlEntities(raw.slice(valStart, i))
		}
	}
	return attrs
}

/**
 * Parses an XML string into a root `XmlNode` (returns `null` when empty or no element exists).
 * Preserves InDesign `<?ACE 18?>` current-page-number processing instructions as `{{page}}`
 * text tokens inside parent elements when `preserveInDesignPageMarkers` is enabled (default true).
 */
export function parseXml(
	xmlInput: string,
	opts?: { preserveInDesignPageMarkers?: boolean }
): XmlNode | null {
	const preserveAce = opts?.preserveInDesignPageMarkers !== false
	// Strip UTF-8 BOM if present
	const xml = xmlInput.charCodeAt(0) === 0xfeff ? xmlInput.slice(1) : xmlInput
	const len = xml.length
	const stack: XmlNode[] = []
	let root: XmlNode | null = null
	let i = 0

	const pushText = (rawText: string) => {
		if (!rawText || stack.length === 0) return
		const top = stack[stack.length - 1]!
		const decoded = decodeXmlEntities(rawText)
		top.text += decoded
		top.parts.push(decoded)
	}

	while (i < len) {
		const lt = xml.indexOf('<', i)
		if (lt < 0) {
			pushText(xml.slice(i))
			break
		}
		if (lt > i) {
			pushText(xml.slice(i, lt))
		}

		// Comments: <!-- ... -->
		if (xml.startsWith('<!--', lt)) {
			const end = xml.indexOf('-->', lt + 4)
			i = end >= 0 ? end + 3 : len
			continue
		}

		// CDATA: <![CDATA[ ... ]]>
		if (xml.startsWith('<![CDATA[', lt)) {
			const end = xml.indexOf(']]>', lt + 9)
			const body = end >= 0 ? xml.slice(lt + 9, end) : xml.slice(lt + 9)
			if (stack.length > 0 && body) {
				const top = stack[stack.length - 1]!
				top.text += body
				top.parts.push(body)
			}
			i = end >= 0 ? end + 3 : len
			continue
		}

		// Processing instructions: <? ... ?>
		if (xml.startsWith('<?', lt)) {
			const end = xml.indexOf('?>', lt + 2)
			const piBody = end >= 0 ? xml.slice(lt + 2, end).trim() : ''
			// InDesign IDML current page number marker: <?ACE 18?>
			if (preserveAce && piBody === 'ACE 18' && stack.length > 0) {
				const top = stack[stack.length - 1]!
				top.text += '{{page}}'
				top.parts.push('{{page}}')
			}
			i = end >= 0 ? end + 2 : len
			continue
		}

		// DOCTYPE / ENTITY / declarations: <! ... > (explicitly ignored for XXE safety)
		if (xml.startsWith('<!', lt)) {
			let depth = 0
			let p = lt + 2
			while (p < len) {
				const ch = xml[p]
				if (ch === '[') depth++
				else if (ch === ']') depth = Math.max(0, depth - 1)
				else if (ch === '>' && depth === 0) {
					p++
					break
				}
				p++
			}
			i = p
			continue
		}

		// Closing tag: </tag>
		if (xml[lt + 1] === '/') {
			const gt = xml.indexOf('>', lt + 2)
			if (gt < 0) break
			const closeTag = xml.slice(lt + 2, gt).trim()
			// Pop matching tag defensively even on mildly malformed XML
			for (let s = stack.length - 1; s >= 0; s--) {
				if (stack[s]!.tag === closeTag || stack[s]!.localName === localTagName(closeTag)) {
					stack.length = s
					break
				}
			}
			i = gt + 1
			continue
		}

		// Opening / self-closing tag: <tag attr="val" ... [/]>
		let p = lt + 1
		let inQuote: string | null = null
		while (p < len) {
			const ch = xml[p]!
			if (inQuote) {
				if (ch === inQuote) inQuote = null
			} else if (ch === '"' || ch === "'") {
				inQuote = ch
			} else if (ch === '>') {
				break
			}
			p++
		}
		if (p >= len) break

		let tagContent = xml.slice(lt + 1, p).trim()
		let selfClosing = false
		if (tagContent.endsWith('/')) {
			selfClosing = true
			tagContent = tagContent.slice(0, -1).trim()
		}

		let wsIdx = -1
		for (let k = 0; k < tagContent.length; k++) {
			if (tagContent.charCodeAt(k) <= 32) {
				wsIdx = k
				break
			}
		}
		const tag = wsIdx >= 0 ? tagContent.slice(0, wsIdx) : tagContent
		const attrRaw = wsIdx >= 0 ? tagContent.slice(wsIdx + 1) : ''
		if (!tag) {
			i = p + 1
			continue
		}

		const node: XmlNode = {
			tag,
			localName: localTagName(tag),
			attrs: attrRaw ? parseAttributes(attrRaw) : {},
			children: [],
			text: '',
			parts: []
		}

		if (stack.length > 0) {
			const parent = stack[stack.length - 1]!
			parent.children.push(node)
			parent.parts.push(node)
		} else if (!root) {
			root = node
		}

		if (!selfClosing) {
			stack.push(node)
		}
		i = p + 1
	}

	return root
}

/** Finds first direct child matching exact tag or namespace-stripped localName. */
export function findChild(node: XmlNode | null | undefined, name: string): XmlNode | undefined {
	if (!node) return undefined
	return node.children.find((c) => c.tag === name || c.localName === name)
}

/** Finds all direct children matching exact tag or namespace-stripped localName. */
export function findChildren(node: XmlNode | null | undefined, name: string): XmlNode[] {
	if (!node) return []
	return node.children.filter((c) => c.tag === name || c.localName === name)
}

/** Recursively collects all descendant elements matching exact tag or localName. */
export function findAll(node: XmlNode | null | undefined, name: string): XmlNode[] {
	if (!node) return []
	const out: XmlNode[] = []
	const walk = (cur: XmlNode) => {
		for (const child of cur.children) {
			if (child.tag === name || child.localName === name) out.push(child)
			walk(child)
		}
	}
	walk(node)
	return out
}

/** Returns attribute value by exact name or local attribute suffix (ignoring namespace prefix). */
export function getAttr(node: XmlNode | null | undefined, name: string): string | undefined {
	if (!node) return undefined
	if (name in node.attrs) return node.attrs[name]
	for (const [k, v] of Object.entries(node.attrs)) {
		const idx = k.indexOf(':')
		if (idx >= 0 && k.slice(idx + 1) === name) return v
	}
	return undefined
}

/** Returns concatenated plain text of a node and all descendants. */
export function textContent(node: XmlNode | null | undefined): string {
	if (!node) return ''
	let out = ''
	for (const part of node.parts) {
		if (typeof part === 'string') out += part
		else out += textContent(part)
	}
	return out
}
