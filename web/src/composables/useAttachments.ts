import { ref, shallowRef } from 'vue';
import { api } from 'old/core.js';
import { useNotice } from './useNotice';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];
const attached = shallowRef<File[]>([]);
const dropping = ref(false); // files are being dragged over the composer

/** Images and PDFs attached to the next message. Sent as "[Image: <path>]" (or "[PDF: <path>]") lines after uploading; Claude reads them by path. */
export function useAttachments() {

    const { error } = useNotice();

    function attach(files: Iterable<File>) {

        const list = [...files];
        const ok = list.filter(f => IMAGE_TYPES.includes(f.type));
        if (ok.length < list.length) {
            error.value = 'Only PNG, JPEG, GIF or WebP images and PDF files can be attached';
        }

        attached.value = [...attached.value, ...ok];
    }

    const remove = (files: File[]) => { attached.value = attached.value.filter(f => !files.includes(f)); };

    /** Uploads files; their "[Image: <path>]" / "[PDF: <path>]" lines, one per file. */
    const upload = (files: File[]): Promise<string[]> => Promise.all(files.map(async f => {
        const r = await api('/api/upload', { method: 'POST', headers: { 'content-type': f.type }, body: f });
        if (!r.ok) {
            throw new Error(`${f.name}: ${await r.text()}`);
        }

        return `[${f.type === 'application/pdf' ? 'PDF' : 'Image'}: ${(await r.json()).path}]`;
    }));

    return { attached, dropping, attach, remove, upload };
}
