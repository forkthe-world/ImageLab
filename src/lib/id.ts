// Deterministic & Unique IDs
// ----------------------------
// Description: Generates deterministic hash-based IDs and collision-free runtime entity IDs.

export function detId(namespace: string, key: string): string {
	const input = `${namespace}:${key}`
	let h1 = 0x811c9dc5
	let h2 = 0x9e3779b9
	for (let i = 0; i < input.length; i++) {
		const c = input.charCodeAt(i)
		h1 ^= c
		h1 = Math.imul(h1, 0x01000193)
		h2 ^= c + (i << 1)
		h2 = Math.imul(h2, 0x85ebca6b)
	}
	const hex1 = (h1 >>> 0).toString(16).padStart(8, '0')
	const hex2 = (h2 >>> 0).toString(16).padStart(8, '0')
	return `${namespace}-${hex1}${hex2}`
}

let seq = 0

export function makeId(prefix = 'id'): string {
	seq = (seq + 1) % 1000000
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
	}
	return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}`
}

