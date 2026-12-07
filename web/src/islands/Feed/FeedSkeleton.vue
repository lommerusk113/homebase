<template>
    <!-- grey placeholder bubbles until the chat's first drawing, as the Issues lanes do -->
    <div class="feed-skel" aria-hidden="true">
        <i class="bone bubble user" />
        <i class="bone bubble tall" />
        <i class="bone bubble" />
    </div>
</template>

<style>
.feed-skel { display:flex; flex-direction:column; gap:14px; }
.bone.bubble { width:60%; height:44px; border-radius:var(--r-m); }
.bone.bubble.user { align-self:flex-end; width:35%; }
.bone.bubble.tall { width:85%; height:96px; }
</style>
