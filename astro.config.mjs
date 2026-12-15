import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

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
	vite: {
		clearScreen: false,
		server: {
			port: 4321,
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
						if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
							return 'vendor-react'
						}
						if (id.includes('node_modules/ag-psd')) {
							return 'vendor-psd'
						}
						if (id.includes('node_modules/blob-creator')) {
							return 'vendor-procedural'
						}
						if (
							id.includes('node_modules/lucide-react') ||
							id.includes('node_modules/fflate') ||
							id.includes('node_modules/axios') ||
							id.includes('node_modules/zustand')
						) {
							return 'vendor-core'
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
