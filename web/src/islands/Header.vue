<script setup lang="ts">
// The header's live parts, laid out as the header's own children: the project picker, the milestone pill, the
// update, offline and format notes, and on the right the Needs you pill, the usage ring and the Settings button.
import { provide } from 'vue';
import { hooks } from 'old/core.js';
import { ConnectionKey, FormatWarnKey, MilestoneFilterKey, PickerKey, ProjectKey, UpdateKey } from '@/keys';
import { useProject } from '@/composables/useProject';
import { usePicker } from '@/composables/usePicker';
import { useMilestoneFilter } from '@/composables/useMilestoneFilter';
import { useConnection } from '@/composables/useConnection';
import { useFormatWarn } from '@/composables/useFormatWarn';
import { useUpdate } from '@/composables/useUpdate';
import ProjectPicker from './Header/ProjectPicker.vue';
import MilestonePill from './Header/MilestonePill.vue';
import UpdateNote from './Header/UpdateNote.vue';
import OfflineNote from './Header/OfflineNote.vue';
import FormatWarn from './Header/FormatWarn.vue';
import NeedsPill from './Header/NeedsPill.vue';
import UsageMenu from './Header/UsageMenu.vue';
import SettingsButton from './Header/SettingsButton.vue';

const project = useProject();
const picker = usePicker('pp', project.items, project.project, project.setProject);
hooks.openProjects = picker.open; // keys.js: g then p

provide(ProjectKey, project);
provide(PickerKey, picker);
provide(MilestoneFilterKey, useMilestoneFilter());
provide(UpdateKey, useUpdate());
provide(ConnectionKey, useConnection());
provide(FormatWarnKey, useFormatWarn());
</script>

<template>
    <span class="h-group"><ProjectPicker /><MilestonePill /></span>
    <UpdateNote />
    <OfflineNote />
    <FormatWarn />
    <span class="ml-auto"></span>
    <NeedsPill />
    <span class="h-group"><UsageMenu /><SettingsButton /></span>
</template>
