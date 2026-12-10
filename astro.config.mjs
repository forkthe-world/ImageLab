import { defineConfig } from 'astro/config'
import react from '@astrojs/react'
import tailwindcss from '@tailwindcss/vite'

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
			format: 'es'
		},
		plugins: [tailwindcss()],
		optimizeDeps: {
			include: ['axios', 'fflate', 'lucide-react', 'zustand']
		}
	}
})

