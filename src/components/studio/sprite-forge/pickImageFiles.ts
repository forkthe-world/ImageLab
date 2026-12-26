import { bytesToDataUrl } from '../../../lib/container'
import { isTauriRuntime, pickNativeOpenFiles, readNativeFileBinary } from '../../../lib/platform'

export interface PickedImageFile {
	name: string
	dataUrl: string
}

export function stripFileExtension(name: string): string {
	return name.replace(/\.[^.]+$/, '') || 'image'
}

export function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader()
		reader.onload = () => resolve(String(reader.result ?? ''))
		reader.onerror = () => reject(new Error(`Failed to read ${file.name}`))
		reader.readAsDataURL(file)
	})
}

export async function filesToImageDataUrls(
	files: FileList | File[],
	limit = 8
): Promise<PickedImageFile[]> {
	const arr = Array.from(files)
		.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name))
		.slice(0, limit)
	const results: PickedImageFile[] = []
	for (const file of arr) {
		const dataUrl = await readFileAsDataUrl(file)
		results.push({ name: stripFileExtension(file.name), dataUrl })
	}
	return results
}

/**
 * Opens an image picker using the native OS dialog in Tauri Desktop (bypassing WebView2
 * hidden `<input type="file">` quirks) and falls back cleanly to a browser file input on web.
 */
export async function pickImageDataUrls(opts: {
	multiple?: boolean
	limit?: number
}): Promise<PickedImageFile[]> {
	const multiple = Boolean(opts.multiple)
	const limit = opts.limit ?? (multiple ? 8 : 1)

	if (isTauriRuntime()) {
		const picked = await pickNativeOpenFiles({
			description: 'Images',
			extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'],
			multiple
		})
		if (!picked || picked.length === 0) return []
		const out: PickedImageFile[] = []
		for (const meta of picked.slice(0, limit)) {
			const bytes = await readNativeFileBinary(meta.path)
			const dataUrl = bytesToDataUrl(bytes, meta.mime || 'image/png')
			out.push({ name: stripFileExtension(meta.name), dataUrl })
		}
		return out
	}

	return new Promise((resolve) => {
		const input = document.createElement('input')
		input.type = 'file'
		input.accept = 'image/*'
		input.multiple = multiple
		input.style.position = 'fixed'
		input.style.left = '-9999px'
		input.style.top = '0'
		input.style.opacity = '0'
		document.body.appendChild(input)

		let settled = false
		const cleanup = () => {
			if (input.parentNode) input.parentNode.removeChild(input)
		}
		const finish = (items: PickedImageFile[]) => {
			if (settled) return
			settled = true
			cleanup()
			resolve(items)
		}

		input.addEventListener('change', () => {
			const files = input.files
			if (!files || files.length === 0) {
				finish([])
				return
			}
			void filesToImageDataUrls(files, limit)
				.then(finish)
				.catch(() => finish([]))
		})
		input.addEventListener('cancel', () => finish([]))
		input.click()
	})
}

