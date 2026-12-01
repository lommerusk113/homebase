<script setup lang="ts">
import { THEMES } from '@/lib/theme';
import { useTheme } from '@/composables/useTheme';

const { theme, set } = useTheme();
</script>

<template>
    <div class="flex flex-wrap gap-2" role="radiogroup" aria-label="Theme">
        <button v-for="t in THEMES" :key="t.id" type="button" role="radio" :aria-checked="theme === t.id" :data-theme-pick="t.id" class="inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px]" :style="{ borderColor: theme === t.id ? 'var(--accent)' : 'var(--line)', background: theme === t.id ? 'var(--accent-bg)' : 'var(--hover)', fontWeight: theme === t.id ? 600 : 400 }" @click="set(t.id)">
            <span class="inline-flex gap-0.5" aria-hidden="true"><i v-for="c in t.swatch" :key="c" class="block h-4 w-2.5 rounded-sm border" :style="{ background: c, borderColor: 'var(--line)' }"></i></span>
            {{ t.label }}
        </button>
    </div>
</template>
