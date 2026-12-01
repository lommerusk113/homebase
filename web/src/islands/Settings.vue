<script setup lang="ts">
// Settings slide-in (opened by the header's gear): theme, desktop alerts, Token saver, and the way to the projects dialog.
import { provide } from 'vue';
import 'old/vendor/webawesome/components/switch/switch.js';
import SlideIn from '@/components/SlideIn.vue';
import { TokenSaverKey } from '@/keys';
import { useTokenSaver } from '@/composables/useTokenSaver';
import ThemeSwatches from './Settings/ThemeSwatches.vue';
import SettingRow from './Settings/SettingRow.vue';
import ProjectsLink from './Settings/ProjectsLink.vue';
import Bell from './Bell.vue';
import SaverSwitch from './TokenSaver/SaverSwitch.vue';

provide(TokenSaverKey, useTokenSaver());
</script>

<template>
    <SlideIn name="settings" title="Settings">
        <div class="flex flex-col gap-6">
            <SettingRow title="Theme" hint="Saved in this browser."><ThemeSwatches /></SettingRow>
            <SettingRow title="Desktop alerts" hint="A notification when a chat needs you."><Bell /></SettingRow>
            <SettingRow title="Token saver" hint="Helpers that chats start run on Sonnet."><SaverSwitch /></SettingRow>
            <SettingRow title="Projects and devices" hint="Projects on the board, new project, open a folder, pair a device, activity log."><ProjectsLink /></SettingRow>
        </div>
    </SlideIn>
</template>
