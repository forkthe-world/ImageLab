# `.imagelab` Container Format Specification (v1.2)

- **MIME Type:** `application/vnd.imagelab+zip`
- **Container:** Standard ZIP archive (`fflate`)
- **Schema:** [imagelab-v1.schema.json](imagelab-v1.schema.json)
- **Migration & Validation:** `src/lib/containerMigrations.ts` + `src/lib/container.ts`

---

## 1. Archive Layout

```text
project.imagelab
├── mimetype                     # Uncompressed (STORE) UTF-8: "application/vnd.imagelab+zip"
├── manifest.json                # Format/schema version, writer ID, SHA-256 part digests
├── project.json                 # Normalized StudioDocument metadata & layer graph
├── thumbnails/
│   └── preview.png              # Optional 256px composited PNG thumbnail
├── assets/
│   └── sha256-<hash16>.<ext>    # Content-addressed raster layers, PBR maps, references
├── masks/
│   └── sha256-<hash16>.<ext>    # Content-addressed opacity & AI edit masks
└── <custom-vendor-parts>        # Preserved verbatim across open -> save round-trips
```

## 2. Integrity & Backward/Forward Compatibility Rules

1. **SHA-256 Digest Verification:** Every tracked entry in `manifest.json -> parts` is hashed with SHA-256 and verified on open (`ContainerFormatError('integrity_failed')`).
2. **Content-Addressed Deduplication:** Identical binary assets (e.g., shared 3D normal/depth maps copied across layers) share one `sha256-<hash16>` archive entry, reducing `.imagelab` file sizes dramatically. Backward compatibility with legacy `assets/<layerId>.png` paths is preserved on read.
3. **Minor Revisions & Forward Migrations:** `manifest.minReaderVersion` gates breaking major bumps (`formatVersion`), while `schemaRevision` (`"1.2"`) tracks additive fields. Older v1 archives missing newer optional fields are normalized safely on open by `validateAndNormalizeProjectV1`.
4. **Future-Proof Extension Namespaces:** Both `project.json` and individual `layers[]` support an `extensions` object (`print`, `capture`, `vector`, `brushes`, `filters`) plus unknown ZIP entries (`containerExtras`) so future Capture One, Illustrator, and InDesign features round-trip losslessly.

