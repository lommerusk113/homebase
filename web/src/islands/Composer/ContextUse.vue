<script setup lang="ts">
import { StatusKey, useInjected } from '@/keys';

const { context, contextLevel } = useInjected(StatusKey);
</script>

<template>
    <span class="c-ctx" :class="contextLevel" id="status-ctx"><template v-if="context">Context <strong>{{ context }}</strong> full</template></span>
</template>
