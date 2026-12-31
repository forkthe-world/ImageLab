import { readFileSync } from 'node:fs'
import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/**
 * Prevents Rollup/Rolldown from copying onnxruntime-web's 26 MB dead proxy-worker `.wasm`
 * binary into `dist/_astro/` (`neuralWorker.ts` disables proxy workers and Transformers.js v4
 * fetches & caches the matching ORT WASM runtime on-demand when Neural Smart Select is invoked).
 */
function stripUnusedOrtWasmAssets() {
	return {
		name: 'imagelab-strip-unused-ort-wasm',
		generateBundle(_opts, bundle) {
			for (const fileName of Object.keys(bundle)) {
				if (/ort-wasm-.*\.wasm$/i.test(fileName)) {
					delete bundle[fileName]
				}
			}
		}
	}
}

export default defineConfig({
	integrations: [react()],
	devToolbar: { enabled: false },
	server: {
		port: 4329
	},
	vite: {
		clearScreen: false,
		define: {
			__IMAGELAB_VERSION__: JSON.stringify(pkg.version)
		},
		server: {
			port: 4329,
			strictPort: true
		},
		worker: {
			format: 'es',
			plugins: () => [stripUnusedOrtWasmAssets()]
		},
		plugins: [tailwindcss(), stripUnusedOrtWasmAssets()],
		build: {
			rollupOptions: {
				output: {
					manualChunks(id) {
						const norm = id.replace(/\\/g, '/')
						if (norm.includes('node_modules/react') || norm.includes('node_modules/react-dom')) {
							return 'vendor-react'
						}
						if (norm.includes('node_modules/ag-psd')) {
							return 'vendor-psd'
						}
						if (norm.includes('node_modules/blob-creator')) {
							return 'vendor-procedural'
						}
						if (
							norm.includes('node_modules/lucide-react') ||
							norm.includes('node_modules/fflate') ||
							norm.includes('node_modules/axios') ||
							norm.includes('node_modules/zustand')
						) {
							return 'vendor-core'
						}
						if (
							norm.includes('/src/lib/webgl/filterShaders') ||
							norm.includes('/src/lib/webgl/shaders') ||
							norm.includes('/src/lib/webgl/layerFxShaders')
						) {
							return 'engine-shaders'
						}
						if (norm.includes('/src/lib/raw/')) {
							return 'feature-raw'
						}
						if (norm.includes('/src/lib/demoProjects')) {
							return 'feature-demos'
						}
						if (norm.includes('/src/lib/sprite')) {
							return 'feature-sprite-lib'
						}
					}
				}
			}
		},
		optimizeDeps: {
			include: ['axios', 'fflate', 'lucide-react', 'zustand'],
			exclude: ['@huggingface/transformers', 'onnxruntime-web']
		}
	}
})
