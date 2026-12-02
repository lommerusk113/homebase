<script setup lang="ts">
// One attached file: an image's thumbnail or a PDF's chip and the × that takes it off the message.
import { ref, watchEffect } from 'vue';
import { AttachmentsKey, useInjected } from '@/keys';
import { dataUrl } from '@/lib/page';

const props = defineProps<{ file: File }>();
const { remove } = useInjected(AttachmentsKey);
const src = ref<string>();

watchEffect(() => {
    const { file } = props;
    src.value = undefined;
    if (file.type === 'application/pdf') {
        return;
    }
    dataUrl(file).then(url => {
        if (props.file === file) {
            src.value = url;
        }
    }, () => {});
});
</script>

<template>
    <span class="c-thumb"><span v-if="file.type === 'application/pdf'" class="file-chip" :title="file.name">📄 {{ file.name }}</span><img v-else :alt="file.name" :src="src"><button type="button" :aria-label="`Remove ${file.name}`" @click="remove([file])">×</button></span>
</template>
