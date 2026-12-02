<script setup lang="ts">
// One entry of the milestone menu; id is what choosing it stores: a milestone id, 'mine' or 'none'.
import { forgeMark } from '@/lib/forge';
import { MilestoneFilterKey, useInjected } from '@/keys';

defineProps<{ id: string, label: string, note: string, on?: boolean, forges?: ('gitlab' | 'github')[] }>();

const { busy, choose } = useInjected(MilestoneFilterKey);
</script>

<template>
    <button :class="{ on }" :data-id="id" @click="choose(id)">
        <span>{{ label }}</span><small v-if="forges?.length" :title="forgeMark(forges).title">{{ forgeMark(forges).text }}</small><small>{{ note }}</small><wa-spinner v-if="busy === id" class="picked" />
    </button>
</template>
