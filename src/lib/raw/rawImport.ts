// Single-File Camera RAW Document Import Helper
// ---------------------------------------------
// Description: Decodes a single Camera RAW file (CR3, ARW, NEF, RAF, DNG, etc.) into a live
// non-destructive StudioDocument backed by a linear RGBA16F GPU buffer and .imagelab sidecar name.

import { createDocumentFromImages, stripFileExtension } from '../documentFactory'
import type { StudioDocument } from '../types'
import { decodeRawLinearBuffer, type RawDecodeSource } from './rawDecoder'
import { RAW_EXTENSIONS } from './rawFormats'

export const RAW_FILE_ACCEPT = RAW_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export async function importRawSourceToDocument(
	source: RawDecodeSource,
	opts: { maxEdge?: number } = {}
): Promise<StudioDocument> {
	const decoded = await decodeRawLinearBuffer(source, { maxEdge: opts.maxEdge ?? 2560 })
	const doc = createDocumentFromImages([
		{
			name: source.name,
			srcDataUrl: decoded.previewDataUrl,
			width: decoded.rawSpec.fullWidth,
			height: decoded.rawSpec.fullHeight
		}
	])
	if (doc.layers[0]) {
		doc.layers[0].rawSpec = decoded.rawSpec
	}
	doc.sourceFileName = `${stripFileExtension(source.name)}.imagelab`
	return doc
}
