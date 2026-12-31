// Adobe InDesign (.idml & .indd) & Pure-TS XML Parser Unit Tests
// --------------------------------------------------------------
// Verifies xmlMiniParser XXE safety + InDesign <?ACE 18?> page markers, full native multi-page
// .idml ZIP+XML import (Facing Spreads, Bleed, Master Pages, Global Swatches, Paragraph &
// Character Styles, Threaded 2-frame Stories, Cubic Bézier Vectors, Merged-Cell Tables, Text
// Wrap, Picture Frames + 1-click Links/ Relink + .ilb round-trip), and binary .indd XMP/preview
// inspection + matching multi-page layout generation.

import assert from 'node:assert/strict'
import test from 'node:test'
import { zipSync } from 'fflate'
import { loadProjectContainer, saveProjectContainer } from '../container'
import {
	isIdmlFileName,
	parseIdmlPackage,
	relinkIdmlImagesFromFiles
} from '../editorial/idmlImporter'
import {
	buildBlankDocFromInddXmp,
	INDD_MAGIC_HEADER,
	inspectInddBinary,
	isInddFileName
} from '../editorial/inddXmpInspector'
import { resolvePageMasterLayers } from '../editorial/spreadEngine'
import { findAll, getAttr, parseXml, textContent } from '../xmlMiniParser'

const TINY_PNG_DATA_URL =
	'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'

function u8(str: string): Uint8Array {
	return new TextEncoder().encode(str)
}

function buildSyntheticIdmlZip(): Uint8Array {
	const designmap = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging" DOMVersion="19.0">
	<idPkg:Graphic src="Resources/Graphic.xml" />
	<idPkg:Styles src="Resources/Styles.xml" />
	<idPkg:Preferences src="Resources/Preferences.xml" />
	<idPkg:MasterSpread src="MasterSpreads/MasterSpread_u100.xml" />
	<idPkg:Spread src="Spreads/Spread_u200.xml" />
	<idPkg:Spread src="Spreads/Spread_u201.xml" />
	<idPkg:Story src="Stories/Story_u300.xml" />
	<idPkg:Story src="Stories/Story_u301.xml" />
	<idPkg:Story src="Stories/Story_u302.xml" />
	<idPkg:Story src="Stories/Story_u303.xml" />
</Document>`

	const preferences = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Preferences xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<DocumentPreference PageWidth="595.28" PageHeight="841.89" FacingPages="true" StartPageNumber="1"
		DocumentBleedTopOffset="8.5039" DocumentBleedBottomOffset="8.5039"
		DocumentBleedInsideOrLeftOffset="8.5039" DocumentBleedOutsideOrRightOffset="8.5039" />
	<MarginPreference Top="42.52" Bottom="42.52" Left="45.35" Right="39.69" ColumnCount="2" ColumnGutter="11.34" />
	<GridPreference BaselineGridShown="true" BaselineStart="42.52" BaselineDivision="12" />
</idPkg:Preferences>`

	const graphic = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Graphic xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Color Self="Color/Copper" Name="Burnished Copper" Space="CMYK" ColorValue="0 52 86 12" />
	<Color Self="Color/Sage" Name="Atelier Sage" Space="RGB" ColorValue="107 142 115" />
	<Color Self="Color/Ink" Name="Espresso Ink" Space="RGB" ColorValue="34 27 22" />
</idPkg:Graphic>`

	const styles = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Styles xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<RootParagraphStyleGroup>
		<ParagraphStyle Self="ParagraphStyle/Headline" Name="Headline" Justification="LeftAlign"
			PointSize="32" FontStyle="Bold" FillColor="Color/Copper" SpaceAfter="10">
			<Properties>
				<AppliedFont type="string">DM Serif Display</AppliedFont>
				<Leading type="unit">36</Leading>
			</Properties>
		</ParagraphStyle>
		<ParagraphStyle Self="ParagraphStyle/BodyCopy" Name="Body Copy" Justification="LeftJustified"
			PointSize="11" FontStyle="Regular" FillColor="Color/Ink" SpaceAfter="6" DropCapLines="2" DropCapCharacters="1">
			<Properties>
				<AppliedFont type="string">Libre Baskerville</AppliedFont>
				<Leading type="unit">16</Leading>
			</Properties>
		</ParagraphStyle>
	</RootParagraphStyleGroup>
	<RootCharacterStyleGroup>
		<CharacterStyle Self="CharacterStyle/Accent" Name="Accent Italic" FontStyle="Bold Italic" FillColor="Color/Copper" />
	</RootCharacterStyleGroup>
</idPkg:Styles>`

	// Facing 2-page master spread A-Master with live <?ACE 18?> page number tokens
	const masterSpread = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:MasterSpread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<MasterSpread Self="u100" NamePrefix="A" BaseName="Master">
		<Page Self="mpL" Name="A" GeometricBounds="0 0 841.89 595.28" ItemTransform="1 0 0 1 -595.28 -420.945" />
		<Page Self="mpR" Name="A" GeometricBounds="0 0 841.89 595.28" ItemTransform="1 0 0 1 0 -420.945" />
		<TextFrame Self="mtfR" ParentStory="u303" GeometricBounds="780 480 810 555" ItemTransform="1 0 0 1 0 -420.945" />
	</MasterSpread>
</idPkg:MasterSpread>`

	// Spread 1: Single Cover Page 1 (Recto) with Picture Frame (Links/hero.png + TextWrap) + Headline
	const spread1 = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Spread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Spread Self="u200">
		<Page Self="p1" Name="1" AppliedMaster="u100" GeometricBounds="0 0 841.89 595.28" ItemTransform="1 0 0 1 0 -420.945" />
		<TextFrame Self="tfCover" ParentStory="u300" Name="Cover Title" GeometricBounds="50 45 140 550" ItemTransform="1 0 0 1 0 -420.945">
			<TextFramePreference TextColumnCount="1" VerticalJustification="TopAlign" />
		</TextFrame>
		<Rectangle Self="rectHero" Name="Hero Photo" GeometricBounds="160 45 520 550" ItemTransform="1 0 0 1 0 -420.945" StrokeColor="Color/Copper" StrokeWeight="1">
			<TextWrapPreference TextWrapMode="BoundingBoxTextWrap">
				<Properties><TextWrapOffset Top="8" Bottom="8" Left="8" Right="8" /></Properties>
			</TextWrapPreference>
			<Image Self="imgHero">
				<Link Self="lnkHero" LinkResourceURI="file:/Users/studio/Package/Links/hero.png" />
			</Image>
		</Rectangle>
	</Spread>
</idPkg:Spread>`

	// Spread 2: Facing Pages 2 (Left) & 3 (Right) with threaded 2-frame body story, custom Bézier Polygon, and Table frame
	const spread2 = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Spread xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Spread Self="u201">
		<Page Self="p2" Name="2" AppliedMaster="u100" GeometricBounds="0 0 841.89 595.28" ItemTransform="1 0 0 1 -595.28 -420.945" />
		<Page Self="p3" Name="3" AppliedMaster="u100" GeometricBounds="0 0 841.89 595.28" ItemTransform="1 0 0 1 0 -420.945" />
		<TextFrame Self="tfBody1" ParentStory="u301" PreviousTextFrame="n" NextTextFrame="tfBody2" Name="Article Col 1"
			GeometricBounds="60 45 620 540" ItemTransform="1 0 0 1 -595.28 -420.945">
			<TextFramePreference TextColumnCount="2" TextColumnGutter="14" />
		</TextFrame>
		<TextFrame Self="tfBody2" ParentStory="u301" PreviousTextFrame="tfBody1" NextTextFrame="n" Name="Article Col 2"
			GeometricBounds="60 45 400 540" ItemTransform="1 0 0 1 0 -420.945">
			<TextFramePreference TextColumnCount="1" />
		</TextFrame>
		<Polygon Self="polyBadge" Name="Copper Crest" FillColor="Color/Copper" StrokeColor="Color/Ink" StrokeWeight="1.5" ItemTransform="1 0 0 1 0 -420.945">
			<Properties>
				<PathGeometry>
					<GeometryPathType PathOpen="false">
						<PathPointArray>
							<PathPointType Anchor="100 450" LeftDirection="70 450" RightDirection="130 450" />
							<PathPointType Anchor="180 510" LeftDirection="180 480" RightDirection="180 540" />
							<PathPointType Anchor="100 570" LeftDirection="130 570" RightDirection="70 570" />
						</PathPointArray>
					</GeometryPathType>
				</PathGeometry>
			</Properties>
		</Polygon>
		<TextFrame Self="tfTable" ParentStory="u302" Name="Specs Table" GeometricBounds="430 240 650 540" ItemTransform="1 0 0 1 0 -420.945" />
	</Spread>
</idPkg:Spread>`

	const storyCover = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Story Self="u300">
		<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/Headline">
			<CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]">
				<Content>Atelier Architecture &amp; Craft</Content>
			</CharacterStyleRange>
		</ParagraphStyleRange>
	</Story>
</idPkg:Story>`

	const storyBody = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Story Self="u301">
		<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/BodyCopy">
			<CharacterStyleRange AppliedCharacterStyle="CharacterStyle/$ID/[No character style]">
				<Content>First paragraph flowing smoothly across columns.</Content>
				<Br />
			</CharacterStyleRange>
			<CharacterStyleRange AppliedCharacterStyle="CharacterStyle/Accent">
				<Content>Second emphasized paragraph.</Content>
			</CharacterStyleRange>
		</ParagraphStyleRange>
	</Story>
</idPkg:Story>`

	const storyTable = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Story Self="u302">
		<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/BodyCopy">
			<Table HeaderRowCount="1" FooterRowCount="0">
				<Column SingleColumnWidth="100" />
				<Column SingleColumnWidth="100" />
				<Row SingleRowHeight="26" />
				<Row SingleRowHeight="24" />
				<Cell Name="0:0" ColumnSpan="2" FillColor="Color/Copper"><ParagraphStyleRange><CharacterStyleRange><Content>Atelier Summary</Content></CharacterStyleRange></ParagraphStyleRange></Cell>
				<Cell Name="0:1"><ParagraphStyleRange><CharacterStyleRange><Content>Paper</Content></CharacterStyleRange></ParagraphStyleRange></Cell>
				<Cell Name="1:1"><ParagraphStyleRange><CharacterStyleRange><Content>Munken 120g</Content></CharacterStyleRange></ParagraphStyleRange></Cell>
			</Table>
		</ParagraphStyleRange>
	</Story>
</idPkg:Story>`

	const storyFolio = `<?xml version="1.0" encoding="UTF-8"?>
<idPkg:Story xmlns:idPkg="http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging">
	<Story Self="u303">
		<ParagraphStyleRange AppliedParagraphStyle="ParagraphStyle/BodyCopy">
			<CharacterStyleRange>
				<Content>p. <?ACE 18?></Content>
			</CharacterStyleRange>
		</ParagraphStyleRange>
	</Story>
</idPkg:Story>`

	return zipSync({
		mimetype: u8('application/vnd.adobe.indesign-idml-package'),
		'designmap.xml': u8(designmap),
		'Resources/Preferences.xml': u8(preferences),
		'Resources/Graphic.xml': u8(graphic),
		'Resources/Styles.xml': u8(styles),
		'MasterSpreads/MasterSpread_u100.xml': u8(masterSpread),
		'Spreads/Spread_u200.xml': u8(spread1),
		'Spreads/Spread_u201.xml': u8(spread2),
		'Stories/Story_u300.xml': u8(storyCover),
		'Stories/Story_u301.xml': u8(storyBody),
		'Stories/Story_u302.xml': u8(storyTable),
		'Stories/Story_u303.xml': u8(storyFolio),
		// Malicious path traversal entry must be silently ignored
		'../../evil.xml': u8('<Evil />')
	})
}

test('xmlMiniParser decodes entities, ignores DOCTYPE/XXE, and preserves <?ACE 18?> page markers', () => {
	const xml = `<?xml version="1.0"?>
<!DOCTYPE foo [ <!ENTITY xxe "BOMB"> ]>
<Root xmlns:x="urn:test">
	<x:Item attr="A &amp; B &#x2014; &#65;">Hello <![CDATA[<raw>&]]> <?ACE 18?></x:Item>
</Root>`
	const root = parseXml(xml)
	assert.ok(root)
	const items = findAll(root, 'Item')
	assert.equal(items.length, 1)
	assert.equal(getAttr(items[0], 'attr'), 'A & B \u2014 A')
	assert.equal(textContent(items[0]).trim(), 'Hello <raw>& {{page}}')
})

test('parseIdmlPackage imports Facing Spreads, Masters, Swatches, Styles, Threaded Stories, Vectors, Tables & Links/', async () => {
	assert.equal(isIdmlFileName('monograph.idml'), true)
	assert.equal(isIdmlFileName('monograph.INDD'), false)

	const idmlBytes = buildSyntheticIdmlZip()
	const res = parseIdmlPackage(idmlBytes, 'atelier-monograph.idml', { dpi: 150 })
	const doc = res.document

	// Print settings & Facing Spreads
	assert.equal(res.stats.pages, 3)
	assert.equal(doc.artboards?.length, 3)
	assert.equal(doc.printSettings?.facingPages, true)
	assert.ok(
		(doc.printSettings?.bleedMm.top ?? 0) >= 2.9 && (doc.printSettings?.bleedMm.top ?? 0) <= 3.1
	)
	assert.equal(doc.printSettings?.baselineGrid.enabled, true)
	assert.equal(doc.artboards![0]!.pageSide, 'right')
	assert.equal(doc.artboards![1]!.pageSide, 'left')
	assert.equal(doc.artboards![2]!.pageSide, 'right')
	assert.equal(doc.artboards![1]!.x + doc.artboards![1]!.width, doc.artboards![2]!.x)

	// Master Page with live {{page}} token resolution
	assert.equal(res.stats.masters, 1)
	assert.equal(doc.masterPages?.length, 1)
	assert.equal(doc.masterPages![0]!.prefix, 'A')
	const resolvedP3 = resolvePageMasterLayers(doc, doc.artboards![2]!, 2)
	assert.ok(resolvedP3.above.some((l) => l.textStyle?.text.includes('3')))

	// Brand Swatches & Paragraph/Character Styles
	assert.equal(res.stats.swatches, 3)
	assert.ok(doc.brandKit.swatches.some((s) => s.name === 'Burnished Copper' && s.isGlobal))
	assert.equal(res.stats.paragraphStyles, 2)
	assert.equal(res.stats.characterStyles, 1)

	// Multi-frame Threaded Story (`tfBody1` -> `tfBody2`)
	const threadedStory = doc.stories?.find((s) => s.frameLayerIds.length === 2)
	assert.ok(threadedStory, 'Expected 2-frame threaded body story')
	assert.equal(threadedStory.paragraphs.length, 2)
	assert.equal(
		threadedStory.paragraphs[0]!.runs[0]!.text,
		'First paragraph flowing smoothly across columns.'
	)
	assert.equal(threadedStory.paragraphs[1]!.runs[0]!.text, 'Second emphasized paragraph.')

	// Native Cubic Bézier Vector Layer
	assert.equal(res.stats.vectorShapes, 1)
	const vecLayer = doc.layers.find((l) => l.name === 'Copper Crest')
	assert.ok(vecLayer && vecLayer.kind === 'svg' && vecLayer.vectorScene)

	// Native Editorial Table with colSpan merge (must NOT emit a duplicate overlapping story layer!)
	assert.equal(res.stats.tables, 1)
	const tableLayer = doc.layers.find((l) => Boolean(l.tableSpec))
	assert.ok(tableLayer?.tableSpec)
	assert.equal(
		doc.layers.filter((l) => l.name === 'Specs Table').length,
		1,
		'Table-only TextFrame must emit only the native Table layer without duplicate Story text'
	)
	assert.equal(tableLayer.tableSpec.rows, 2)
	assert.equal(tableLayer.tableSpec.cols, 2)
	assert.equal(tableLayer.tableSpec.cells[0]![0]!.colSpan, 2)
	assert.equal(tableLayer.tableSpec.cells[0]![0]!.text, 'Atelier Summary')

	// Picture Frame + TextWrap + Missing Link Tracking + 1-Click Relink
	assert.equal(res.missingLinks.length, 1)
	assert.equal(res.missingLinks[0]!.fileName, 'hero.png')
	const heroLayerBefore = doc.layers.find((l) => l.id === res.missingLinks[0]!.layerId)
	assert.ok(heroLayerBefore?.frameSpec?.emptyPlaceholder)
	assert.equal(heroLayerBefore?.textWrap?.mode, 'bounding-box')

	const relinked = relinkIdmlImagesFromFiles(doc, res.missingLinks, [
		{ name: 'HERO.PNG', dataUrl: TINY_PNG_DATA_URL }
	])
	assert.equal(relinked.relinkedCount, 1)
	assert.equal(relinked.missingLinks[0]!.relinked, true)
	const heroLayerAfter = relinked.document.layers.find((l) => l.id === res.missingLinks[0]!.layerId)
	assert.equal(heroLayerAfter?.srcDataUrl, TINY_PNG_DATA_URL)
	assert.equal(heroLayerAfter?.frameSpec?.emptyPlaceholder, false)

	// Full .ilb binary container save/reload round-trip
	const savedBytes = await saveProjectContainer(relinked.document)
	const reloaded = await loadProjectContainer(savedBytes)
	assert.equal(reloaded.artboards?.length, 3)
	assert.equal(reloaded.masterPages?.length, 1)
	assert.equal(reloaded.stories?.length, doc.stories?.length)
	assert.ok(reloaded.layers.some((l) => Boolean(l.tableSpec)))
	assert.ok(reloaded.layers.some((l) => l.name === 'Copper Crest' && Boolean(l.vectorScene)))
})

test('inspectInddBinary extracts XMP metadata, swatches, fonts, JPEG preview & builds matching layout', () => {
	assert.equal(isInddFileName('annual-report.indd'), true)
	assert.equal(isInddFileName('annual-report.idml'), false)

	const sampleB64 =
		'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=='
	const xmpPacket = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
	<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
		xmlns:xmp="http://ns.adobe.com/xap/1.0/"
		xmlns:dc="http://purl.org/dc/elements/1.1/"
		xmlns:xmpTPg="http://ns.adobe.com/xap/1.0/t/pg/"
		xmlns:stDim="http://ns.adobe.com/xap/1.0/sType/Dimensions#"
		xmlns:stFnt="http://ns.adobe.com/xap/1.0/sType/Font#"
		xmlns:xmpG="http://ns.adobe.com/xap/1.0/g/"
		xmlns:xmpGImg="http://ns.adobe.com/xap/1.0/g/img/"
		xmlns:stRef="http://ns.adobe.com/xap/1.0/sType/ResourceRef#">
		<rdf:Description xmp:CreatorTool="Adobe InDesign 19.3" xmpTPg:NPages="8">
			<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Atelier Annual Report</rdf:li></rdf:Alt></dc:title>
			<xmpTPg:MaxPageSize stDim:w="210" stDim:h="297" stDim:unit="Millimeters" />
			<xmpTPg:Fonts>
				<rdf:Bag>
					<rdf:li stFnt:fontFamily="DM Serif Display" />
					<rdf:li stFnt:fontFamily="Raleway" />
				</rdf:Bag>
			</xmpTPg:Fonts>
			<xmpTPg:SwatchGroups>
				<rdf:Seq>
					<rdf:li>
						<xmpG:Colorants>
							<rdf:Seq>
								<rdf:li xmpG:swatchName="Copper Brand" xmpG:mode="RGB" xmpG:red="196" xmpG:green="104" xmpG:blue="30" />
								<rdf:li xmpG:swatchName="Deep Ink" xmpG:mode="CMYK" xmpG:cyan="20" xmpG:magenta="30" xmpG:yellow="40" xmpG:black="85" />
							</rdf:Seq>
						</xmpG:Colorants>
					</rdf:li>
				</rdf:Seq>
			</xmpTPg:SwatchGroups>
			<xmp:Thumbnails>
				<rdf:Alt>
					<rdf:li xmpGImg:format="JPEG"><xmpGImg:image>${sampleB64}</xmpGImg:image></rdf:li>
				</rdf:Alt>
			</xmp:Thumbnails>
			<stRef:filePath>/Studio/Links/cover-art.jpg</stRef:filePath>
		</rdf:Description>
	</rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`

	const xmpBytes = u8(xmpPacket)
	const pad = new Uint8Array(64)
	const combined = new Uint8Array(INDD_MAGIC_HEADER.length + pad.length + xmpBytes.length)
	combined.set(INDD_MAGIC_HEADER, 0)
	combined.set(xmpBytes, INDD_MAGIC_HEADER.length + pad.length)

	const summary = inspectInddBinary(combined, 'annual-report.indd')
	assert.equal(summary.validMagic, true)
	assert.equal(summary.hasXmp, true)
	assert.equal(summary.title, 'Atelier Annual Report')
	assert.equal(summary.creatorTool, 'Adobe InDesign 19.3')
	assert.equal(summary.pageCount, 8)
	assert.ok(Math.abs(summary.pageWidthMm - 210) < 0.2)
	assert.ok(Math.abs(summary.pageHeightMm - 297) < 0.2)
	assert.deepEqual(summary.fonts, ['DM Serif Display', 'Raleway'])
	assert.equal(summary.swatches.length, 2)
	assert.equal(summary.swatches[0]!.hex, '#c4681e')
	assert.deepEqual(summary.linkedFiles, ['cover-art.jpg'])
	assert.ok(summary.previewDataUrl?.startsWith('data:image/jpeg;base64,/9j/'))

	const matchingDoc = buildBlankDocFromInddXmp(summary, 'annual-report.indd', 150)
	assert.equal(matchingDoc.artboards?.length, 8)
	assert.equal(matchingDoc.printSettings?.facingPages, true)
	assert.equal(matchingDoc.brandKit.swatches.length, 2)
	assert.equal(matchingDoc.brandKit.swatches[0]!.hex, '#c4681e')
})
